import React, { useMemo, useState } from 'react';
import {
  PLATFORMS,
  PLATFORM_MAP,
  type PlatformId,
  type RomRecord,
} from '@retro-arcade/shared';
import {
  Cloud,
  FolderSync,
  Heart,
  Play,
  Search,
  Sparkles,
  Upload,
  Users,
} from 'lucide-react';
import { formatBytes } from '../lib/blobCache';

interface LibraryViewProps {
  roms: RomRecord[];
  cachedRomKeys: Set<string>;
  scanning: boolean;
  onSelectRom: (rom: RomRecord) => void;
  onQuickPlay: (rom: RomRecord) => void;
  onToggleFavorite: (rom: RomRecord) => void;
  onOpenUpload: () => void;
  onScanNasLibrary: () => void;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  roms,
  cachedRomKeys,
  scanning,
  onSelectRom,
  onQuickPlay,
  onToggleFavorite,
  onOpenUpload,
  onScanNasLibrary,
}) => {
  const [platform, setPlatform] = useState<PlatformId | 'all'>('all');
  const [query, setQuery] = useState('');
  const [favoriteOnly, setFavoriteOnly] = useState(false);

  const lastPlayedRom = useMemo(() => {
    const played = roms.filter((r) => r.lastPlayedAt).sort((a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0));
    return played[0] ?? roms[0] ?? null;
  }, [roms]);

  const filteredRoms = useMemo(() => {
    const q = query.trim().toLowerCase();
    return roms.filter((r) => {
      if (platform !== 'all' && r.platform !== platform) return false;
      if (favoriteOnly && !r.favorite) return false;
      if (!q) return true;
      return r.title.toLowerCase().includes(q) || r.fileName.toLowerCase().includes(q);
    });
  }, [roms, platform, favoriteOnly, query]);

  const platformCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const r of roms) map[r.platform] = (map[r.platform] || 0) + 1;
    return map;
  }, [roms]);

  return (
    <div className="space-y-5 pb-24 md:pb-10">
      {/* Stitch Screen 1: Frosted Search Bar */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-outline absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索 ROM 名称、平台或文件名..."
            className="w-full rounded-2xl glass-card pl-10 pr-4 py-3 text-sm text-on-surface placeholder:text-outline focus:border-secondary/60 focus:outline-none"
          />
        </div>
        <button
          onClick={() => setFavoriteOnly((v) => !v)}
          className={`btn-press p-3 rounded-2xl border transition ${
            favoriteOnly
              ? 'bg-tertiary-container/20 border-tertiary-container/60 text-tertiary'
              : 'glass-card text-on-surface-variant'
          }`}
          title="仅看收藏"
        >
          <Heart className={`w-4 h-4 ${favoriteOnly ? 'fill-current' : ''}`} />
        </button>
      </div>

      {/* Stitch Screen 1: Horizontal Console Shelf Chips with Colored 8px Status Dots */}
      <div className="flex gap-2 overflow-x-auto no-scrollbar pb-0.5">
        <button
          onClick={() => setPlatform('all')}
          className={`btn-press inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition ${
            platform === 'all'
              ? 'bg-indigo-brand text-white shadow-md shadow-indigo-brand/30'
              : 'bg-surface-container-high/80 text-on-surface-variant border border-outline-variant/25'
          }`}
        >
          <span>全部机种</span>
          <span className="font-label text-[10px] opacity-80">{roms.length}</span>
        </button>

        {PLATFORMS.map((p) => {
          const active = platform === p.id;
          const cnt = platformCounts[p.id] || 0;
          return (
            <button
              key={p.id}
              onClick={() => setPlatform(p.id)}
              className={`btn-press inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition ${
                active
                  ? 'bg-surface-bright text-on-surface ring-1 ring-secondary/70 shadow-md'
                  : 'bg-surface-container-high/75 text-on-surface-variant border border-outline-variant/25 hover:text-on-surface'
              }`}
            >
              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: p.badgeColor }} />
              <span>{p.shortLabel}</span>
              {cnt > 0 && <span className="font-label text-[10px] text-secondary">{cnt}</span>}
            </button>
          );
        })}
      </div>

      {/* Stitch Screen 1: Hero Resume Card ("继续游玩" + LAST PLAYED) */}
      {lastPlayedRom && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between px-0.5">
            <div className="flex items-center gap-2">
              <h2 className="font-headline text-base font-bold text-on-surface tracking-tight">继续游玩</h2>
              <span className="font-label text-[10px] font-semibold tracking-wider rounded-md bg-secondary/15 border border-secondary/30 text-secondary px-2 py-0.5">
                LAST PLAYED
              </span>
            </div>
            <span className="inline-flex items-center gap-1 font-label text-[11px] text-secondary">
              <Cloud className="w-3.5 h-3.5" />
              NAS 同步正常
            </span>
          </div>

          <div
            onClick={() => onSelectRom(lastPlayedRom)}
            className="rounded-2xl glass-card overflow-hidden flex flex-col sm:flex-row cursor-pointer group hover:border-secondary/40 transition"
          >
            <div className="relative h-36 sm:h-auto sm:w-52 shrink-0 overflow-hidden bg-surface-container-low">
              {lastPlayedRom.coverUrl ? (
                <img
                  src={lastPlayedRom.coverUrl}
                  alt={lastPlayedRom.title}
                  className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                />
              ) : (
                <div
                  className={`w-full h-full bg-gradient-to-br ${PLATFORM_MAP[lastPlayedRom.platform]?.accent || 'from-indigo-600 to-purple-700'} flex items-center justify-center`}
                >
                  <span className="font-headline text-3xl font-black text-white/90 tracking-tighter">
                    {PLATFORM_MAP[lastPlayedRom.platform]?.shortLabel}
                  </span>
                </div>
              )}
              <div className="pointer-events-none absolute inset-0 crt-scanlines opacity-25" />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-surface-container/90 via-transparent to-transparent" />
              <span
                className="absolute top-2.5 left-2.5 rounded-md px-2 py-0.5 font-label text-[10px] font-bold text-white shadow"
                style={{ backgroundColor: PLATFORM_MAP[lastPlayedRom.platform]?.badgeColor }}
              >
                {PLATFORM_MAP[lastPlayedRom.platform]?.shortLabel}
              </span>
            </div>

            <div className="flex-1 p-4 flex flex-col justify-between gap-3">
              <div>
                <h3 className="font-headline text-base font-bold text-on-surface line-clamp-1">
                  {lastPlayedRom.title}
                </h3>
                <p className="font-label text-[11px] text-on-surface-variant mt-1">
                  核心 {lastPlayedRom.core} · {formatBytes(lastPlayedRom.fileSize)} · 游玩 {lastPlayedRom.playCount} 次
                </p>
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-label text-[10px] rounded-md bg-surface-container-lowest/90 border border-outline-variant/30 px-2 py-0.5 text-secondary">
                    {lastPlayedRom.region}
                  </span>
                  {cachedRomKeys.has(`rom:${lastPlayedRom.id}`) && (
                    <span className="font-label text-[10px] rounded-md bg-emerald-500/15 border border-emerald-400/30 px-2 py-0.5 text-emerald-300">
                      已离线缓存
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onQuickPlay(lastPlayedRom);
                  }}
                  className="btn-press inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-indigo-brand to-primary-container px-4 py-2 text-xs font-bold text-white shadow-lg shadow-indigo-brand/30"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  继续
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Stitch Screen 1: Game Cartridge Shelf Grid */}
      <section className="space-y-3">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="font-headline text-base font-bold text-on-surface tracking-tight">
            卡带收藏柜 <span className="font-label text-xs text-outline font-normal">({filteredRoms.length})</span>
          </h2>
          <button
            onClick={onScanNasLibrary}
            disabled={scanning}
            className="btn-press inline-flex items-center gap-1.5 rounded-full bg-surface-container-high px-3 py-1.5 text-[11px] font-semibold text-secondary border border-secondary/25 disabled:opacity-50"
          >
            <FolderSync className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
            {scanning ? '扫描中...' : '扫描 NAS 目录'}
          </button>
        </div>

        {filteredRoms.length === 0 ? (
          <div className="rounded-2xl glass-card p-8 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl mx-auto bg-gradient-to-br from-indigo-brand/25 to-cyan-arcade/20 border border-secondary/30 flex items-center justify-center">
              <Sparkles className="w-7 h-7 text-secondary" />
            </div>
            <div className="space-y-1">
              <h3 className="font-headline text-base font-bold text-on-surface">
                {roms.length === 0 ? '欢迎来到你的私人怀旧游戏厅' : '当前筛选下暂无匹配 ROM'}
              </h3>
              <p className="text-xs text-on-surface-variant max-w-sm mx-auto leading-relaxed">
                把 FC / SFC / GBA / MD / 街机 / PS1 ROM 拖进来上传入库，或挂载到 NAS 的 <code className="font-label text-secondary">/data/library-roms/</code> 目录一键扫描，也可以直接选本地 ROM 免上传试玩！
              </p>
            </div>
            <div className="flex items-center justify-center gap-2.5 flex-wrap">
              <button
                onClick={onOpenUpload}
                className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-brand to-primary-container px-4 py-2.5 text-xs font-bold text-white shadow-lg shadow-indigo-brand/30"
              >
                <Upload className="w-4 h-4" />
                上传 ROM / 本地直玩
              </button>
              <button
                onClick={onScanNasLibrary}
                className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-surface-container-high border border-outline-variant/40 px-4 py-2.5 text-xs font-semibold text-on-surface"
              >
                <FolderSync className="w-4 h-4 text-secondary" />
                重新扫描 NAS 文件夹
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
            {filteredRoms.map((rom) => {
              const p = PLATFORM_MAP[rom.platform] ?? PLATFORMS[0];
              const isCached = cachedRomKeys.has(`rom:${rom.id}`);
              return (
                <div
                  key={rom.id}
                  onClick={() => onSelectRom(rom)}
                  className="group relative aspect-[3/4] rounded-2xl overflow-hidden glass-card cursor-pointer hover:border-secondary/50 transition shadow-lg"
                >
                  {rom.coverUrl ? (
                    <img
                      src={rom.coverUrl}
                      alt={rom.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                    />
                  ) : (
                    <div className={`w-full h-full bg-gradient-to-br ${p.accent} p-4 flex flex-col justify-between`}>
                      <div className="font-label text-[10px] tracking-[0.2em] text-white/60 uppercase">
                        {p.manufacturer} · {rom.year ?? p.releaseYear}
                      </div>
                      <div className="font-headline text-xl font-black text-white/95 leading-snug line-clamp-3 drop-shadow">
                        {rom.title}
                      </div>
                      <div className="h-8" />
                    </div>
                  )}

                  {/* Stitch CRT Scanline & Bottom Scrim */}
                  <div className="pointer-events-none absolute inset-0 crt-scanlines opacity-20" />
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-obsidian via-obsidian/80 to-transparent" />

                  {/* Top Overlay: Platform Badge + Favorite Heart */}
                  <div className="absolute top-2.5 inset-x-2.5 flex items-center justify-between gap-1">
                    <span
                      className="rounded-md px-2 py-0.5 font-label text-[10px] font-bold shadow"
                      style={{
                        backgroundColor: p.id === 'arcade' ? '#f59e0b' : p.badgeColor,
                        color: p.id === 'arcade' ? '#0f172a' : '#ffffff',
                      }}
                    >
                      {p.shortLabel}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(rom);
                      }}
                      className="w-8 h-8 rounded-full bg-surface-container-lowest/70 backdrop-blur-md border border-outline-variant/30 flex items-center justify-center active:scale-90 transition"
                    >
                      <Heart
                        className={`w-4 h-4 ${
                          rom.favorite ? 'text-tertiary-container fill-current' : 'text-on-surface-variant'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Bottom Footer */}
                  <div className="absolute bottom-0 inset-x-0 p-3 space-y-1.5">
                    <div className="font-headline text-sm font-bold text-on-surface truncate">
                      {rom.title}
                    </div>
                    <div className="flex items-center justify-between gap-1 text-[10px] font-label">
                      <span className="inline-flex items-center gap-1 rounded bg-surface-container-lowest/85 px-1.5 py-0.5 text-secondary">
                        <Users className="w-3 h-3" />
                        {isCached ? '离线就绪' : '支持联机'}
                      </span>
                      <span className="text-on-surface-variant">{rom.year ?? p.releaseYear}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
