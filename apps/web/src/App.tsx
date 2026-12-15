import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  PLATFORM_MAP,
  type NetplayChatMessage,
  type NetplayRoomSnapshot,
  type NetplayRoomSummary,
  type PlatformId,
  type PlayerProfile,
  type RomRecord,
} from '@retro-arcade/shared';
import {
  CloudDownload,
  Gamepad2,
  Globe,
  Music,
  RefreshCw,
  Shield,
  Swords,
  Upload,
} from 'lucide-react';
import { registerSW } from 'virtual:pwa-register';
import { api, localStore } from './lib/api';
import { listCachedBlobs } from './lib/blobCache';
import { lobbyBgm } from './lib/bgm';
import { connectNetplaySocket, emitAck, getNetplaySocket } from './lib/socket';
import { PasscodeGate } from './components/PasscodeGate';
import { ProfileModal } from './components/ProfileModal';
import { UploadRomModal } from './components/UploadRomModal';
import { LibraryView } from './components/LibraryView';
import { GameDetailSheet, type ScreenFilterMode } from './components/GameDetailSheet';
import { EmulatorCockpit, type EmulatorSession } from './components/EmulatorCockpit';
import { NetplayLobbyView } from './components/NetplayLobbyView';
import { AdminView, CacheView } from './components/CacheAndAdminView';
import { MiniGamesSection } from './minigames/components/MiniGamesSection';

type NavTab = 'library' | 'minigames' | 'netplay' | 'cache' | 'admin';

function parseJoinCode(): string | null {
  const m = window.location.pathname.match(/^\/join\/(\d{4,6})\/?$/);
  return m ? m[1] : null;
}

function parseMiniJoinCode(): string | null {
  const m = window.location.pathname.match(/^\/mjoin\/(\d{4,6})\/?$/);
  return m ? m[1] : null;
}

function parseGameNestJoinCode(): string | null {
  const m = window.location.pathname.match(/^\/gjoin\/([A-Za-z0-9]{2,8})\/?$/);
  return m ? m[1].toUpperCase() : null;
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [unlocked, setUnlocked] = useState(false);
  const [adminEnabled, setAdminEnabled] = useState(false);
  const [adminUnlocked, setAdminUnlocked] = useState(false);

  const [profile, setProfile] = useState<PlayerProfile | null>(localStore.getCachedProfile());
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showUploadModal, setShowUploadModal] = useState(false);

  const [navTab, setNavTab] = useState<NavTab>(() => (parseMiniJoinCode() || parseGameNestJoinCode() ? 'minigames' : 'library'));
  const [roms, setRoms] = useState<RomRecord[]>([]);
  const [cachedKeys, setCachedKeys] = useState<Set<string>>(new Set());
  const [scanning, setScanning] = useState(false);

  const [selectedRom, setSelectedRom] = useState<RomRecord | null>(null);
  const [emulatorSession, setEmulatorSession] = useState<EmulatorSession | null>(null);

  const [onlineCount, setOnlineCount] = useState(0);
  const [rooms, setRooms] = useState<NetplayRoomSummary[]>([]);
  const [activeRoom, setActiveRoom] = useState<NetplayRoomSnapshot | null>(null);
  const [chatMessages, setChatMessages] = useState<NetplayChatMessage[]>([]);

  const [miniGameFullscreen, setMiniGameFullscreen] = useState(false);
  const [miniRoomCount, setMiniRoomCount] = useState(0);
  const [pendingMiniJoinCode, setPendingMiniJoinCode] = useState<string | null>(() => parseMiniJoinCode());
  const [pendingGameNestRoomCode, setPendingGameNestRoomCode] = useState<string | null>(() => parseGameNestJoinCode());

  const [bgmEnabled, setBgmEnabled] = useState(() => lobbyBgm.isEnabled());
  const [toast, setToast] = useState('');
  const [swNeedRefresh, setSwNeedRefresh] = useState(false);
  const updateSwRef = useRef<((reload?: boolean) => Promise<void>) | null>(null);
  const pendingJoinRef = useRef<string | null>(parseJoinCode());

  const showToast = useCallback((msg: string) => setToast(msg), []);
  const clearPendingMiniJoinCode = useCallback(() => {
    setPendingMiniJoinCode(null);
    if (window.location.pathname.startsWith('/mjoin/')) {
      window.history.replaceState({}, '', '/');
    }
  }, []);

  const clearPendingGameNestRoomCode = useCallback(() => {
    setPendingGameNestRoomCode(null);
    if (window.location.pathname.startsWith('/gjoin/')) {
      window.history.replaceState({}, '', '/');
    }
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(''), 2800);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Pause retro synthwave lobby BGM automatically when playing emulator OR inside mini-games section
  useEffect(() => {
    lobbyBgm.setInGame(Boolean(emulatorSession) || navTab === 'minigames' || miniGameFullscreen);
  }, [emulatorSession, navTab, miniGameFullscreen]);

  useEffect(() => {
    try {
      updateSwRef.current = registerSW({
        immediate: true,
        onNeedRefresh() {
          setSwNeedRefresh(true);
        },
      });
    } catch {
      // dev mode
    }
  }, []);

  const refreshCachedBlobs = useCallback(async () => {
    const blobs = await listCachedBlobs();
    setCachedKeys(new Set(blobs.map((b) => b.key)));
  }, []);

  const refreshRoms = useCallback(async () => {
    try {
      const res = await api.listRoms();
      setRoms(res.roms);
    } catch {
      // ignore offline
    }
  }, []);

  const bootstrap = useCallback(async () => {
    try {
      const st = await api.getAuthStatus();
      setAdminEnabled(st.adminEnabled);
      setAdminUnlocked(st.adminUnlocked);
      setOnlineCount(st.onlineCount);

      if (!st.passcodeRequired || st.unlocked) {
        setUnlocked(true);
        const [meRes] = await Promise.all([api.getMe(), refreshRoms(), refreshCachedBlobs()]);
        if (meRes.player) {
          localStore.setCachedProfile(meRes.player);
          setProfile(meRes.player);
        } else {
          setShowProfileModal(true);
        }
      } else {
        setUnlocked(false);
      }
    } catch {
      // offline fallback if profile exists
      if (localStore.getCachedProfile()) {
        setUnlocked(true);
        await refreshCachedBlobs();
      }
    } finally {
      setBooting(false);
    }
  }, [refreshRoms, refreshCachedBlobs]);

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  // Connect Socket.IO Netplay Signaling
  useEffect(() => {
    if (!unlocked || !profile) return;
    const sock = connectNetplaySocket();

    const onConnect = async () => {
      const sub = await emitAck<{
        ok: boolean;
        onlineCount: number;
        rooms: NetplayRoomSummary[];
        currentRoomCode: string | null;
      }>(sock, 'netplay:subscribe');
      if (sub.ok) {
        setOnlineCount(sub.onlineCount);
        setRooms(sub.rooms);
        const targetCode = pendingJoinRef.current || sub.currentRoomCode;
        if (targetCode) {
          pendingJoinRef.current = null;
          if (window.location.pathname.startsWith('/join/')) {
            window.history.replaceState({}, '', '/');
          }
          const res = await emitAck<{ ok: boolean; room?: NetplayRoomSnapshot; error?: string }>(sock, 'netplay:join', {
            code: targetCode,
          });
          if (res.ok && res.room) {
            setActiveRoom(res.room);
            setChatMessages(res.room.chat || []);
            setNavTab('netplay');
          } else if (res.error) {
            showToast(res.error);
          }
        }
      }
    };

    const onLobby = (payload: { onlineCount: number; rooms: NetplayRoomSummary[] }) => {
      setOnlineCount(payload.onlineCount);
      setRooms(payload.rooms);
    };
    const onRoom = (snap: NetplayRoomSnapshot) => {
      setActiveRoom(snap);
      if (snap.chat) setChatMessages(snap.chat);
    };
    const onChat = (msg: NetplayChatMessage) => {
      setChatMessages((prev) => [...prev.slice(-49), msg]);
    };
    const onClosed = (payload: { reason?: string }) => {
      setActiveRoom(null);
      setEmulatorSession((cur) => (cur?.mode === 'netplay-host' || cur?.mode === 'netplay-guest' ? null : cur));
      showToast(payload?.reason || '联机房间已关闭');
    };

    sock.on('connect', onConnect);
    sock.on('netplay:lobby', onLobby);
    sock.on('netplay:room', onRoom);
    sock.on('netplay:chat', onChat);
    sock.on('netplay:closed', onClosed);

    if (sock.connected) onConnect();

    return () => {
      sock.off('connect', onConnect);
      sock.off('netplay:lobby', onLobby);
      sock.off('netplay:room', onRoom);
      sock.off('netplay:chat', onChat);
      sock.off('netplay:closed', onClosed);
    };
  }, [unlocked, profile, showToast]);

  const handleLaunchSolo = (
    rom: RomRecord,
    opts: { rewind: boolean; filter: ScreenFilterMode; initialSaveId?: string } = { rewind: true, filter: 'crt' }
  ) => {
    setSelectedRom(null);
    setEmulatorSession({
      mode: 'solo',
      rom,
      platform: rom.platform,
      core: rom.core,
      title: rom.title,
      rewind: opts.rewind,
      filter: opts.filter,
      initialSaveId: opts.initialSaveId,
    });
  };

  const handlePlayLocalFile = (file: File, platform: PlatformId) => {
    const spec = PLATFORM_MAP[platform];
    setEmulatorSession({
      mode: 'local-file',
      localFile: file,
      platform,
      core: spec.defaultCore,
      title: file.name.replace(/\.[^.]+$/, ''),
      rewind: true,
      filter: 'crt',
    });
  };

  const handleCreateNetplayRoom = async (
    rom: RomRecord,
    opts: { rewind: boolean; filter: ScreenFilterMode } = { rewind: true, filter: 'crt' }
  ) => {
    const sock = getNetplaySocket();
    if (!sock?.connected) {
      showToast('未连接 NAS 联机服务');
      return;
    }
    const res = await emitAck<{ ok: boolean; room?: NetplayRoomSnapshot; error?: string }>(sock, 'netplay:create', {
      romId: rom.id,
      isPublic: true,
      maxPlayers: 2,
    });
    if (res.ok && res.room) {
      setActiveRoom(res.room);
      setChatMessages([]);
      setSelectedRom(null);
      setNavTab('netplay');
      setEmulatorSession({
        mode: 'netplay-host',
        rom,
        platform: rom.platform,
        core: rom.core,
        title: rom.title,
        rewind: opts.rewind,
        filter: opts.filter,
        room: res.room,
      });
      showToast(`联机房 #${res.room.code} 已创建，好友扫码即可加入！`);
    } else {
      showToast(res.error || '创建联机房失败');
    }
  };

  const handleJoinNetplayRoom = async (code: string, spectate = false) => {
    const sock = getNetplaySocket();
    if (!sock?.connected) {
      showToast('未连接 NAS 联机服务');
      return;
    }
    const res = await emitAck<{ ok: boolean; room?: NetplayRoomSnapshot; error?: string }>(sock, 'netplay:join', {
      code,
      spectate,
    });
    if (res.ok && res.room) {
      setActiveRoom(res.room);
      setChatMessages(res.room.chat || []);
      setEmulatorSession({
        mode: res.room.hostId === profile?.id ? 'netplay-host' : 'netplay-guest',
        platform: res.room.platform,
        core: res.room.core,
        title: res.room.romTitle,
        rewind: false,
        filter: 'crt',
        room: res.room,
      });
    } else {
      showToast(res.error || '加入房间失败');
    }
  };

  const handleLeaveNetplayRoom = async () => {
    const sock = getNetplaySocket();
    if (sock?.connected) await emitAck(sock, 'netplay:leave');
    setActiveRoom(null);
    setChatMessages([]);
  };

  if (booting) {
    return (
      <div className="min-h-full flex items-center justify-center bg-surface-container-lowest font-label text-xs text-secondary">
        BOOTING NAS RETRO ARCADE...
      </div>
    );
  }

  if (!unlocked) {
    return <PasscodeGate onUnlocked={() => { setUnlocked(true); bootstrap(); }} />;
  }

  // Full-Screen Stitch Screen 3: Emulator Cockpit
  if (emulatorSession && profile) {
    return (
      <EmulatorCockpit
        session={emulatorSession}
        me={profile}
        liveRoom={activeRoom}
        chatMessages={chatMessages}
        onSendChat={(text) => {
          const s = getNetplaySocket();
          if (s) emitAck(s, 'netplay:chat', { text });
        }}
        onExit={() => {
          const wasNetplay = emulatorSession.mode === 'netplay-host' || emulatorSession.mode === 'netplay-guest';
          setEmulatorSession(null);
          refreshRoms();
          refreshCachedBlobs();
          if (wasNetplay) setNavTab('netplay');
        }}
      />
    );
  }

  // Full-Page Stitch Screen 2: Game Detail & Cloud Saves Sheet
  if (selectedRom) {
    return (
      <GameDetailSheet
        rom={selectedRom}
        isCachedOffline={cachedKeys.has(`rom:${selectedRom.id}`)}
        onBack={() => setSelectedRom(null)}
        onPlaySolo={handleLaunchSolo}
        onCreateNetplayRoom={handleCreateNetplayRoom}
        onRomUpdated={(updated) => {
          setSelectedRom((cur) => (cur && cur.id === updated.id ? updated : cur));
          setRoms((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
        }}
        onRomDeleted={(id) => {
          setSelectedRom(null);
          setRoms((prev) => prev.filter((r) => r.id !== id));
          showToast('已从游戏库移除');
        }}
      />
    );
  }

  return (
    <div className="min-h-full relative flex flex-col bg-surface-container-lowest">
      {/* Stitch Shared Ambient Phosphor Glow Layer */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-0">
        <div className="absolute -top-24 -left-24 w-80 h-80 rounded-full bg-primary-container/15 blur-3xl" />
        <div className="absolute -top-20 right-0 w-72 h-72 rounded-full bg-secondary-container/15 blur-3xl" />
        {navTab === 'netplay' && (
          <div className="absolute bottom-24 left-1/4 w-64 h-64 rounded-full bg-tertiary-container/10 blur-3xl" />
        )}
      </div>

      {/* Top App Bar (High-Contrast Obsidian Glass, Crisp Readable Labels) */}
      {!miniGameFullscreen && (
      <header className="sticky top-0 z-30 bg-[#0d1220]/95 backdrop-blur-xl border-b border-white/12 px-3 sm:px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-2">
          {/* Brand Cluster */}
          <div className="flex items-center gap-2 min-w-0 flex-1 md:flex-none overflow-hidden">
            <img src="/icon.svg" alt="Retro Arcade" className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl shadow-md shrink-0" />
            <div className="min-w-0 overflow-hidden">
              <h1 className="font-headline text-sm sm:text-lg font-bold tracking-tight leading-none text-white truncate">
                NAS Retro Arcade
              </h1>
              <p className="font-label text-[10px] text-[#7dd3fc] truncate mt-1">
                10机种 · 60桌游小游戏
              </p>
            </div>
          </div>

          {/* Desktop Navigation */}
          <nav className="hidden md:flex items-center gap-1 rounded-xl bg-[#161c2c] border border-white/15 p-1">
            {(
              [
                { id: 'library', label: '复古库', icon: Gamepad2 },
                { id: 'minigames', label: '小游戏对战', icon: Swords },
                { id: 'netplay', label: '街机联机', icon: Globe },
                { id: 'cache', label: '缓存', icon: CloudDownload },
                { id: 'admin', label: '管理', icon: Shield },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = navTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setNavTab(item.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition ${
                    active ? 'bg-[#4f46e5] text-white shadow' : 'text-[#cbd5e1] hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Action Cluster (High-Contrast Text & Crisp Borders on Every Screen Width) */}
          <div className="flex items-center gap-1.5 shrink-0">
            {navTab !== 'minigames' && (
              <button
                onClick={() => {
                  const next = !bgmEnabled;
                  setBgmEnabled(next);
                  lobbyBgm.setEnabled(next);
                  showToast(next ? '🎵 复古大厅背景音乐已开启' : '🔇 已关闭大厅背景音乐');
                }}
                className={`btn-press p-2 rounded-xl border transition ${
                  bgmEnabled
                    ? 'bg-[#4f46e5]/30 border-[#818cf8]/60 text-[#7dd3fc]'
                    : 'bg-[#1f2638] border-white/20 text-[#cbd5e1]'
                }`}
                title="大厅复古配乐开关"
              >
                <Music className="w-4 h-4" />
              </button>
            )}

            <button
              onClick={() => setShowProfileModal(true)}
              className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-[#1f2638] border border-white/25 px-2.5 py-2 text-xs font-bold text-white"
            >
              <span>{profile?.avatar || '🕹️'}</span>
              <span className="max-w-[52px] sm:max-w-[84px] truncate">{profile?.nickname || '玩家'}</span>
            </button>

            <button
              onClick={() => setShowUploadModal(true)}
              className="btn-press inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-[#4f46e5] to-[#6366f1] border border-white/15 px-2.5 sm:px-3 py-2 text-xs font-bold text-white shadow-md shadow-indigo-500/30"
            >
              <Upload className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">上传</span>
              <span className="hidden sm:inline">上传 ROM</span>
            </button>
          </div>
        </div>
      </header>
      )}

      {/* PWA Update Banner */}
      {swNeedRefresh && (
        <div className="relative z-20 bg-indigo-brand px-4 py-2 text-xs text-white flex items-center justify-between">
          <span>发现 NAS 复古游戏厅新版本</span>
          <button
            onClick={() => updateSwRef.current?.(true)}
            className="inline-flex items-center gap-1 rounded-lg bg-white/20 px-2.5 py-1 font-bold"
          >
            <RefreshCw className="w-3.5 h-3.5" /> 立即刷新
          </button>
        </div>
      )}

      {/* Main Content (no z-index stacking context so child z-50 modals cleanly sit above z-30 header/bottom nav) */}
      <main
        className={
          miniGameFullscreen
            ? 'relative flex-1 w-full flex flex-col'
            : 'relative flex-1 max-w-5xl w-full mx-auto px-4 pt-4'
        }
      >
        {profile && (
          <MiniGamesSection
            profile={profile}
            isVisible={navTab === 'minigames'}
            pendingJoinCode={pendingMiniJoinCode}
            onClearPendingJoinCode={clearPendingMiniJoinCode}
            pendingGameNestRoomCode={pendingGameNestRoomCode}
            onClearPendingGameNestRoomCode={clearPendingGameNestRoomCode}
            onToast={showToast}
            onFullscreenChange={setMiniGameFullscreen}
            onRoomCountChange={setMiniRoomCount}
          />
        )}

        {!miniGameFullscreen && navTab === 'library' && (
          <LibraryView
            roms={roms}
            cachedRomKeys={cachedKeys}
            scanning={scanning}
            onSelectRom={(rom) => setSelectedRom(rom)}
            onQuickPlay={(rom) => handleLaunchSolo(rom)}
            onToggleFavorite={async (rom) => {
              const res = await api.updateRom(rom.id, { favorite: !rom.favorite });
              setRoms((prev) => prev.map((x) => (x.id === rom.id ? res.rom : x)));
            }}
            onOpenUpload={() => setShowUploadModal(true)}
            onScanNasLibrary={async () => {
              setScanning(true);
              try {
                const res = await api.scanLibrary();
                await refreshRoms();
                showToast(`扫描 NAS 完成：共 ${res.totalScanned} 个文件，新增 ${res.added} 款 ROM`);
              } catch (err) {
                showToast(err instanceof Error ? err.message : '扫描失败');
              } finally {
                setScanning(false);
              }
            }}
          />
        )}

        {!miniGameFullscreen && navTab === 'netplay' && profile && (
          <NetplayLobbyView
            me={profile}
            onlineCount={onlineCount}
            rooms={rooms}
            roms={roms}
            activeRoom={activeRoom}
            chatMessages={chatMessages}
            onRefresh={() => {
              const s = getNetplaySocket();
              if (s) s.emit('netplay:subscribe');
            }}
            onCreateRoomForRom={(rom) => handleCreateNetplayRoom(rom)}
            onJoinRoom={handleJoinNetplayRoom}
            onLeaveRoom={handleLeaveNetplayRoom}
            onEnterCockpit={() => {
              if (!activeRoom) return;
              const matchedRom = roms.find((r) => r.id === activeRoom.romId);
              setEmulatorSession({
                mode: activeRoom.hostId === profile.id ? 'netplay-host' : 'netplay-guest',
                rom: matchedRom,
                platform: activeRoom.platform,
                core: activeRoom.core,
                title: activeRoom.romTitle,
                rewind: false,
                filter: 'crt',
                room: activeRoom,
              });
            }}
            onSendChat={(text) => {
              const s = getNetplaySocket();
              if (s) emitAck(s, 'netplay:chat', { text });
            }}
          />
        )}

        {!miniGameFullscreen && navTab === 'cache' && <CacheView onChanged={refreshCachedBlobs} />}

        {!miniGameFullscreen && navTab === 'admin' && (
          <AdminView
            adminEnabled={adminEnabled}
            adminUnlocked={adminUnlocked}
            onAdminUnlocked={() => setAdminUnlocked(true)}
            onLibraryChanged={refreshRoms}
          />
        )}
      </main>

      {/* Mobile Bottom Navigation Bar (5 Clean Tabs: Retro Library, Mini-Games, Netplay, Cache, Admin) */}
      {!miniGameFullscreen && (
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-[#0d1220]/95 backdrop-blur-xl border-t border-white/12 pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-lg mx-auto grid grid-cols-5 px-1 py-1.5">
          {(
            [
              { id: 'library', label: '复古库', icon: Gamepad2 },
              { id: 'minigames', label: '小游戏', icon: Swords, pulse: miniRoomCount > 0 },
              { id: 'netplay', label: '街机联机', icon: Globe, pulse: rooms.length > 0 },
              { id: 'cache', label: '缓存', icon: CloudDownload },
              { id: 'admin', label: '管理', icon: Shield },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = navTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setNavTab(item.id)}
                className={`relative flex flex-col items-center justify-center gap-0.5 py-2 rounded-xl text-[10px] font-bold transition ${
                  active ? 'bg-[#4f46e5]/30 text-white' : 'text-[#cbd5e1]'
                }`}
              >
                {active && (
                  <span className="absolute top-0 inset-x-3 h-0.5 rounded-full bg-gradient-to-r from-[#6366f1] to-[#22d3ee]" />
                )}
                <span className="relative">
                  <Icon className="w-5 h-5" />
                  {'pulse' in item && item.pulse && (
                    <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-secondary animate-pulse" />
                  )}
                </span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
      )}

      {/* Modals */}
      {showProfileModal && (
        <ProfileModal
          initialProfile={profile}
          dismissible={Boolean(profile)}
          onClose={() => setShowProfileModal(false)}
          onSaved={(saved) => {
            setProfile(saved);
            setShowProfileModal(false);
          }}
        />
      )}

      {showUploadModal && (
        <UploadRomModal
          onUploaded={(rom) => {
            setRoms((prev) => [rom, ...prev]);
            showToast(`已入库：${rom.title}`);
          }}
          onPlayLocalFile={handlePlayLocalFile}
          onClose={() => setShowUploadModal(false)}
        />
      )}

      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 rounded-full glass-card border-secondary/40 px-4 py-2 text-xs font-semibold text-on-surface shadow-2xl">
          {toast}
        </div>
      )}
    </div>
  );
}
