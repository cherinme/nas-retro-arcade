import path from 'node:path';
import { createRetroArcadeServer } from './index.js';

// Entry point for Android embedded Node.js runtime (nodejs-mobile)
// Usage: node server-bundle.cjs <port> <dataDir> <webDistDir> <accessPasscode> <adminPasscode> <host>
async function main() {
  process.env.STORAGE_DRIVER = 'json';
  process.env.RUNTIME_MODE = 'android';

  const [, , portArg, dataDirArg, webDistArg, accessPassArg, adminPassArg, hostArg] = process.argv;
  const port = Number(portArg || process.env.PORT || 3001);
  const dataDir = path.resolve(dataDirArg || process.env.DATA_DIR || './data');
  const webDistDir = path.resolve(webDistArg || process.env.WEB_DIST_DIR || path.join(__dirname, 'web-dist'));
  const bundledCoresDir = path.resolve(process.env.BUNDLED_CORES_DIR || path.join(__dirname, 'bundled-cores'));
  const bundledRomsDir = path.resolve(process.env.BUNDLED_ROMS_DIR || path.join(__dirname, 'bundled-roms'));
  const bundledGameNestDir = path.resolve(process.env.BUNDLED_GAMENEST_DIR || path.join(__dirname, 'bundled-gamenest'));
  const accessPasscode = accessPassArg !== undefined ? accessPassArg : (process.env.ACCESS_PASSCODE || '');
  const adminPasscode = adminPassArg !== undefined ? adminPassArg : (process.env.ADMIN_PASSCODE || '');
  const host = hostArg || process.env.HOST || '0.0.0.0';

  const handle = await createRetroArcadeServer({
    port: Number.isFinite(port) && port > 0 ? port : 3001,
    host,
    dataDir,
    webDistDir,
    bundledCoresDir,
    bundledRomsDir,
    bundledGameNestDir,
    accessPasscode,
    adminPasscode,
    runtimeMode: 'android',
  });

  await handle.app.listen({ port: handle.config.port, host: handle.config.host });
  console.log(`[Android Retro Arcade Host] listening on http://${handle.config.host}:${handle.config.port}`);

  const shutdown = async () => {
    try {
      await handle.close();
    } finally {
      process.exit(0);
    }
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[Android Retro Arcade Host] fatal startup error:', err);
  process.exit(1);
});
