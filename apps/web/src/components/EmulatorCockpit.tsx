import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Nostalgist } from 'nostalgist';
import {
  PLATFORM_MAP,
  type NetplayChatMessage,
  type NetplayRoomSnapshot,
  type PlatformId,
  type PlayerProfile,
  type RetroButtonId,
  type RomRecord,
  type SaveStateRecord,
} from '@retro-arcade/shared';
import {
  Download,
  FastForward,
  History,
  MessageSquare,
  Monitor,
  Power,
  Save,
  Send,
  Volume2,
  VolumeX,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import { api } from '../lib/api';
import { fetchWithBlobCache } from '../lib/blobCache';
import { blobToBase64, downloadSaveStateBlob, launchNostalgist } from '../lib/nostalgistEngine';
import { getNetplaySocket } from '../lib/socket';
import { WebRtcNetplayBridge } from '../lib/webrtcNetplay';
import type { ScreenFilterMode } from './GameDetailSheet';

export interface EmulatorSession {
  mode: 'solo' | 'local-file' | 'netplay-host' | 'netplay-guest';
  rom?: RomRecord;
  localFile?: File;
  platform: PlatformId;
  core: string;
  title: string;
  rewind: boolean;
  filter: ScreenFilterMode;
  initialSaveId?: string;
  room?: NetplayRoomSnapshot;
}

interface EmulatorCockpitProps {
  session: EmulatorSession;
  me: PlayerProfile;
  liveRoom: NetplayRoomSnapshot | null;
  chatMessages: NetplayChatMessage[];
  onSendChat: (text: string) => void;
  onExit: () => void;
}

const KEY_TO_RETRO: Record<string, RetroButtonId> = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  KeyZ: 'b',
  KeyJ: 'b',
  KeyX: 'a',
  KeyK: 'a',
  KeyC: 'y',
  KeyU: 'y',
  KeyV: 'x',
  KeyI: 'x',
  KeyQ: 'l',
  KeyE: 'r',
  Enter: 'start',
  ShiftRight: 'select',
  ShiftLeft: 'select',
};

export const EmulatorCockpit: React.FC<EmulatorCockpitProps> = ({
  session,
  me,
  liveRoom,
  chatMessages,
  onSendChat,
  onExit,
}) => {
  const platformSpec = PLATFORM_MAP[session.platform];
  const isGuest = session.mode === 'netplay-guest';
  const isNetplay = session.mode === 'netplay-host' || session.mode === 'netplay-guest';
  const myMember = liveRoom?.members.find((m) => m.playerId === me.id);
  const myPort = myMember?.port ?? 1;
  const isSpectator = isGuest && myMember?.port === null;

  const canvasHostRef = useRef<HTMLDivElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const nostalgistRef = useRef<Nostalgist | null>(null);
  const webrtcRef = useRef<WebRtcNetplayBridge | null>(null);

  const [bootStatus, setBootStatus] = useState(isGuest ? '正在建立 WebRTC 视频串流...' : '正在加载本地 WASM 核心与卡带...');
  const [bootError, setBootError] = useState('');
  const [hudToast, setHudToast] = useState('');
  const [filter, setFilter] = useState<ScreenFilterMode>(session.filter);
  const [turboOn, setTurboOn] = useState(false);
  const [fastForward, setFastForward] = useState(false);
  const [rewinding, setRewinding] = useState(false);
  const [muted, setMuted] = useState(false);
  const [rtcStatus, setRtcStatus] = useState(isNetplay ? '连接中' : '');

  const [showSavesModal, setShowSavesModal] = useState<'save' | 'load' | null>(null);
  const [saves, setSaves] = useState<SaveStateRecord[]>([]);
  const [showChat, setShowChat] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [unreadChat, setUnreadChat] = useState(0);

  // Multi-touch state for MOBA floating joystick & action buttons
  const [stickOffset, setStickOffset] = useState({ x: 0, y: 0 });
  const [activeDirs, setActiveDirs] = useState<Record<string, boolean>>({});
  const [pressedBtns, setPressedBtns] = useState<Record<string, boolean>>({});
  const stickPointerId = useRef<number | null>(null);
  const stickCenterRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const activeDirsRef = useRef<Record<string, boolean>>({});
  const heldTurboButtons = useRef<Set<RetroButtonId>>(new Set());

  const flashToast = useCallback((msg: string) => {
    setHudToast(msg);
    window.setTimeout(() => setHudToast((cur) => (cur === msg ? '' : cur)), 2000);
  }, []);

  useEffect(() => {
    if (!showChat && chatMessages.length > 0) setUnreadChat((c) => c + 1);
  }, [chatMessages.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Unified input dispatch -> Nostalgist (Solo/Host) OR WebRTC DataChannel (Guest)
  const setButtonState = useCallback(
    (btn: RetroButtonId, pressed: boolean, portOverride?: number) => {
      if (isSpectator) return;

      if (isGuest) {
        webrtcRef.current?.sendGuestInput({ button: btn, pressed, port: myPort });
        return;
      }

      const emu = nostalgistRef.current;
      if (!emu) return;
      const playerIndex = portOverride ?? 1;
      try {
        if (pressed) {
          emu.pressDown({ button: btn, player: playerIndex });
        } else {
          emu.pressUp({ button: btn, player: playerIndex });
        }
      } catch {
        // ignore unsupported button for specific core
      }
    },
    [isGuest, isSpectator, myPort]
  );

  // Turbo auto-pulse interval (15Hz) for held action buttons when Turbo is ON
  useEffect(() => {
    if (!turboOn) return;
    let phase = false;
    const id = window.setInterval(() => {
      phase = !phase;
      for (const btn of heldTurboButtons.current) {
        setButtonState(btn, phase);
      }
    }, 66);
    return () => window.clearInterval(id);
  }, [turboOn, setButtonState]);

  // Boot Nostalgist emulator (Solo / Local File / Netplay Host) OR WebRTC Guest Receiver
  useEffect(() => {
    let cancelled = false;
    const sock = getNetplaySocket();

    if (isGuest) {
      if (!sock) {
        setBootError('未连接联机信令服务');
        return;
      }
      const bridge = new WebRtcNetplayBridge(sock, {
        onRemoteStream: (stream) => {
          setBootStatus('');
          setRtcStatus('WebRTC 60fps');
          if (remoteVideoRef.current) {
            remoteVideoRef.current.srcObject = stream;
            remoteVideoRef.current.play().catch(() => undefined);
          }
        },
        onStateChange: (st) => {
          if (st === 'connected') setRtcStatus('WebRTC 直连');
          else if (st === 'failed' || st === 'disconnected') setRtcStatus('中继重连中');
        },
      });
      webrtcRef.current = bridge;

      const onSignal = (p: { fromPeerId: string; kind: 'offer' | 'answer' | 'ice'; data: unknown }) => {
        bridge.handleSignal(p.fromPeerId, p.kind, p.data).catch(() => undefined);
      };
      sock.on('netplay:signal', onSignal);

      return () => {
        sock.off('netplay:signal', onSignal);
        bridge.closeAll();
        webrtcRef.current = null;
      };
    }

    // Host / Solo / Local File boot
    let cleanupResize: (() => void) | null = null;
    (async () => {
      try {
        let romBlob: Blob;
        let romFileName: string;
        if (session.localFile) {
          romBlob = session.localFile;
          romFileName = session.localFile.name;
        } else if (session.rom) {
          setBootStatus(`正在拉取卡带：${session.rom.title}...`);
          romBlob = await fetchWithBlobCache(
            `rom:${session.rom.id}`,
            `/api/roms/${encodeURIComponent(session.rom.id)}/file`,
            'rom',
            `${session.rom.title} (${platformSpec.shortLabel})`
          );
          romFileName = session.rom.fileName;
        } else {
          throw new Error('缺少 ROM 数据');
        }

        if (cancelled) return;
        setBootStatus(`正在初始化 ${session.core} 复古引擎...`);

        // Mount dedicated <canvas> directly inside the CRT bezel BEFORE preparing Nostalgist
        // so Nostalgist never injects a fullscreen position:fixed canvas over the HUD & gamepad!
        const targetCanvas = document.createElement('canvas');
        targetCanvas.className = 'w-full h-full object-contain block';
        targetCanvas.style.position = 'static';
        targetCanvas.style.width = '100%';
        targetCanvas.style.height = '100%';
        targetCanvas.style.display = 'block';
        if (canvasHostRef.current) {
          canvasHostRef.current.innerHTML = '';
          canvasHostRef.current.appendChild(targetCanvas);
        }

        const emu = await launchNostalgist({
          core: session.core,
          romFileName,
          romBlob,
          element: targetCanvas,
          rewind: session.rewind,
        });
        if (cancelled) {
          emu.exit();
          return;
        }

        nostalgistRef.current = emu;
        const canvas = emu.getCanvas();
        canvas.className = 'w-full h-full object-contain block';
        canvas.style.position = 'static';
        canvas.style.inset = 'auto';
        canvas.style.width = '100%';
        canvas.style.height = '100%';
        canvas.style.maxWidth = '100%';
        canvas.style.maxHeight = '100%';

        await emu.start();
        if (cancelled) {
          emu.exit();
          return;
        }
        // Sync RetroArch canvas internal dimensions to CRT bezel container
        const syncCanvasSize = () => {
          const rect = canvasHostRef.current?.getBoundingClientRect();
          if (rect && rect.width > 0 && rect.height > 0) {
            try {
              emu.resize({ width: Math.round(rect.width), height: Math.round(rect.height) });
            } catch {
              // ignore resize race
            }
          }
          canvas.style.position = 'static';
          canvas.style.width = '100%';
          canvas.style.height = '100%';
        };
        syncCanvasSize();
        window.addEventListener('resize', syncCanvasSize);
        cleanupResize = () => window.removeEventListener('resize', syncCanvasSize);
        setBootStatus('');

        if (session.initialSaveId) {
          try {
            const savBlob = await downloadSaveStateBlob(session.initialSaveId);
            await emu.loadState(savBlob);
            flashToast('已恢复云端即时存档');
          } catch {
            flashToast('云存档恢复失败，已从头开始');
          }
        }

        // Wire WebRTC streaming when Hosting a Netplay room
        if (session.mode === 'netplay-host' && sock) {
          const stream = canvas.captureStream ? canvas.captureStream(60) : new MediaStream();
          const bridge = new WebRtcNetplayBridge(sock, {
            onInputFromGuest: (peerId, pkt) => {
              const member = liveRoom?.members.find((m) => m.playerId === peerId);
              const port = pkt.port ?? member?.port ?? 2;
              setButtonState(pkt.button as RetroButtonId, pkt.pressed, port);
            },
            onStateChange: (st) => {
              if (st === 'connected') setRtcStatus('WebRTC P2P');
            },
          });
          webrtcRef.current = bridge;

          const onPeerJoined = (p: { peerId: string }) => {
            bridge.offerStreamToGuest(p.peerId, stream).catch(() => undefined);
          };
          const onPeerLeft = (p: { peerId: string }) => bridge.dropPeer(p.peerId);
          const onSignal = (p: { fromPeerId: string; kind: 'offer' | 'answer' | 'ice'; data: unknown }) => {
            bridge.handleSignal(p.fromPeerId, p.kind, p.data).catch(() => undefined);
          };
          const onRemoteRelay = (p: { port: number; button: string; pressed: boolean }) => {
            setButtonState(p.button as RetroButtonId, p.pressed, p.port);
          };

          sock.on('netplay:peer_joined', onPeerJoined);
          sock.on('netplay:peer_left', onPeerLeft);
          sock.on('netplay:signal', onSignal);
          sock.on('netplay:remote_input', onRemoteRelay);

          // Offer stream to anyone already in room
          for (const m of session.room?.members ?? []) {
            if (m.playerId !== me.id) {
              bridge.offerStreamToGuest(m.playerId, stream).catch(() => undefined);
            }
          }

          return () => {
            sock.off('netplay:peer_joined', onPeerJoined);
            sock.off('netplay:peer_left', onPeerLeft);
            sock.off('netplay:signal', onSignal);
            sock.off('netplay:remote_input', onRemoteRelay);
          };
        }
      } catch (err) {
        if (!cancelled) {
          setBootError(err instanceof Error ? err.message : '模拟器启动失败');
        }
      }
    })();

    return () => {
      cancelled = true;
      cleanupResize?.();
      webrtcRef.current?.closeAll();
      webrtcRef.current = null;
      if (nostalgistRef.current) {
        try {
          nostalgistRef.current.exit({ removeCanvas: true });
        } catch {
          // ignore cleanup error
        }
        nostalgistRef.current = null;
      }
    };
  }, [session.core, session.rom?.id, session.localFile, session.mode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keyboard support (PC / Tablet Bluetooth keyboard)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showChat) return;
      const btn = KEY_TO_RETRO[e.code];
      if (!btn) return;
      e.preventDefault();
      if (!e.repeat) setButtonState(btn, true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const btn = KEY_TO_RETRO[e.code];
      if (!btn) return;
      e.preventDefault();
      setButtonState(btn, false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [setButtonState, showChat]);

  // Save / Load Cloud State Modal helpers
  const openSaves = async (mode: 'save' | 'load') => {
    if (!session.rom || isGuest) {
      flashToast('仅 NAS 云库单人/房主模式支持云存档');
      return;
    }
    try {
      const res = await api.getRomDetail(session.rom.id);
      setSaves(res.saves);
    } catch {
      // ignore
    }
    setShowSavesModal(mode);
  };

  const handleSaveToSlot = async (slot: number) => {
    const emu = nostalgistRef.current;
    if (!emu || !session.rom) return;
    try {
      const { state, thumbnail } = await emu.saveState();
      const stateBase64 = await blobToBase64(state);
      let screenshotDataUrl: string | undefined;
      if (thumbnail) {
        screenshotDataUrl = `data:image/png;base64,${await blobToBase64(thumbnail)}`;
      }
      await api.uploadSaveState(session.rom.id, slot, {
        stateBase64,
        label: `槽位 #${slot}`,
        screenshotDataUrl,
      });
      setShowSavesModal(null);
      flashToast(`已保存至云存档槽位 #${slot}`);
    } catch {
      flashToast('保存云存档失败');
    }
  };

  const handleLoadSave = async (save: SaveStateRecord) => {
    const emu = nostalgistRef.current;
    if (!emu) return;
    try {
      const blob = await downloadSaveStateBlob(save.id);
      await emu.loadState(blob);
      setShowSavesModal(null);
      flashToast(`已读取：${save.label}`);
    } catch {
      flashToast('读取云存档失败');
    }
  };

  // MOBA 8-Way Floating Joystick Pointer Handlers
  const updateDirectionsFromVector = (dx: number, dy: number) => {
    const dist = Math.hypot(dx, dy);
    const maxR = 44;
    const clampedX = dist > maxR ? (dx / dist) * maxR : dx;
    const clampedY = dist > maxR ? (dy / dist) * maxR : dy;
    setStickOffset({ x: clampedX, y: clampedY });

    const deadzone = 12;
    const next: Record<string, boolean> = { up: false, down: false, left: false, right: false };
    if (dist >= deadzone) {
      const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (deg >= -157.5 && deg <= -22.5) next.up = true;
      if (deg >= 22.5 && deg <= 157.5) next.down = true;
      if (deg >= -67.5 && deg <= 67.5) next.right = true;
      if (deg >= 112.5 || deg <= -112.5) next.left = true;
    }

    const prev = activeDirsRef.current;
    for (const d of ['up', 'down', 'left', 'right'] as const) {
      if (Boolean(prev[d]) !== next[d]) {
        setButtonState(d, next[d]);
      }
    }
    activeDirsRef.current = next;
    setActiveDirs(next);
  };

  const releaseStick = () => {
    stickPointerId.current = null;
    setStickOffset({ x: 0, y: 0 });
    for (const d of ['up', 'down', 'left', 'right'] as const) {
      if (activeDirsRef.current[d]) setButtonState(d, false);
    }
    activeDirsRef.current = {};
    setActiveDirs({});
  };

  const onStickPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerId.current !== null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    stickPointerId.current = e.pointerId;
    const rect = e.currentTarget.getBoundingClientRect();
    stickCenterRef.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    updateDirectionsFromVector(e.clientX - stickCenterRef.current.x, e.clientY - stickCenterRef.current.y);
  };

  const onStickPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerId.current !== e.pointerId) return;
    updateDirectionsFromVector(e.clientX - stickCenterRef.current.x, e.clientY - stickCenterRef.current.y);
  };

  const onStickPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerId.current !== e.pointerId) return;
    releaseStick();
  };

  const bindActionPointer = (btn: RetroButtonId) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setPressedBtns((prev) => ({ ...prev, [btn]: true }));
      if (turboOn && btn !== 'start' && btn !== 'select') {
        heldTurboButtons.current.add(btn);
      }
      setButtonState(btn, true);
    },
    onPointerUp: (e: React.PointerEvent) => {
      e.preventDefault();
      heldTurboButtons.current.delete(btn);
      setPressedBtns((prev) => ({ ...prev, [btn]: false }));
      setButtonState(btn, false);
    },
    onPointerCancel: () => {
      heldTurboButtons.current.delete(btn);
      setPressedBtns((prev) => ({ ...prev, [btn]: false }));
      setButtonState(btn, false);
    },
  });

  const cycleFilter = () => {
    const order: ScreenFilterMode[] = ['crt', 'lcd', 'raw'];
    const next = order[(order.indexOf(filter) + 1) % order.length];
    setFilter(next);
    flashToast(`画面滤镜：${next === 'crt' ? 'CRT 扫描线' : next === 'lcd' ? 'LCD 像素格' : '原画锐利'}`);
  };

  const toggleFastForward = () => {
    const emu = nostalgistRef.current;
    if (!emu || isGuest) return;
    const next = !fastForward;
    setFastForward(next);
    try {
      emu.sendCommand('FAST_FORWARD');
    } catch {
      // ignore
    }
    flashToast(next ? '已开启加速快进' : '已恢复正常倍速');
  };

  const holdRewind = (active: boolean) => {
    const emu = nostalgistRef.current;
    if (!emu || isGuest) return;
    setRewinding(active);
    try {
      if (active) emu.sendCommand('REWIND');
    } catch {
      // ignore
    }
    if (active) flashToast('⏪ 时光倒带中...');
  };

  return (
    <div className="h-dvh w-screen overflow-hidden flex flex-col justify-between bg-surface-container-lowest deck-texture relative pt-[env(safe-area-inset-top)] pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      {/* Stitch Ambient Phosphor Glow */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-0">
        <div className="absolute -top-20 -left-20 w-72 h-72 rounded-full bg-primary-container/15 blur-3xl" />
        <div className="absolute -top-20 right-0 w-72 h-72 rounded-full bg-secondary-container/15 blur-3xl" />
      </div>

      {/* Stitch Screen 3: Top Telemetry HUD Strip */}
      <header className="relative z-10 flex items-center justify-between px-3 py-1.5 bg-surface-container-lowest/85 backdrop-blur-md">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-2 h-2 rounded-full bg-secondary animate-pulse shrink-0" />
          <span className="font-headline text-xs font-bold text-on-surface truncate">
            {session.title}
          </span>
          <span className="font-label text-[10px] text-outline shrink-0">· {platformSpec.shortLabel}</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className="font-label text-[10px] font-semibold rounded-full bg-secondary/15 border border-secondary/30 text-secondary px-2 py-0.5">
            60 FPS
          </span>
          {isNetplay && (
            <span className="inline-flex items-center gap-1 font-label text-[10px] font-semibold rounded-full bg-indigo-brand/20 border border-primary/30 text-primary px-2 py-0.5">
              <Wifi className="w-3 h-3 text-secondary" />
              {isSpectator ? '观战' : `P${myPort}`} {rtcStatus && `· ${rtcStatus}`}
            </span>
          )}
          <button
            onClick={() => {
              setMuted((m) => !m);
              if (remoteVideoRef.current) remoteVideoRef.current.muted = !muted;
              if (nostalgistRef.current) {
                try {
                  nostalgistRef.current.sendCommand('MUTE');
                } catch {
                  // ignore
                }
              }
            }}
            className="p-1.5 rounded-lg bg-surface-container-high/80 text-on-surface-variant"
          >
            {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5 text-secondary" />}
          </button>
        </div>
      </header>

      {/* Stitch Screen 3: CRT Screen Bezel */}
      <div className="relative z-10 px-2.5 pt-1 pb-1.5 flex-shrink-0 flex justify-center">
        <div className="w-full max-w-xl aspect-[4/3] max-h-[42dvh] rounded-2xl bg-surface-container-low p-1.5 border border-outline-variant/40 shadow-2xl relative">
          <div className="relative w-full h-full rounded-xl overflow-hidden bg-obsidian flex items-center justify-center">
            {isGuest ? (
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                muted={muted}
                className="w-full h-full object-contain bg-black"
              />
            ) : (
              <div ref={canvasHostRef} className="w-full h-full flex items-center justify-center bg-black" />
            )}

            {/* Shader Overlays */}
            {filter === 'crt' && <div className="pointer-events-none absolute inset-0 crt-scanlines opacity-30" />}
            {filter === 'lcd' && <div className="pointer-events-none absolute inset-0 lcd-grid opacity-35" />}
            <div className="pointer-events-none absolute inset-0 crt-vignette" />

            {/* Boot / Error Overlay */}
            {(bootStatus || bootError) && (
              <div className="absolute inset-0 bg-obsidian/90 flex flex-col items-center justify-center p-4 text-center gap-2">
                {bootError ? (
                  <>
                    <div className="text-sm font-bold text-error">启动失败</div>
                    <div className="text-xs text-on-surface-variant max-w-xs">{bootError}</div>
                    <button onClick={onExit} className="mt-2 rounded-xl bg-surface-container-high px-4 py-2 text-xs text-on-surface">
                      返回游戏库
                    </button>
                  </>
                ) : (
                  <>
                    <div className="w-8 h-8 rounded-full border-2 border-secondary border-t-transparent animate-spin" />
                    <div className="font-label text-xs text-secondary">{bootStatus}</div>
                  </>
                )}
              </div>
            )}

            {/* Floating HUD Feedback Pill */}
            {hudToast && (
              <div className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 rounded-full bg-surface-container/95 border border-secondary/40 px-3 py-1 font-label text-[11px] font-semibold text-secondary shadow-lg">
                {hudToast}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Stitch Screen 3: Slim Quick Control Bar (8 Controls) */}
      <div className="relative z-10 px-2.5">
        <div className="max-w-xl mx-auto rounded-xl glass-card px-1.5 py-1.5 grid grid-cols-8 gap-1 text-center">
          <button
            onClick={() => openSaves('save')}
            disabled={isGuest || !session.rom}
            className="btn-press flex flex-col items-center gap-0.5 py-1 rounded-lg text-on-surface-variant hover:text-on-surface disabled:opacity-35"
          >
            <Save className="w-3.5 h-3.5" />
            <span className="text-[9px] font-medium">存档</span>
          </button>
          <button
            onClick={() => openSaves('load')}
            disabled={isGuest || !session.rom}
            className="btn-press flex flex-col items-center gap-0.5 py-1 rounded-lg text-on-surface-variant hover:text-on-surface disabled:opacity-35"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="text-[9px] font-medium">读档</span>
          </button>
          <button
            onPointerDown={() => holdRewind(true)}
            onPointerUp={() => holdRewind(false)}
            onPointerLeave={() => holdRewind(false)}
            disabled={isGuest || !session.rewind}
            className={`btn-press flex flex-col items-center gap-0.5 py-1 rounded-lg transition disabled:opacity-35 ${
              rewinding ? 'bg-indigo-brand/30 ring-1 ring-primary text-primary' : 'text-on-surface-variant'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span className="text-[9px] font-medium">倒带</span>
          </button>
          <button
            onClick={toggleFastForward}
            disabled={isGuest}
            className={`btn-press flex flex-col items-center gap-0.5 py-1 rounded-lg transition disabled:opacity-35 ${
              fastForward ? 'bg-secondary/20 ring-1 ring-secondary text-secondary' : 'text-on-surface-variant'
            }`}
          >
            <FastForward className="w-3.5 h-3.5" />
            <span className="text-[9px] font-medium">快进</span>
          </button>
          <button
            onClick={() => {
              setTurboOn((v) => !v);
              flashToast(!turboOn ? '⚡ 连发 Turbo 已开启' : '连发 Turbo 已关闭');
            }}
            className={`btn-press flex flex-col items-center gap-0.5 py-1 rounded-lg transition ${
              turboOn ? 'bg-gold-cartridge/20 ring-1 ring-gold-cartridge text-gold-cartridge' : 'text-on-surface-variant'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            <span className="text-[9px] font-medium">连发</span>
          </button>
          <button
            onClick={cycleFilter}
            className="btn-press flex flex-col items-center gap-0.5 py-1 rounded-lg text-secondary"
          >
            <Monitor className="w-3.5 h-3.5" />
            <span className="text-[9px] font-medium">{filter.toUpperCase()}</span>
          </button>
          <button
            onClick={() => {
              setShowChat(true);
              setUnreadChat(0);
            }}
            disabled={!isNetplay}
            className="relative btn-press flex flex-col items-center gap-0.5 py-1 rounded-lg text-on-surface-variant disabled:opacity-35"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span className="text-[9px] font-medium">聊天</span>
            {unreadChat > 0 && (
              <span className="absolute top-0.5 right-2 w-2 h-2 rounded-full bg-tertiary-container" />
            )}
          </button>
          <button
            onClick={onExit}
            className="btn-press flex flex-col items-center gap-0.5 py-1 rounded-lg text-error"
          >
            <Power className="w-3.5 h-3.5" />
            <span className="text-[9px] font-medium">退出</span>
          </button>
        </div>
      </div>

      {/* Stitch Screen 3: Virtual Gamepad Deck (Multi-Touch MOBA Joystick + Platform-Native Action Buttons) */}
      <div className="relative z-10 flex-1 max-w-xl w-full mx-auto flex flex-col justify-between px-4 pt-2 pb-2 game-surface">
        {/* Shoulder Triggers Row (L / R / L2 / R2 per platform) */}
        <div className="flex items-center justify-between min-h-[36px]">
          <div className="flex gap-2">
            {platformSpec.shoulderButtons
              .filter((b) => b.id === 'l' || b.id === 'l2')
              .map((b) => (
                <button
                  key={b.id}
                  {...bindActionPointer(b.id)}
                  className={`w-20 h-9 rounded-full glass-card font-label text-xs font-bold tracking-wider transition ${
                    pressedBtns[b.id] ? 'scale-95 border-secondary text-secondary bg-secondary/20' : 'text-on-surface-variant'
                  }`}
                >
                  {b.label}
                </button>
              ))}
          </div>
          <div className="flex gap-2">
            {platformSpec.shoulderButtons
              .filter((b) => b.id === 'r' || b.id === 'r2')
              .map((b) => (
                <button
                  key={b.id}
                  {...bindActionPointer(b.id)}
                  className={`w-20 h-9 rounded-full glass-card font-label text-xs font-bold tracking-wider transition ${
                    pressedBtns[b.id] ? 'scale-95 border-secondary text-secondary bg-secondary/20' : 'text-on-surface-variant'
                  }`}
                >
                  {b.label}
                </button>
              ))}
          </div>
        </div>

        {/* Main Thumb Zone: Left MOBA Floating Joystick & Right Platform Action Cluster */}
        <div className="flex items-center justify-between my-auto px-1">
          {/* Left: 144x144 Floating 8-Way MOBA Virtual Joystick */}
          <div
            onPointerDown={onStickPointerDown}
            onPointerMove={onStickPointerMove}
            onPointerUp={onStickPointerUp}
            onPointerCancel={onStickPointerUp}
            className="relative w-36 h-36 rounded-full glass-card border-secondary/30 flex items-center justify-center shadow-inner"
          >
            {/* Cyan Directional Chevrons */}
            <span className={`absolute top-2.5 font-label text-xs font-bold ${activeDirs.up ? 'text-secondary scale-125' : 'text-outline/50'}`}>▲</span>
            <span className={`absolute bottom-2.5 font-label text-xs font-bold ${activeDirs.down ? 'text-secondary scale-125' : 'text-outline/50'}`}>▼</span>
            <span className={`absolute left-3 font-label text-xs font-bold ${activeDirs.left ? 'text-secondary scale-125' : 'text-outline/50'}`}>◀</span>
            <span className={`absolute right-3 font-label text-xs font-bold ${activeDirs.right ? 'text-secondary scale-125' : 'text-outline/50'}`}>▶</span>

            {/* Draggable Tactile Thumb Nub */}
            <div
              className="w-14 h-14 rounded-full bg-surface-container-high border-2 border-secondary/70 shadow-lg shadow-secondary/20 flex items-center justify-center pointer-events-none transition-transform duration-75"
              style={{ transform: `translate(${stickOffset.x}px, ${stickOffset.y}px)` }}
            >
              <div className="w-5 h-5 rounded-full bg-secondary/40" />
            </div>
          </div>

          {/* Right: Platform-Native Action Buttons */}
          {platformSpec.actionButtons.length <= 2 ? (
            <div className="flex items-center gap-4 pr-1">
              {platformSpec.actionButtons.map((btn, idx) => (
                <button
                  key={btn.id}
                  {...bindActionPointer(btn.id)}
                  style={{
                    borderColor: btn.color,
                    backgroundColor: pressedBtns[btn.id] ? btn.color : `${btn.color}28`,
                    color: pressedBtns[btn.id] ? (btn.textColor || '#fff') : '#fff',
                  }}
                  className={`w-16 h-16 rounded-full border-2 font-headline text-lg font-black shadow-lg transition ${
                    idx === 0 ? 'translate-y-4' : '-translate-y-4'
                  } ${pressedBtns[btn.id] ? 'scale-90' : ''}`}
                >
                  {btn.label}
                </button>
              ))}
            </div>
          ) : platformSpec.actionButtons.length === 4 ? (
            /* 4-Button SNES / Arcade / PS1 Diamond */
            <div className="relative w-36 h-36">
              {platformSpec.actionButtons.map((btn, i) => {
                const posClasses = [
                  'top-0 left-1/2 -translate-x-1/2', // top (X / △)
                  'left-0 top-1/2 -translate-y-1/2', // left (Y / □)
                  'right-0 top-1/2 -translate-y-1/2', // right (A / ○)
                  'bottom-0 left-1/2 -translate-x-1/2', // bottom (B / ✕)
                ][i];
                return (
                  <button
                    key={btn.id}
                    {...bindActionPointer(btn.id)}
                    style={{
                      borderColor: btn.color,
                      backgroundColor: pressedBtns[btn.id] ? btn.color : `${btn.color}28`,
                      color: pressedBtns[btn.id] ? (btn.textColor || '#fff') : '#fff',
                    }}
                    className={`absolute ${posClasses} w-12 h-12 rounded-full border-2 font-headline text-sm font-black shadow-lg transition ${
                      pressedBtns[btn.id] ? 'scale-90' : ''
                    }`}
                  >
                    {btn.label}
                  </button>
                );
              })}
            </div>
          ) : (
            /* 6-Button SEGA MD Grid */
            <div className="grid grid-cols-3 gap-2">
              {platformSpec.actionButtons.map((btn) => (
                <button
                  key={btn.id}
                  {...bindActionPointer(btn.id)}
                  style={{
                    borderColor: btn.color,
                    backgroundColor: pressedBtns[btn.id] ? btn.color : `${btn.color}28`,
                  }}
                  className={`w-12 h-12 rounded-full border-2 font-headline text-xs font-black text-white shadow transition ${
                    pressedBtns[btn.id] ? 'scale-90' : ''
                  }`}
                >
                  {btn.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Center System Strip: SELECT & START + Micro Hardware LEDs */}
        <div className="flex items-center justify-center gap-6 pb-1">
          <div className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-secondary shadow shadow-secondary" />
            <span className="font-label text-[9px] text-secondary tracking-wider">P{myPort}</span>
          </div>

          <button
            {...bindActionPointer('select')}
            className={`-rotate-6 rounded-full px-4 py-1.5 bg-surface-container-high border border-outline-variant/40 font-label text-[10px] font-bold tracking-widest ${
              pressedBtns.select ? 'bg-secondary/25 text-secondary border-secondary' : 'text-on-surface-variant'
            }`}
          >
            SELECT
          </button>

          <button
            {...bindActionPointer('start')}
            className={`-rotate-6 rounded-full px-4 py-1.5 bg-surface-container-high border border-outline-variant/40 font-label text-[10px] font-bold tracking-widest ${
              pressedBtns.start ? 'bg-indigo-brand/40 text-white border-primary' : 'text-on-surface-variant'
            }`}
          >
            START
          </button>

          <div className="flex items-center gap-1.5">
            <span className={`w-1.5 h-1.5 rounded-full ${turboOn ? 'bg-gold-cartridge shadow shadow-gold-cartridge' : 'bg-outline/30'}`} />
            <span className={`font-label text-[9px] tracking-wider ${turboOn ? 'text-gold-cartridge' : 'text-outline/50'}`}>
              TURBO
            </span>
          </div>
        </div>
      </div>

      {/* Quick 4-Slot Cloud Save / Load Overlay */}
      {showSavesModal && (
        <div
          className="fixed inset-0 z-50 bg-obsidian/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
          onClick={() => setShowSavesModal(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl glass-card p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="font-headline text-sm font-bold text-on-surface">
                {showSavesModal === 'save' ? '选择槽位保存到 NAS 云端' : '选择云存档立即读取'}
              </span>
              <button onClick={() => setShowSavesModal(null)} className="p-1 text-on-surface-variant">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {[1, 2, 3, 4].map((slot) => {
                const existing = saves.find((s) => s.slot === slot);
                return (
                  <button
                    key={slot}
                    disabled={showSavesModal === 'load' && !existing}
                    onClick={() =>
                      showSavesModal === 'save'
                        ? handleSaveToSlot(slot)
                        : existing && handleLoadSave(existing)
                    }
                    className="btn-press rounded-xl bg-surface-container-lowest/90 border border-outline-variant/40 p-3 text-left space-y-1 disabled:opacity-35 hover:border-secondary"
                  >
                    <div className="font-label text-xs font-bold text-secondary">槽位 #{slot}</div>
                    <div className="text-[11px] text-on-surface truncate">
                      {existing ? existing.label : '空槽位'}
                    </div>
                    <div className="font-label text-[10px] text-outline">
                      {existing
                        ? new Date(existing.updatedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
                        : '点击写入'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Netplay Room Chat Drawer */}
      {showChat && isNetplay && (
        <div
          className="fixed inset-0 z-50 bg-obsidian/75 backdrop-blur-sm flex items-end justify-center"
          onClick={() => setShowChat(false)}
        >
          <div
            className="w-full max-w-md rounded-t-2xl glass-card p-4 space-y-3 max-h-[60dvh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="font-headline text-sm font-bold text-on-surface">
                房间 #{liveRoom?.code} 实时聊天
              </span>
              <button onClick={() => setShowChat(false)} className="p-1 text-on-surface-variant">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto space-y-2 min-h-[120px]">
              {chatMessages.length === 0 ? (
                <div className="text-center text-xs text-outline py-6">发一句话招呼队友吧</div>
              ) : (
                chatMessages.map((m) => (
                  <div key={m.id} className="rounded-xl bg-surface-container-lowest/80 px-3 py-2 text-xs">
                    <span className="font-bold text-secondary">{m.nickname}：</span>
                    <span className="text-on-surface">{m.text}</span>
                  </div>
                ))
              )}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!chatInput.trim()) return;
                onSendChat(chatInput.trim());
                setChatInput('');
              }}
              className="flex gap-2"
            >
              <input
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="发送消息..."
                className="flex-1 rounded-xl bg-surface-container-lowest border border-outline-variant/40 px-3 py-2 text-xs text-on-surface"
              />
              <button type="submit" className="rounded-xl bg-indigo-brand px-3.5 py-2 text-white">
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
