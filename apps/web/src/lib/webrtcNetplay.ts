// WebRTC P2P video/audio stream + ultra-low-latency input DataChannel for multiplayer & spectators
import type { Socket } from 'socket.io-client';

const ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
};

export interface InputPacket {
  button: string;
  pressed: boolean;
  port?: number;
}

export class WebRtcNetplayBridge {
  private peers = new Map<string, { pc: RTCPeerConnection; dc: RTCDataChannel | null }>();

  constructor(
    private socket: Socket,
    private handlers: {
      onRemoteStream?: (stream: MediaStream) => void;
      onInputFromGuest?: (peerId: string, packet: InputPacket) => void;
      onStateChange?: (state: string) => void;
    }
  ) {}

  private ensurePeer(peerId: string, hostStream?: MediaStream) {
    let entry = this.peers.get(peerId);
    if (entry) return entry;

    const pc = new RTCPeerConnection(ICE_CONFIG);
    entry = { pc, dc: null };
    this.peers.set(peerId, entry);

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.socket.emit('netplay:signal', { targetPeerId: peerId, kind: 'ice', data: ev.candidate });
      }
    };

    pc.ontrack = (ev) => {
      if (ev.streams[0]) this.handlers.onRemoteStream?.(ev.streams[0]);
    };

    pc.onconnectionstatechange = () => {
      this.handlers.onStateChange?.(pc.connectionState);
    };

    pc.ondatachannel = (ev) => {
      entry!.dc = ev.channel;
      this.wireDc(peerId, ev.channel);
    };

    if (hostStream) {
      for (const track of hostStream.getTracks()) {
        pc.addTrack(track, hostStream);
      }
      entry.dc = pc.createDataChannel('retro-input', { ordered: false, maxRetransmits: 0 });
      this.wireDc(peerId, entry.dc);
    }

    return entry;
  }

  private wireDc(peerId: string, dc: RTCDataChannel) {
    dc.onopen = () => this.handlers.onStateChange?.('connected');
    dc.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as InputPacket;
        if (msg && typeof msg.button === 'string') {
          this.handlers.onInputFromGuest?.(peerId, msg);
        }
      } catch {
        // ignore invalid json
      }
    };
  }

  async offerStreamToGuest(peerId: string, hostStream: MediaStream): Promise<void> {
    const { pc } = this.ensurePeer(peerId, hostStream);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    this.socket.emit('netplay:signal', { targetPeerId: peerId, kind: 'offer', data: offer });
  }

  async handleSignal(fromPeerId: string, kind: 'offer' | 'answer' | 'ice', data: unknown): Promise<void> {
    if (kind === 'offer') {
      const { pc } = this.ensurePeer(fromPeerId);
      await pc.setRemoteDescription(new RTCSessionDescription(data as RTCSessionDescriptionInit));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      this.socket.emit('netplay:signal', { targetPeerId: fromPeerId, kind: 'answer', data: answer });
    } else if (kind === 'answer') {
      const entry = this.peers.get(fromPeerId);
      if (entry) {
        await entry.pc.setRemoteDescription(new RTCSessionDescription(data as RTCSessionDescriptionInit));
      }
    } else if (kind === 'ice') {
      const entry = this.peers.get(fromPeerId);
      if (entry && data) {
        try {
          await entry.pc.addIceCandidate(data as RTCIceCandidateInit);
        } catch {
          // ignore early ICE
        }
      }
    }
  }

  sendGuestInput(packet: InputPacket): void {
    let sentViaDc = false;
    const raw = JSON.stringify(packet);
    for (const { dc } of this.peers.values()) {
      if (dc && dc.readyState === 'open') {
        dc.send(raw);
        sentViaDc = true;
      }
    }
    // Automatic Socket.IO relay fallback if P2P DataChannel isn't open yet
    if (!sentViaDc) {
      this.socket.emit('netplay:input_relay', { button: packet.button, pressed: packet.pressed });
    }
  }

  dropPeer(peerId: string): void {
    const entry = this.peers.get(peerId);
    if (!entry) return;
    entry.dc?.close();
    entry.pc.close();
    this.peers.delete(peerId);
  }

  closeAll(): void {
    for (const { pc, dc } of this.peers.values()) {
      dc?.close();
      pc.close();
    }
    this.peers.clear();
  }
}
