import React, { useCallback, useEffect, useState } from 'react';
import type { CoreCacheInfo, NetplayRoomSummary } from '@retro-arcade/shared';
import {
  CheckCircle2,
  CloudDownload,
  Cpu,
  FolderSync,
  HardDrive,
  Lock,
  Shield,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from '../lib/api';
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
  const [prefetching, setPrefetching] = useState(false);
  const [msg, setMsg] = useState('');

  const refresh = useCallback(async () => {
    const [blobs, coresRes] = await Promise.all([
      listCachedBlobs(),
      api.getCoreStatus().catch(() => ({ ok: false, cores: [] })),
    ]);
    setPhoneBlobs(blobs);
    setNasCores(coresRes.cores || []);
    onChanged();
  }, [onChanged]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const totalPhoneBytes = phoneBlobs.reduce((s, b) => s + b.bytes, 0);
  const cachedNasCores = nasCores.filter((c) => c.jsCached && c.wasmCached).length;

  const handlePrefetchAll = async () => {
    setPrefetching(true);
    setMsg('正在将全平台 Libretro WASM 核心缓存到 NAS 本地 /data/cores/...');
    try {
      const res = await api.prefetchCores();
      const okCount = res.results.filter((r) => r.ok).length;
      setMsg(`已完成：${okCount}/${res.results.length} 个核心已本地化至 NAS`);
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
              NAS 本地模拟器核心库 ({cachedNasCores}/{nasCores.length})
            </h2>
            <p className="text-xs text-on-surface-variant mt-1">
              核心文件下载一次即永久保存在 NAS <code className="font-label text-secondary">/data/cores/</code>，局域网全员加载不依赖海外 CDN。
            </p>
          </div>
        </div>

        <button
          onClick={handlePrefetchAll}
          disabled={prefetching}
          className="w-full btn-press inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-brand to-primary-container py-3 text-xs font-bold text-white shadow-lg shadow-indigo-brand/25 disabled:opacity-50"
        >
          <CloudDownload className="w-4 h-4" />
          {prefetching ? '正在拉取核心到 NAS（请稍候）...' : '一键预下载全平台核心到 NAS 本地'}
        </button>

        {msg && <div className="font-label text-[11px] text-secondary text-center">{msg}</div>}

        <div className="divide-y divide-outline-variant/20 rounded-xl bg-surface-container-lowest/70 overflow-hidden">
          {nasCores.map((c) => {
            const ready = c.jsCached && c.wasmCached;
            return (
              <div key={c.id} className="flex items-center justify-between px-3.5 py-2.5 text-xs">
                <div>
                  <div className="font-semibold text-on-surface">{c.name}</div>
                  <div className="font-label text-[10px] text-outline">
                    {ready ? `NAS 已缓存 · ${formatBytes(c.totalBytes)}` : '按需首次游玩自动缓存'}
                  </div>
                </div>
                {ready ? (
                  <span className="inline-flex items-center gap-1 font-label text-[11px] text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" /> 就绪
                  </span>
                ) : (
                  <button
                    disabled={prefetching}
                    onClick={async () => {
                      setPrefetching(true);
                      await api.prefetchCores([c.id]);
                      await refresh();
                      setPrefetching(false);
                    }}
                    className="rounded-lg bg-surface-container-high px-2.5 py-1 text-[11px] text-secondary font-semibold"
                  >
                    缓存
                  </button>
                )}
              </div>
            );
          })}
        </div>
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
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    if (!adminUnlocked) return;
    const [bRes, rRes] = await Promise.all([
      api.listBios().catch(() => ({ files: [] })),
      api.adminListRooms().catch(() => ({ rooms: [] })),
    ]);
    setBiosFiles(bRes.files || []);
    setRooms(rRes.rooms || []);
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
        <button
          onClick={async () => {
            const res = await api.scanLibrary();
            setNotice(`扫描完成：发现 ${res.totalScanned} 个 ROM，新增入库 ${res.added} 款`);
            onLibraryChanged();
          }}
          className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-indigo-brand px-4 py-2.5 text-xs font-bold text-white"
        >
          <FolderSync className="w-4 h-4" />
          立即重新扫描 NAS ROM 目录
        </button>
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
        <h3 className="font-headline text-sm font-bold text-on-surface">当前活跃联机房间 ({rooms.length})</h3>
        {rooms.length === 0 ? (
          <div className="text-xs text-outline">暂无活跃房间</div>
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
                className="rounded-lg bg-error-container/60 px-2.5 py-1 text-error font-semibold"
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
