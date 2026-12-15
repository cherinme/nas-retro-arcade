import React, { Suspense, useCallback, useEffect, useState } from 'react';
import {
  GAME_MAP,
  type BuiltinGameId,
  type CustomGameManifest,
  type LobbyStatsSnapshot,
  type PlayerProfile,
  type QuickChatMessage,
  type RoomSnapshot,
  type RoomSummary,
} from '@retro-arcade/shared';
import { ArrowLeft, Dices, Gamepad2, Trophy } from 'lucide-react';
import { api } from '../lib/api';
import { bgm as miniBgm, getBgmTrackTitle, resolveGameNestBgmTrack, type BgmTrackId } from '../lib/bgm';
import { flushOfflineScoreQueue, submitOrQueueSoloScore } from '../lib/offlineDb';
import { inspectGameCaches, type GameCacheStatus } from '../lib/pwaCache';
import { connectMiniGameSocket, emitMiniAck, getMiniGameSocket } from '../lib/socket';
import { SOLO_GAMES } from '../games/registry';
import { AudioControls } from './AudioControls';
import { CustomGameView } from './CustomGameView';
import { GameNestView, type ActiveGameNestState } from './GameNestView';
import { LeaderboardView } from './LeaderboardView';
import { LobbyView } from './LobbyView';
import { RoomView } from './RoomView';

interface MiniGamesSectionProps {
  profile: PlayerProfile;
  isVisible: boolean;
  pendingJoinCode: string | null;
  onClearPendingJoinCode: () => void;
  pendingGameNestRoomCode: string | null;
  onClearPendingGameNestRoomCode: () => void;
  onToast: (msg: string) => void;
  onFullscreenChange: (fullscreen: boolean) => void;
  onRoomCountChange: (count: number) => void;
}

export const MiniGamesSection: React.FC<MiniGamesSectionProps> = ({
  profile,
  isVisible,
  pendingJoinCode,
  onClearPendingJoinCode,
  pendingGameNestRoomCode,
  onClearPendingGameNestRoomCode,
  onToast,
  onFullscreenChange,
  onRoomCountChange,
}) => {
  const [online, setOnline] = useState(navigator.onLine);
  const [socketConnected, setSocketConnected] = useState(false);
  const [subTab, setSubTab] = useState<'lobby' | 'gamenest' | 'leaderboard'>(() =>
    pendingGameNestRoomCode ? 'gamenest' : 'lobby'
  );
  const [leaderboardGameId, setLeaderboardGameId] = useState<string | undefined>(undefined);
  const [gamenestFullscreen, setGamenestFullscreen] = useState(false);
  const [activeGameNest, setActiveGameNest] = useState<ActiveGameNestState | null>(null);

  const [onlineCount, setOnlineCount] = useState(0);
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [customGames, setCustomGames] = useState<CustomGameManifest[]>([]);
  const [cacheStatuses, setCacheStatuses] = useState<Record<string, GameCacheStatus>>({});

  const [activeRoom, setActiveRoom] = useState<RoomSnapshot | null>(null);
  const [chatMessages, setChatMessages] = useState<QuickChatMessage[]>([]);
  const [activeSoloGame, setActiveSoloGame] = useState<BuiltinGameId | null>(null);
  const [activeCustomGame, setActiveCustomGame] = useState<CustomGameManifest | null>(null);

  const [bgmEnabled, setBgmEnabled] = useState(() => miniBgm.isEnabled());
  const [bgmVolume, setBgmVolume] = useState(() => miniBgm.getVolume());
  const [soundEnabled, setSoundEnabled] = useState(() => localStorage.getItem('ngl_sound') !== '0');

  const isFullscreen = Boolean(activeRoom || activeSoloGame || activeCustomGame || (subTab === 'gamenest' && gamenestFullscreen));

  useEffect(() => {
    if (pendingGameNestRoomCode) {
      setSubTab('gamenest');
    }
  }, [pendingGameNestRoomCode]);

  useEffect(() => {
    onFullscreenChange(isFullscreen);
  }, [isFullscreen, onFullscreenChange]);

  useEffect(() => {
    onRoomCountChange(rooms.length);
  }, [rooms.length, onRoomCountChange]);

  // Coordinate exclusive procedural BGM cleanly across native 18 mini-games AND all 42 GameNest games
  const activeBgmTrack: BgmTrackId = activeRoom
    ? activeRoom.gameId
    : activeSoloGame
      ? activeSoloGame
      : activeCustomGame
        ? 'custom'
        : subTab === 'gamenest'
          ? resolveGameNestBgmTrack(activeGameNest?.id)
          : 'lobby';

  useEffect(() => {
    const active = isVisible || isFullscreen;
    miniBgm.setActive(active);
    if (active) {
      miniBgm.setTrack(activeBgmTrack);
    }
    return () => {
      miniBgm.setActive(false);
    };
  }, [isVisible, isFullscreen, activeBgmTrack]);

  // Load catalog & cache statuses
  useEffect(() => {
    api
      .getCatalog()
      .then((res) => setCustomGames(res.custom || []))
      .catch(() => undefined);

    inspectGameCaches()
      .then((info) => setCacheStatuses(info.statuses))
      .catch(() => undefined);
  }, []);

  // Online / offline listeners & flush queued solo scores
  useEffect(() => {
    const onOnline = async () => {
      setOnline(true);
      const count = await flushOfflineScoreQueue();
      if (count > 0) onToast(`已自动同步 ${count} 条小游戏离线成绩`);
    };
    const onOffline = () => {
      setOnline(false);
      setSocketConnected(false);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    if (navigator.onLine) {
      flushOfflineScoreQueue()
        .then((c) => {
          if (c > 0) onToast(`已自动同步 ${c} 条小游戏离线成绩`);
        })
        .catch(() => undefined);
    }
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [onToast]);

  // Connect dedicated /minigames Socket.IO namespace
  useEffect(() => {
    if (!online) return;
    const sock = connectMiniGameSocket();

    const onConnect = async () => {
      setSocketConnected(true);
      const sub = await emitMiniAck<{
        ok: boolean;
        onlineCount: number;
        rooms: RoomSummary[];
        currentRoomCode: string | null;
      }>(sock, 'lobby:subscribe');
      if (sub.ok) {
        setOnlineCount(sub.onlineCount);
        setRooms(sub.rooms);
        const targetCode = pendingJoinCode || sub.currentRoomCode;
        if (targetCode) {
          if (pendingJoinCode) onClearPendingJoinCode();
          const joinRes = await emitMiniAck<{ ok: boolean; room?: RoomSnapshot; error?: string }>(sock, 'room:join', {
            code: targetCode,
          });
          if (joinRes.ok && joinRes.room) {
            setActiveRoom(joinRes.room);
          } else if (joinRes.error) {
            onToast(joinRes.error);
          }
        }
      }
    };

    const onDisconnect = () => setSocketConnected(false);
    const onLobbyStats = (stats: LobbyStatsSnapshot) => {
      setOnlineCount(stats.onlineCount);
      setRooms(stats.rooms);
    };
    const onRoomState = (snap: RoomSnapshot) => setActiveRoom(snap);
    const onRoomChat = (msg: QuickChatMessage) => setChatMessages((prev) => [...prev.slice(-49), msg]);
    const onRoomClosed = (payload: { reason?: string }) => {
      setActiveRoom(null);
      setChatMessages([]);
      onToast(payload?.reason || '小游戏房间已关闭');
    };
    const onRoomKicked = (payload: { reason?: string }) => {
      setActiveRoom(null);
      setChatMessages([]);
      onToast(payload?.reason || '你已被移出房间');
    };

    sock.on('connect', onConnect);
    sock.on('disconnect', onDisconnect);
    sock.on('lobby:stats', onLobbyStats);
    sock.on('room:state', onRoomState);
    sock.on('room:chat', onRoomChat);
    sock.on('room:closed', onRoomClosed);
    sock.on('room:kicked', onRoomKicked);

    if (sock.connected) onConnect();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (!sock.connected) sock.connect();
        else sock.emit('lobby:subscribe');
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      sock.off('connect', onConnect);
      sock.off('disconnect', onDisconnect);
      sock.off('lobby:stats', onLobbyStats);
      sock.off('room:state', onRoomState);
      sock.off('room:chat', onRoomChat);
      sock.off('room:closed', onRoomClosed);
      sock.off('room:kicked', onRoomKicked);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [online, pendingJoinCode, onClearPendingJoinCode, onToast]);

  // Sync profile changes into /minigames socket
  useEffect(() => {
    const sock = getMiniGameSocket();
    if (sock?.connected) {
      sock.emit('player:refresh', { nickname: profile.nickname, avatar: profile.avatar });
    }
  }, [profile.nickname, profile.avatar]);

  const toggleBgm = useCallback(() => {
    setBgmEnabled((prev) => {
      const next = !prev;
      miniBgm.setEnabled(next);
      onToast(next ? `🎵 小游戏配乐已开启：${getBgmTrackTitle(activeBgmTrack)}` : '🔇 小游戏配乐已关闭');
      return next;
    });
  }, [activeBgmTrack, onToast]);

  const changeBgmVolume = useCallback((vol: number) => {
    setBgmVolume(vol);
    miniBgm.setVolume(vol);
  }, []);

  const toggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      localStorage.setItem('ngl_sound', next ? '1' : '0');
      return next;
    });
  };

  const handleCreateRoom = async (gameId: BuiltinGameId) => {
    const sock = getMiniGameSocket();
    if (!sock || !sock.connected) {
      onToast('尚未连接小游戏联机服务，请稍候重试');
      return;
    }
    const res = await emitMiniAck<{ ok: boolean; room?: RoomSnapshot; error?: string }>(sock, 'room:create', {
      gameId,
      isPublic: true,
    });
    if (res.ok && res.room) {
      setChatMessages([]);
      setActiveRoom(res.room);
    } else {
      onToast(res.error || '建房失败');
    }
  };

  const handleJoinRoom = async (code: string, spectate = false) => {
    const sock = getMiniGameSocket();
    if (!sock || !sock.connected) {
      onToast('尚未连接小游戏联机服务');
      return;
    }
    const res = await emitMiniAck<{ ok: boolean; room?: RoomSnapshot; error?: string }>(sock, 'room:join', {
      code,
      spectate,
    });
    if (res.ok && res.room) {
      setChatMessages([]);
      setActiveRoom(res.room);
    } else {
      onToast(res.error || '加入房间失败');
    }
  };

  const handleLeaveRoom = async () => {
    const sock = getMiniGameSocket();
    if (sock?.connected) {
      await emitMiniAck(sock, 'room:leave');
    }
    setActiveRoom(null);
    setChatMessages([]);
  };

  const handleSendAction = useCallback(
    async (action: Record<string, unknown>) => {
      const sock = getMiniGameSocket();
      if (!sock || !sock.connected) {
        return { ok: false, error: '连接已断开，正在重连...' };
      }
      const res = await emitMiniAck<{ ok: boolean; error?: string }>(sock, 'game:action', action);
      if (!res.ok && res.error) onToast(res.error);
      return res;
    },
    [onToast]
  );

  // Fullscreen Multiplayer Room
  if (activeRoom) {
    return (
      <RoomView
        room={activeRoom}
        me={profile}
        connected={socketConnected}
        bgmEnabled={bgmEnabled}
        bgmVolume={bgmVolume}
        soundEnabled={soundEnabled}
        chatMessages={chatMessages}
        onToggleBgm={toggleBgm}
        onChangeBgmVolume={changeBgmVolume}
        onToggleSound={toggleSound}
        onLeave={handleLeaveRoom}
        onToggleReady={() => {
          const s = getMiniGameSocket();
          if (s) emitMiniAck(s, 'room:ready').then((r) => !r.ok && r.error && onToast(r.error));
        }}
        onAddBot={() => {
          const s = getMiniGameSocket();
          if (s) emitMiniAck(s, 'room:addBot').then((r) => !r.ok && r.error && onToast(r.error));
        }}
        onKick={(targetId) => {
          const s = getMiniGameSocket();
          if (s) emitMiniAck(s, 'room:kick', { targetId }).then((r) => !r.ok && r.error && onToast(r.error));
        }}
        onUpdateOptions={(payload) => {
          const s = getMiniGameSocket();
          if (s) emitMiniAck(s, 'room:options', payload);
        }}
        onStart={() => {
          const s = getMiniGameSocket();
          if (s) emitMiniAck(s, 'room:start').then((r) => !r.ok && r.error && onToast(r.error));
        }}
        onResetToWaiting={() => {
          const s = getMiniGameSocket();
          if (s) emitMiniAck(s, 'room:reset');
        }}
        onSendAction={handleSendAction}
        onSendChat={(text) => {
          const s = getMiniGameSocket();
          if (s) emitMiniAck(s, 'room:chat', { text });
        }}
      />
    );
  }

  // Fullscreen Solo Game (2048 / Tetris / Minesweeper — works offline!)
  if (activeSoloGame) {
    const manifest = GAME_MAP[activeSoloGame];
    const SoloComp = SOLO_GAMES[activeSoloGame];
    return (
      <div className="min-h-full flex flex-col bg-surface-container-lowest">
        <header className="sticky top-0 z-30 flex items-center justify-between px-3 py-2.5 bg-[#0d1220]/95 backdrop-blur-xl border-b border-white/12">
          <button
            onClick={() => setActiveSoloGame(null)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#222838] border border-white/20 px-3 py-1.5 text-xs font-bold text-white active:scale-95"
          >
            <ArrowLeft className="w-4 h-4" />
            返回大厅
          </button>
          <div className="text-sm font-bold text-white truncate px-2">
            {manifest.icon} {manifest.name}
          </div>
          <div className="flex items-center gap-1.5">
            <AudioControls
              trackId={activeSoloGame}
              bgmEnabled={bgmEnabled}
              bgmVolume={bgmVolume}
              soundEnabled={soundEnabled}
              onToggleBgm={toggleBgm}
              onChangeBgmVolume={changeBgmVolume}
              onToggleSound={toggleSound}
            />
            <button
              onClick={() => {
                setLeaderboardGameId(activeSoloGame);
                setActiveSoloGame(null);
                setSubTab('leaderboard');
              }}
              className="p-2 rounded-xl bg-[#222838] border border-white/20 text-amber-300"
              title="查看排行榜"
            >
              <Trophy className="w-4 h-4" />
            </button>
          </div>
        </header>
        <div className="flex-1 flex flex-col">
          <Suspense
            fallback={<div className="p-8 text-center text-sm text-on-surface-variant">正在加载 {manifest.name}...</div>}
          >
            {SoloComp && (
              <SoloComp
                me={profile}
                soundEnabled={soundEnabled}
                onSubmitScore={async (score, meta) => {
                  const res = await submitOrQueueSoloScore(activeSoloGame, score, meta);
                  onToast(res.synced ? '成绩已上传至 NAS 排行榜' : '离线成绩已保存，联网后自动上传');
                  return res;
                }}
                onOpenLeaderboard={() => {
                  setLeaderboardGameId(activeSoloGame);
                  setActiveSoloGame(null);
                  setSubTab('leaderboard');
                }}
              />
            )}
          </Suspense>
        </div>
      </div>
    );
  }

  // Fullscreen Custom External H5 Game
  if (activeCustomGame) {
    return (
      <CustomGameView
        game={activeCustomGame}
        me={profile}
        bgmEnabled={bgmEnabled}
        bgmVolume={bgmVolume}
        soundEnabled={soundEnabled}
        onToggleBgm={toggleBgm}
        onChangeBgmVolume={changeBgmVolume}
        onToggleSound={toggleSound}
        onBack={() => setActiveCustomGame(null)}
        onSubmitScore={async (score) => {
          const res = await submitOrQueueSoloScore(activeCustomGame.id, score);
          onToast(res.synced ? '分数已上传 NAS 排行榜' : '分数已离线暂存');
          return res;
        }}
        onOpenLeaderboard={() => {
          setLeaderboardGameId(activeCustomGame.id);
          setActiveCustomGame(null);
          setSubTab('leaderboard');
        }}
      />
    );
  }

  if (!isVisible) return null;

  return (
    <div className="space-y-4">
      {/* Dedicated Mini-Game Section Header Bar (High Contrast, 3 Crisp Sub-Tabs) */}
      {!(subTab === 'gamenest' && gamenestFullscreen) && (
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="inline-flex items-center gap-1 rounded-2xl bg-[#161c2c] border border-white/15 p-1 max-w-full overflow-x-auto">
            <button
              type="button"
              onClick={() => {
                setGamenestFullscreen(false);
                setSubTab('lobby');
              }}
              className={`btn-press inline-flex items-center gap-1 rounded-xl px-2.5 sm:px-3.5 py-2 text-xs font-bold transition whitespace-nowrap ${
                subTab === 'lobby'
                  ? 'bg-[#4f46e5] text-white shadow-md shadow-indigo-500/30'
                  : 'text-[#cbd5e1] hover:text-white'
              }`}
            >
              <Gamepad2 className="w-3.5 h-3.5 shrink-0" />
              18款对战
            </button>
            <button
              type="button"
              onClick={() => setSubTab('gamenest')}
              className={`btn-press inline-flex items-center gap-1 rounded-xl px-2.5 sm:px-3.5 py-2 text-xs font-bold transition whitespace-nowrap ${
                subTab === 'gamenest'
                  ? 'bg-gradient-to-r from-[#4f46e5] to-[#0891b2] text-white shadow-md shadow-cyan-500/25'
                  : 'text-[#cbd5e1] hover:text-white'
              }`}
            >
              <Dices className="w-3.5 h-3.5 shrink-0" />
              42款桌游馆
            </button>
            <button
              type="button"
              onClick={() => {
                setGamenestFullscreen(false);
                setSubTab('leaderboard');
              }}
              className={`btn-press inline-flex items-center gap-1 rounded-xl px-2.5 sm:px-3.5 py-2 text-xs font-bold transition whitespace-nowrap ${
                subTab === 'leaderboard'
                  ? 'bg-[#4f46e5] text-white shadow-md shadow-indigo-500/30'
                  : 'text-[#cbd5e1] hover:text-white'
              }`}
            >
              <Trophy className="w-3.5 h-3.5 shrink-0" />
              排行榜
            </button>
          </div>

          <AudioControls
            trackId={activeBgmTrack}
            bgmEnabled={bgmEnabled}
            bgmVolume={bgmVolume}
            soundEnabled={soundEnabled}
            onToggleBgm={toggleBgm}
            onChangeBgmVolume={changeBgmVolume}
            onToggleSound={toggleSound}
          />
        </div>
      )}

      {subTab === 'lobby' ? (
        <LobbyView
          online={online}
          onlineCount={onlineCount}
          rooms={rooms}
          customGames={customGames}
          cacheStatuses={cacheStatuses}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          onLaunchSolo={(id) => setActiveSoloGame(id)}
          onLaunchCustom={(cg) => setActiveCustomGame(cg)}
        />
      ) : subTab === 'gamenest' ? (
        <GameNestView
          profile={profile}
          pendingRoomCode={pendingGameNestRoomCode}
          onClearPendingRoomCode={onClearPendingGameNestRoomCode}
          fullscreen={gamenestFullscreen}
          onFullscreenChange={setGamenestFullscreen}
          activeGame={activeGameNest}
          onActiveGameChange={setActiveGameNest}
          bgmTrackId={activeBgmTrack}
          bgmEnabled={bgmEnabled}
          bgmVolume={bgmVolume}
          soundEnabled={soundEnabled}
          onToggleBgm={toggleBgm}
          onChangeBgmVolume={changeBgmVolume}
          onToggleSound={toggleSound}
        />
      ) : (
        <LeaderboardView initialGameId={leaderboardGameId} customGames={customGames} />
      )}
    </div>
  );
};
