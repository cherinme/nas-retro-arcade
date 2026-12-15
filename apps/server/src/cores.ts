import fs from 'node:fs';
import path from 'node:path';
import { CORES, type CoreCacheInfo } from '@retro-arcade/shared';

const UPSTREAM_MIRRORS = [
  'https://cdn.jsdelivr.net/gh/arianrhodsandlot/retroarch-emscripten-build@v1.22.2/retroarch',
  'https://fastly.jsdelivr.net/gh/arianrhodsandlot/retroarch-emscripten-build@v1.22.2/retroarch',
  'https://gcore.jsdelivr.net/gh/arianrhodsandlot/retroarch-emscripten-build@v1.22.2/retroarch',
];

const inflight = new Map<string, Promise<Buffer>>();

export function isValidCoreFileName(fileName: string): { coreId: string; ext: 'js' | 'wasm' } | null {
  const m = /^([a-z0-9_]+)\.(js|wasm)$/.exec(fileName);
  if (!m) return null;
  const [, coreId, ext] = m;
  if (!CORES[coreId]) return null;
  return { coreId, ext: ext as 'js' | 'wasm' };
}

export async function getOrFetchCoreFile(coresDir: string, fileName: string): Promise<Buffer> {
  const parsed = isValidCoreFileName(fileName);
  if (!parsed) throw new Error('Invalid core filename');

  const localPath = path.join(coresDir, fileName);
  if (fs.existsSync(localPath)) {
    return fs.readFileSync(localPath);
  }

  const existingPromise = inflight.get(fileName);
  if (existingPromise) return existingPromise;

  const task = (async () => {
    const upstreamFile = `${parsed.coreId}_libretro.${parsed.ext}`;
    let lastError: unknown = null;

    for (const base of UPSTREAM_MIRRORS) {
      const url = `${base}/${upstreamFile}`;
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(45_000) });
        if (!res.ok) {
          lastError = new Error(`HTTP ${res.status} from ${base}`);
          continue;
        }
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.byteLength < 1024) {
          lastError = new Error(`Core file too small (${buf.byteLength} bytes)`);
          continue;
        }
        fs.mkdirSync(coresDir, { recursive: true });
        const tmp = `${localPath}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, buf);
        fs.renameSync(tmp, localPath);
        return buf;
      } catch (err) {
        lastError = err;
      }
    }

    throw new Error(`无法下载模拟器核心 ${fileName}：${String(lastError)}`);
  })();

  inflight.set(fileName, task);
  try {
    return await task;
  } finally {
    inflight.delete(fileName);
  }
}

export function listCoreCacheStatus(coresDir: string): CoreCacheInfo[] {
  return Object.values(CORES).map((core) => {
    const jsPath = path.join(coresDir, `${core.id}.js`);
    const wasmPath = path.join(coresDir, `${core.id}.wasm`);
    const jsCached = fs.existsSync(jsPath);
    const wasmCached = fs.existsSync(wasmPath);
    const totalBytes =
      (jsCached ? fs.statSync(jsPath).size : 0) + (wasmCached ? fs.statSync(wasmPath).size : 0);
    return {
      id: core.id,
      name: core.name,
      jsCached,
      wasmCached,
      totalBytes,
    };
  });
}
