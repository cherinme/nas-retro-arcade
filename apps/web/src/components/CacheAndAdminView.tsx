import React, { useCallback, useEffect, useState } from 'react';
import {
  GAME_CATALOG,
  GAME_MAP,
  type CoreCacheInfo,
  type CoreMirrorOption,
  type NetplayRoomSummary,
  type RoomSummary,
} from '@retro-arcade/shared';
import {
  CheckCircle2,
  CloudDownload,
  Cpu,
  FolderSync,
  Gamepad2,
  HardDrive,
  Lock,
  Shield,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from '../lib/api';
import { api as miniApi } from '../minigames/lib/api';
import { precacheAllGames, inspectGameCaches, type GameCacheStatus } from '../minigames/lib/pwaCache';
import {
  clearAllCachedBlobs,
  deleteCachedBlob,
  formatBytes,
  listCachedBlobs,
  type CachedBlobMeta,
} from '../lib/blobCache';

interface CacheViewProps {
  onChanged: () => void;
}

export const CacheView: React.FC<CacheViewProps> = ({ onChanged }) => {
  const [phoneBlobs, setPhoneBlobs] = useState<CachedBlobMeta[]>([]);
  const [nasCores, setNasCores] = useState<CoreCacheInfo[]>([]);
  const [mirrors, setMirrors] = useState<CoreMirrorOption[]>([]);
  const [selectedMirror, setSelectedMirror] = useState<string>('jsdmirror-cn');
  const [customMirror, setCustomMirror] = useState<string>('');
  const [miniStatuses, setMiniStatuses] = useState<Record<string, GameCacheStatus>>({});
  const [cachingMini, setCachingMini] = useState(false);
  const [prefetching, setPrefetching] = useState(false);
  const [msg, setMsg] = useState('');

  const refresh = useCallback(async () => {
    const [blobs, coresRes, miniCache] = await Promise.all([
      listCachedBlobs(),
      api.getCoreStatus().catch(() => ({ ok: false, cores: [], mirrors: [] })),
      inspectGameCaches().catch(() => ({ statuses: {} as Record<string, GameCacheStatus> })),
    ]);
    setPhoneBlobs(blobs);
    setNasCores(coresRes.cores || []);
    if (coresRes.mirrors && coresRes.mirrors.length > 0) setMirrors(coresRes.mirrors);
    setMiniStatuses(miniCache.statuses || {});
    onChanged();
  }, [onChanged]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const totalPhoneBytes = phoneBlobs.reduce((s, b) => s + b.bytes, 0);
  const readyNasCores = nasCores.filter((c) => (c.jsCached && c.wasmCached) || c.bundled).length;
  const cachedMiniCount = Object.values(miniStatuses).filter((s) => s.cached).length;
  const activeMirror = selectedMirror === '__custom__' ? customMirror.trim() : selectedMirror;

  const handlePrefetchAll = async () => {
    setPrefetching(true);
    setMsg('正在将全平台 Libretro WASM 核心就绪到 NAS 本地 /data/cores/...');
    try {
      const res = await api.prefetchCores(undefined, activeMirror || undefined);
      const okCount = res.results.filter((r) => r.ok).length;
      const failItem = res.results.find((r) => !r.ok);
      setMsg(
        okCount === res.results.length
          ? `已完成：全部 ${okCount}/${res.results.length} 个核心已在本地就绪`
          : `完成 ${okCount}/${res.results.length}（部分失败：${failItem?.error ?? '网络超时'}）`
      );
      await refresh();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '拉取失败');
    } finally {
      setPrefetching(false);
    }
  };

  return (
    <div className="space-y-5 pb-24 md:pb-10">
      {/* NAS Local Core Pre-warming (Zero Overseas CDN Lock-In!) */}
      <section className="rounded-2xl glass-card p-5 space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="font-headline text-base font-bold text-on-surface flex items-center gap-2">
              <Cpu className="w-5 h-5 text-secondary" />
              全平台模拟器核心库 ({readyNasCores}/{nasCores.length})
            </h2>
            <p className="text-xs text-on-surface-variant mt-1">
              Docker 镜像与安卓 APK 已默认内置全部 9 大核心（断网可用）；在线更新或源码部署时自动优先走国内高速镜像源并持久化到 <code className="font-label text-secondary">/data/cores/</code>。
            </p>
          </div>
        </div>

        {/* China Domestic Mirror Selector */}
        {mirrors.length > 0 && (
          <div className="space-y-2 rounded-xl bg-surface-container-lowest/70 border border-white/10 p-3">
            <label className="block text-[11px] font-bold text-[#e2e8f0]">在线下载/补全镜像源（优先国内直连）</label>
            <select
              value={selectedMirror}
              onChange={(e) => setSelectedMirror(e.target.value)}
              className="w-full rounded-xl bg-[#161c2c] border border-white/20 px-3 py-2 text-xs text-white focus:border-secondary focus:outline-none"
            >
              {mirrors.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.region === 'cn' ? '🇨🇳 ' : '🌐 '}
                  {m.label}
                </option>
              ))}
              <option value="__custom__">⚙️ 自定义国内镜像源 URL...</option>
            </select>
            {selectedMirror === '__custom__' && (
              <input
                type="url"
                value={customMirror}
                onChange={(e) => setCustomMirror(e.target.value)}
                placeholder="例如 https://your-mirror.cn/retroarch"
                className="w-full rounded-xl bg-[#0d1220] border border-white/20 px-3 py-2 text-xs text-white placeholder:text-outline focus:border-secondary focus:outline-none"
              />
            )}
          </div>
        )}

        <button
          onClick={handlePrefetchAll}
          disabled={prefetching}
          className="w-full btn-press inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#4f46e5] to-[#6366f1] py-3 text-xs font-bold text-white shadow-lg shadow-indigo-brand/25 disabled:opacity-50"
        >
          <CloudDownload className="w-4 h-4" />
          {prefetching ? '正在解压/拉取全平台核心（请稍候）...' : '一键解压/预下载全平台 9 大核心到本地'}
        </button>

        {msg && <div className="font-label text-[11px] text-secondary text-center">{msg}</div>}

        <div className="divide-y divide-outline-variant/20 rounded-xl bg-surface-container-lowest/70 overflow-hidden">
          {nasCores.map((c) => {
            const extracted = c.jsCached && c.wasmCached;
            const ready = extracted || c.bundled;
            return (
              <div key={c.id} className="flex items-center justify-between px-3.5 py-2.5 text-xs">
                <div>
                  <div className="font-semibold text-on-surface">{c.name}</div>
                  <div className="font-label text-[10px] text-outline">
                    {extracted
                      ? `本地已解压就绪 · ${formatBytes(c.totalBytes)}`
                      : c.bundled
                        ? `包内已内置（离线秒开）· ${formatBytes(c.totalBytes)}`
                        : '点击右侧按钮从国内镜像下载'}
                  </div>
                </div>
                {ready ? (
                  <span className="inline-flex items-center gap-1 font-label text-[11px] text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" /> {extracted ? '已就绪' : '已内置'}
                  </span>
                ) : (
                  <button
                    disabled={prefetching}
                    onClick={async () => {
                      setPrefetching(true);
                      try {
                        const r = await api.prefetchCores([c.id], activeMirror || undefined);
                        const item = r.results[0];
                        setMsg(item?.ok ? `${c.name} 下载完成` : `失败：${item?.error || '请切换镜像源重试'}`);
                      } finally {
                        await refresh();
                        setPrefetching(false);
                      }
                    }}
                    className="rounded-lg bg-[#222838] border border-white/20 px-2.5 py-1 text-[11px] text-white font-bold"
                  >
                    下载
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Mini-Games PWA Cache */}
      <section className="rounded-2xl glass-card p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-headline text-base font-bold text-on-surface flex items-center gap-2">
              <Gamepad2 className="w-5 h-5 text-secondary" />
              18 款小游戏终端缓存 ({cachedMiniCount}/{GAME_CATALOG.length})
            </h2>
            <p className="text-xs text-on-surface-variant mt-0.5">
              提前将全部小游戏分包缓存到手机浏览器，弱网秒开、2048/俄罗斯方块/扫雷断网可玩
            </p>
          </div>
        </div>
        <button
          disabled={cachingMini}
          onClick={async () => {
            setCachingMini(true);
            try {
              await precacheAllGames();
              setMsg('全部 18 款小游戏已完成终端缓存');
              await refresh();
            } finally {
              setCachingMini(false);
            }
          }}
          className="w-full btn-press inline-flex items-center justify-center gap-2 rounded-xl bg-[#222838] border border-white/20 py-2.5 text-xs font-bold text-white disabled:opacity-50"
        >
          <CloudDownload className="w-4 h-4 text-secondary" />
          {cachingMini ? '正在缓存全部 18 款小游戏...' : '一键缓存全部 18 款小游戏到本机'}
        </button>
      </section>

      {/* Phone Local IndexedDB PWA Cache */}
      <section className="rounded-2xl glass-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-headline text-base font-bold text-on-surface flex items-center gap-2">
              <HardDrive className="w-5 h-5 text-primary" />
              手机本地离线缓存 ({formatBytes(totalPhoneBytes)})
            </h2>
            <p className="text-xs text-on-surface-variant mt-0.5">
              已缓存的核心与 ROM 断网也可秒开游玩
            </p>
          </div>
          {phoneBlobs.length > 0 && (
            <button
              onClick={async () => {
                await clearAllCachedBlobs();
                await refresh();
              }}
              className="rounded-xl bg-surface-container-high px-3 py-1.5 text-xs text-error font-semibold"
            >
              清空手机缓存
            </button>
          )}
        </div>

        {phoneBlobs.length === 0 ? (
          <div className="rounded-xl bg-surface-container-lowest/60 p-6 text-center text-xs text-outline">
            手机尚未缓存核心或 ROM，打开任意游戏游玩一次即自动缓存到本机
          </div>
        ) : (
          <div className="divide-y divide-outline-variant/20 rounded-xl bg-surface-container-lowest/70 overflow-hidden">
            {phoneBlobs.map((b) => (
              <div key={b.key} className="flex items-center justify-between px-3.5 py-2.5 text-xs">
                <div className="min-w-0">
                  <div className="font-semibold text-on-surface truncate">{b.label}</div>
                  <div className="font-label text-[10px] text-outline">
                    {b.kind === 'core' ? '模拟器核心' : '游戏卡带'} · {formatBytes(b.bytes)}
                  </div>
                </div>
                <button
                  onClick={async () => {
                    await deleteCachedBlob(b.key);
                    await refresh();
                  }}
                  className="p-1.5 text-outline hover:text-error"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

interface AdminViewProps {
  adminEnabled: boolean;
  adminUnlocked: boolean;
  onAdminUnlocked: () => void;
  onLibraryChanged: () => void;
}

export const AdminView: React.FC<AdminViewProps> = ({
  adminEnabled,
  adminUnlocked,
  onAdminUnlocked,
  onLibraryChanged,
}) => {
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  const [biosFiles, setBiosFiles] = useState<Array<{ name: string; size: number }>>([]);
  const [rooms, setRooms] = useState<NetplayRoomSummary[]>([]);
  const [miniRooms, setMiniRooms] = useState<RoomSummary[]>([]);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    if (!adminUnlocked) return;
    const [bRes, rRes, mrRes] = await Promise.all([
      api.listBios().catch(() => ({ files: [] })),
      api.adminListRooms().catch(() => ({ rooms: [] })),
      miniApi.adminListRooms().catch(() => ({ rooms: [], customGames: [] })),
    ]);
    setBiosFiles(bRes.files || []);
    setRooms(rRes.rooms || []);
    setMiniRooms(mrRes.rooms || []);
  }, [adminUnlocked]);

  useEffect(() => {
    load();
  }, [load]);

  if (!adminEnabled) {
    return (
      <div className="rounded-2xl glass-card p-6 text-center space-y-2">
        <Shield className="w-8 h-8 text-outline mx-auto" />
        <h3 className="font-headline font-bold text-on-surface">管理后台未启用</h3>
        <p className="text-xs text-on-surface-variant">
          请在 Docker 环境变量中配置 <code className="font-label text-secondary">ADMIN_PASSCODE</code> 后使用 BIOS 上传与房间管理功能。
        </p>
      </div>
    );
  }

  if (!adminUnlocked) {
    return (
      <div className="rounded-2xl glass-card p-6 max-w-sm mx-auto space-y-4">
        <div className="flex items-center gap-2 font-headline font-bold text-on-surface">
          <Lock className="w-5 h-5 text-secondary" />
          管理员验证
        </div>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setErr('');
            try {
              await api.unlockAdmin(pass);
              onAdminUnlocked();
            } catch (e2) {
              setErr(e2 instanceof Error ? e2.message : '验证失败');
            }
          }}
          className="space-y-3"
        >
          <input
            type="password"
            value={pass}
            onChange={(e) => setPass(e.target.value)}
            placeholder="输入 ADMIN_PASSCODE"
            className="w-full rounded-xl bg-surface-container-lowest border border-outline-variant/50 px-4 py-3 text-sm text-on-surface"
          />
          {err && <div className="text-xs text-error">{err}</div>}
          <button type="submit" className="w-full rounded-xl bg-indigo-brand py-3 text-sm font-bold text-white">
            解锁管理后台
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-24 md:pb-10">
      {notice && <div className="rounded-xl bg-secondary/15 border border-secondary/35 px-4 py-2 text-xs text-secondary">{notice}</div>}

      {/* NAS Mounted ROM Folder Scanner */}
      <section className="rounded-2xl glass-card p-4 space-y-3">
        <h3 className="font-headline text-sm font-bold text-on-surface">NAS 外挂 ROM 目录扫描 (/data/library-roms)</h3>
        <p className="text-xs text-on-surface-variant">
          支持按平台子文件夹（如 <code className="font-label text-secondary">nes/</code>、<code className="font-label text-secondary">snes/</code>、<code className="font-label text-secondary">gba/</code>、<code className="font-label text-secondary">md/</code>、<code className="font-label text-secondary">arcade/</code>、<code className="font-label text-secondary">ps1/</code>）直接只读挂载到容器并自动建库。
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={async () => {
              const res = await api.scanLibrary();
              setNotice(`扫描完成：发现 ${res.totalScanned} 个 ROM，新增入库 ${res.added} 款`);
              onLibraryChanged();
            }}
            className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-[#4f46e5] px-4 py-2.5 text-xs font-bold text-white"
          >
            <FolderSync className="w-4 h-4" />
            立即重新扫描 NAS ROM 目录
          </button>
          <button
            onClick={async () => {
              const res = await api.seedStarterRoms();
              setNotice(
                res.total > 0
                  ? `内置经典复古包导入完成：新增 ${res.added} 款（包内共 ${res.total} 款）`
                  : '当前环境未附带内置复古包（Docker 镜像与安卓 APK 已默认内置）'
              );
              onLibraryChanged();
            }}
            className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-[#222838] border border-white/20 px-4 py-2.5 text-xs font-bold text-white"
          >
            <Gamepad2 className="w-4 h-4 text-secondary" />
            导入/恢复内置精选复古包
          </button>
        </div>
      </section>

      {/* BIOS Upload (Arcade neogeo.zip / PS1 scph5501.bin) */}
      <section className="rounded-2xl glass-card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-headline text-sm font-bold text-on-surface">主机 BIOS 管理 ({biosFiles.length})</h3>
          <label className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-surface-container-high px-3 py-1.5 text-xs font-semibold text-secondary cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            上传 BIOS
            <input
              type="file"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                await api.uploadBios(file);
                setNotice(`BIOS 已上传：${file.name}`);
                load();
              }}
            />
          </label>
        </div>
        <p className="text-[11px] text-on-surface-variant">
          街机 NeoGeo（如 <code className="font-label">neogeo.zip</code>）或 PS1（如 <code className="font-label">scph5501.bin</code>）需要对应 BIOS 时可在此上传。
        </p>
        <div className="space-y-1.5">
          {biosFiles.length === 0 ? (
            <div className="text-xs text-outline">暂未上传 BIOS 文件</div>
          ) : (
            biosFiles.map((f) => (
              <div key={f.name} className="flex items-center justify-between rounded-xl bg-surface-container-lowest/70 px-3 py-2 text-xs">
                <span className="font-label text-on-surface">{f.name}</span>
                <span className="font-label text-outline">{formatBytes(f.size)}</span>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Active Netplay Rooms Monitor */}
      <section className="rounded-2xl glass-card p-4 space-y-3">
        <h3 className="font-headline text-sm font-bold text-on-surface">怀旧街机活跃联机房间 ({rooms.length})</h3>
        {rooms.length === 0 ? (
          <div className="text-xs text-outline">暂无活跃街机联机房间</div>
        ) : (
          rooms.map((r) => (
            <div key={r.code} className="flex items-center justify-between rounded-xl bg-surface-container-lowest/70 px-3 py-2 text-xs">
              <div>
                <span className="font-label text-secondary mr-2">#{r.code}</span>
                <span className="font-semibold text-on-surface">{r.romTitle}</span>
                <span className="text-outline ml-2">{r.playerCount}/{r.maxPlayers}P</span>
              </div>
              <button
                onClick={async () => {
                  await api.adminCloseRoom(r.code);
                  load();
                }}
                className="rounded-lg bg-error-container/80 px-2.5 py-1 text-white font-semibold"
              >
                关闭
              </button>
            </div>
          ))
        )}
      </section>

      {/* Active Mini-Game Rooms Monitor */}
      <section className="rounded-2xl glass-card p-4 space-y-3">
        <h3 className="font-headline text-sm font-bold text-on-surface">小游戏对战活跃房间 ({miniRooms.length})</h3>
        {miniRooms.length === 0 ? (
          <div className="text-xs text-outline">暂无活跃小游戏房间</div>
        ) : (
          miniRooms.map((r) => (
            <div key={r.code} className="flex items-center justify-between rounded-xl bg-surface-container-lowest/70 px-3 py-2 text-xs">
              <div>
                <span className="font-label text-secondary mr-2">#{r.code}</span>
                <span className="font-semibold text-on-surface">{GAME_MAP[r.gameId]?.name ?? r.gameId}</span>
                <span className="text-outline ml-2">{r.playerCount}/{r.maxPlayers}人 · {r.hostName}</span>
              </div>
              <button
                onClick={async () => {
                  await miniApi.adminCloseRoom(r.code);
                  load();
                }}
                className="rounded-lg bg-error-container/80 px-2.5 py-1 text-white font-semibold"
              >
                关闭
              </button>
            </div>
          ))
        )}
      </section>
    </div>
  );
};
