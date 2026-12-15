import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { CORES, type CoreCacheInfo, type CoreMirrorOption } from '@retro-arcade/shared';

const CORE_VERSION = 'v1.22.2';

export const CORE_MIRRORS: CoreMirrorOption[] = [
  {
    id: 'jsdmirror-cn',
    label: 'jsdMirror 国内镜像（推荐）',
    region: 'cn',
    baseUrl: `https://cdn.jsdmirror.com/gh/arianrhodsandlot/retroarch-emscripten-build@${CORE_VERSION}/retroarch`,
  },
  {
    id: 'ghproxy-cn',
    label: 'gh-proxy 国内 GitHub 加速',
    region: 'cn',
    baseUrl: `https://gh-proxy.com/https://raw.githubusercontent.com/arianrhodsandlot/retroarch-emscripten-build/${CORE_VERSION}/retroarch`,
  },
  {
    id: 'ghfast-cn',
    label: 'ghfast 国内 GitHub 加速',
    region: 'cn',
    baseUrl: `https://ghfast.top/https://raw.githubusercontent.com/arianrhodsandlot/retroarch-emscripten-build/${CORE_VERSION}/retroarch`,
  },
  {
    id: 'onmicrosoft-cn',
    label: 'OnMicrosoft 国内 jsDelivr 反代',
    region: 'cn',
    baseUrl: `https://jsd.onmicrosoft.cn/gh/arianrhodsandlot/retroarch-emscripten-build@${CORE_VERSION}/retroarch`,
  },
  {
    id: 'gcore',
    label: 'jsDelivr GCore 节点',
    region: 'global',
    baseUrl: `https://gcore.jsdelivr.net/gh/arianrhodsandlot/retroarch-emscripten-build@${CORE_VERSION}/retroarch`,
  },
  {
    id: 'testingcf',
    label: 'jsDelivr Cloudflare 节点',
    region: 'global',
    baseUrl: `https://testingcf.jsdelivr.net/gh/arianrhodsandlot/retroarch-emscripten-build@${CORE_VERSION}/retroarch`,
  },
  {
    id: 'fastly',
    label: 'jsDelivr Fastly 节点',
    region: 'global',
    baseUrl: `https://fastly.jsdelivr.net/gh/arianrhodsandlot/retroarch-emscripten-build@${CORE_VERSION}/retroarch`,
  },
  {
    id: 'jsdelivr',
    label: 'jsDelivr 官方源',
    region: 'global',
    baseUrl: `https://cdn.jsdelivr.net/gh/arianrhodsandlot/retroarch-emscripten-build@${CORE_VERSION}/retroarch`,
  },
];

const inflight = new Map<string, Promise<{ js: Buffer; wasm: Buffer }>>();

export function isValidCoreFileName(fileName: string): { coreId: string; ext: 'js' | 'wasm' } | null {
  const m = /^([a-z0-9_]+)\.(js|wasm)$/.exec(fileName);
  if (!m) return null;
  const [, coreId, ext] = m;
  if (!CORES[coreId]) return null;
  return { coreId, ext: ext as 'js' | 'wasm' };
}

/**
 * Pure Node.js zero-dependency ZIP extractor (supports Store=0 & Deflate=8 via built-in node:zlib).
 * Works identically on Node 24 Docker AND Node 18 Android nodejs-mobile.
 */
export function extractCoreFromZip(zipBuf: Buffer): { js: Buffer; wasm: Buffer } {
  // Locate End of Central Directory record (0x06054b50)
  let eocdOffset = -1;
  const minOffset = Math.max(0, zipBuf.length - 65557);
  for (let i = zipBuf.length - 22; i >= minOffset; i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('无效的核心 ZIP 压缩包（缺少 EOCD 尾标）');
  }

  const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10);
  const cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);

  let js: Buffer | null = null;
  let wasm: Buffer | null = null;
  let cursor = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > zipBuf.length || zipBuf.readUInt32LE(cursor) !== 0x02014b50) {
      break;
    }
    const compressionMethod = zipBuf.readUInt16LE(cursor + 10);
    const compressedSize = zipBuf.readUInt32LE(cursor + 20);
    const nameLen = zipBuf.readUInt16LE(cursor + 28);
    const extraLen = zipBuf.readUInt16LE(cursor + 30);
    const commentLen = zipBuf.readUInt16LE(cursor + 32);
    const localHeaderOffset = zipBuf.readUInt32LE(cursor + 42);
    const entryName = zipBuf.toString('utf8', cursor + 46, cursor + 46 + nameLen);
    cursor += 46 + nameLen + extraLen + commentLen;

    const wantJs = entryName.endsWith('.js');
    const wantWasm = entryName.endsWith('.wasm');
    if (!wantJs && !wantWasm) continue;

    if (localHeaderOffset + 30 > zipBuf.length || zipBuf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      continue;
    }
    const lNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
    const lExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    const compressedSlice = zipBuf.subarray(dataStart, dataStart + compressedSize);

    let extracted: Buffer;
    if (compressionMethod === 0) {
      extracted = Buffer.from(compressedSlice);
    } else if (compressionMethod === 8) {
      extracted = zlib.inflateRawSync(compressedSlice);
    } else {
      throw new Error(`不支持的 ZIP 压缩算法: ${compressionMethod}`);
    }

    if (wantJs) js = extracted;
    if (wantWasm) wasm = extracted;
  }

  if (!js || !wasm) {
    throw new Error('核心压缩包中缺少 .js 或 .wasm 文件');
  }
  return { js, wasm };
}

function atomicWrite(dest: string, buf: Buffer): void {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, dest);
}

function buildMirrorOrder(preferredMirror?: string): string[] {
  const urls: string[] = [];
  const envUrl = (process.env.CORE_MIRROR_URL || '').trim().replace(/\/+$/, '');

  if (preferredMirror && preferredMirror.trim()) {
    const trimmed = preferredMirror.trim();
    if (/^https?:\/\//i.test(trimmed)) {
      urls.push(trimmed.replace(/\/+$/, ''));
    } else {
      const matched = CORE_MIRRORS.find((m) => m.id === trimmed);
      if (matched) urls.push(matched.baseUrl);
    }
  }
  if (envUrl && !urls.includes(envUrl)) {
    urls.push(envUrl);
  }
  for (const m of CORE_MIRRORS) {
    if (!urls.includes(m.baseUrl)) urls.push(m.baseUrl);
  }
  return urls;
}

export async function ensureCoreExtracted(
  coresDir: string,
  bundledCoresDir: string,
  coreId: string,
  preferredMirror?: string
): Promise<{ js: Buffer; wasm: Buffer; source: 'cache' | 'bundled' | 'mirror' }> {
  if (!CORES[coreId]) throw new Error(`不支持的模拟器核心: ${coreId}`);

  const jsPath = path.join(coresDir, `${coreId}.js`);
  const wasmPath = path.join(coresDir, `${coreId}.wasm`);

  // Tier 1: Already extracted in local /data/cores/
  if (fs.existsSync(jsPath) && fs.existsSync(wasmPath)) {
    return {
      js: fs.readFileSync(jsPath),
      wasm: fs.readFileSync(wasmPath),
      source: 'cache',
    };
  }

  // Tier 2: Pre-bundled inside Docker image (/app/bundled-cores/) or Android APK assets (100% offline!)
  const bundledZipPath = path.join(bundledCoresDir, `${coreId}_libretro.zip`);
  if (fs.existsSync(bundledZipPath)) {
    const zipBuf = fs.readFileSync(bundledZipPath);
    const extracted = extractCoreFromZip(zipBuf);
    try {
      atomicWrite(jsPath, extracted.js);
      atomicWrite(wasmPath, extracted.wasm);
    } catch {
      // Serve directly from memory even if /data/cores is read-only
    }
    return { ...extracted, source: 'bundled' };
  }

  // Tier 3: Download {core}_libretro.zip from China domestic / global mirror fallback chain
  const existingPromise = inflight.get(coreId);
  if (existingPromise) {
    const res = await existingPromise;
    return { ...res, source: 'mirror' };
  }

  const task = (async () => {
    const zipFileName = `${coreId}_libretro.zip`;
    const mirrors = buildMirrorOrder(preferredMirror);
    let lastError: unknown = null;

    for (const base of mirrors) {
      const url = `${base}/${zipFileName}`;
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
        if (!res.ok) {
          lastError = new Error(`HTTP ${res.status} (${base})`);
          continue;
        }
        const zipBuf = Buffer.from(await res.arrayBuffer());
        if (zipBuf.byteLength < 50_000) {
          lastError = new Error(`核心压缩包过小 (${zipBuf.byteLength} bytes)`);
          continue;
        }
        const extracted = extractCoreFromZip(zipBuf);
        atomicWrite(jsPath, extracted.js);
        atomicWrite(wasmPath, extracted.wasm);
        return extracted;
      } catch (err) {
        lastError = err;
      }
    }

    throw new Error(`无法下载模拟器核心 ${coreId}（已尝试全部国内/海外镜像源）：${String(lastError)}`);
  })();

  inflight.set(coreId, task);
  try {
    const extracted = await task;
    return { ...extracted, source: 'mirror' };
  } finally {
    inflight.delete(coreId);
  }
}

export async function getOrFetchCoreFile(
  coresDir: string,
  bundledCoresDir: string,
  fileName: string,
  preferredMirror?: string
): Promise<Buffer> {
  const parsed = isValidCoreFileName(fileName);
  if (!parsed) throw new Error('Invalid core filename');

  const localPath = path.join(coresDir, fileName);
  if (fs.existsSync(localPath)) {
    return fs.readFileSync(localPath);
  }

  const { js, wasm } = await ensureCoreExtracted(coresDir, bundledCoresDir, parsed.coreId, preferredMirror);
  return parsed.ext === 'js' ? js : wasm;
}

export function listCoreCacheStatus(coresDir: string, bundledCoresDir: string): CoreCacheInfo[] {
  return Object.values(CORES).map((core) => {
    const jsPath = path.join(coresDir, `${core.id}.js`);
    const wasmPath = path.join(coresDir, `${core.id}.wasm`);
    const bundledZipPath = path.join(bundledCoresDir, `${core.id}_libretro.zip`);
    const jsCached = fs.existsSync(jsPath);
    const wasmCached = fs.existsSync(wasmPath);
    const bundled = fs.existsSync(bundledZipPath);
    const extractedBytes =
      (jsCached ? fs.statSync(jsPath).size : 0) + (wasmCached ? fs.statSync(wasmPath).size : 0);
    const totalBytes = extractedBytes > 0 ? extractedBytes : bundled ? fs.statSync(bundledZipPath).size : 0;
    return {
      id: core.id,
      name: core.name,
      jsCached,
      wasmCached,
      bundled,
      totalBytes,
    };
  });
}
