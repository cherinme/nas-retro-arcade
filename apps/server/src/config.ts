import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface ArcadeConfig {
  port: number;
  host: string;
  dataDir: string;
  romsDir: string;
  libraryRomsDir: string;
  coversDir: string;
  savesDir: string;
  coresDir: string;
  bundledCoresDir: string;
  bundledRomsDir: string;
  bundledGameNestDir: string;
  biosDir: string;
  customGamesDir: string;
  webDistDir?: string;
  dbPath: string;
  accessPasscode: string;
  adminPasscode: string;
  sessionSecret: string;
  maxUploadBytes: number;
  roomIdleTimeoutMs: number;
  reconnectGraceMs: number;
  appVersion: string;
  runtimeMode: 'docker' | 'android';
}

function loadOrCreateSecret(dataDir: string, envSecret?: string): string {
  if (envSecret && envSecret.trim().length >= 16) return envSecret.trim();
  const secretFile = path.join(dataDir, '.secret');
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf8').trim();
      if (existing.length >= 16) return existing;
    }
  } catch {
    // ignore
  }
  const generated = crypto.randomBytes(32).toString('hex');
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
  } catch {
    // ignore
  }
  return generated;
}

export function loadConfig(overrides: Partial<ArcadeConfig> = {}): ArcadeConfig {
  const dataDir = path.resolve(overrides.dataDir ?? process.env.DATA_DIR ?? './data');
  const romsDir = path.join(dataDir, 'roms');
  const libraryRomsDir = path.join(dataDir, 'library-roms');
  const coversDir = path.join(dataDir, 'covers');
  const savesDir = path.join(dataDir, 'saves');
  const coresDir = path.join(dataDir, 'cores');
  const defaultBundledCandidates = [
    process.env.BUNDLED_CORES_DIR ? path.resolve(process.env.BUNDLED_CORES_DIR) : '',
    path.resolve(process.cwd(), 'bundled-cores'),
    '/app/bundled-cores',
  ].filter(Boolean);
  const detectedBundledCoresDir =
    defaultBundledCandidates.find((dir) => fs.existsSync(dir)) ?? path.resolve(process.cwd(), 'bundled-cores');
  const bundledCoresDir = path.resolve(overrides.bundledCoresDir ?? detectedBundledCoresDir);
  const defaultBundledRomsCandidates = [
    process.env.BUNDLED_ROMS_DIR ? path.resolve(process.env.BUNDLED_ROMS_DIR) : '',
    path.resolve(process.cwd(), 'bundled-roms'),
    '/app/bundled-roms',
  ].filter(Boolean);
  const detectedBundledRomsDir =
    defaultBundledRomsCandidates.find((dir) => fs.existsSync(dir)) ?? path.resolve(process.cwd(), 'bundled-roms');
  const bundledRomsDir = path.resolve(overrides.bundledRomsDir ?? detectedBundledRomsDir);
  const defaultBundledGameNestCandidates = [
    process.env.BUNDLED_GAMENEST_DIR ? path.resolve(process.env.BUNDLED_GAMENEST_DIR) : '',
    path.resolve(process.cwd(), 'bundled-gamenest'),
    path.resolve(process.cwd(), '../../bundled-gamenest'),
    '/app/bundled-gamenest',
  ].filter(Boolean);
  const detectedBundledGameNestDir =
    defaultBundledGameNestCandidates.find((dir) => fs.existsSync(path.join(dir, 'server.js'))) ??
    path.resolve(process.cwd(), 'bundled-gamenest');
  const bundledGameNestDir = path.resolve(overrides.bundledGameNestDir ?? detectedBundledGameNestDir);
  const biosDir = path.join(dataDir, 'bios');
  const customGamesDir = path.join(dataDir, 'custom-games');

  for (const dir of [dataDir, romsDir, libraryRomsDir, coversDir, savesDir, coresDir, biosDir, customGamesDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const port = overrides.port ?? Number(process.env.PORT ?? 3000);
  const maxMb = Number(process.env.MAX_UPLOAD_MB ?? 128);
  const roomIdleMinutes = Number(process.env.ROOM_IDLE_MINUTES ?? 15);
  const disconnectGraceSec = Number(process.env.DISCONNECT_GRACE_SEC ?? 120);

  return {
    port: Number.isFinite(port) && port > 0 ? port : 3000,
    host: overrides.host ?? process.env.HOST ?? '0.0.0.0',
    dataDir,
    romsDir,
    libraryRomsDir,
    coversDir,
    savesDir,
    coresDir,
    bundledCoresDir,
    bundledRomsDir,
    bundledGameNestDir,
    biosDir,
    customGamesDir,
    webDistDir: overrides.webDistDir ?? (process.env.WEB_DIST_DIR ? path.resolve(process.env.WEB_DIST_DIR) : undefined),
    dbPath: overrides.dbPath ?? path.join(dataDir, 'arcade.db'),
    accessPasscode: (overrides.accessPasscode ?? process.env.ACCESS_PASSCODE ?? '').trim(),
    adminPasscode: (overrides.adminPasscode ?? process.env.ADMIN_PASSCODE ?? '').trim(),
    sessionSecret: loadOrCreateSecret(dataDir, overrides.sessionSecret ?? process.env.SESSION_SECRET),
    maxUploadBytes: overrides.maxUploadBytes ?? Math.max(16, maxMb) * 1024 * 1024,
    roomIdleTimeoutMs:
      overrides.roomIdleTimeoutMs ??
      (Number.isFinite(roomIdleMinutes) && roomIdleMinutes > 0 ? roomIdleMinutes : 15) * 60_000,
    reconnectGraceMs:
      overrides.reconnectGraceMs ??
      (Number.isFinite(disconnectGraceSec) && disconnectGraceSec > 0 ? disconnectGraceSec : 120) * 1000,
    appVersion: '1.3.0',
    runtimeMode: overrides.runtimeMode ?? (process.env.RUNTIME_MODE === 'android' ? 'android' : 'docker'),
  };
}
