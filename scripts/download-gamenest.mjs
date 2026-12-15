#!/usr/bin/env node
/**
 * Download & prepare the pinned GameNest (Apache-2.0, 42 LAN board/card/mahjong/party games + 41 AI bots)
 * runtime into a self-contained directory mounted under `/gamenest/` inside NAS Retro Arcade.
 *
 * Works in Docker builds, GitHub Actions Android APK builds, and local dev (pure Node.js, zero external tar CLI).
 * Supports China domestic mirrors automatically if direct GitHub tarball is slow/unreachable.
 *
 * Usage:
 *   node scripts/download-gamenest.mjs [outDir]
 *   node scripts/download-gamenest.mjs --from-dir /path/to/extracted/GameNest [outDir]
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const GAMENEST_COMMIT = '2b3502e30592a348dcc3735764a4bab578137bba';
const PATCH_VERSION = 3;

const TARBALL_URLS = [
  process.env.GAMENEST_TARBALL_URL || '',
  `https://codeload.github.com/absswds/GameNest/tar.gz/${GAMENEST_COMMIT}`,
  `https://gh-proxy.com/https://github.com/absswds/GameNest/archive/${GAMENEST_COMMIT}.tar.gz`,
  `https://ghfast.top/https://github.com/absswds/GameNest/archive/${GAMENEST_COMMIT}.tar.gz`,
].filter(Boolean);

const INCLUDE_SINGLES = new Set(['server.js', 'startup-port.js', 'LICENSE', 'NOTICE']);
const INCLUDE_PREFIXES = ['games/', 'bots/', 'lang/', 'public/'];

function shouldInclude(relPath) {
  if (!relPath || relPath.includes('..')) return false;
  if (INCLUDE_SINGLES.has(relPath)) return true;
  return INCLUDE_PREFIXES.some((p) => relPath.startsWith(p));
}

function parseOctal(buf, start, len) {
  const str = buf.subarray(start, start + len).toString('ascii').replace(/\0.*$/, '').trim();
  return str ? parseInt(str, 8) : 0;
}

function extractTarGzToDir(gzBuffer, outDir) {
  const tar = zlib.gunzipSync(gzBuffer);
  let offset = 0;
  let paxPath = null;
  let longName = null;
  let written = 0;
  let totalBytes = 0;

  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    // Two zero blocks signal end of archive
    let allZero = true;
    for (let i = 0; i < 512; i++) {
      if (header[i] !== 0) {
        allZero = false;
        break;
      }
    }
    if (allZero) break;

    const rawName = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
    const typeFlag = String.fromCharCode(header[156] || 48);
    const size = parseOctal(header, 124, 12);
    offset += 512;

    const data = tar.subarray(offset, offset + size);
    const padded = Math.ceil(size / 512) * 512;
    offset += padded;

    if (typeFlag === 'L') {
      longName = data.toString('utf8').replace(/\0.*$/, '');
      continue;
    }
    if (typeFlag === 'x' || typeFlag === 'g') {
      const txt = data.toString('utf8');
      const m = txt.match(/\d+ path=([^\n]+)/);
      if (m && typeFlag === 'x') paxPath = m[1];
      continue;
    }

    const fullPath = paxPath || longName || (prefix ? `${prefix}/${rawName}` : rawName);
    paxPath = null;
    longName = null;

    if (typeFlag !== '0' && typeFlag !== '\0') continue;

    // Strip top-level directory (`GameNest-<sha>/...`)
    const slashIdx = fullPath.indexOf('/');
    if (slashIdx === -1) continue;
    const relPath = fullPath.slice(slashIdx + 1);
    if (!shouldInclude(relPath)) continue;

    const dest = path.join(outDir, relPath);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, data);
    written++;
    totalBytes += data.length;
  }

  return { written, totalBytes };
}

function copyRuntimeFromLocalDir(srcDir, outDir) {
  let written = 0;
  let totalBytes = 0;
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const rel = path.relative(srcDir, full).replace(/\\/g, '/');
      if (entry.isDirectory()) {
        if (INCLUDE_PREFIXES.some((p) => p.startsWith(rel + '/') || (rel + '/').startsWith(p))) {
          walk(full);
        }
      } else if (shouldInclude(rel)) {
        const dest = path.join(outDir, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        const buf = fs.readFileSync(full);
        fs.writeFileSync(dest, buf);
        written++;
        totalBytes += buf.length;
      }
    }
  }
  walk(srcDir);
  return { written, totalBytes };
}

function replaceExact(content, search, replacement, label) {
  if (!content.includes(search)) {
    throw new Error(`[download-gamenest] Expected snippet not found in ${label}: ${search.slice(0, 80)}`);
  }
  return content.split(search).join(replacement);
}

function writeNraBridgeScript(outDir) {
  const bridgeJs = `// NAS Retro Arcade <-> GameNest bridge (injected for /gamenest/ mount)
(function (root) {
  // 1. Sync NAS Retro Arcade player nickname & avatar into GameNest localStorage
  try {
    var raw = root.localStorage && root.localStorage.getItem('nra_player_profile');
    if (raw) {
      var prof = JSON.parse(raw);
      if (prof && typeof prof.nickname === 'string' && prof.nickname.trim()) {
        var nick = prof.nickname.trim().slice(0, 8);
        if (!root.localStorage.getItem('gn_name')) {
          root.localStorage.setItem('gn_name', nick);
        }
      }
      if (prof && typeof prof.avatar === 'string' && prof.avatar.trim()) {
        var av = prof.avatar.trim().slice(0, 4);
        if (!root.localStorage.getItem('gn_avatar')) {
          root.localStorage.setItem('gn_avatar', av);
        }
      }
    }
    // Default GameNest theme to dark so it matches NAS Retro Arcade Obsidian CRT UI
    if (root.localStorage && !root.localStorage.getItem('gn_theme')) {
      root.localStorage.setItem('gn_theme', 'dark');
    }
  } catch (e) {}

  // 2. Automatically attach NAS Retro Arcade unlock token header on /gamenest/ fetches
  if (typeof root.fetch === 'function') {
    var origFetch = root.fetch.bind(root);
    root.fetch = function (input, init) {
      try {
        var url = typeof input === 'string' ? input : (input && input.url) || '';
        if (url.indexOf('/gamenest/') === 0 || url.indexOf(root.location.origin + '/gamenest/') === 0) {
          var tok = '';
          try { tok = root.localStorage.getItem('nra_unlock_token') || ''; } catch (e) {}
          if (tok) {
            var nextInit = Object.assign({}, init || {});
            var hdrs = new Headers(nextInit.headers || (typeof input !== 'string' && input.headers) || undefined);
            if (!hdrs.has('x-unlock-token')) hdrs.set('x-unlock-token', tok);
            nextInit.headers = hdrs;
            nextInit.credentials = 'include';
            return origFetch(input, nextInit);
          }
        }
      } catch (e) {}
      return origFetch(input, init);
    };
  }

  // 3. Notify parent NAS Retro Arcade shell of current GameNest page/game/room for BGM & fullscreen
  function notifyParent(payload) {
    try {
      if (root.parent && root.parent !== root) {
        root.parent.postMessage(Object.assign({ type: 'gamenest:state' }, payload), '*');
      }
    } catch (e) {}
  }

  root.__nraBridgeNotify = notifyParent;

  // Report initial page state
  var isGamePage = root.location && root.location.pathname.indexOf('game.html') !== -1;
  if (isGamePage) {
    var game = null;
    var roomId = null;
    try {
      var saved = JSON.parse(root.localStorage.getItem('gn_session') || 'null');
      if (saved) {
        game = saved.game || null;
        roomId = saved.roomId || null;
      }
    } catch (e) {}
    notifyParent({ page: 'game', game: game, roomId: roomId });
  } else {
    notifyParent({ page: 'lobby', game: null, roomId: null });
  }

  // Allow parent to query or sync profile live
  root.addEventListener('message', function (ev) {
    var d = ev && ev.data;
    if (!d || typeof d !== 'object') return;
    if (d.type === 'nra:sync-profile') {
      try {
        if (d.nickname) root.localStorage.setItem('gn_name', String(d.nickname).trim().slice(0, 8));
        if (d.avatar) root.localStorage.setItem('gn_avatar', String(d.avatar).trim().slice(0, 4));
      } catch (e) {}
    } else if (d.type === 'nra:exit-to-lobby') {
      if (root.location.pathname.indexOf('game.html') !== -1) {
        root.location.replace('/gamenest/');
      }
    }
  });
})(window);
`;
  fs.writeFileSync(path.join(outDir, 'public/js/nra-bridge.js'), bridgeJs, 'utf8');
}

function applyMountPatches(outDir) {
  writeNraBridgeScript(outDir);

  // 1. public/index.html
  {
    const p = path.join(outDir, 'public/index.html');
    let html = fs.readFileSync(p, 'utf8');
    html = replaceExact(html, 'href="/favicon.svg"', 'href="/gamenest/favicon.svg"', 'public/index.html');
    html = replaceExact(html, 'href="/style.css"', 'href="/gamenest/style.css"', 'public/index.html');
    html = replaceExact(
      html,
      '<script src="/js/theme.js"></script>',
      '<script src="/gamenest/js/nra-bridge.js"></script>\n<script src="/gamenest/js/theme.js"></script>',
      'public/index.html'
    );
    html = html.split('src="/js/').join('src="/gamenest/js/');
    html = replaceExact(
      html,
      `function getSocketURL() {\n  const protocol = location.protocol === 'https:' ? 'wss://' : 'ws://';\n  return protocol + location.host;\n}`,
      `function getSocketURL() {\n  const protocol = location.protocol === 'https:' ? 'wss://' : 'ws://';\n  var tok = '';\n  try { tok = localStorage.getItem('nra_unlock_token') || ''; } catch (e) {}\n  return protocol + location.host + '/gamenest/ws' + (tok ? '?unlock=' + encodeURIComponent(tok) : '');\n}`,
      'public/index.html getSocketURL'
    );
    html = html.split("location.replace('/game.html')").join("location.replace('/gamenest/game.html')");
    html = html.split("location.href = '/game.html'").join("location.href = '/gamenest/game.html'");
    html = replaceExact(html, "fetch('/api/rooms')", "fetch('/gamenest/api/rooms')", 'public/index.html rooms');
    html = replaceExact(html, "fetch('/api/room-exists/'", "fetch('/gamenest/api/room-exists/'", 'public/index.html room-exists');
    fs.writeFileSync(p, html, 'utf8');
  }

  // 2. public/game.html
  {
    const p = path.join(outDir, 'public/game.html');
    let html = fs.readFileSync(p, 'utf8');
    html = replaceExact(html, 'href="/favicon.svg"', 'href="/gamenest/favicon.svg"', 'public/game.html');
    html = replaceExact(html, 'href="/style.css"', 'href="/gamenest/style.css"', 'public/game.html');
    html = replaceExact(
      html,
      '<script src="/js/session-store.js"></script>',
      '<script src="/gamenest/js/nra-bridge.js"></script>\n<script src="/gamenest/js/session-store.js"></script>',
      'public/game.html'
    );
    html = html.split('src="/js/').join('src="/gamenest/js/');
    fs.writeFileSync(p, html, 'utf8');
  }

  // 3. public/js/game-catalog.js
  {
    const p = path.join(outDir, 'public/js/game-catalog.js');
    let js = fs.readFileSync(p, 'utf8');
    js = js.split("'/assets/game-covers/").join("'/gamenest/assets/game-covers/");
    fs.writeFileSync(p, js, 'utf8');
  }

  // 4. public/js/renderers/mahjong-3d.js
  {
    const p = path.join(outDir, 'public/js/renderers/mahjong-3d.js');
    let js = fs.readFileSync(p, 'utf8');
    js = replaceExact(js, "import('/vendor/three.module.min.js')", "import('/gamenest/vendor/three.module.min.js')", 'mahjong-3d.js three');
    js = replaceExact(js, "var TILE_IMG_BASE = '/assets/mahjong-tiles/';", "var TILE_IMG_BASE = '/gamenest/assets/mahjong-tiles/';", 'mahjong-3d.js tiles');
    fs.writeFileSync(p, js, 'utf8');
  }

  // 5. public/js/renderers/suikabattle.js
  {
    const p = path.join(outDir, 'public/js/renderers/suikabattle.js');
    let js = fs.readFileSync(p, 'utf8');
    js = replaceExact(js, "script.src = '/vendor/matter.min.js';", "script.src = '/gamenest/vendor/matter.min.js';", 'suikabattle.js matter');
    fs.writeFileSync(p, js, 'utf8');
  }

  // 6. public/js/room-client.js
  {
    const p = path.join(outDir, 'public/js/room-client.js');
    let js = fs.readFileSync(p, 'utf8');
    js = replaceExact(
      js,
      `  function getSocketURL() {\n    const protocol = location.protocol === 'https:' ? 'wss://' : 'ws://';\n    return protocol + location.host;\n  }`,
      `  function getSocketURL() {\n    const protocol = location.protocol === 'https:' ? 'wss://' : 'ws://';\n    var tok = '';\n    try { tok = localStorage.getItem('nra_unlock_token') || ''; } catch (e) {}\n    return protocol + location.host + '/gamenest/ws' + (tok ? '?unlock=' + encodeURIComponent(tok) : '');\n  }`,
      'room-client.js getSocketURL'
    );
    js = js.split("window.location.replace('/?roomExpired=1')").join("window.location.replace('/gamenest/?roomExpired=1')");
    js = js.split("window.location.replace('/?kicked=1')").join("window.location.replace('/gamenest/?kicked=1')");
    js = js.split("window.location.replace('/')").join("window.location.replace('/gamenest/')");
    js = replaceExact(js, "fetch('/api/share-url?room='", "fetch('/gamenest/api/share-url?room='", 'room-client.js share-url');
    js = replaceExact(
      js,
      "if (el.qrImage && roomId) el.qrImage.src = '/qr?room=' + roomId;",
      "if (el.qrImage && roomId) { var _tok = ''; try { _tok = localStorage.getItem('nra_unlock_token') || ''; } catch (e) {} el.qrImage.src = '/gamenest/qr?room=' + encodeURIComponent(roomId) + (_tok ? '&unlock=' + encodeURIComponent(_tok) : ''); }",
      'room-client.js qrImage'
    );
    // Notify parent shell whenever shared shell updates (game name, roomId, phase)
    js = replaceExact(
      js,
      `  function updateSharedShell() {\n    setText('activeGameName', gameInfo.name);`,
      `  function updateSharedShell() {\n    if (typeof window.__nraBridgeNotify === 'function') { window.__nraBridgeNotify({ page: 'game', game: game, gameName: gameInfo && gameInfo.name, roomId: roomId, phase: roomPhase }); }\n    setText('activeGameName', gameInfo.name);`,
      'room-client.js bridge notify'
    );
    fs.writeFileSync(p, js, 'utf8');
  }
}

async function fetchTarball() {
  let lastErr = null;
  for (const url of TARBALL_URLS) {
    try {
      console.log(`[download-gamenest] Downloading ${url} ...`);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 90_000);
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': 'nas-retro-arcade-builder' },
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 1_000_000) throw new Error(`Unexpected small payload: ${buf.length} bytes`);
      console.log(`[download-gamenest] Downloaded ${(buf.length / 1024 / 1024).toFixed(2)} MB`);
      return buf;
    } catch (err) {
      lastErr = err;
      console.warn(`[download-gamenest] Mirror failed (${url}): ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  throw new Error(`All GameNest download sources failed: ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`);
}

async function main() {
  const args = process.argv.slice(2);
  let fromDir = '';
  let outDirArg = '';
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--from-dir' && args[i + 1]) {
      fromDir = path.resolve(args[++i]);
    } else if (!args[i].startsWith('-')) {
      outDirArg = args[i];
    }
  }

  const outDir = path.resolve(outDirArg || 'bundled-gamenest');
  const manifestPath = path.join(outDir, '.gamenest-manifest.json');

  if (fs.existsSync(manifestPath)) {
    try {
      const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      if (m.commit === GAMENEST_COMMIT && m.patchVersion === PATCH_VERSION && fs.existsSync(path.join(outDir, 'server.js'))) {
        console.log(`[download-gamenest] Already prepared (${m.fileCount} files, commit ${m.commit.slice(0, 7)}) at ${outDir}`);
        return;
      }
    } catch {
      // rebuild cleanly
    }
  }

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  let stats;
  if (fromDir && fs.existsSync(path.join(fromDir, 'server.js'))) {
    console.log(`[download-gamenest] Copying runtime from local checkout ${fromDir} ...`);
    stats = copyRuntimeFromLocalDir(fromDir, outDir);
  } else {
    const gz = await fetchTarball();
    stats = extractTarGzToDir(gz, outDir);
  }

  applyMountPatches(outDir);

  const manifest = {
    source: 'https://github.com/absswds/GameNest',
    license: 'Apache-2.0',
    commit: GAMENEST_COMMIT,
    patchVersion: PATCH_VERSION,
    fileCount: stats.written + 1,
    totalBytes: stats.totalBytes,
    preparedAt: new Date().toISOString(),
  };
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  console.log(
    `[download-gamenest] Ready at ${outDir}: ${manifest.fileCount} files (${(stats.totalBytes / 1024 / 1024).toFixed(2)} MB), patched for /gamenest/ mount.`
  );
}

main().catch((err) => {
  console.error('[download-gamenest] FAILED:', err);
  process.exit(1);
});
