import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  PLATFORM_MAP,
  type CheatEntry,
  type RomRecord,
  type SaveStateRecord,
} from '@retro-arcade/shared';
import {
  ArrowLeft,
  Cloud,
  Heart,
  History,
  Play,
  Plus,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatBytes } from '../lib/blobCache';

export type ScreenFilterMode = 'raw' | 'crt' | 'lcd';

interface GameDetailSheetProps {
  rom: RomRecord;
  isCachedOffline: boolean;
  onBack: () => void;
  onPlaySolo: (rom: RomRecord, opts: { rewind: boolean; filter: ScreenFilterMode; initialSaveId?: string }) => void;
  onCreateNetplayRoom: (rom: RomRecord, opts: { rewind: boolean; filter: ScreenFilterMode }) => void;
  onRomUpdated: (rom: RomRecord) => void;
  onRomDeleted: (id: string) => void;
}

export const GameDetailSheet: React.FC<GameDetailSheetProps> = ({
  rom,
  isCachedOffline,
  onBack,
  onPlaySolo,
  onCreateNetplayRoom,
  onRomUpdated,
  onRomDeleted,
}) => {
  const platform = PLATFORM_MAP[rom.platform];
  const [saves, setSaves] = useState<SaveStateRecord[]>([]);
  const [cheats, setCheats] = useState<CheatEntry[]>([]);
  const [rewind, setRewind] = useState(true);
  const [filter, setFilter] = useState<ScreenFilterMode>('crt');
  const [autoSync, setAutoSync] = useState(true);
  const [showAddCheat, setShowAddCheat] = useState(false);
  const [cheatName, setCheatName] = useState('');
  const [cheatCode, setCheatCode] = useState('');
  const onRomUpdatedRef = useRef(onRomUpdated);
  onRomUpdatedRef.current = onRomUpdated;

  const refreshDetail = useCallback(async () => {
    let active = true;
    try {
      const res = await api.getRomDetail(rom.id);
      if (!active) return;
      setSaves(res.saves);
      setCheats(res.cheats);
      onRomUpdatedRef.current(res.rom);
    } catch {
      // ignore offline
    }
    return () => {
      active = false;
    };
  }, [rom.id]);

  useEffect(() => {
    let cancelled = false;
    api
      .getRomDetail(rom.id)
      .then((res) => {
        if (cancelled) return;
        setSaves(res.saves);
        setCheats(res.cheats);
        onRomUpdatedRef.current(res.rom);
      })
      .catch(() => {
        // ignore offline
      });
    return () => {
      cancelled = true;
    };
  }, [rom.id]);

  const toggleFav = async () => {
    const res = await api.updateRom(rom.id, { favorite: !rom.favorite });
    onRomUpdated(res.rom);
  };

  const handleDeleteRom = async () => {
    if (!window.confirm(`确定从 NAS 游戏库中移除「${rom.title}」吗？`)) return;
    await api.deleteRom(rom.id);
    onRomDeleted(rom.id);
  };

  const handleAddCheat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cheatName.trim() || !cheatCode.trim()) return;
    await api.addCheat(rom.id, cheatName.trim(), cheatCode.trim());
    setCheatName('');
    setCheatCode('');
    setShowAddCheat(false);
    refreshDetail();
  };

  const enabledCheats = cheats.filter((c) => c.enabled).length;

  return (
    <div className="min-h-full bg-background pb-12 max-w-2xl mx-auto">
      {/* Stitch Screen 2: Full-Bleed Hero Banner with CRT Glow */}
      <div className="relative h-72 sm:h-80 overflow-hidden bg-surface-container-low">
        {rom.coverUrl ? (
          <img src={rom.coverUrl} alt={rom.title} className="w-full h-full object-cover" />
        ) : (
          <div className={`w-full h-full bg-gradient-to-br ${platform.accent} flex items-center justify-center`}>
            <span className="font-headline text-5xl font-black text-white/25 tracking-tighter">
              {platform.shortLabel}
            </span>
          </div>
        )}
        <div className="pointer-events-none absolute inset-0 crt-scanlines opacity-40" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-background via-background/60 to-obsidian/35" />

        {/* Floating Top Action Circles (44x44 glass) */}
        <div className="absolute top-3 inset-x-4 flex items-center justify-between">
          <button
            onClick={onBack}
            className="btn-press w-11 h-11 rounded-full bg-surface-container-lowest/75 backdrop-blur-xl border border-outline-variant/40 flex items-center justify-center text-on-surface"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2">
            <button
              onClick={toggleFav}
              className="btn-press w-11 h-11 rounded-full bg-surface-container-lowest/75 backdrop-blur-xl border border-outline-variant/40 flex items-center justify-center"
            >
              <Heart className={`w-5 h-5 ${rom.favorite ? 'text-tertiary-container fill-current' : 'text-on-surface'}`} />
            </button>
            <button
              onClick={handleDeleteRom}
              className="btn-press w-11 h-11 rounded-full bg-surface-container-lowest/75 backdrop-blur-xl border border-outline-variant/40 flex items-center justify-center text-on-surface-variant hover:text-error"
              title="删除 ROM"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Overlapping Meta Block */}
      <div className="-mt-20 relative z-10 px-4 space-y-5">
        <div className="space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className="rounded-lg px-2.5 py-0.5 font-label text-[11px] font-bold"
              style={{
                backgroundColor: platform.id === 'arcade' ? '#f59e0b' : platform.badgeColor,
                color: platform.id === 'arcade' ? '#0f172a' : '#ffffff',
              }}
            >
              {platform.name}
            </span>
            <span className="font-label text-[11px] rounded-lg bg-surface-container/90 border border-outline-variant/30 px-2.5 py-0.5 text-on-surface-variant">
              {platform.manufacturer} · {rom.year ?? platform.releaseYear} · 1-4P 联机
            </span>
          </div>
          <h1 className="font-headline text-3xl font-bold text-on-surface tracking-tight leading-tight">
            {rom.title}
          </h1>
          <p className="font-label text-[11px] text-on-surface-variant truncate">
            {rom.fileName} · {formatBytes(rom.fileSize)} · 核心 {rom.core}
            {isCachedOffline ? ' · 已离线缓存' : ''}
          </p>
        </div>

        {/* 4-Column Stats Glass Strip */}
        <div className="grid grid-cols-4 rounded-2xl glass-card divide-x divide-outline-variant/25 py-3 text-center">
          <div>
            <div className="font-label text-sm font-bold text-on-surface">{rom.playCount} 次</div>
            <div className="text-[10px] text-on-surface-variant mt-0.5">已游玩</div>
          </div>
          <div>
            <div className="font-label text-sm font-bold text-on-surface">{rom.year ?? platform.releaseYear}</div>
            <div className="text-[10px] text-on-surface-variant mt-0.5">发行年份</div>
          </div>
          <div>
            <div className="font-label text-sm font-bold text-secondary">{saves.length}/4</div>
            <div className="text-[10px] text-on-surface-variant mt-0.5">云存档</div>
          </div>
          <div>
            <div className="font-label text-sm font-bold text-primary">{rewind ? 'ON' : 'OFF'}</div>
            <div className="text-[10px] text-on-surface-variant mt-0.5">实时倒带</div>
          </div>
        </div>

        {/* Stitch Screen 2: Dual CTA Bar */}
        <div className="grid grid-cols-2 gap-3">
          <button
            onClick={() => onPlaySolo(rom, { rewind, filter })}
            className="btn-press inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-brand to-primary-container py-3.5 text-sm font-bold text-white shadow-lg shadow-indigo-brand/30"
          >
            <Play className="w-4 h-4 fill-current" />
            单人即刻开玩
          </button>
          <button
            onClick={() => onCreateNetplayRoom(rom, { rewind, filter })}
            className="btn-press inline-flex items-center justify-center gap-2 rounded-xl glass-card border-secondary/60 py-3.5 text-sm font-bold text-secondary shadow-lg shadow-secondary/10"
          >
            <Users className="w-4 h-4" />
            创建联机房间
          </button>
        </div>

        {/* Stitch Screen 2: 4-Slot Cloud Save States Grid */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h2 className="font-headline text-base font-bold text-on-surface">云端即时存档</h2>
              <span className="inline-flex items-center gap-1 font-label text-[10px] text-secondary">
                <Cloud className="w-3 h-3" /> 已同步 NAS
              </span>
            </div>
            <span className="font-label text-[11px] text-outline">CLOUD SAVES {saves.length}/4</span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {[1, 2, 3, 4].map((slot) => {
              const save = saves.find((s) => s.slot === slot);
              if (!save) {
                return (
                  <button
                    key={slot}
                    onClick={() => onPlaySolo(rom, { rewind, filter })}
                    className="rounded-xl border border-dashed border-outline-variant/50 bg-surface-container-low/50 p-4 min-h-[154px] flex flex-col items-center justify-center gap-2 text-on-surface-variant hover:border-secondary/50 transition"
                  >
                    <div className="w-9 h-9 rounded-full bg-surface-container-high flex items-center justify-center">
                      <Plus className="w-4 h-4 text-secondary" />
                    </div>
                    <span className="font-label text-xs font-semibold">槽位 #{slot} 空闲</span>
                    <span className="text-[10px] text-outline">进入游戏后点存档保存</span>
                  </button>
                );
              }

              return (
                <div key={slot} className="rounded-xl glass-card overflow-hidden flex flex-col">
                  <div className="relative h-24 bg-surface-container-lowest">
                    {save.screenshotDataUrl ? (
                      <img src={save.screenshotDataUrl} alt={save.label} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center font-label text-xs text-outline">
                        SLOT #{slot}
                      </div>
                    )}
                    <div className="pointer-events-none absolute inset-0 crt-scanlines opacity-25" />
                    <span className="absolute top-1.5 left-1.5 rounded bg-surface-container-lowest/85 px-1.5 py-0.5 font-label text-[10px] font-bold text-secondary">
                      槽位 {slot}
                    </span>
                  </div>
                  <div className="p-2.5 space-y-2">
                    <div>
                      <div className="text-xs font-semibold text-on-surface truncate">{save.label}</div>
                      <div className="font-label text-[10px] text-outline">
                        {new Date(save.updatedAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        onClick={() => onPlaySolo(rom, { rewind, filter, initialSaveId: save.id })}
                        className="flex-1 btn-press rounded-lg bg-indigo-brand py-1.5 text-[11px] font-bold text-white"
                      >
                        读取
                      </button>
                      <button
                        onClick={async () => {
                          await api.deleteSaveState(save.id);
                          refreshDetail();
                        }}
                        className="btn-press rounded-lg bg-surface-container-high px-2 py-1.5 text-on-surface-variant hover:text-error"
                        title="删除存档"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Stitch Screen 2: Emulator Enhancements Card */}
        <section className="rounded-2xl glass-card divide-y divide-outline-variant/25 overflow-hidden">
          <div className="flex items-center justify-between p-4">
            <div className="flex items-center gap-2.5">
              <History className="w-4 h-4 text-primary" />
              <div>
                <div className="text-sm font-semibold text-on-surface">实时倒带 Rewind</div>
                <div className="text-[11px] text-on-surface-variant">游戏中按住倒带键可时光回溯</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setRewind((v) => !v)}
              className={`w-11 h-6 rounded-full p-0.5 transition ${rewind ? 'bg-indigo-brand' : 'bg-surface-container-highest'}`}
            >
              <div className={`w-5 h-5 rounded-full bg-white transition-transform ${rewind ? 'translate-x-5' : ''}`} />
            </button>
          </div>

          <div className="p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-on-surface">画面滤镜 Shader</span>
              <span className="font-label text-[10px] text-secondary uppercase">{filter}</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-surface-container-lowest/90 p-1">
              {(
                [
                  { id: 'raw', label: '原画锐利' },
                  { id: 'crt', label: 'CRT 扫描线' },
                  { id: 'lcd', label: 'LCD 像素格' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFilter(item.id)}
                  className={`rounded-lg py-2 text-xs font-semibold transition ${
                    filter === item.id
                      ? 'bg-secondary/20 text-secondary border border-secondary/40'
                      : 'text-on-surface-variant'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between p-4">
            <div>
              <div className="text-sm font-semibold text-on-surface">自动缓存 ROM 到手机本地</div>
              <div className="text-[11px] text-on-surface-variant">启动一次后写入 IndexedDB，断网秒开</div>
            </div>
            <button
              type="button"
              onClick={() => setAutoSync((v) => !v)}
              className={`w-11 h-6 rounded-full p-0.5 transition ${autoSync ? 'bg-secondary-container' : 'bg-surface-container-highest'}`}
            >
              <div className={`w-5 h-5 rounded-full bg-white transition-transform ${autoSync ? 'translate-x-5' : ''}`} />
            </button>
          </div>
        </section>

        {/* Stitch Screen 2 QA: Warm Cartridge Gold Cheats Quick Drawer */}
        <section className="rounded-2xl glass-card border-gold-cartridge/35 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-gold-cartridge" />
              <span className="font-headline text-sm font-bold text-on-surface">
                金手指 · 已启用 {enabledCheats}/{cheats.length}
              </span>
            </div>
            <span className="font-label text-[10px] font-bold rounded-md bg-gold-cartridge/15 border border-gold-cartridge/35 text-gold-cartridge px-2 py-0.5">
              CHEATS
            </span>
          </div>

          {cheats.length > 0 && (
            <div className="space-y-2">
              {cheats.map((c) => (
                <div key={c.id} className="flex items-center justify-between rounded-xl bg-surface-container-lowest/75 px-3 py-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-on-surface truncate">{c.name}</div>
                    <div className="font-label text-[10px] text-outline truncate">{c.code}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={async () => {
                        await api.toggleCheat(c.id, !c.enabled);
                        refreshDetail();
                      }}
                      className={`w-9 h-5 rounded-full p-0.5 transition ${c.enabled ? 'bg-gold-cartridge' : 'bg-surface-container-highest'}`}
                    >
                      <div className={`w-4 h-4 rounded-full bg-white transition-transform ${c.enabled ? 'translate-x-4' : ''}`} />
                    </button>
                    <button
                      onClick={async () => {
                        await api.deleteCheat(c.id);
                        refreshDetail();
                      }}
                      className="text-outline hover:text-error"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {showAddCheat ? (
            <form onSubmit={handleAddCheat} className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={cheatName}
                  onChange={(e) => setCheatName(e.target.value)}
                  placeholder="名称（如 无限命）"
                  className="rounded-xl bg-surface-container-lowest border border-outline-variant/40 px-3 py-2 text-xs text-on-surface"
                />
                <input
                  value={cheatCode}
                  onChange={(e) => setCheatCode(e.target.value)}
                  placeholder="代码（如 SXIOPO）"
                  className="rounded-xl bg-surface-container-lowest border border-outline-variant/40 px-3 py-2 font-label text-xs text-on-surface"
                />
              </div>
              <div className="flex gap-2">
                <button type="submit" className="flex-1 rounded-xl bg-gold-cartridge py-2 text-xs font-bold text-slate-950">
                  保存金手指
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddCheat(false)}
                  className="rounded-xl bg-surface-container-high px-3 py-2 text-xs text-on-surface-variant"
                >
                  取消
                </button>
              </div>
            </form>
          ) : (
            <button
              onClick={() => setShowAddCheat(true)}
              className="w-full rounded-xl bg-gold-cartridge/10 border border-gold-cartridge/25 py-2 text-xs font-semibold text-gold-cartridge hover:bg-gold-cartridge/20 transition"
            >
              + 添加自定义金手指代码
            </button>
          )}
        </section>
      </div>
    </div>
  );
};
