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
  biosDir: string;
  webDistDir?: string;
  dbPath: string;
  accessPasscode: string;
  adminPasscode: string;
  sessionSecret: string;
  maxUploadBytes: number;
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
  const biosDir = path.join(dataDir, 'bios');

  for (const dir of [dataDir, romsDir, libraryRomsDir, coversDir, savesDir, coresDir, biosDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const port = overrides.port ?? Number(process.env.PORT ?? 3000);
  const maxMb = Number(process.env.MAX_UPLOAD_MB ?? 128);

  return {
    port: Number.isFinite(port) && port > 0 ? port : 3000,
    host: overrides.host ?? process.env.HOST ?? '0.0.0.0',
    dataDir,
    romsDir,
    libraryRomsDir,
    coversDir,
    savesDir,
    coresDir,
    biosDir,
    webDistDir: overrides.webDistDir ?? (process.env.WEB_DIST_DIR ? path.resolve(process.env.WEB_DIST_DIR) : undefined),
    dbPath: overrides.dbPath ?? path.join(dataDir, 'arcade.db'),
    accessPasscode: (overrides.accessPasscode ?? process.env.ACCESS_PASSCODE ?? '').trim(),
    adminPasscode: (overrides.adminPasscode ?? process.env.ADMIN_PASSCODE ?? '').trim(),
    sessionSecret: loadOrCreateSecret(dataDir, overrides.sessionSecret ?? process.env.SESSION_SECRET),
    maxUploadBytes: overrides.maxUploadBytes ?? Math.max(16, maxMb) * 1024 * 1024,
    appVersion: '1.0.0',
    runtimeMode: overrides.runtimeMode ?? (process.env.RUNTIME_MODE === 'android' ? 'android' : 'docker'),
  };
}
