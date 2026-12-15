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
  GAME_CATALOG,
  getGameManifest,
  PLATFORMS,
  PLATFORM_MAP,
  type AuthStatus,
  type BuiltinGameId,
  type PlatformId,
} from '@retro-arcade/shared';
import { loadConfig, type ArcadeConfig } from './config.js';
import { ADMIN_COOKIE, AuthService, UNLOCK_COOKIE } from './auth.js';
import { ArcadeDatabase } from './db.js';
import { CORE_MIRRORS, ensureCoreExtracted, getOrFetchCoreFile, isValidCoreFileName, listCoreCacheStatus } from './cores.js';
import { NetplayHub } from './netplayHub.js';
import { ensureCustomGamesReadme, resolveCustomGameFile, scanCustomGames } from './minigames/customGames.js';
import { RoomManager } from './minigames/roomManager.js';
import { registerAllBuiltinGames } from './minigames/games/registerAll.js';
import { mountGameNest, type GameNestBridgeHandle } from './gamenestBridge.js';

const CUSTOM_MIME_MAP: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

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
  miniRooms: RoomManager;
  gamenest: GameNestBridgeHandle;
  config: ArcadeConfig;
  close(): Promise<void>;
}

export async function createRetroArcadeServer(
  overrides: Partial<ArcadeConfig> = {}
): Promise<RetroArcadeServerHandle> {
  const config = loadConfig(overrides);
  ensureCustomGamesReadme(config.customGamesDir);
  registerAllBuiltinGames();
  const db = new ArcadeDatabase(config.dbPath);
  const auth = new AuthService(config);

  // Auto-scan mounted NAS ROM library folder & seed built-in classic starter ROMs on first run
  db.scanLibraryFolder(config.libraryRomsDir);
  const starterMarker = path.join(config.dataDir, '.starter-pack-v1');
  if (!fs.existsSync(starterMarker) && fs.existsSync(path.join(config.bundledRomsDir, 'manifest.json'))) {
    const seeded = db.seedBundledStarterRoms(config.bundledRomsDir, config.coversDir);
    if (seeded.total > 0) {
      try { fs.writeFileSync(starterMarker, String(Date.now()), 'utf8'); } catch { /* ignore */ }
    }
  }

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
    destroyUpgrade: false,
  });

  const hub = new NetplayHub(io, db);
  const miniIo = io.of('/minigames');
  const miniRooms = new RoomManager(miniIo, db, config);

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

  const gamenest = mountGameNest({
    app,
    auth,
    gamenestDir: config.bundledGameNestDir,
    port: config.port,
    requireUnlocked,
  });

  app.server.on('upgrade', (req, socket, head) => {
    const rawUrl = req.url || '';
    const pathname = rawUrl.split('?')[0];
    if (pathname.startsWith('/socket.io')) return;
    if (pathname === '/gamenest/ws' || pathname === '/gamenest/ws/') {
      gamenest.handleUpgrade(req, socket, head);
      return;
    }
    socket.destroy();
  });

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
    onlineCount: Math.max(hub.getOnlineCount(), miniRooms.getOnlineCount(), gamenest.getOnlineCount()),
    activeRoomCount: hub.getActiveRoomCount() + miniRooms.getActiveRoomCount() + gamenest.getActiveRoomCount(),
    miniGameRoomCount: miniRooms.getActiveRoomCount(),
    gamenestAvailable: gamenest.available,
    gamenestGameCount: gamenest.gameCount,
    gamenestRoomCount: gamenest.getActiveRoomCount(),
    romCount: db.getRomCount(),
    miniGameCount: GAME_CATALOG.length,
  }));

  app.get('/api/server/info', async () => ({
    ok: true,
    mode: config.runtimeMode,
    port: config.port,
    version: config.appVersion,
    passcodeRequired: auth.isPasscodeRequired(),
    lanAddresses: getLanIpv4Addresses(),
    onlineCount: Math.max(hub.getOnlineCount(), miniRooms.getOnlineCount(), gamenest.getOnlineCount()),
    activeRoomCount: hub.getActiveRoomCount() + miniRooms.getActiveRoomCount() + gamenest.getActiveRoomCount(),
    miniGameRoomCount: miniRooms.getActiveRoomCount(),
    gamenestGameCount: gamenest.gameCount,
    gamenestRoomCount: gamenest.getActiveRoomCount(),
    romCount: db.getRomCount(),
  }));

  app.get('/api/auth/status', async (req): Promise<AuthStatus> => ({
    passcodeRequired: auth.isPasscodeRequired(),
    unlocked: auth.isRequestUnlocked(req),
    adminEnabled: auth.isAdminEnabled(),
    adminUnlocked: auth.isRequestAdmin(req),
    appVersion: config.appVersion,
    onlineCount: Math.max(hub.getOnlineCount(), miniRooms.getOnlineCount(), gamenest.getOnlineCount()),
    activeRoomCount: hub.getActiveRoomCount() + miniRooms.getActiveRoomCount() + gamenest.getActiveRoomCount(),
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
    coreCache: listCoreCacheStatus(config.coresDir, config.bundledCoresDir),
    mirrors: CORE_MIRRORS,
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

  app.post('/api/roms/seed-starter', { preHandler: requireUnlocked }, async () => {
    const result = db.seedBundledStarterRoms(config.bundledRomsDir, config.coversDir);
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

  // ================= Local Libretro WASM Cores (Bundled Offline + China Domestic Mirrors) =================
  app.get('/api/cores/status', { preHandler: requireUnlocked }, async () => ({
    ok: true,
    cores: listCoreCacheStatus(config.coresDir, config.bundledCoresDir),
    mirrors: CORE_MIRRORS,
  }));

  app.post<{ Body: { coreIds?: string[]; mirror?: string } }>('/api/cores/prefetch', { preHandler: requireUnlocked }, async (req) => {
    const requested = Array.isArray(req.body?.coreIds) && req.body.coreIds.length > 0
      ? req.body.coreIds.filter((id) => Boolean(CORES[id]))
      : Object.keys(CORES);
    const preferredMirror = typeof req.body?.mirror === 'string' ? req.body.mirror.trim() : undefined;

    const results: Array<{ id: string; ok: boolean; source?: string; error?: string }> = [];
    for (const id of requested) {
      try {
        const res = await ensureCoreExtracted(config.coresDir, config.bundledCoresDir, id, preferredMirror);
        results.push({ id, ok: true, source: res.source });
      } catch (err) {
        results.push({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }
    return { ok: true, results, cores: listCoreCacheStatus(config.coresDir, config.bundledCoresDir) };
  });

  app.get<{ Params: { file: string }; Querystring: { mirror?: string } }>('/api/cores/:file', { preHandler: requireUnlocked }, async (req, reply) => {
    const parsed = isValidCoreFileName(req.params.file);
    if (!parsed) return reply.code(400).send({ ok: false, error: '不支持的核心文件名' });
    try {
      const buf = await getOrFetchCoreFile(config.coresDir, config.bundledCoresDir, req.params.file, req.query.mirror);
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

  // ================= Integrated Mini-Games Battle Hub APIs (/api/minigames/*) =================
  app.get('/api/minigames/catalog', { preHandler: requireUnlocked }, async () => ({
    ok: true,
    builtin: GAME_CATALOG,
    custom: scanCustomGames(config.customGamesDir),
  }));

  app.get('/api/minigames/rooms', { preHandler: requireUnlocked }, async () => ({
    ok: true,
    ...miniRooms.getLobbyStats(),
  }));

  app.post<{
    Body: {
      gameId?: string;
      score?: number;
      clientRecordId?: string;
      meta?: Record<string, unknown>;
      createdAt?: number;
    };
  }>('/api/minigames/scores/solo', { preHandler: requireUnlocked }, async (req, reply) => {
    const playerToken = typeof req.headers['x-player-token'] === 'string' ? req.headers['x-player-token'] : '';
    const player = db.getPlayerByToken(playerToken);
    if (!player) return reply.code(401).send({ ok: false, error: '请先设置玩家昵称' });

    const gameId = String(req.body?.gameId ?? '').trim();
    const score = Number(req.body?.score);
    if (!gameId || !Number.isFinite(score) || score < 0) {
      return reply.code(400).send({ ok: false, error: '无效的分数数据' });
    }
    const entry = db.submitSoloScore({
      clientRecordId: req.body?.clientRecordId,
      gameId,
      player,
      score,
      meta: req.body?.meta,
      createdAt: req.body?.createdAt,
    });
    return { ok: true, entry };
  });

  app.post<{
    Body: {
      items?: Array<{
        gameId: string;
        score: number;
        clientRecordId?: string;
        meta?: Record<string, unknown>;
        createdAt?: number;
      }>;
    };
  }>('/api/minigames/scores/solo/batch', { preHandler: requireUnlocked }, async (req, reply) => {
    const playerToken = typeof req.headers['x-player-token'] === 'string' ? req.headers['x-player-token'] : '';
    const player = db.getPlayerByToken(playerToken);
    if (!player) return reply.code(401).send({ ok: false, error: '请先设置玩家昵称' });

    const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 100) : [];
    const synced: string[] = [];
    for (const item of items) {
      if (!item?.gameId || !Number.isFinite(Number(item.score)) || Number(item.score) < 0) continue;
      db.submitSoloScore({
        clientRecordId: item.clientRecordId,
        gameId: String(item.gameId),
        player,
        score: Number(item.score),
        meta: item.meta,
        createdAt: item.createdAt,
      });
      if (item.clientRecordId) synced.push(item.clientRecordId);
    }
    return { ok: true, syncedCount: items.length, syncedIds: synced };
  });

  app.get<{ Params: { gameId: string }; Querystring: { scope?: string } }>(
    '/api/minigames/leaderboard/:gameId',
    { preHandler: requireUnlocked },
    async (req) => {
      const gameId = req.params.gameId;
      const scope = req.query.scope === 'today' ? 'today' : 'all';
      const manifest = getGameManifest(gameId);
      const custom = scanCustomGames(config.customGamesDir).find((g) => g.id === gameId);
      const direction = manifest?.scoreDirection ?? custom?.scoreDirection ?? 'higher';
      const entries = db.getSoloLeaderboard({ gameId, scope, direction, limit: 30 });
      return { ok: true, gameId, scope, direction, entries };
    }
  );

  app.get<{ Querystring: { gameId?: string; limit?: string } }>(
    '/api/minigames/matches',
    { preHandler: requireUnlocked },
    async (req) => {
      const limit = Number(req.query.limit ?? 30);
      return {
        ok: true,
        matches: db.getRecentMatches(Number.isFinite(limit) ? limit : 30, req.query.gameId || undefined),
      };
    }
  );

  app.get<{ Params: { slug: string; '*': string } }>(
    '/custom-games/:slug/*',
    { preHandler: requireUnlocked },
    async (req, reply) => {
      const filePath = resolveCustomGameFile(config.customGamesDir, req.params.slug, req.params['*'] || 'index.html');
      if (!filePath) return reply.code(404).send('Not Found');
      const ext = path.extname(filePath).toLowerCase();
      reply.type(CUSTOM_MIME_MAP[ext] ?? 'application/octet-stream');
      return reply.send(fs.createReadStream(filePath));
    }
  );

  app.get<{ Querystring: { type?: string } }>('/api/minigames/admin/words', { preHandler: requireAdmin }, async (req) => {
    const bankType = req.query.type === 'undercover' ? 'undercover' : 'draw';
    return { ok: true, items: db.listWords(bankType) };
  });

  app.post<{ Body: { bankType?: 'draw' | 'undercover'; category?: string; primaryText?: string; secondaryText?: string } }>(
    '/api/minigames/admin/words',
    { preHandler: requireAdmin },
    async (req, reply) => {
      const bankType = req.body?.bankType === 'undercover' ? 'undercover' : 'draw';
      const primaryText = String(req.body?.primaryText ?? '').trim();
      const secondaryText = String(req.body?.secondaryText ?? '').trim();
      if (!primaryText) return reply.code(400).send({ ok: false, error: '词条不能为空' });
      if (bankType === 'undercover' && !secondaryText) {
        return reply.code(400).send({ ok: false, error: '谁是卧底词条需要同时填写平民词和卧底词' });
      }
      const item = db.addWord({
        bankType,
        category: String(req.body?.category ?? '自定义'),
        primaryText,
        secondaryText,
      });
      return { ok: true, item };
    }
  );

  app.delete<{ Params: { id: string } }>('/api/minigames/admin/words/:id', { preHandler: requireAdmin }, async (req) => ({
    ok: db.deleteWord(Number(req.params.id)),
  }));

  app.get('/api/minigames/admin/quiz', { preHandler: requireAdmin }, async () => ({
    ok: true,
    items: db.listQuizQuestions(),
  }));

  app.post<{ Body: { category?: string; question?: string; options?: string[]; answerIndex?: number } }>(
    '/api/minigames/admin/quiz',
    { preHandler: requireAdmin },
    async (req, reply) => {
      const question = String(req.body?.question ?? '').trim();
      const opts = Array.isArray(req.body?.options) ? req.body.options.map((s) => String(s).trim()) : [];
      if (!question || opts.length !== 4 || opts.some((o) => !o)) {
        return reply.code(400).send({ ok: false, error: '请填写完整题目和 4 个非空选项' });
      }
      const item = db.addQuizQuestion({
        category: String(req.body?.category ?? '自定义'),
        question,
        options: [opts[0], opts[1], opts[2], opts[3]],
        answerIndex: Number(req.body?.answerIndex ?? 0),
      });
      return { ok: true, item };
    }
  );

  app.delete<{ Params: { id: string } }>('/api/minigames/admin/quiz/:id', { preHandler: requireAdmin }, async (req) => ({
    ok: db.deleteQuizQuestion(Number(req.params.id)),
  }));

  app.get('/api/minigames/admin/rooms', { preHandler: requireAdmin }, async () => ({
    ok: true,
    rooms: miniRooms.listAllRooms(),
    customGames: scanCustomGames(config.customGamesDir),
  }));

  app.delete<{ Params: { code: string } }>('/api/minigames/admin/rooms/:code', { preHandler: requireAdmin }, async (req) => ({
    ok: miniRooms.forceCloseRoom(req.params.code),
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

  // ================= Socket.IO Mini-Games Battle Namespace (/minigames) =================
  miniIo.use((socket, next) => {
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

  miniIo.on('connection', (socket) => {
    const player = socket.data.player as { id: string; nickname: string; avatar: string };
    miniRooms.registerSocket(socket, player);

    socket.on('lobby:subscribe', (ack?: (res: unknown) => void) => {
      ack?.({ ok: true, ...miniRooms.getLobbyStats(), currentRoomCode: miniRooms.getPlayerCurrentRoomCode(player.id) });
    });

    socket.on(
      'room:create',
      (
        payload: { gameId: BuiltinGameId; isPublic?: boolean; options?: Record<string, string | number | boolean> },
        ack?: (res: unknown) => void
      ) => {
        const latest = miniRooms.getPlayerForSocket(socket.id) ?? player;
        ack?.(miniRooms.createRoom(socket, latest, payload));
      }
    );

    socket.on(
      'room:join',
      (payload: { code: string; spectate?: boolean }, ack?: (res: unknown) => void) => {
        const latest = miniRooms.getPlayerForSocket(socket.id) ?? player;
        ack?.(miniRooms.joinRoom(socket, latest, String(payload?.code ?? ''), Boolean(payload?.spectate)));
      }
    );

    socket.on('room:leave', (ack?: (res: unknown) => void) => {
      miniRooms.leaveRoom(player.id, true);
      ack?.({ ok: true });
    });

    socket.on('room:ready', (ack?: (res: unknown) => void) => {
      ack?.(miniRooms.toggleReady(player.id));
    });

    socket.on(
      'room:options',
      (payload: { isPublic?: boolean; options?: Record<string, string | number | boolean> }, ack?: (res: unknown) => void) => {
        ack?.(miniRooms.updateRoomOptions(player.id, payload ?? {}));
      }
    );

    socket.on('room:addBot', (ack?: (res: unknown) => void) => {
      ack?.(miniRooms.addBot(player.id));
    });

    socket.on('room:kick', (payload: { targetId: string }, ack?: (res: unknown) => void) => {
      ack?.(miniRooms.kickPlayer(player.id, String(payload?.targetId ?? '')));
    });

    socket.on('room:start', (ack?: (res: unknown) => void) => {
      ack?.(miniRooms.startGame(player.id));
    });

    socket.on('room:reset', (ack?: (res: unknown) => void) => {
      ack?.(miniRooms.resetToWaiting(player.id));
    });

    socket.on('game:action', (action: Record<string, unknown>, ack?: (res: unknown) => void) => {
      ack?.(miniRooms.handleGameAction(player.id, action ?? {}));
    });

    socket.on('room:chat', (payload: { text: string }, ack?: (res: unknown) => void) => {
      ack?.(miniRooms.sendQuickChat(player.id, String(payload?.text ?? '')));
    });

    socket.on('player:refresh', (payload: { nickname: string; avatar: string }) => {
      const updated = { ...player, nickname: payload.nickname, avatar: payload.avatar };
      miniRooms.updateSocketPlayer(socket, updated);
    });

    socket.on('disconnect', () => {
      miniRooms.unregisterSocket(socket);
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
        if (
          filePath.endsWith('sw.js') ||
          filePath.endsWith('index.html') ||
          filePath.endsWith('manifest.webmanifest') ||
          filePath.endsWith('game-chunks.json')
        ) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    });

    app.setNotFoundHandler((req, reply) => {
      const cleanPath = req.url.split('?')[0];
      if (
        cleanPath.startsWith('/api/') ||
        cleanPath.startsWith('/socket.io/') ||
        cleanPath.startsWith('/custom-games/') ||
        cleanPath.startsWith('/gamenest/') ||
        cleanPath === '/gamenest' ||
        path.extname(cleanPath) !== ''
      ) {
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
    miniRooms,
    gamenest,
    config,
    async close() {
      hub.destroy();
      miniRooms.destroy();
      await gamenest.close();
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
