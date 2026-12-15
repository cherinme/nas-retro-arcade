#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const CORE_VERSION = 'v1.22.2';
const CORE_IDS = [
  'fceumm',
  'nestopia',
  'snes9x',
  'gambatte',
  'mgba',
  'genesis_plus_gx',
  'fbneo',
  'mame2003_plus',
  'pcsx_rearmed',
];

const MIRRORS = [
  ...(process.env.CORE_MIRROR_URL ? [process.env.CORE_MIRROR_URL.replace(/\/+$/, '')] : []),
  `https://cdn.jsdelivr.net/gh/arianrhodsandlot/retroarch-emscripten-build@${CORE_VERSION}/retroarch`,
  `https://fastly.jsdelivr.net/gh/arianrhodsandlot/retroarch-emscripten-build@${CORE_VERSION}/retroarch`,
  `https://gcore.jsdelivr.net/gh/arianrhodsandlot/retroarch-emscripten-build@${CORE_VERSION}/retroarch`,
  `https://cdn.jsdmirror.com/gh/arianrhodsandlot/retroarch-emscripten-build@${CORE_VERSION}/retroarch`,
  `https://gh-proxy.com/https://raw.githubusercontent.com/arianrhodsandlot/retroarch-emscripten-build/${CORE_VERSION}/retroarch`,
  `https://ghfast.top/https://raw.githubusercontent.com/arianrhodsandlot/retroarch-emscripten-build/${CORE_VERSION}/retroarch`,
  `https://jsd.onmicrosoft.cn/gh/arianrhodsandlot/retroarch-emscripten-build@${CORE_VERSION}/retroarch`,
];

const targetDir = path.resolve(process.argv[2] || './bundled-cores');
fs.mkdirSync(targetDir, { recursive: true });

function isValidZip(buf) {
  return buf.byteLength > 50_000 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
}

async function downloadCore(coreId) {
  const fileName = `${coreId}_libretro.zip`;
  const dest = path.join(targetDir, fileName);
  if (fs.existsSync(dest)) {
    const existing = fs.readFileSync(dest);
    if (isValidZip(existing)) {
      console.log(`[cores] cached ${fileName} (${(existing.byteLength / 1024 / 1024).toFixed(2)} MB)`);
      return existing.byteLength;
    }
  }

  let lastErr = '';
  for (const base of MIRRORS) {
    const url = `${base}/${fileName}`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(90_000) });
      if (!res.ok) {
        lastErr = `HTTP ${res.status} (${base})`;
        continue;
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (!isValidZip(buf)) {
        lastErr = `Invalid zip (${buf.byteLength} bytes) from ${base}`;
        continue;
      }
      const tmp = `${dest}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, dest);
      console.log(`[cores] downloaded ${fileName} (${(buf.byteLength / 1024 / 1024).toFixed(2)} MB) from ${base}`);
      return buf.byteLength;
    } catch (err) {
      lastErr = `${err instanceof Error ? err.message : String(err)} (${base})`;
    }
  }
  throw new Error(`Failed downloading ${fileName}: ${lastErr}`);
}

async function main() {
  let totalBytes = 0;
  for (const id of CORE_IDS) {
    totalBytes += await downloadCore(id);
  }
  console.log(`[cores] ready: ${CORE_IDS.length} cores bundled in ${targetDir} (${(totalBytes / 1024 / 1024).toFixed(2)} MB)`);
}

main().catch((err) => {
  console.error('[cores] ERROR:', err.message);
  process.exit(1);
});
