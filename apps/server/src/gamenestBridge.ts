import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Duplex } from 'node:stream';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import QRCode from 'qrcode';
import { WebSocketServer } from 'ws';
import type { AuthService } from './auth.js';
import { UNLOCK_COOKIE } from './auth.js';

const GAMENEST_MIME: Record<string, string> = {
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
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
};

interface MiniExpressReq {
  query: Record<string, string | undefined>;
  params: Record<string, string>;
  headers: IncomingMessage['headers'];
  body: unknown;
  get(header: string): string | undefined;
}

interface MiniExpressRes {
  status(code: number): MiniExpressRes;
  set(name: string, value: string): MiniExpressRes;
  json(payload: unknown): void;
  send(payload: unknown): void;
}

type MiniRouteHandler = (req: MiniExpressReq, res: MiniExpressRes, next?: () => void) => void | Promise<void>;

interface LoadedGameNestRuntime {
  wss: WebSocketServer;
  rooms: Map<string, any>;
  gameRegistry: Record<string, any>;
  botRegistry: Record<string, any>;
  getRoutes: Map<string, MiniRouteHandler>;
  publicDir: string;
}

export interface GameNestBridgeHandle {
  available: boolean;
  gameCount: number;
  botCount: number;
  getActiveRoomCount(): number;
  getOnlineCount(): number;
  getGameIds(): string[];
  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void;
  close(): Promise<void>;
}

function createExpressAdapter(req: FastifyRequest, reply: FastifyReply): {
  exReq: MiniExpressReq;
  exRes: MiniExpressRes;
  waitDone: () => Promise<void>;
} {
  let resolveDone!: () => void;
  let settled = false;
  const donePromise = new Promise<void>((resolve) => {
    resolveDone = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };
  });

  const queryObj: Record<string, string | undefined> = {};
  if (req.query && typeof req.query === 'object') {
    for (const [k, v] of Object.entries(req.query as Record<string, unknown>)) {
      if (typeof v === 'string') queryObj[k] = v;
    }
  }

  const paramsObj: Record<string, string> = {};
  if (req.params && typeof req.params === 'object') {
    for (const [k, v] of Object.entries(req.params as Record<string, unknown>)) {
      if (typeof v === 'string') paramsObj[k] = v;
    }
  }

  const exReq: MiniExpressReq = {
    query: queryObj,
    params: paramsObj,
    headers: req.headers,
    body: req.body,
    get(header: string) {
      const val = req.headers[header.toLowerCase()];
      return Array.isArray(val) ? val[0] : val;
    },
  };

  let statusCode = 200;
  const exRes: MiniExpressRes = {
    status(code: number) {
      statusCode = code;
      reply.code(code);
      return exRes;
    },
    set(name: string, value: string) {
      reply.header(name, value);
      return exRes;
    },
    json(payload: unknown) {
      reply.code(statusCode).send(payload);
      resolveDone();
    },
    send(payload: unknown) {
      reply.code(statusCode).send(payload);
      resolveDone();
    },
  };

  return { exReq, exRes, waitDone: () => donePromise };
}

function loadGameNestRuntime(gamenestDir: string, port: number): LoadedGameNestRuntime {
  const serverJsPath = path.join(gamenestDir, 'server.js');
  const publicDir = path.join(gamenestDir, 'public');
  const rawSource = fs.readFileSync(serverJsPath, 'utf8');

  // 1. Rewrite share URL from `/?room=` to `/gjoin/` so QR codes route through NAS Retro Arcade passcode gate
  let patchedSource = rawSource.replace(
    'return `${proto}://${host}/?room=${encodeURIComponent(room)}`;',
    'return `${proto}://${host}/gjoin/${encodeURIComponent(room)}`;'
  );

  // 2. Ensure heartbeat interval never keeps event loop alive during shutdown
  patchedSource = patchedSource.replace(
    'wss.on(\'close\', () => clearInterval(wssHeartbeat));',
    'if (wssHeartbeat && typeof wssHeartbeat.unref === \'function\') wssHeartbeat.unref();\nwss.on(\'close\', () => clearInterval(wssHeartbeat));'
  );

  // 3. Skip standalone TCP `startServer(PORT)` and export live handles (`wss`, `rooms`, `gameRegistry`, `botRegistry`)
  const tailPattern = /startServer\(PORT\);\s*\n\s*module\.exports\s*=\s*\{\s*server,\s*getActivePort:\s*\(\)\s*=>\s*activePort\s*\};/;
  if (!tailPattern.test(patchedSource)) {
    throw new Error('[GameNestBridge] Could not locate startServer(PORT) export block in server.js');
  }
  patchedSource = patchedSource.replace(
    tailPattern,
    `activePort = ${Math.floor(port)};\nmodule.exports = { server, app, wss, rooms, gameRegistry, botRegistry, getActivePort: () => activePort };`
  );

  const getRoutes = new Map<string, MiniRouteHandler>();
  const realRequire = createRequire(serverJsPath);
  let capturedWss: WebSocketServer | null = null;

  // Minimal Express shim capturing GameNest's 5 HTTP routes cleanly without installing express
  const expressShim: any = () => {
    const appObj: any = {
      use() {
        return appObj;
      },
      get(routePath: string, ...handlers: MiniRouteHandler[]) {
        const handler = handlers[handlers.length - 1];
        if (typeof handler === 'function') getRoutes.set(routePath, handler);
        return appObj;
      },
      post() {
        return appObj;
      },
    };
    return appObj;
  };
  expressShim.static = () => (_req: unknown, _res: unknown, next?: () => void) => next?.();
  expressShim.json = () => (_req: unknown, _res: unknown, next?: () => void) => next?.();

  // No-op compression shim (Fastify handles transport / local LAN doesn't need express compression)
  const compressionShim: any = () => (_req: unknown, _res: unknown, next?: () => void) => next?.();
  compressionShim.filter = () => true;

  // Fake HTTP server shim so server.js never binds a second TCP port
  const httpShim = {
    createServer() {
      const fake: any = new EventEmitter();
      fake.listen = () => fake;
      fake.close = (cb?: () => void) => cb?.();
      return fake;
    },
  };

  // Patched WebSocketServer that binds in `noServer: true` mode so we multiplex `/gamenest/ws` on Fastify's single port
  class EmbeddedWebSocketServer extends WebSocketServer {
    constructor(opts?: Record<string, unknown>) {
      const nextOpts = { ...(opts ?? {}), noServer: true };
      delete (nextOpts as Record<string, unknown>).server;
      super(nextOpts as any);
      capturedWss = this;
    }
  }

  const customRequire = (id: string): unknown => {
    if (id === 'express') return expressShim;
    if (id === 'compression') return compressionShim;
    if (id === 'http') return httpShim;
    if (id === 'ws') return { WebSocketServer: EmbeddedWebSocketServer };
    if (id === 'qrcode') return QRCode;
    return realRequire(id);
  };

  const mod: { exports: any } = { exports: {} };
  const fn = new Function('require', 'module', 'exports', '__filename', '__dirname', patchedSource);
  fn(customRequire, mod, mod.exports, serverJsPath, gamenestDir);

  const wss = mod.exports.wss || capturedWss;
  if (!wss) throw new Error('[GameNestBridge] Failed to initialize embedded WebSocketServer');

  return {
    wss,
    rooms: mod.exports.rooms,
    gameRegistry: mod.exports.gameRegistry || {},
    botRegistry: mod.exports.botRegistry || {},
    getRoutes,
    publicDir,
  };
}

export function mountGameNest(options: {
  app: FastifyInstance;
  auth: AuthService;
  gamenestDir: string;
  port: number;
  requireUnlocked: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
}): GameNestBridgeHandle {
  const { app, auth, gamenestDir, port, requireUnlocked } = options;
  const serverJsPath = path.join(gamenestDir, 'server.js');
  const publicDir = path.join(gamenestDir, 'public');

  if (!fs.existsSync(serverJsPath) || !fs.existsSync(publicDir)) {
    app.get('/api/gamenest/status', { preHandler: requireUnlocked }, async () => ({
      ok: true,
      available: false,
      gameCount: 0,
      botCount: 0,
      activeRoomCount: 0,
      onlineCount: 0,
      games: [],
    }));
    app.get('/gamenest*', { preHandler: requireUnlocked }, async (_req, reply) =>
      reply.code(503).type('text/html; charset=utf-8').send(
        '<!doctype html><meta charset="utf-8"><body style="background:#0a0e17;color:#dfe2f0;font-family:sans-serif;padding:2rem"><h2>GameNest 桌游馆尚未就绪</h2><p>请运行 <code>node scripts/download-gamenest.mjs</code> 或使用官方 Docker / APK 发行版。</p></body>'
      )
    );
    return {
      available: false,
      gameCount: 0,
      botCount: 0,
      getActiveRoomCount: () => 0,
      getOnlineCount: () => 0,
      getGameIds: () => [],
      handleUpgrade(_req, socket) {
        socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
        socket.destroy();
      },
      async close() {},
    };
  }

  const runtime = loadGameNestRuntime(gamenestDir, port);
  const gameIds = Object.keys(runtime.gameRegistry).sort();
  const botCount = Object.keys(runtime.botRegistry).length;

  const getOnlineCount = (): number => {
    let count = 0;
    for (const room of runtime.rooms.values()) {
      if (room?.players?.size) count += room.players.size;
    }
    return Math.max(count, runtime.wss.clients.size);
  };

  // Status API for NAS Retro Arcade shell
  app.get('/api/gamenest/status', { preHandler: requireUnlocked }, async () => ({
    ok: true,
    available: true,
    gameCount: gameIds.length,
    botCount,
    activeRoomCount: runtime.rooms.size,
    onlineCount: getOnlineCount(),
    games: gameIds,
  }));

  // Redirect bare /gamenest -> /gamenest/ preserving query string (e.g. ?room=ABCD)
  app.get('/gamenest', { preHandler: requireUnlocked }, async (req, reply) => {
    const qIdx = req.url.indexOf('?');
    const qs = qIdx >= 0 ? req.url.slice(qIdx) : '';
    return reply.redirect(`/gamenest/${qs}`);
  });

  // Wire GameNest's 5 HTTP API routes under /gamenest/*
  const mountApiRoute = (fastifyPath: string, gnRouteKey: string) => {
    app.get(fastifyPath, { preHandler: requireUnlocked }, async (req, reply) => {
      const handler = runtime.getRoutes.get(gnRouteKey);
      if (!handler) return reply.code(404).send({ error: 'Not Found' });
      const { exReq, exRes, waitDone } = createExpressAdapter(req, reply);
      await Promise.resolve(handler(exReq, exRes));
      await waitDone();
      return reply;
    });
  };

  mountApiRoute('/gamenest/api/rooms', '/api/rooms');
  mountApiRoute('/gamenest/api/room-exists/:roomId', '/api/room-exists/:roomId');
  mountApiRoute('/gamenest/api/share-url', '/api/share-url');
  mountApiRoute('/gamenest/qr', '/qr');
  mountApiRoute('/gamenest/network-info', '/network-info');

  // Serve GameNest static frontend assets securely under /gamenest/*
  const resolvedPublicDir = path.resolve(runtime.publicDir);
  app.get<{ Params: { '*': string } }>('/gamenest/*', { preHandler: requireUnlocked }, async (req, reply) => {
    const rawWildcard = (req.params['*'] || '').replace(/^\/+/, '');
    const relPath = rawWildcard === '' ? 'index.html' : rawWildcard;
    const candidate = path.resolve(resolvedPublicDir, relPath);
    if (!candidate.startsWith(resolvedPublicDir + path.sep) && candidate !== resolvedPublicDir) {
      return reply.code(403).send('Forbidden');
    }

    let finalPath = candidate;
    if (fs.existsSync(finalPath) && fs.statSync(finalPath).isDirectory()) {
      finalPath = path.join(finalPath, 'index.html');
    }
    if (!fs.existsSync(finalPath) || !fs.statSync(finalPath).isFile()) {
      return reply.code(404).send('Not Found');
    }

    const ext = path.extname(finalPath).toLowerCase();
    reply.type(GAMENEST_MIME[ext] ?? 'application/octet-stream');
    if (ext === '.html') {
      reply.header('Cache-Control', 'no-cache, no-store, must-revalidate');
    } else if (relPath.startsWith('assets/') || relPath.startsWith('vendor/')) {
      reply.header('Cache-Control', 'public, max-age=31536000, immutable');
    } else {
      reply.header('Cache-Control', 'no-cache');
    }
    return reply.send(fs.createReadStream(finalPath));
  });

  // WebSocket upgrade handler for /gamenest/ws (with ACCESS_PASSCODE enforcement!)
  const handleUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    let unlockToken: string | undefined;
    try {
      const parsed = new URL(req.url || '/gamenest/ws', 'http://localhost');
      const qTok = parsed.searchParams.get('unlock');
      if (qTok) unlockToken = qTok;
    } catch {
      // ignore malformed URL
    }
    if (!unlockToken) {
      const cookies = auth.parseCookieHeader(req.headers.cookie);
      unlockToken = cookies[UNLOCK_COOKIE];
    }
    if (!auth.isUnlockTokenValid(unlockToken)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    runtime.wss.handleUpgrade(req, socket, head, (ws) => {
      runtime.wss.emit('connection', ws, req);
    });
  };

  return {
    available: true,
    gameCount: gameIds.length,
    botCount,
    getActiveRoomCount: () => runtime.rooms.size,
    getOnlineCount,
    getGameIds: () => gameIds,
    handleUpgrade,
    async close() {
      // Clear room players & timers BEFORE terminating sockets so GameNest's ws 'close' handler
      // returns immediately (`if (!info) return;`) without arming disconnect grace timers,
      // while WebSocketServer's own internal 'close' listener still drains wss.clients cleanly.
      for (const room of runtime.rooms.values()) {
        if (room?._cleanupTimer) clearTimeout(room._cleanupTimer);
        if (room?._botTimer) clearTimeout(room._botTimer);
        if (room?._realtimeTimer) clearInterval(room._realtimeTimer);
        if (room?.players) {
          for (const info of room.players.values()) {
            if (info?._disconnectTimer) clearTimeout(info._disconnectTimer);
          }
          room.players.clear();
        }
      }
      runtime.rooms.clear();
      for (const client of runtime.wss.clients) {
        try {
          client.terminate();
        } catch {
          // ignore
        }
      }
      await new Promise<void>((resolve) => {
        runtime.wss.close(() => resolve());
      });
    },
  };
}
