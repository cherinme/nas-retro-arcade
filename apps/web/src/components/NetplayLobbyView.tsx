import React, { useEffect, useState } from 'react';
import {
  PLATFORM_MAP,
  type NetplayChatMessage,
  type NetplayRoomSnapshot,
  type NetplayRoomSummary,
  type PlayerProfile,
  type RomRecord,
} from '@retro-arcade/shared';
import {
  Check,
  Copy,
  DoorOpen,
  Eye,
  Play,
  Plus,
  RefreshCw,
  Send,
  Users,
  Wifi,
} from 'lucide-react';
import { generateQrDataUrl } from '../lib/qrcode';

interface NetplayLobbyViewProps {
  me: PlayerProfile;
  onlineCount: number;
  rooms: NetplayRoomSummary[];
  roms: RomRecord[];
  activeRoom: NetplayRoomSnapshot | null;
  chatMessages: NetplayChatMessage[];
  onRefresh: () => void;
  onCreateRoomForRom: (rom: RomRecord) => void;
  onJoinRoom: (code: string, spectate?: boolean) => void;
  onLeaveRoom: () => void;
  onEnterCockpit: () => void;
  onSendChat: (text: string) => void;
}

export const NetplayLobbyView: React.FC<NetplayLobbyViewProps> = ({
  me,
  onlineCount,
  rooms,
  roms,
  activeRoom,
  chatMessages,
  onRefresh,
  onCreateRoomForRom,
  onJoinRoom,
  onLeaveRoom,
  onEnterCockpit,
  onSendChat,
}) => {
  const [joinCode, setJoinCode] = useState('');
  const [filter, setFilter] = useState<'all' | 'open' | 'spectate'>('all');
  const [qrUrl, setQrUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [chatText, setChatText] = useState('');
  const [showPicker, setShowPicker] = useState(false);

  useEffect(() => {
    if (!activeRoom) {
      setQrUrl('');
      return;
    }
    const link = `${window.location.origin}/join/${activeRoom.code}`;
    generateQrDataUrl(link).then(setQrUrl).catch(() => undefined);
  }, [activeRoom?.code]); // eslint-disable-line react-hooks/exhaustive-deps

  const filteredRooms = rooms.filter((r) => {
    if (filter === 'open') return r.playerCount < r.maxPlayers;
    if (filter === 'spectate') return r.playerCount >= r.maxPlayers;
    return true;
  });

  const handleCopy = async (code: string) => {
    const link = `${window.location.origin}/join/${code}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-5 pb-24 md:pb-10">
      {/* Header Telemetry & Quick Create */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="font-headline text-lg font-bold text-on-surface tracking-tight">联机对战大厅</h2>
          <p className="font-label text-[11px] text-secondary">
            WEBRTC P2P · {onlineCount} 人在线 · {rooms.length} 房间活跃
          </p>
        </div>
        <button
          onClick={() => setShowPicker(true)}
          className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-brand to-primary-container px-3.5 py-2 text-xs font-bold text-white shadow-lg shadow-indigo-brand/30"
        >
          <Plus className="w-4 h-4" />
          创建房间
        </button>
      </div>

      {/* Stitch Screen 4: Active Room Hero Banner (Gradient Rim + Cyan QR Brackets + P1-P4 Grid) */}
      {activeRoom ? (
        <div className="p-[1px] rounded-2xl bg-gradient-to-br from-primary-container/70 via-secondary/50 to-tertiary-container/60 shadow-2xl">
          <div className="relative rounded-2xl bg-surface-container/95 backdrop-blur-xl p-4 space-y-4 overflow-hidden">
            <div className="pointer-events-none absolute inset-0 crt-scanlines opacity-15" />

            {/* Top Meta Row */}
            <div className="relative flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="inline-flex items-center gap-1 rounded-full bg-tertiary-container/20 border border-tertiary-container/40 px-2.5 py-0.5 font-label text-[10px] font-bold text-tertiary">
                  <span className="w-1.5 h-1.5 rounded-full bg-tertiary-container animate-pulse" />
                  LIVE ROOM
                </span>
                <span className="rounded-md bg-surface-container-lowest/90 px-2 py-0.5 font-label text-[10px] font-bold text-on-surface">
                  {PLATFORM_MAP[activeRoom.platform]?.shortLabel}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-secondary/15 border border-secondary/30 px-2 py-0.5 font-label text-[10px] text-secondary">
                  <Wifi className="w-3 h-3" /> WebRTC 直连
                </span>
              </div>
              <span className="inline-flex items-center gap-1 font-label text-[11px] text-on-surface-variant">
                <Eye className="w-3.5 h-3.5 text-secondary" />
                {activeRoom.spectatorCount} 观战
              </span>
            </div>

            {/* Split Invite Row: 4-Digit Code Left + Cyan Bracketed QR Right */}
            <div className="relative flex items-center justify-between gap-4">
              <div className="space-y-2 min-w-0 flex-1">
                <div className="font-headline text-sm font-bold text-on-surface truncate">
                  {activeRoom.romTitle}
                </div>
                <div className="text-[11px] text-on-surface-variant">4 位房间邀请码</div>
                <div className="font-label text-4xl font-extrabold tracking-[0.22em] text-secondary drop-shadow-[0_0_14px_rgba(34,211,238,0.45)]">
                  {activeRoom.code}
                </div>
                <div className="flex gap-2 pt-1 flex-wrap">
                  <button
                    onClick={() => handleCopy(activeRoom.code)}
                    className="btn-press inline-flex items-center gap-1 rounded-xl bg-surface-container-high px-3 py-1.5 text-xs font-semibold text-on-surface"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? '已复制链接' : '复制邀请链接'}
                  </button>
                  <button
                    onClick={onEnterCockpit}
                    className="btn-press inline-flex items-center gap-1 rounded-xl bg-indigo-brand px-3.5 py-1.5 text-xs font-bold text-white shadow"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    进入游戏画面
                  </button>
                </div>
              </div>

              {/* Right QR Frame with 4 Cyan Corner Brackets */}
              <div className="relative p-2 bg-surface-container-lowest/90 rounded-xl shrink-0">
                <span className="absolute top-0 left-0 w-3 h-3 border-t-2 border-l-2 border-secondary rounded-tl" />
                <span className="absolute top-0 right-0 w-3 h-3 border-t-2 border-r-2 border-secondary rounded-tr" />
                <span className="absolute bottom-0 left-0 w-3 h-3 border-b-2 border-l-2 border-secondary rounded-bl" />
                <span className="absolute bottom-0 right-0 w-3 h-3 border-b-2 border-r-2 border-secondary rounded-br" />
                {qrUrl ? (
                  <img src={qrUrl} alt="扫码加入联机" className="w-24 h-24 rounded-lg bg-white p-1" />
                ) : (
                  <div className="w-24 h-24 rounded-lg bg-surface-container-high" />
                )}
                <div className="font-label text-[9px] text-secondary text-center mt-1">扫码直达房间</div>
              </div>
            </div>

            {/* Stitch QA Fix: 2x2 / 4-col P1-P4 Controller Port Slots (Zero Clipping!) */}
            <div className="relative grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[1, 2, 3, 4].slice(0, activeRoom.maxPlayers).map((port) => {
                const m = activeRoom.members.find((x) => x.port === port);
                const portColor =
                  port === 1
                    ? 'border-primary-container/60 bg-indigo-brand/20 text-primary'
                    : port === 2
                      ? 'border-tertiary-container/60 bg-tertiary-container/15 text-tertiary'
                      : 'border-secondary/60 bg-secondary/15 text-secondary';
                return (
                  <div
                    key={port}
                    className={`rounded-xl px-2.5 py-2 border flex items-center gap-2 ${
                      m ? portColor : 'border-dashed border-outline-variant/45 bg-surface-container-lowest/40 text-outline'
                    }`}
                  >
                    <span className="font-label text-[10px] font-extrabold shrink-0">P{port}</span>
                    <span className="text-xs font-semibold truncate">
                      {m ? `${m.avatar} ${m.nickname}` : '等待入座'}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="relative flex justify-end">
              <button
                onClick={onLeaveRoom}
                className="text-xs text-error/90 hover:text-error font-semibold"
              >
                {activeRoom.hostId === me.id ? '解散联机房间' : '退出当前房间'}
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* Quick Join by 4-Digit Code Card */
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (joinCode.trim()) onJoinRoom(joinCode.trim(), false);
          }}
          className="rounded-2xl glass-card p-4 flex items-center gap-2.5"
        >
          <input
            type="tel"
            inputMode="numeric"
            maxLength={6}
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.replace(/\D/g, ''))}
            placeholder="输入 4 位房间邀请码秒进联机"
            className="flex-1 rounded-xl bg-surface-container-lowest border border-outline-variant/40 px-3.5 py-2.5 font-label text-sm tracking-widest text-on-surface placeholder:tracking-normal placeholder:text-outline focus:border-secondary focus:outline-none"
          />
          <button
            type="submit"
            disabled={!joinCode.trim()}
            className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-indigo-brand px-4 py-2.5 text-xs font-bold text-white disabled:opacity-40"
          >
            <DoorOpen className="w-4 h-4" />
            加入
          </button>
        </form>
      )}

      {/* Stitch Screen 4: Live Rooms List */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {(
              [
                { id: 'all', label: `全部 (${rooms.length})` },
                { id: 'open', label: '可入座' },
                { id: 'spectate', label: '可观战' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setFilter(tab.id)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  filter === tab.id
                    ? 'bg-surface-bright text-on-surface ring-1 ring-secondary/50'
                    : 'bg-surface-container-high/60 text-on-surface-variant'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <button onClick={onRefresh} className="p-2 rounded-xl bg-surface-container-high text-on-surface-variant">
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>

        {filteredRooms.length === 0 ? (
          <div className="rounded-2xl glass-card p-7 text-center space-y-2">
            <Users className="w-7 h-7 text-outline mx-auto" />
            <div className="text-sm font-semibold text-on-surface">暂无活跃联机房间</div>
            <p className="text-xs text-on-surface-variant">点击右上角“创建房间”挑选一款 ROM，即可邀好友扫二维码同屏开战！</p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredRooms.map((r) => {
              const p = PLATFORM_MAP[r.platform];
              const isFull = r.playerCount >= r.maxPlayers;
              return (
                <div key={r.code} className="rounded-2xl glass-card p-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="relative w-14 h-14 rounded-xl overflow-hidden bg-surface-container-low shrink-0">
                      {r.coverUrl ? (
                        <img src={r.coverUrl} alt={r.romTitle} className="w-full h-full object-cover" />
                      ) : (
                        <div className={`w-full h-full bg-gradient-to-br ${p.accent} flex items-center justify-center font-label text-xs font-bold text-white`}>
                          {p.shortLabel}
                        </div>
                      )}
                      <div className="pointer-events-none absolute inset-0 crt-scanlines opacity-25" />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-label text-[10px] font-bold rounded bg-surface-container-lowest px-1.5 py-0.5 text-secondary">
                          #{r.code}
                        </span>
                        <span className="font-label text-[10px] text-on-surface-variant">{p.shortLabel}</span>
                        <span className="font-label text-[10px] text-secondary">P2P</span>
                      </div>
                      <div className="font-headline text-sm font-bold text-on-surface truncate">{r.romTitle}</div>
                      <div className="font-label text-[10px] text-outline">
                        房主 {r.hostName} · {r.playerCount}/{r.maxPlayers}P · 👁 {r.spectatorCount}
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={() => onJoinRoom(r.code, isFull)}
                    className={`btn-press shrink-0 rounded-full px-4 py-2 text-xs font-bold ${
                      isFull
                        ? 'border border-secondary/60 text-secondary bg-secondary/10'
                        : 'bg-indigo-brand text-white shadow'
                    }`}
                  >
                    {isFull ? '观战' : '加入'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Stitch Screen 4: Live Room Chat Strip */}
      {activeRoom && (
        <section className="rounded-2xl glass-card p-3.5 space-y-2.5">
          <div className="font-label text-[11px] font-semibold text-on-surface-variant">房间聊天</div>
          <div className="space-y-1.5 max-h-28 overflow-y-auto">
            {chatMessages.length === 0 ? (
              <div className="text-xs text-outline">暂无消息，喊好友准备开局吧</div>
            ) : (
              chatMessages.slice(-8).map((m) => (
                <div key={m.id} className="text-xs">
                  <span className="font-semibold text-secondary">{m.nickname}：</span>
                  <span className="text-on-surface">{m.text}</span>
                </div>
              ))
            )}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!chatText.trim()) return;
              onSendChat(chatText.trim());
              setChatText('');
            }}
            className="flex gap-2"
          >
            <input
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              placeholder="发一条房间消息..."
              className="flex-1 rounded-xl bg-surface-container-lowest border border-outline-variant/40 px-3 py-2 text-xs text-on-surface"
            />
            <button type="submit" className="rounded-xl bg-indigo-brand px-3.5 py-2 text-white">
              <Send className="w-4 h-4" />
            </button>
          </form>
        </section>
      )}

      {/* Pick ROM to Create Room Modal */}
      {showPicker && (
        <div
          className="fixed inset-0 z-50 bg-obsidian/85 backdrop-blur-md flex items-end sm:items-center justify-center p-4"
          onClick={() => setShowPicker(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl glass-card p-4 space-y-3 max-h-[75dvh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-headline text-base font-bold text-on-surface">选择一款 ROM 开启联机房</h3>
            {roms.length === 0 ? (
              <div className="text-xs text-on-surface-variant py-6 text-center">
                游戏库暂无 ROM，请先在「游戏库」上传或扫描 NAS 目录
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto space-y-2">
                {roms.map((rom) => (
                  <button
                    key={rom.id}
                    onClick={() => {
                      setShowPicker(false);
                      onCreateRoomForRom(rom);
                    }}
                    className="w-full btn-press flex items-center justify-between rounded-xl bg-surface-container-lowest/85 border border-outline-variant/30 px-3.5 py-2.5 text-left hover:border-secondary"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-on-surface truncate">{rom.title}</div>
                      <div className="font-label text-[10px] text-secondary">
                        {PLATFORM_MAP[rom.platform]?.name}
                      </div>
                    </div>
                    <Play className="w-4 h-4 text-primary shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
