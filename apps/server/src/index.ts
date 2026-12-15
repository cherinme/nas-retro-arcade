import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { Server as SocketIOServer } from 'socket.io';
import {
  CORES,
  detectPlatformFromFile,
  PLATFORMS,
  PLATFORM_MAP,
  type AuthStatus,
  type PlatformId,
} from '@retro-arcade/shared';
import { loadConfig, type ArcadeConfig } from './config.js';
import { ADMIN_COOKIE, AuthService, UNLOCK_COOKIE } from './auth.js';
import { ArcadeDatabase } from './db.js';
import { getOrFetchCoreFile, isValidCoreFileName, listCoreCacheStatus } from './cores.js';
import { NetplayHub } from './netplayHub.js';

const CURRENT_FILE =
  typeof import.meta !== 'undefined' && import.meta.url ? fileURLToPath(import.meta.url) : '';
const CURRENT_DIR = CURRENT_FILE ? path.dirname(CURRENT_FILE) : process.cwd();

function getLanIpv4Addresses(): string[] {
  const out: string[] = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family === 'IPv4' && !info.internal) out.push(info.address);
    }
  }
  return out;
}

export interface RetroArcadeServerHandle {
  app: FastifyInstance;
  io: SocketIOServer;
  db: ArcadeDatabase;
  hub: NetplayHub;
  config: ArcadeConfig;
  close(): Promise<void>;
}

export async function createRetroArcadeServer(
  overrides: Partial<ArcadeConfig> = {}
): Promise<RetroArcadeServerHandle> {
  const config = loadConfig(overrides);
  const db = new ArcadeDatabase(config.dbPath);
  const auth = new AuthService(config);

  // Auto-scan mounted NAS ROM library folder on startup
  db.scanLibraryFolder(config.libraryRomsDir);

  const app = Fastify({
    logger: process.env.NODE_ENV === 'test' ? false : { level: 'info' },
    trustProxy: true,
    bodyLimit: 16 * 1024 * 1024,
  });

  await app.register(cookie);
  await app.register(cors, { origin: true, credentials: true });
  await app.register(multipart, {
    limits: {
      fileSize: config.maxUploadBytes,
      files: 4,
    },
  });

  const io = new SocketIOServer(app.server, {
    cors: { origin: true, credentials: true },
    pingTimeout: 25_000,
    pingInterval: 10_000,
    transports: ['websocket', 'polling'],
  });

  const hub = new NetplayHub(io, db);

  const getIp = (req: { ip?: string; headers: Record<string, unknown> }): string => {
    const fwd = req.headers['x-forwarded-for'];
    if (typeof fwd === 'string' && fwd.length > 0) return fwd.split(',')[0].trim();
    return req.ip || 'unknown';
  };

  // ================= Public Health & Auth =================
  app.get('/api/health', async () => ({
    ok: true,
    version: config.appVersion,
    mode: config.runtimeMode,
    storageDriver: db.driver,
    onlineCount: hub.getOnlineCount(),
    activeRoomCount: hub.getActiveRoomCount(),
    romCount: db.getRomCount(),
  }));

  app.get('/api/server/info', async () => ({
    ok: true,
    mode: config.runtimeMode,
    port: config.port,
    version: config.appVersion,
    passcodeRequired: auth.isPasscodeRequired(),
    lanAddresses: getLanIpv4Addresses(),
    onlineCount: hub.getOnlineCount(),
    activeRoomCount: hub.getActiveRoomCount(),
    romCount: db.getRomCount(),
  }));

  app.get('/api/auth/status', async (req): Promise<AuthStatus> => ({
    passcodeRequired: auth.isPasscodeRequired(),
    unlocked: auth.isRequestUnlocked(req),
    adminEnabled: auth.isAdminEnabled(),
    adminUnlocked: auth.isRequestAdmin(req),
    appVersion: config.appVersion,
    onlineCount: hub.getOnlineCount(),
    activeRoomCount: hub.getActiveRoomCount(),
    romCount: db.getRomCount(),
  }));

  app.post<{ Body: { passcode?: string } }>('/api/auth/unlock', async (req, reply) => {
    if (!auth.isPasscodeRequired()) return { ok: true, unlocked: true };
    const ip = getIp(req);
    const lim = auth.checkRateLimit(ip);
    if (!lim.allowed) return reply.code(429).send({ ok: false, error: `暗号输错过多，请 ${lim.retryAfterSec} 秒后再试` });
    if (!auth.verifyAccessPasscode(String(req.body?.passcode ?? ''))) {
      auth.recordFailure(ip);
      return reply.code(401).send({ ok: false, error: '访问暗号不正确' });
    }
    auth.clearFailures(ip);
    const token = auth.createUnlockToken();
    auth.setAuthCookie(req, reply, UNLOCK_COOKIE, token);
    return { ok: true, unlocked: true, unlockToken: token };
  });

  app.post<{ Body: { passcode?: string } }>('/api/auth/admin/unlock', async (req, reply) => {
    if (!auth.isAdminEnabled()) return reply.code(403).send({ ok: false, error: '未配置 ADMIN_PASSCODE' });
    const ip = `admin:${getIp(req)}`;
    const lim = auth.checkRateLimit(ip);
    if (!lim.allowed) return reply.code(429).send({ ok: false, error: `请 ${lim.retryAfterSec} 秒后再试` });
    if (!auth.verifyAdminPasscode(String(req.body?.passcode ?? ''))) {
      auth.recordFailure(ip);
      return reply.code(401).send({ ok: false, error: '管理口令不正确' });
    }
    auth.clearFailures(ip);
    const token = auth.createAdminToken();
    auth.setAuthCookie(req, reply, ADMIN_COOKIE, token);
    return { ok: true, adminUnlocked: true, adminToken: token };
  });

  const requireUnlocked = async (req: any, reply: any) => {
    if (!auth.isRequestUnlocked(req)) {
      return reply.code(401).send({ ok: false, error: '请先输入暗号解锁游戏厅' });
    }
  };

  const requireAdmin = async (req: any, reply: any) => {
    if (!auth.isRequestUnlocked(req) || !auth.isRequestAdmin(req)) {
      return reply.code(403).send({ ok: false, error: '需要管理员权限' });
    }
  };

  // ================= Player Profile =================
  app.post<{ Body: { token?: string; nickname?: string; avatar?: string } }>(
    '/api/player/profile',
    { preHandler: requireUnlocked },
    async (req, reply) => {
      const nickname = String(req.body?.nickname ?? '').trim();
      if (!nickname || nickname.length > 16) return reply.code(400).send({ ok: false, error: '请输入 1~16 字昵称' });
      const avatar = String(req.body?.avatar ?? '🕹️').trim();
      const token = req.body?.token ?? (typeof req.headers['x-player-token'] === 'string' ? req.headers['x-player-token'] : undefined);
      const res = db.createOrUpdatePlayer({ token, nickname, avatar });
      return { ok: true, player: res.player, playerToken: res.token };
    }
  );

  app.get('/api/player/me', { preHandler: requireUnlocked }, async (req) => {
    const token = typeof req.headers['x-player-token'] === 'string' ? req.headers['x-player-token'] : '';
    const player = db.getPlayerByToken(token);
    return {
      ok: true,
      player,
      currentRoomCode: player ? hub.getPlayerRoomCode(player.id) : null,
    };
  });

  // ================= Platforms & ROM Library =================
  app.get('/api/platforms', { preHandler: requireUnlocked }, async () => ({
    ok: true,
    platforms: PLATFORMS,
    cores: Object.values(CORES),
    coreCache: listCoreCacheStatus(config.coresDir),
  }));

  app.get<{ Querystring: { platform?: string; q?: string; favorite?: string } }>(
    '/api/roms',
    { preHandler: requireUnlocked },
    async (req) => ({
      ok: true,
      roms: db.listRoms({
        platform: req.query.platform,
        query: req.query.q,
        favoriteOnly: req.query.favorite === '1',
      }),
    })
  );

  app.post('/api/roms/upload', { preHandler: requireUnlocked }, async (req, reply) => {
    const parts = req.parts();
    let romBuffer: Buffer | null = null;
    let romFileName = '';
    let coverBuffer: Buffer | null = null;
    let coverExt = '.png';
    const fields: Record<string, string> = {};

    for await (const part of parts) {
      if (part.type === 'file') {
        const buf = await part.toBuffer();
        if (part.fieldname === 'rom') {
          romBuffer = buf;
          romFileName = part.filename || 'game.nes';
        } else if (part.fieldname === 'cover') {
          coverBuffer = buf;
          const ext = path.extname(part.filename || '.png').toLowerCase();
          if (['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) coverExt = ext;
        }
      } else {
        fields[part.fieldname] = String(part.value ?? '');
      }
    }

    if (!romBuffer || !romFileName) {
      return reply.code(400).send({ ok: false, error: '请选择要上传的 ROM 文件' });
    }

    const rawPlatform = fields.platform?.trim() as PlatformId | undefined;
    const platform: PlatformId =
      rawPlatform && PLATFORM_MAP[rawPlatform] ? rawPlatform : detectPlatformFromFile(romFileName);

    const safeExt = path.extname(romFileName).toLowerCase().replace(/[^.a-z0-9]/g, '') || '.bin';
    const storedFileName = `${Date.now()}_${crypto.randomBytes(5).toString('hex')}${safeExt}`;
    const storagePath = path.join(config.romsDir, storedFileName);
    fs.writeFileSync(storagePath, romBuffer);

    let coverFile: string | null = null;
    if (coverBuffer && coverBuffer.byteLength > 0) {
      coverFile = `cov_${crypto.randomBytes(6).toString('hex')}${coverExt}`;
      fs.writeFileSync(path.join(config.coversDir, coverFile), coverBuffer);
    }

    const rom = db.createRom({
      title: fields.title,
      platform,
      core: fields.core,
      fileName: romFileName,
      storagePath,
      fileSize: romBuffer.byteLength,
      source: 'upload',
      coverFile,
      description: fields.description,
      region: fields.region || '通用',
      year: fields.year ? Number(fields.year) || null : null,
      tags: fields.tags ? fields.tags.split(/[,，]/).map((s) => s.trim()).filter(Boolean) : [],
    });

    return { ok: true, rom };
  });

  app.post('/api/roms/scan', { preHandler: requireUnlocked }, async () => {
    const result = db.scanLibraryFolder(config.libraryRomsDir);
    return { ok: true, ...result, romCount: db.getRomCount() };
  });

  app.get<{ Params: { id: string } }>('/api/roms/:id', { preHandler: requireUnlocked }, async (req, reply) => {
    const rom = db.getRom(req.params.id);
    if (!rom) return reply.code(404).send({ ok: false, error: 'ROM 不存在' });
    const playerToken = typeof req.headers['x-player-token'] === 'string' ? req.headers['x-player-token'] : '';
    const player = db.getPlayerByToken(playerToken);
    const saves = player ? db.listSaveStates(rom.id, player.id) : [];
    const cheats = db.listCheats(rom.id);
    const { storagePath: _sp, coverFile: _cf, ...publicRom } = rom;
    return { ok: true, rom: publicRom, saves, cheats };
  });

  app.patch<{
    Params: { id: string };
    Body: { title?: string; platform?: PlatformId; core?: string; description?: string; region?: string; year?: number | null; favorite?: boolean; tags?: string[] };
  }>('/api/roms/:id', { preHandler: requireUnlocked }, async (req, reply) => {
    const updated = db.updateRom(req.params.id, req.body ?? {});
    if (!updated) return reply.code(404).send({ ok: false, error: 'ROM 不存在' });
    return { ok: true, rom: updated };
  });

  app.delete<{ Params: { id: string } }>('/api/roms/:id', { preHandler: requireUnlocked }, async (req) => ({
    ok: db.deleteRom(req.params.id, config.coversDir),
  }));

  app.get<{ Params: { id: string } }>('/api/roms/:id/file', { preHandler: requireUnlocked }, async (req, reply) => {
    const rom = db.getRom(req.params.id);
    if (!rom || !fs.existsSync(rom.storagePath)) {
      return reply.code(404).send({ ok: false, error: 'ROM 文件缺失' });
    }
    db.touchRomPlayed(rom.id);
    reply.header('Content-Type', 'application/octet-stream');
    reply.header('Cache-Control', 'public, max-age=86400');
    reply.header('Content-Disposition', `inline; filename="${encodeURIComponent(rom.fileName)}"`);
    return reply.send(fs.createReadStream(rom.storagePath));
  });

  app.get<{ Params: { file: string } }>('/api/covers/:file', { preHandler: requireUnlocked }, async (req, reply) => {
    const safe = path.basename(req.params.file);
    const full = path.join(config.coversDir, safe);
    if (!fs.existsSync(full)) return reply.code(404).send('Not Found');
    const ext = path.extname(safe).toLowerCase();
    reply.type(ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png');
    reply.header('Cache-Control', 'public, max-age=31536000, immutable');
    return reply.send(fs.createReadStream(full));
  });

  // ================= Cloud Save States (4 slots) =================
  app.post<{
    Params: { romId: string; slot: string };
    Body: { stateBase64?: string; label?: string; screenshotDataUrl?: string };
  }>('/api/saves/:romId/:slot', { preHandler: requireUnlocked }, async (req, reply) => {
    const playerToken = typeof req.headers['x-player-token'] === 'string' ? req.headers['x-player-token'] : '';
    const player = db.getPlayerByToken(playerToken);
    if (!player) return reply.code(401).send({ ok: false, error: '请先设置玩家名片' });

    const rom = db.getRom(req.params.romId);
    if (!rom) return reply.code(404).send({ ok: false, error: 'ROM 不存在' });

    const slot = Number(req.params.slot);
    if (!Number.isInteger(slot) || slot < 1 || slot > 4) {
      return reply.code(400).send({ ok: false, error: '存档槽位必须为 1~4' });
    }
    const raw = String(req.body?.stateBase64 ?? '');
    if (!raw) return reply.code(400).send({ ok: false, error: '存档数据为空' });

    const buf = Buffer.from(raw, 'base64');
    const filePath = path.join(config.savesDir, `${rom.id}_${player.id}_slot${slot}.state`);
    fs.writeFileSync(filePath, buf);

    const record = db.upsertSaveState({
      romId: rom.id,
      playerId: player.id,
      slot,
      label: req.body?.label,
      filePath,
      fileSize: buf.byteLength,
      screenshotDataUrl: req.body?.screenshotDataUrl?.slice(0, 250_000) ?? null,
    });
    return { ok: true, save: record };
  });

  app.get<{ Params: { saveId: string } }>('/api/saves/download/:saveId', { preHandler: requireUnlocked }, async (req, reply) => {
    const save = db.getSaveState(req.params.saveId);
    if (!save || !fs.existsSync(save.filePath)) return reply.code(404).send({ ok: false, error: '云存档不存在' });
    reply.header('Content-Type', 'application/octet-stream');
    return reply.send(fs.createReadStream(save.filePath));
  });

  app.delete<{ Params: { saveId: string } }>('/api/saves/:saveId', { preHandler: requireUnlocked }, async (req, reply) => {
    const playerToken = typeof req.headers['x-player-token'] === 'string' ? req.headers['x-player-token'] : '';
    const player = db.getPlayerByToken(playerToken);
    if (!player) return reply.code(401).send({ ok: false, error: '请先登录' });
    return { ok: db.deleteSaveState(req.params.saveId, player.id) };
  });

  // ================= Cheats =================
  app.post<{ Params: { romId: string }; Body: { name?: string; code?: string } }>(
    '/api/cheats/:romId',
    { preHandler: requireUnlocked },
    async (req, reply) => {
      const name = String(req.body?.name ?? '').trim();
      const code = String(req.body?.code ?? '').trim();
      if (!name || !code) return reply.code(400).send({ ok: false, error: '请输入金手指名称和代码' });
      return { ok: true, cheat: db.addCheat(req.params.romId, name, code) };
    }
  );

  app.patch<{ Params: { id: string }; Body: { enabled?: boolean } }>(
    '/api/cheats/:id',
    { preHandler: requireUnlocked },
    async (req) => ({ ok: db.toggleCheat(req.params.id, Boolean(req.body?.enabled)) })
  );

  app.delete<{ Params: { id: string } }>('/api/cheats/:id', { preHandler: requireUnlocked }, async (req) => ({
    ok: db.deleteCheat(req.params.id),
  }));

  // ================= Local Libretro WASM Cores (Zero Overseas CDN Lock-In) =================
  app.get('/api/cores/status', { preHandler: requireUnlocked }, async () => ({
    ok: true,
    cores: listCoreCacheStatus(config.coresDir),
  }));

  app.post<{ Body: { coreIds?: string[] } }>('/api/cores/prefetch', { preHandler: requireUnlocked }, async (req) => {
    const requested = Array.isArray(req.body?.coreIds) && req.body.coreIds.length > 0
      ? req.body.coreIds.filter((id) => Boolean(CORES[id]))
      : Object.keys(CORES);

    const results: Array<{ id: string; ok: boolean; error?: string }> = [];
    for (const id of requested) {
      try {
        await getOrFetchCoreFile(config.coresDir, `${id}.js`);
        await getOrFetchCoreFile(config.coresDir, `${id}.wasm`);
        results.push({ id, ok: true });
      } catch (err) {
        results.push({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }
    return { ok: true, results, cores: listCoreCacheStatus(config.coresDir) };
  });

  app.get<{ Params: { file: string } }>('/api/cores/:file', { preHandler: requireUnlocked }, async (req, reply) => {
    const parsed = isValidCoreFileName(req.params.file);
    if (!parsed) return reply.code(400).send({ ok: false, error: '不支持的核心文件名' });
    try {
      const buf = await getOrFetchCoreFile(config.coresDir, req.params.file);
      reply.header('Content-Type', parsed.ext === 'js' ? 'application/javascript; charset=utf-8' : 'application/wasm');
      reply.header('Cache-Control', 'public, max-age=31536000, immutable');
      return reply.send(buf);
    } catch (err) {
      return reply.code(502).send({ ok: false, error: err instanceof Error ? err.message : '核心拉取失败' });
    }
  });

  // ================= BIOS Files =================
  app.get('/api/bios', { preHandler: requireUnlocked }, async () => {
    const files = fs.existsSync(config.biosDir)
      ? fs.readdirSync(config.biosDir).filter((f) => !f.startsWith('.')).map((name) => ({
          name,
          size: fs.statSync(path.join(config.biosDir, name)).size,
        }))
      : [];
    return { ok: true, files };
  });

  app.post('/api/bios/upload', { preHandler: requireAdmin }, async (req, reply) => {
    const file = await req.file();
    if (!file) return reply.code(400).send({ ok: false, error: '请选择 BIOS 文件' });
    const safeName = path.basename(file.filename || 'bios.bin').replace(/[^a-zA-Z0-9._-]/g, '_');
    const buf = await file.toBuffer();
    fs.writeFileSync(path.join(config.biosDir, safeName), buf);
    return { ok: true, name: safeName, size: buf.byteLength };
  });

  app.get<{ Params: { name: string } }>('/api/bios/:name', { preHandler: requireUnlocked }, async (req, reply) => {
    const safeName = path.basename(req.params.name);
    const full = path.join(config.biosDir, safeName);
    if (!fs.existsSync(full)) return reply.code(404).send('Not Found');
    reply.header('Content-Type', 'application/octet-stream');
    reply.header('Cache-Control', 'public, max-age=31536000, immutable');
    return reply.send(fs.createReadStream(full));
  });

  // ================= Netplay Rooms & Admin =================
  app.get('/api/rooms', { preHandler: requireUnlocked }, async () => ({
    ok: true,
    onlineCount: hub.getOnlineCount(),
    rooms: hub.listPublicRooms(),
  }));

  app.get('/api/admin/rooms', { preHandler: requireAdmin }, async () => ({
    ok: true,
    rooms: hub.listAllRooms(),
  }));

  app.delete<{ Params: { code: string } }>('/api/admin/rooms/:code', { preHandler: requireAdmin }, async (req) => ({
    ok: hub.closeRoom(req.params.code, '房间已被管理员关闭'),
  }));

  // ================= Socket.IO Netplay Signaling =================
  io.use((socket, next) => {
    const cookies = auth.parseCookieHeader(socket.handshake.headers.cookie);
    const unlockToken =
      (typeof socket.handshake.auth?.unlockToken === 'string' ? socket.handshake.auth.unlockToken : undefined) ??
      cookies[UNLOCK_COOKIE];
    if (!auth.isUnlockTokenValid(unlockToken)) return next(new Error('PASSCODE_REQUIRED'));

    const playerToken = typeof socket.handshake.auth?.playerToken === 'string' ? socket.handshake.auth.playerToken : '';
    const player = db.getPlayerByToken(playerToken);
    if (!player) return next(new Error('PROFILE_REQUIRED'));
    socket.data.player = player;
    next();
  });

  io.on('connection', (socket) => {
    const player = socket.data.player as { id: string; nickname: string; avatar: string };
    hub.registerSocket(socket, player);

    socket.on('netplay:subscribe', (ack?: (res: unknown) => void) => {
      ack?.({
        ok: true,
        onlineCount: hub.getOnlineCount(),
        rooms: hub.listPublicRooms(),
        currentRoomCode: hub.getPlayerRoomCode(player.id),
      });
    });

    socket.on(
      'netplay:create',
      (payload: { romId: string; isPublic?: boolean; maxPlayers?: number }, ack?: (res: unknown) => void) => {
        ack?.(hub.createRoom(player, payload));
      }
    );

    socket.on(
      'netplay:join',
      (payload: { code: string; spectate?: boolean }, ack?: (res: unknown) => void) => {
        ack?.(hub.joinRoom(player, String(payload?.code ?? ''), Boolean(payload?.spectate)));
      }
    );

    socket.on('netplay:leave', (ack?: (res: unknown) => void) => {
      hub.leaveRoom(player.id);
      ack?.({ ok: true });
    });

    socket.on('netplay:chat', (payload: { text: string }, ack?: (res: unknown) => void) => {
      ack?.(hub.sendChat(player.id, String(payload?.text ?? '')));
    });

    socket.on(
      'netplay:signal',
      (payload: { targetPeerId: string; kind: 'offer' | 'answer' | 'ice'; data: unknown }) => {
        if (payload?.targetPeerId && payload?.kind) {
          hub.relaySignal(player.id, payload);
        }
      }
    );

    socket.on('netplay:input_relay', (payload: { button: string; pressed: boolean }) => {
      if (payload?.button) {
        hub.relayInputFallback(player.id, payload);
      }
    });

    socket.on('disconnect', () => {
      hub.unregisterSocket(socket);
    });
  });

  // ================= Static PWA Web Assets =================
  const webDistDir = config.webDistDir ?? path.resolve(CURRENT_DIR, '../../web/dist');
  if (fs.existsSync(webDistDir)) {
    await app.register(fastifyStatic, {
      root: webDistDir,
      prefix: '/',
      wildcard: false,
      cacheControl: false,
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('sw.js') || filePath.endsWith('index.html') || filePath.endsWith('manifest.webmanifest')) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    });

    app.setNotFoundHandler((req, reply) => {
      const cleanPath = req.url.split('?')[0];
      if (cleanPath.startsWith('/api/') || cleanPath.startsWith('/socket.io/') || path.extname(cleanPath) !== '') {
        return reply.code(404).send({ ok: false, error: 'Not Found' });
      }
      reply.header('Cache-Control', 'no-cache, no-store, must-revalidate');
      return reply.sendFile('index.html');
    });
  }

  return {
    app,
    io,
    db,
    hub,
    config,
    async close() {
      hub.destroy();
      await io.close();
      await app.close();
      db.close();
    },
  };
}

const isDirectMain = Boolean(
  CURRENT_FILE && process.argv[1] && path.resolve(process.argv[1]) === CURRENT_FILE
);
if (isDirectMain) {
  createRetroArcadeServer()
    .then(async (handle) => {
      await handle.app.listen({ port: handle.config.port, host: handle.config.host });
      console.log(`[NAS Retro Arcade] listening on http://${handle.config.host}:${handle.config.port}`);
      const shutdown = async () => {
        await handle.close();
        process.exit(0);
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('Failed to start NAS Retro Arcade:', err);
      process.exit(1);
    });
}
