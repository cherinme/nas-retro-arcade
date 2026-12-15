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
    } finally {
      await h2.close();
    }
  } finally {
    if (prev === undefined) delete process.env.STORAGE_DRIVER;
    else process.env.STORAGE_DRIVER = prev;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
