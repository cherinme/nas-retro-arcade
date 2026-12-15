import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { PlayerProfile } from '@retro-arcade/shared';
import { ArrowLeft, Maximize2, Minimize2, RefreshCw } from 'lucide-react';
import { localStore } from '../../lib/api';
import { api } from '../lib/api';
import type { BgmTrackId } from '../lib/bgm';
import { AudioControls } from './AudioControls';

export interface ActiveGameNestState {
  id: string;
  name?: string;
  roomId?: string;
}

interface GameNestViewProps {
  profile: PlayerProfile;
  pendingRoomCode: string | null;
  onClearPendingRoomCode: () => void;
  fullscreen: boolean;
  onFullscreenChange: (full: boolean) => void;
  activeGame: ActiveGameNestState | null;
  onActiveGameChange: (info: ActiveGameNestState | null) => void;
  bgmTrackId: BgmTrackId;
  bgmEnabled: boolean;
  bgmVolume: number;
  soundEnabled: boolean;
  onToggleBgm: () => void;
  onChangeBgmVolume: (vol: number) => void;
  onToggleSound: () => void;
}

export const GameNestView: React.FC<GameNestViewProps> = ({
  profile,
  pendingRoomCode,
  onClearPendingRoomCode,
  fullscreen,
  onFullscreenChange,
  activeGame,
  onActiveGameChange,
  bgmTrackId,
  bgmEnabled,
  bgmVolume,
  soundEnabled,
  onToggleBgm,
  onChangeBgmVolume,
  onToggleSound,
}) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [manualFullscreen, setManualFullscreen] = useState(false);
  const [status, setStatus] = useState<{
    checked: boolean;
    available: boolean;
    gameCount: number;
    botCount: number;
    activeRoomCount: number;
  }>({ checked: false, available: true, gameCount: 42, botCount: 38, activeRoomCount: 0 });
  const [targetRoom, setTargetRoom] = useState<string | null>(pendingRoomCode);

  useEffect(() => {
    if (pendingRoomCode) {
      setTargetRoom(pendingRoomCode);
      onClearPendingRoomCode();
    }
  }, [pendingRoomCode, onClearPendingRoomCode]);

  // Sync player profile & default dark theme into GameNest localStorage before iframe boots
  useEffect(() => {
    try {
      const nick = profile.nickname.trim().slice(0, 8);
      const av = profile.avatar.trim().slice(0, 4);
      if (nick) localStorage.setItem('gn_name', nick);
      if (av) localStorage.setItem('gn_avatar', av);
      if (!localStorage.getItem('gn_theme')) {
        localStorage.setItem('gn_theme', 'dark');
      }
      iframeRef.current?.contentWindow?.postMessage(
        { type: 'nra:sync-profile', nickname: nick, avatar: av },
        '*'
      );
    } catch {
      // ignore storage quota errors
    }
  }, [profile.nickname, profile.avatar]);

  // Poll GameNest runtime availability & live room count
  useEffect(() => {
    let alive = true;
    const poll = () => {
      api
        .getGameNestStatus()
        .then((res) => {
          if (!alive) return;
          setStatus({
            checked: true,
            available: res.available,
            gameCount: res.gameCount || 42,
            botCount: res.botCount || 38,
            activeRoomCount: res.activeRoomCount || 0,
          });
        })
        .catch(() => {
          if (alive) setStatus((prev) => ({ ...prev, checked: true }));
        });
    };
    poll();
    const timer = window.setInterval(poll, 12_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  // Listen to bridge messages from GameNest iframe (never remounting iframe across fullscreen transitions)
  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      const d = ev.data;
      if (!d || typeof d !== 'object' || d.type !== 'gamenest:state') return;

      if (d.page === 'game' && d.game) {
        onActiveGameChange({
          id: String(d.game),
          name: typeof d.gameName === 'string' ? d.gameName : undefined,
          roomId: typeof d.roomId === 'string' ? d.roomId : undefined,
        });
        onFullscreenChange(true);
      } else if (d.page === 'lobby') {
        onActiveGameChange(null);
        if (!manualFullscreen) {
          onFullscreenChange(false);
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [manualFullscreen, onActiveGameChange, onFullscreenChange]);

  const iframeSrc = useMemo(() => {
    const params = new URLSearchParams();
    if (targetRoom) params.set('room', targetRoom);
    const unlock = localStore.getUnlockToken();
    if (unlock) params.set('unlock', unlock);
    if (reloadNonce > 0) params.set('_r', String(reloadNonce));
    const qs = params.toString();
    return qs ? `/gamenest/?${qs}` : '/gamenest/';
  }, [targetRoom, reloadNonce]);

  const handleExitFullscreen = () => {
    setManualFullscreen(false);
    if (activeGame) {
      iframeRef.current?.contentWindow?.postMessage({ type: 'nra:exit-to-lobby' }, '*');
      onActiveGameChange(null);
    }
    onFullscreenChange(false);
  };

  if (status.checked && !status.available) {
    return (
      <div className="rounded-2xl bg-[#161c2c] border border-white/15 p-6 text-center space-y-2">
        <div className="text-2xl">🀄</div>
        <h3 className="text-base font-bold text-white">GameNest 桌游麻将馆未打包</h3>
        <p className="text-xs text-[#cbd5e1]">
          当前开发目录缺少 bundled-gamenest 运行时。请在项目根目录运行{' '}
          <code className="text-[#7dd3fc]">node scripts/download-gamenest.mjs</code> 后重启服务。
        </p>
      </div>
    );
  }

  // IMPORTANT: Keep ONE persistent <iframe> node across embedded & fullscreen modes so live WebSocket rooms never reload!
  return (
    <div
      className={
        fullscreen
          ? 'fixed inset-0 z-40 flex flex-col bg-[#0a0e17]'
          : 'space-y-2.5 pb-20 md:pb-4 flex flex-col'
      }
    >
      {fullscreen ? (
        <header className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] bg-[#0d1220] border-b border-white/15">
          <button
            type="button"
            onClick={handleExitFullscreen}
            className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-[#222838] border border-white/25 px-3 py-1.5 text-xs font-bold text-white shrink-0 whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {activeGame ? '返回大厅' : '退出全屏'}
          </button>

          <div className="min-w-0 flex-1 text-center">
            <div className="text-xs sm:text-sm font-bold text-white truncate">
              {activeGame
                ? `🀄 ${activeGame.name || activeGame.id}${activeGame.roomId ? ` · #${activeGame.roomId}` : ''}`
                : `🀄 桌游麻将馆 · ${status.gameCount}款含AI`}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <AudioControls
              trackId={bgmTrackId}
              bgmEnabled={bgmEnabled}
              bgmVolume={bgmVolume}
              soundEnabled={soundEnabled}
              onToggleBgm={onToggleBgm}
              onChangeBgmVolume={onChangeBgmVolume}
              onToggleSound={onToggleSound}
            />
            {!activeGame && (
              <button
                type="button"
                onClick={handleExitFullscreen}
                className="btn-press p-2 rounded-xl bg-[#222838] border border-white/25 text-white"
                title="收起全屏"
              >
                <Minimize2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </header>
      ) : (
        <div className="rounded-2xl bg-[#141a29] border border-white/15 px-3 py-2 flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs sm:text-sm font-bold text-white whitespace-nowrap">🀄 GameNest 桌游馆</span>
              <span className="inline-flex items-center rounded-full bg-[#4f46e5]/30 border border-[#818cf8]/50 px-2 py-0.5 text-[10px] font-bold text-[#c7d2fe] whitespace-nowrap">
                {status.gameCount}玩法 · {status.botCount}AI
              </span>
              {status.activeRoomCount > 0 && (
                <span className="inline-flex items-center rounded-full bg-emerald-500/20 border border-emerald-400/50 px-2 py-0.5 text-[10px] font-bold text-emerald-300 whitespace-nowrap">
                  {status.activeRoomCount} 桌进行中
                </span>
              )}
            </div>
            <p className="hidden sm:block text-[11px] text-[#cbd5e1] mt-0.5 truncate">
              四川/广东3D麻将 · 掼蛋 · 跑得快 · 德州 · 21点 · 三国杀 · 桌球 · 大富翁 · 炸弹猫 · 骗子酒馆
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setTargetRoom(null);
                setReloadNonce((n) => n + 1);
              }}
              className="btn-press inline-flex items-center gap-1 rounded-xl bg-[#222838] border border-white/20 px-2.5 py-1.5 text-xs font-bold text-white whitespace-nowrap"
              title="刷新桌游馆"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">刷新</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setManualFullscreen(true);
                onFullscreenChange(true);
              }}
              className="btn-press inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-[#4f46e5] to-[#6366f1] border border-white/15 px-2.5 sm:px-3 py-1.5 text-xs font-bold text-white shadow whitespace-nowrap"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              全屏
            </button>
          </div>
        </div>
      )}

      <div
        className={
          fullscreen
            ? 'flex-1 w-full flex flex-col min-h-0'
            : 'rounded-2xl overflow-hidden border border-white/15 bg-[#0f1012] shadow-2xl'
        }
      >
        <iframe
          ref={iframeRef}
          src={iframeSrc}
          title="GameNest 42款桌游麻将馆"
          className={
            fullscreen
              ? 'flex-1 w-full h-full border-0 bg-[#0f1012] block'
              : 'w-full h-[calc(100dvh-276px-env(safe-area-inset-bottom))] min-h-[380px] md:h-[calc(100dvh-224px)] md:min-h-[540px] border-0 bg-[#0f1012] block'
          }
          allow="fullscreen; clipboard-write"
          allowFullScreen
        />
      </div>
    </div>
  );
};
