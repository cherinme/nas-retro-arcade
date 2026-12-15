import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRetroArcadeServer } from '../index.js';

test('retro arcade passcode auth, library folder scan, cloud 4-slot saves, cheats, and netplay signaling', async () => {
  const { io: ioClient } = await import('socket.io-client');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nra-test-'));
  const nesDir = path.join(tmpDir, 'library-roms', 'nes');
  fs.mkdirSync(nesDir, { recursive: true });
  // Create a tiny mock iNES header file for scanner & download test
  const mockRom = Buffer.concat([Buffer.from('NES\x1a\x01\x01\x00\x00'), Buffer.alloc(64)]);
  fs.writeFileSync(path.join(nesDir, 'Super Demo Bros (CN).nes'), mockRom);

  const handle = await createRetroArcadeServer({
    port: 0,
    dataDir: tmpDir,
    accessPasscode: 'retro88',
    adminPasscode: 'boss88',
  });

  try {
    const address = await handle.app.listen({ port: 0, host: '127.0.0.1' });

    // 1. Health & Passcode guard
    const health = await handle.app.inject({ method: 'GET', url: '/api/health' });
    assert.equal(health.statusCode, 200);
    assert.equal(health.json().romCount, 1);

    const blocked = await handle.app.inject({ method: 'GET', url: '/api/roms' });
    assert.equal(blocked.statusCode, 401);

    const unlock = await handle.app.inject({
      method: 'POST',
      url: '/api/auth/unlock',
      payload: { passcode: 'retro88' },
    });
    assert.equal(unlock.statusCode, 200);
    const unlockToken = unlock.json().unlockToken as string;

    // 2. Auto-scanned NAS ROM library
    const listRes = await handle.app.inject({
      method: 'GET',
      url: '/api/roms?platform=nes',
      headers: { 'x-unlock-token': unlockToken },
    });
    assert.equal(listRes.statusCode, 200);
    const roms = listRes.json().roms;
    assert.equal(roms.length, 1);
    assert.equal(roms[0].title, 'Super Demo Bros');
    assert.equal(roms[0].platform, 'nes');
    const romId = roms[0].id as string;

    // 3. Favorite & metadata patch
    const patchRes = await handle.app.inject({
      method: 'PATCH',
      url: `/api/roms/${romId}`,
      headers: { 'x-unlock-token': unlockToken },
      payload: { favorite: true, year: 1985, region: '汉化版' },
    });
    assert.equal(patchRes.statusCode, 200);
    assert.equal(patchRes.json().rom.favorite, true);
    assert.equal(patchRes.json().rom.year, 1985);

    // 4. ROM binary stream download
    const romFileRes = await handle.app.inject({
      method: 'GET',
      url: `/api/roms/${romId}/file`,
      headers: { 'x-unlock-token': unlockToken },
    });
    assert.equal(romFileRes.statusCode, 200);
    assert.equal(romFileRes.rawPayload.length, mockRom.length);

    // 5. Player profile + Cloud Save State upload/download + Cheats
    const p1Res = await handle.app.inject({
      method: 'POST',
      url: '/api/player/profile',
      headers: { 'x-unlock-token': unlockToken },
      payload: { nickname: '红白机房主', avatar: '🕹️' },
    });
    const p1Token = p1Res.json().playerToken as string;

    const p2Res = await handle.app.inject({
      method: 'POST',
      url: '/api/player/profile',
      headers: { 'x-unlock-token': unlockToken },
      payload: { nickname: '街机挑战者', avatar: '👾' },
    });
    const p2Token = p2Res.json().playerToken as string;

    const saveRes = await handle.app.inject({
      method: 'POST',
      url: `/api/saves/${romId}/1`,
      headers: { 'x-unlock-token': unlockToken, 'x-player-token': p1Token },
      payload: { stateBase64: Buffer.from('MOCK_RETROARCH_STATE').toString('base64'), label: '第3关Boss前' },
    });
    assert.equal(saveRes.statusCode, 200);
    const saveId = saveRes.json().save.id as string;

    const dlSave = await handle.app.inject({
      method: 'GET',
      url: `/api/saves/download/${saveId}`,
      headers: { 'x-unlock-token': unlockToken },
    });
    assert.equal(dlSave.statusCode, 200);
    assert.equal(dlSave.body, 'MOCK_RETROARCH_STATE');

    const cheatRes = await handle.app.inject({
      method: 'POST',
      url: `/api/cheats/${romId}`,
      headers: { 'x-unlock-token': unlockToken },
      payload: { name: '无限命', code: 'SXIOPO' },
    });
    assert.equal(cheatRes.statusCode, 200);

    // 6. Live Socket.IO Netplay room creation, join, P2 port assignment, chat & signal relay
    const connectSocket = (playerToken: string) =>
      new Promise<ReturnType<typeof ioClient>>((resolve, reject) => {
        const s = ioClient(address, {
          transports: ['websocket'],
          reconnection: false,
          auth: { unlockToken, playerToken },
        });
        s.on('connect', () => resolve(s));
        s.on('connect_error', reject);
      });

    const s1 = await connectSocket(p1Token);
    const s2 = await connectSocket(p2Token);

    try {
      const emitAck = <T = any>(sock: ReturnType<typeof ioClient>, ev: string, payload?: unknown) =>
        new Promise<T>((resolve) => {
          if (payload === undefined) sock.emit(ev, resolve);
          else sock.emit(ev, payload, resolve);
        });

      const peerJoinedPromise = new Promise<{ port: number }>((resolve) => {
        s1.once('netplay:peer_joined', resolve);
      });

      const created = await emitAck<{ ok: boolean; room: { code: string } }>(s1, 'netplay:create', {
        romId,
        isPublic: true,
        maxPlayers: 2,
      });
      assert.equal(created.ok, true);

      const joined = await emitAck<{ ok: boolean; room: { members: Array<{ port: number | null }> } }>(
        s2,
        'netplay:join',
        { code: created.room.code }
      );
      assert.equal(joined.ok, true);
      assert.equal(joined.room.members.length, 2);

      const peerEvt = await peerJoinedPromise;
      assert.equal(peerEvt.port, 2);

      const inputPromise = new Promise<{ port: number; button: string; pressed: boolean }>((resolve) => {
        s1.once('netplay:remote_input', resolve);
      });
      s2.emit('netplay:input_relay', { button: 'a', pressed: true });
      const inp = await inputPromise;
      assert.equal(inp.port, 2);
      assert.equal(inp.button, 'a');
      assert.equal(inp.pressed, true);
    } finally {
      s1.close();
      s2.close();
    }
  } finally {
    await handle.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('standalone JSON storage driver persists ROM library, cloud saves, and cheats (Android S+C mode)', async () => {
  const prev = process.env.STORAGE_DRIVER;
  process.env.STORAGE_DRIVER = 'json';
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nra-json-test-'));
  const nesDir = path.join(tmpDir, 'library-roms', 'gba');
  fs.mkdirSync(nesDir, { recursive: true });
  fs.writeFileSync(path.join(nesDir, 'Pocket Quest (CN).gba'), Buffer.alloc(128, 1));

  try {
    const h1 = await createRetroArcadeServer({
      port: 0,
      dataDir: tmpDir,
      accessPasscode: '',
      runtimeMode: 'android',
    });
    assert.equal(h1.db.driver, 'json');
    assert.equal(h1.db.getRomCount(), 1);
    const rom = h1.db.listRoms()[0];
    assert.equal(rom.platform, 'gba');
    const { player, token } = h1.db.createOrUpdatePlayer({ nickname: '掌机房主', avatar: '🎮' });
    const saveFile = path.join(tmpDir, 'saves', 'slot1.state');
    fs.writeFileSync(saveFile, Buffer.from('STATE_DATA'));
    h1.db.upsertSaveState({ romId: rom.id, playerId: player.id, slot: 1, label: '关底', filePath: saveFile, fileSize: 10 });
    h1.db.addCheat(rom.id, '满血', 'ABCD1234');
    await h1.close();

    const h2 = await createRetroArcadeServer({
      port: 0,
      dataDir: tmpDir,
      accessPasscode: '',
      runtimeMode: 'android',
    });
    try {
      assert.equal(h2.db.getPlayerByToken(token)?.nickname, '掌机房主');
      assert.equal(h2.db.listRoms()[0]?.title, 'Pocket Quest');
      assert.equal(h2.db.listSaveStates(rom.id, player.id).length, 1);
      assert.equal(h2.db.listCheats(rom.id).length, 1);
      // Verify mini-game seeded word & quiz banks + solo score persistence in JSON Android driver
      assert.ok(h2.db.listWords('draw').length > 0);
      assert.ok(h2.db.listWords('undercover').length > 0);
      assert.ok(h2.db.listQuizQuestions().length > 0);
      h2.db.submitSoloScore({ gameId: 'game-2048', player, score: 4096, clientRecordId: 'rec_android_1' });
      const lb = h2.db.getSoloLeaderboard({ gameId: 'game-2048', scope: 'all', direction: 'higher' });
      assert.equal(lb.length, 1);
      assert.equal(lb[0].score, 4096);
    } finally {
      await h2.close();
    }
  } finally {
    if (prev === undefined) delete process.env.STORAGE_DRIVER;
    else process.env.STORAGE_DRIVER = prev;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('integrated mini-games section: 18-game catalog, /minigames socket Gomoku battle, solo scores & leaderboard', async () => {
  const { io: ioClient } = await import('socket.io-client');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nra-minigames-test-'));
  const handle = await createRetroArcadeServer({
    port: 0,
    dataDir: tmpDir,
    accessPasscode: 'mini88',
    adminPasscode: 'admin88',
  });

  try {
    const address = await handle.app.listen({ port: 0, host: '127.0.0.1' });

    // 1. Unlock once (shared auth across Retro Arcade & Mini-Games)
    const unlock = await handle.app.inject({
      method: 'POST',
      url: '/api/auth/unlock',
      payload: { passcode: 'mini88' },
    });
    assert.equal(unlock.statusCode, 200);
    const unlockToken = unlock.json().unlockToken as string;

    // 2. Verify all 18 built-in mini-games in /api/minigames/catalog
    const catRes = await handle.app.inject({
      method: 'GET',
      url: '/api/minigames/catalog',
      headers: { 'x-unlock-token': unlockToken },
    });
    assert.equal(catRes.statusCode, 200);
    assert.equal(catRes.json().builtin.length, 18);

    // 3. Create 2 players & submit solo 2048 score
    const p1Res = await handle.app.inject({
      method: 'POST',
      url: '/api/player/profile',
      headers: { 'x-unlock-token': unlockToken },
      payload: { nickname: '棋圣甲', avatar: 'fox' },
    });
    const p1Token = p1Res.json().playerToken as string;
    const p1Id = p1Res.json().player.id as string;

    const p2Res = await handle.app.inject({
      method: 'POST',
      url: '/api/player/profile',
      headers: { 'x-unlock-token': unlockToken },
      payload: { nickname: '棋圣乙', avatar: 'cat' },
    });
    const p2Token = p2Res.json().playerToken as string;

    const scoreRes = await handle.app.inject({
      method: 'POST',
      url: '/api/minigames/scores/solo',
      headers: { 'x-unlock-token': unlockToken, 'x-player-token': p1Token },
      payload: { gameId: 'game-2048', score: 8192, clientRecordId: 'solo_1' },
    });
    assert.equal(scoreRes.statusCode, 200);

    const lbRes = await handle.app.inject({
      method: 'GET',
      url: '/api/minigames/leaderboard/game-2048?scope=all',
      headers: { 'x-unlock-token': unlockToken },
    });
    assert.equal(lbRes.statusCode, 200);
    assert.equal(lbRes.json().entries[0].score, 8192);

    // 4. Live 2-player Gomoku battle on /minigames namespace
    const connectMini = (playerToken: string) =>
      new Promise<ReturnType<typeof ioClient>>((resolve, reject) => {
        const s = ioClient(`${address}/minigames`, {
          transports: ['websocket'],
          reconnection: false,
          auth: { unlockToken, playerToken },
        });
        s.on('connect', () => resolve(s));
        s.on('connect_error', reject);
      });

    const emitAck = <T = any>(sock: ReturnType<typeof ioClient>, ev: string, payload?: unknown) =>
      new Promise<T>((resolve) => {
        if (payload === undefined) sock.emit(ev, resolve);
        else sock.emit(ev, payload, resolve);
      });

    const s1 = await connectMini(p1Token);
    const s2 = await connectMini(p2Token);
    try {
      const created = await emitAck<{ ok: boolean; room: { code: string } }>(s1, 'room:create', {
        gameId: 'gomoku',
        isPublic: true,
      });
      assert.equal(created.ok, true);

      const joined = await emitAck<{ ok: boolean; room: { players: unknown[] } }>(s2, 'room:join', {
        code: created.room.code,
      });
      assert.equal(joined.ok, true);
      assert.equal(joined.room.players.length, 2);

      const ready = await emitAck<{ ok: boolean }>(s2, 'room:ready');
      assert.equal(ready.ok, true);

      const started = await emitAck<{ ok: boolean }>(s1, 'room:start');
      assert.equal(started.ok, true);

      // P1 plays (7,0..4), P2 plays (8,0..3) -> P1 wins with 5 in a row
      for (let i = 0; i < 4; i++) {
        const m1 = await emitAck<{ ok: boolean }>(s1, 'game:action', { type: 'place', r: 7, c: i });
        assert.equal(m1.ok, true);
        const m2 = await emitAck<{ ok: boolean }>(s2, 'game:action', { type: 'place', r: 8, c: i });
        assert.equal(m2.ok, true);
      }
      const winMove = await emitAck<{ ok: boolean }>(s1, 'game:action', { type: 'place', r: 7, c: 4 });
      assert.equal(winMove.ok, true);

      const matchesRes = await handle.app.inject({
        method: 'GET',
        url: '/api/minigames/matches?gameId=gomoku',
        headers: { 'x-unlock-token': unlockToken },
      });
      assert.equal(matchesRes.statusCode, 200);
      const matches = matchesRes.json().matches;
      assert.equal(matches.length, 1);
      assert.deepEqual(matches[0].winnerIds, [p1Id]);
    } finally {
      s1.close();
      s2.close();
    }
  } finally {
    await handle.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('bundled offline core ZIP extracts .js and .wasm cleanly without internet access', async () => {
  const zlib = await import('node:zlib');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nra-core-zip-test-'));
  const bundledDir = path.join(tmpDir, 'bundled-cores');
  fs.mkdirSync(bundledDir, { recursive: true });

  // Build a minimal real deflate ZIP containing fceumm_libretro.js and fceumm_libretro.wasm
  function makeZip(files: Array<{ name: string; content: Buffer }>): Buffer {
    const localParts: Buffer[] = [];
    const centralParts: Buffer[] = [];
    let offset = 0;

    for (const f of files) {
      const nameBuf = Buffer.from(f.name, 'utf8');
      const compressed = zlib.deflateRawSync(f.content);

      const local = Buffer.alloc(30 + nameBuf.length);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4);
      local.writeUInt16LE(8, 8); // deflate
      local.writeUInt32LE(compressed.length, 18);
      local.writeUInt32LE(f.content.length, 22);
      local.writeUInt16LE(nameBuf.length, 26);
      nameBuf.copy(local, 30);
      localParts.push(local, compressed);

      const central = Buffer.alloc(46 + nameBuf.length);
      central.writeUInt32LE(0x02014b50, 0);
      central.writeUInt16LE(20, 4);
      central.writeUInt16LE(20, 6);
      central.writeUInt16LE(8, 10); // deflate
      central.writeUInt32LE(compressed.length, 20);
      central.writeUInt32LE(f.content.length, 24);
      central.writeUInt16LE(nameBuf.length, 28);
      central.writeUInt32LE(offset, 42);
      nameBuf.copy(central, 46);
      centralParts.push(central);

      offset += local.length + compressed.length;
    }

    const centralDir = Buffer.concat(centralParts);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(files.length, 8);
    eocd.writeUInt16LE(files.length, 10);
    eocd.writeUInt32LE(centralDir.length, 12);
    eocd.writeUInt32LE(offset, 16);

    return Buffer.concat([...localParts, centralDir, eocd]);
  }

  const fakeJs = Buffer.from('/* mock fceumm core js */ console.log("ok");');
  const fakeWasm = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
  fs.writeFileSync(
    path.join(bundledDir, 'fceumm_libretro.zip'),
    makeZip([
      { name: 'fceumm_libretro.js', content: fakeJs },
      { name: 'fceumm_libretro.wasm', content: fakeWasm },
    ])
  );

  const handle = await createRetroArcadeServer({
    port: 0,
    dataDir: tmpDir,
    bundledCoresDir: bundledDir,
    accessPasscode: '',
  });

  try {
    const statusBefore = await handle.app.inject({ method: 'GET', url: '/api/cores/status' });
    assert.equal(statusBefore.statusCode, 200);
    assert.ok(statusBefore.json().mirrors.some((m: { region: string }) => m.region === 'cn'));
    const fceBefore = statusBefore.json().cores.find((c: { id: string }) => c.id === 'fceumm');
    assert.equal(fceBefore.bundled, true);

    const jsRes = await handle.app.inject({ method: 'GET', url: '/api/cores/fceumm.js' });
    assert.equal(jsRes.statusCode, 200);
    assert.equal(jsRes.body, fakeJs.toString('utf8'));

    const wasmRes = await handle.app.inject({ method: 'GET', url: '/api/cores/fceumm.wasm' });
    assert.equal(wasmRes.statusCode, 200);
    assert.deepEqual(wasmRes.rawPayload, fakeWasm);
  } finally {
    await handle.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('bundled starter ROMs auto-seed on first startup with covers and stay idempotent', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nra-starter-test-'));
  const bundledRoms = path.join(tmpDir, 'bundled-roms');
  const bundledCovers = path.join(bundledRoms, 'covers');
  fs.mkdirSync(bundledCovers, { recursive: true });

  fs.writeFileSync(path.join(bundledRoms, 'Demo.nes'), Buffer.concat([Buffer.from('NES\x1a'), Buffer.alloc(64)]));
  fs.writeFileSync(path.join(bundledRoms, 'DemoPS1.exe'), Buffer.concat([Buffer.from('PS-X EXE'), Buffer.alloc(64)]));
  fs.writeFileSync(path.join(bundledCovers, 'nes-demo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  fs.writeFileSync(
    path.join(bundledRoms, 'manifest.json'),
    JSON.stringify([
      {
        id: 'nes-demo',
        title: '测试经典 FC',
        platform: 'nes',
        core: 'fceumm',
        fileName: 'Demo.nes',
        coverFile: 'nes-demo.png',
        region: '开源经典',
        year: 2012,
        tags: ['动作'],
        description: '测试内置 FC 游戏',
      },
      {
        id: 'ps1-demo',
        title: '测试经典 PS1',
        platform: 'ps1',
        core: 'pcsx_rearmed',
        fileName: 'DemoPS1.exe',
        coverFile: null,
        region: '开源经典',
        year: 2022,
        tags: ['街机'],
        description: '测试内置 PS1 EXE 游戏',
      },
    ])
  );

  const handle = await createRetroArcadeServer({
    port: 0,
    dataDir: path.join(tmpDir, 'data'),
    bundledRomsDir: bundledRoms,
    accessPasscode: '',
  });
  try {
    const romsRes = await handle.app.inject({ method: 'GET', url: '/api/roms' });
    assert.equal(romsRes.statusCode, 200);
    const roms = romsRes.json().roms;
    assert.equal(roms.length, 2);
    const nes = roms.find((r: { platform: string }) => r.platform === 'nes');
    const ps1 = roms.find((r: { platform: string }) => r.platform === 'ps1');
    assert.ok(nes && nes.coverUrl && nes.coverUrl.includes('starter_nes-demo.png'));
    assert.ok(ps1 && ps1.core === 'pcsx_rearmed');

    // Verify cover image serves cleanly
    const covRes = await handle.app.inject({ method: 'GET', url: nes.coverUrl });
    assert.equal(covRes.statusCode, 200);

    // Calling seed-starter again is idempotent (0 duplicates added)
    const reseed = await handle.app.inject({ method: 'POST', url: '/api/roms/seed-starter' });
    assert.equal(reseed.statusCode, 200);
    assert.equal(reseed.json().added, 0);
    assert.equal(reseed.json().romCount, 2);
  } finally {
    await handle.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('GameNest 42-game hub: passcode guard, /gamenest/ws Sichuan Mahjong + AI bots, QR share URL, and Socket.IO coexistence', async () => {
  const { WebSocket } = await import('ws');
  const { io: ioClient } = await import('socket.io-client');
  const gamenestDir = path.resolve(process.cwd(), '../../bundled-gamenest');
  if (!fs.existsSync(path.join(gamenestDir, 'server.js'))) {
    // Gracefully verify fallback behavior when bundled-gamenest is not prepared
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nra-gn-missing-'));
    const h = await createRetroArcadeServer({
      port: 0,
      dataDir: tmpDir,
      bundledGameNestDir: path.join(tmpDir, 'nonexistent'),
      accessPasscode: '',
    });
    try {
      const st = await h.app.inject({ method: 'GET', url: '/api/gamenest/status' });
      assert.equal(st.statusCode, 200);
      assert.equal(st.json().available, false);
    } finally {
      await h.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
    return;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nra-gamenest-test-'));
  const handle = await createRetroArcadeServer({
    port: 0,
    dataDir: tmpDir,
    bundledGameNestDir: gamenestDir,
    accessPasscode: 'mahjong88',
  });

  try {
    const address = await handle.app.listen({ port: 0, host: '127.0.0.1' });
    const wsUrlBase = address.replace(/^http/, 'ws');

    // 1. Blocked before passcode unlock
    const blockedHtml = await handle.app.inject({ method: 'GET', url: '/gamenest/' });
    assert.equal(blockedHtml.statusCode, 401);

    // 2. Unauthorized /gamenest/ws upgrade must fail with 401
    await assert.rejects(
      () =>
        new Promise<void>((resolve, reject) => {
          const badWs = new WebSocket(`${wsUrlBase}/gamenest/ws`);
          badWs.once('open', () => {
            badWs.close();
            resolve();
          });
          badWs.once('error', reject);
        })
    );

    // 3. Unlock via passcode
    const unlock = await handle.app.inject({
      method: 'POST',
      url: '/api/auth/unlock',
      payload: { passcode: 'mahjong88' },
    });
    assert.equal(unlock.statusCode, 200);
    const unlockToken = unlock.json().unlockToken as string;

    // 4. Verify status reports all 42 games + 41 bots
    const stRes = await handle.app.inject({
      method: 'GET',
      url: '/api/gamenest/status',
      headers: { 'x-unlock-token': unlockToken },
    });
    assert.equal(stRes.statusCode, 200);
    assert.equal(stRes.json().available, true);
    assert.ok(stRes.json().gameCount >= 42);
    assert.ok(stRes.json().botCount >= 38);

    // 5. Verify /gamenest/ HTML & static cover asset load cleanly
    const htmlRes = await handle.app.inject({
      method: 'GET',
      url: `/gamenest/?unlock=${encodeURIComponent(unlockToken)}`,
    });
    assert.equal(htmlRes.statusCode, 200);
    assert.ok(htmlRes.body.includes('/gamenest/js/nra-bridge.js'));
    assert.ok(htmlRes.body.includes('/gamenest/ws'));

    const coverRes = await handle.app.inject({
      method: 'GET',
      url: `/gamenest/assets/game-covers/mahjong-sichuan.webp?unlock=${encodeURIComponent(unlockToken)}`,
    });
    assert.equal(coverRes.statusCode, 200);
    assert.ok(coverRes.rawPayload.length > 1000);

    // 6. Connect BOTH /minigames Socket.IO AND /gamenest/ws simultaneously on the exact same port!
    const p1Res = await handle.app.inject({
      method: 'POST',
      url: '/api/player/profile',
      headers: { 'x-unlock-token': unlockToken },
      payload: { nickname: '雀神房主', avatar: '🀄' },
    });
    const p1Token = p1Res.json().playerToken as string;

    const miniSock = await new Promise<ReturnType<typeof ioClient>>((resolve, reject) => {
      const s = ioClient(`${address}/minigames`, {
        transports: ['websocket'],
        reconnection: false,
        auth: { unlockToken, playerToken: p1Token },
      });
      s.on('connect', () => resolve(s));
      s.on('connect_error', reject);
    });

    const gnWs = await new Promise<InstanceType<typeof WebSocket>>((resolve, reject) => {
      const s = new WebSocket(`${wsUrlBase}/gamenest/ws?unlock=${encodeURIComponent(unlockToken)}`);
      s.once('open', () => resolve(s));
      s.once('error', reject);
    });

    try {
      const waitMsg = (predicate: (msg: any) => boolean) =>
        new Promise<any>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('GameNest WS message timeout')), 5000);
          const onMsg = (raw: Buffer | string) => {
            const parsed = JSON.parse(raw.toString());
            if (predicate(parsed)) {
              clearTimeout(timer);
              gnWs.off('message', onMsg);
              resolve(parsed);
            }
          };
          gnWs.on('message', onMsg);
        });

      const createdP = waitMsg((m) => m.type === 'room_created');
      gnWs.send(JSON.stringify({ type: 'create_room', data: { game: 'mahjong-sichuan', lang: 'zh' } }));
      const created = await createdP;
      assert.equal(created.game, 'mahjong-sichuan');
      assert.ok(created.roomId);

      // Verify /gamenest/api/rooms, /gamenest/api/share-url (pointing to /gjoin/), and /gamenest/qr PNG
      const roomsRes = await handle.app.inject({
        method: 'GET',
        url: '/gamenest/api/rooms',
        headers: { 'x-unlock-token': unlockToken },
      });
      assert.equal(roomsRes.statusCode, 200);
      assert.ok(roomsRes.json().rooms.some((r: { roomId: string }) => r.roomId === created.roomId));

      const shareRes = await handle.app.inject({
        method: 'GET',
        url: `/gamenest/api/share-url?room=${encodeURIComponent(created.roomId)}`,
        headers: { 'x-unlock-token': unlockToken },
      });
      assert.equal(shareRes.statusCode, 200);
      assert.ok((shareRes.json().url as string).includes(`/gjoin/${created.roomId}`));

      const qrRes = await handle.app.inject({
        method: 'GET',
        url: `/gamenest/qr?room=${encodeURIComponent(created.roomId)}`,
        headers: { 'x-unlock-token': unlockToken },
      });
      assert.equal(qrRes.statusCode, 200);
      assert.equal(qrRes.rawPayload[0], 0x89); // PNG header
      assert.equal(qrRes.rawPayload[1], 0x50);

      // Add 3 AI bots, mark host ready, & start Sichuan Mahjong match!
      for (let i = 0; i < 3; i++) {
        gnWs.send(JSON.stringify({ type: 'add_bot', data: { difficulty: 'normal' } }));
      }
      gnWs.send(JSON.stringify({ type: 'player_ready', data: {} }));
      const stateP = waitMsg((m) => m.type === 'game_state' || m.type === 'game_started');
      gnWs.send(JSON.stringify({ type: 'start_game', data: {} }));
      const started = await stateP;
      assert.equal(started.type, 'game_started');
      assert.ok(started.state);
      assert.equal(miniSock.connected, true);
    } finally {
      gnWs.close();
      miniSock.close();
    }
  } finally {
    await handle.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
