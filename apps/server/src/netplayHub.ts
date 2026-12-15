import crypto from 'node:crypto';
import type { Server as SocketIOServer, Socket } from 'socket.io';
import type {
  NetplayChatMessage,
  NetplayMember,
  NetplayRoomSnapshot,
  NetplayRoomSummary,
  PlatformId,
  PlayerProfile,
} from '@retro-arcade/shared';
import type { ArcadeDatabase } from './db.js';

interface ActiveNetplayRoom {
  code: string;
  romId: string;
  romTitle: string;
  platform: PlatformId;
  core: string;
  coverUrl: string | null;
  hostId: string;
  isPublic: boolean;
  maxPlayers: number;
  members: NetplayMember[];
  chat: NetplayChatMessage[];
  createdAt: number;
  updatedAt: number;
}

export class NetplayHub {
  private rooms = new Map<string, ActiveNetplayRoom>();
  private playerRoom = new Map<string, string>();
  private socketPlayer = new Map<string, PlayerProfile>();
  private playerSockets = new Map<string, Set<string>>();
  private cleanupTimer: NodeJS.Timeout;

  constructor(private io: SocketIOServer, private db: ArcadeDatabase) {
    this.cleanupTimer = setInterval(() => this.pruneIdleRooms(), 60_000);
  }

  destroy(): void {
    clearInterval(this.cleanupTimer);
  }

  registerSocket(socket: Socket, player: PlayerProfile): void {
    this.socketPlayer.set(socket.id, player);
    let set = this.playerSockets.get(player.id);
    if (!set) {
      set = new Set();
      this.playerSockets.set(player.id, set);
    }
    set.add(socket.id);

    const existingCode = this.playerRoom.get(player.id);
    if (existingCode) {
      const room = this.rooms.get(existingCode);
      const member = room?.members.find((m) => m.playerId === player.id);
      if (room && member) {
        member.connected = true;
        member.nickname = player.nickname;
        member.avatar = player.avatar;
        socket.join(this.channel(room.code));
        this.broadcastRoom(room);
      }
    }
    this.broadcastStats();
  }

  unregisterSocket(socket: Socket): void {
    const player = this.socketPlayer.get(socket.id);
    this.socketPlayer.delete(socket.id);
    if (!player) return;

    const set = this.playerSockets.get(player.id);
    if (set) {
      set.delete(socket.id);
      if (set.size === 0) {
        this.playerSockets.delete(player.id);
        const code = this.playerRoom.get(player.id);
        if (code) {
          const room = this.rooms.get(code);
          const member = room?.members.find((m) => m.playerId === player.id);
          if (room && member) {
            // Keep host/player room alive on brief refresh/disconnect (Childhood Arcade resilient rooms!)
            member.connected = false;
            room.updatedAt = Date.now();
            this.broadcastRoom(room);
          }
        }
      }
    }
    this.broadcastStats();
  }

  getOnlineCount(): number {
    return this.playerSockets.size;
  }

  getActiveRoomCount(): number {
    return this.rooms.size;
  }

  listPublicRooms(): NetplayRoomSummary[] {
    return Array.from(this.rooms.values())
      .filter((r) => r.isPublic)
      .map((r) => this.toSummary(r))
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  listAllRooms(): NetplayRoomSummary[] {
    return Array.from(this.rooms.values())
      .map((r) => this.toSummary(r))
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  getPlayerRoomCode(playerId: string): string | null {
    const code = this.playerRoom.get(playerId);
    return code && this.rooms.has(code) ? code : null;
  }

  createRoom(
    player: PlayerProfile,
    params: { romId: string; isPublic?: boolean; maxPlayers?: number }
  ): { ok: true; room: NetplayRoomSnapshot } | { ok: false; error: string } {
    const rom = this.db.getRom(params.romId);
    if (!rom) return { ok: false, error: '未找到指定 ROM 游戏' };

    this.leaveRoom(player.id);

    let code = String(1000 + crypto.randomInt(9000));
    while (this.rooms.has(code)) code = String(1000 + crypto.randomInt(9000));

    const maxPlayers = Math.max(2, Math.min(4, Number(params.maxPlayers ?? 2)));
    const now = Date.now();

    const room: ActiveNetplayRoom = {
      code,
      romId: rom.id,
      romTitle: rom.title,
      platform: rom.platform,
      core: rom.core,
      coverUrl: rom.coverUrl,
      hostId: player.id,
      isPublic: params.isPublic !== false,
      maxPlayers,
      members: [
        {
          playerId: player.id,
          nickname: player.nickname,
          avatar: player.avatar,
          role: 'host',
          port: 1,
          connected: true,
        },
      ],
      chat: [],
      createdAt: now,
      updatedAt: now,
    };

    this.rooms.set(code, room);
    this.playerRoom.set(player.id, code);
    this.joinChannel(player.id, code);
    this.broadcastRoom(room);
    this.broadcastStats();

    return { ok: true, room: this.toSnapshot(room) };
  }

  joinRoom(
    player: PlayerProfile,
    codeRaw: string,
    preferSpectator = false
  ): { ok: true; room: NetplayRoomSnapshot } | { ok: false; error: string } {
    const code = codeRaw.trim();
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: `未找到联机房号 #${code}` };

    const existing = room.members.find((m) => m.playerId === player.id);
    if (existing) {
      existing.connected = true;
      existing.nickname = player.nickname;
      existing.avatar = player.avatar;
      this.playerRoom.set(player.id, code);
      this.joinChannel(player.id, code);
      this.broadcastRoom(room);
      return { ok: true, room: this.toSnapshot(room) };
    }

    this.leaveRoom(player.id);

    const usedPorts = new Set(room.members.map((m) => m.port).filter((p): p is number => p !== null));
    let nextPort: number | null = null;
    if (!preferSpectator) {
      for (let p = 2; p <= room.maxPlayers; p++) {
        if (!usedPorts.has(p)) {
          nextPort = p;
          break;
        }
      }
    }

    room.members.push({
      playerId: player.id,
      nickname: player.nickname,
      avatar: player.avatar,
      role: nextPort !== null ? 'player' : 'spectator',
      port: nextPort,
      connected: true,
    });
    room.updatedAt = Date.now();
    this.playerRoom.set(player.id, code);
    this.joinChannel(player.id, code);
    this.broadcastRoom(room);
    this.broadcastStats();

    // Notify host so host initiates WebRTC stream to this guest
    this.emitToPlayer(room.hostId, 'netplay:peer_joined', {
      roomCode: room.code,
      peerId: player.id,
      nickname: player.nickname,
      port: nextPort,
    });

    return { ok: true, room: this.toSnapshot(room) };
  }

  leaveRoom(playerId: string): void {
    const code = this.playerRoom.get(playerId);
    if (!code) return;
    this.playerRoom.delete(playerId);
    this.leaveChannel(playerId, code);

    const room = this.rooms.get(code);
    if (!room) return;

    if (room.hostId === playerId) {
      this.closeRoom(code, '房主已结束联机房间');
      return;
    }

    room.members = room.members.filter((m) => m.playerId !== playerId);
    room.updatedAt = Date.now();
    this.io.to(this.channel(code)).emit('netplay:peer_left', { roomCode: code, peerId: playerId });
    this.broadcastRoom(room);
    this.broadcastStats();
  }

  sendChat(playerId: string, textRaw: string): { ok: boolean; error?: string } {
    const code = this.playerRoom.get(playerId);
    const room = code ? this.rooms.get(code) : undefined;
    if (!room) return { ok: false, error: '不在联机房间内' };
    const member = room.members.find((m) => m.playerId === playerId);
    if (!member) return { ok: false, error: '无效成员' };
    const text = textRaw.trim().slice(0, 120);
    if (!text) return { ok: false, error: '消息不能为空' };

    const msg: NetplayChatMessage = {
      id: crypto.randomBytes(4).toString('hex'),
      playerId,
      nickname: member.nickname,
      text,
      createdAt: Date.now(),
    };
    room.chat = [...room.chat.slice(-49), msg];
    room.updatedAt = Date.now();
    this.io.to(this.channel(room.code)).emit('netplay:chat', msg);
    return { ok: true };
  }

  // WebRTC SDP / ICE + fallback input relay (works even if strict NAT blocks direct P2P!)
  relaySignal(fromPlayerId: string, payload: { targetPeerId: string; kind: 'offer' | 'answer' | 'ice'; data: unknown }): void {
    const code = this.playerRoom.get(fromPlayerId);
    if (!code) return;
    const room = this.rooms.get(code);
    if (!room || !room.members.some((m) => m.playerId === payload.targetPeerId)) return;
    this.emitToPlayer(payload.targetPeerId, 'netplay:signal', {
      roomCode: code,
      fromPeerId: fromPlayerId,
      kind: payload.kind,
      data: payload.data,
    });
  }

  relayInputFallback(fromPlayerId: string, payload: { button: string; pressed: boolean }): void {
    const code = this.playerRoom.get(fromPlayerId);
    if (!code) return;
    const room = this.rooms.get(code);
    if (!room) return;
    const member = room.members.find((m) => m.playerId === fromPlayerId);
    if (!member || !member.port || member.port === 1) return;
    this.emitToPlayer(room.hostId, 'netplay:remote_input', {
      roomCode: code,
      playerId: fromPlayerId,
      port: member.port,
      button: payload.button,
      pressed: Boolean(payload.pressed),
    });
  }

  closeRoom(code: string, reason: string): boolean {
    const room = this.rooms.get(code);
    if (!room) return false;
    this.io.to(this.channel(code)).emit('netplay:closed', { code, reason });
    for (const m of room.members) {
      this.playerRoom.delete(m.playerId);
      this.leaveChannel(m.playerId, code);
    }
    this.rooms.delete(code);
    this.broadcastStats();
    return true;
  }

  private pruneIdleRooms(): void {
    const now = Date.now();
    for (const room of Array.from(this.rooms.values())) {
      const anyOnline = room.members.some((m) => m.connected);
      if ((!anyOnline && now - room.updatedAt > 5 * 60_000) || now - room.updatedAt > 60 * 60_000) {
        this.closeRoom(room.code, '房间长时间无活动已自动关闭');
      }
    }
  }

  private channel(code: string): string {
    return `netplay:${code}`;
  }

  private toSummary(room: ActiveNetplayRoom): NetplayRoomSummary {
    const host = room.members.find((m) => m.playerId === room.hostId);
    return {
      code: room.code,
      romId: room.romId,
      romTitle: room.romTitle,
      platform: room.platform,
      coverUrl: room.coverUrl,
      hostId: room.hostId,
      hostName: host?.nickname ?? '房主',
      isPublic: room.isPublic,
      playerCount: room.members.filter((m) => m.port !== null).length,
      maxPlayers: room.maxPlayers,
      spectatorCount: room.members.filter((m) => m.port === null).length,
      createdAt: room.createdAt,
    };
  }

  private toSnapshot(room: ActiveNetplayRoom): NetplayRoomSnapshot {
    return {
      ...this.toSummary(room),
      core: room.core,
      members: room.members,
      chat: room.chat,
    };
  }

  private broadcastRoom(room: ActiveNetplayRoom): void {
    this.io.to(this.channel(room.code)).emit('netplay:room', this.toSnapshot(room));
  }

  private broadcastStats(): void {
    this.io.emit('netplay:lobby', {
      onlineCount: this.getOnlineCount(),
      rooms: this.listPublicRooms(),
    });
  }

  private emitToPlayer(playerId: string, event: string, payload: unknown): void {
    const set = this.playerSockets.get(playerId);
    if (!set) return;
    for (const sid of set) {
      this.io.to(sid).emit(event, payload);
    }
  }

  private joinChannel(playerId: string, code: string): void {
    const set = this.playerSockets.get(playerId);
    if (!set) return;
    for (const sid of set) this.io.sockets.sockets.get(sid)?.join(this.channel(code));
  }

  private leaveChannel(playerId: string, code: string): void {
    const set = this.playerSockets.get(playerId);
    if (!set) return;
    for (const sid of set) this.io.sockets.sockets.get(sid)?.leave(this.channel(code));
  }
}
