import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const GAME_FILE_TO_ID: Record<string, string> = {
  GomokuGame: 'gomoku',
  TicTacToeGame: 'tictactoe',
  FlipChessGame: 'flip-chess',
  LudoGame: 'ludo',
  XiangqiGame: 'xiangqi',
  UnoGame: 'uno',
  DoudizhuGame: 'doudizhu',
  DrawGuessGame: 'draw-guess',
  UndercoverGame: 'undercover',
  WerewolfGame: 'werewolf',
  QuizRushGame: 'quiz-rush',
  SnakeArenaGame: 'snake-arena',
  AirHockeyGame: 'air-hockey',
  ReactionPkGame: 'reaction-pk',
  TankBattleGame: 'tank-battle',
  Game2048: 'game-2048',
  TetrisGame: 'tetris',
  MinesweeperGame: 'minesweeper',
};

function emitGameChunksManifest(): Plugin {
  return {
    name: 'emit-game-chunks-manifest',
    generateBundle(_options, bundle) {
      const games: Record<string, string[]> = {};
      for (const item of Object.values(bundle)) {
        if (item.type === 'chunk' && item.name.startsWith('game-')) {
          const gameId = item.name.slice('game-'.length);
          games[gameId] = [`/${item.fileName}`];
        }
      }
      this.emitFile({
        type: 'asset',
        fileName: 'game-chunks.json',
        source: JSON.stringify({ version: '1.1.0', generatedAt: Date.now(), games }, null, 2),
      });
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    emitGameChunksManifest(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'],
      manifest: {
        name: 'NAS 怀旧复古云游戏厅',
        short_name: '复古游戏厅',
        description: '私有 NAS 怀旧主机游戏库 · 60款桌游麻将小游戏联机对战 · 云存档与好友在线联机',
        theme_color: '#070b14',
        background_color: '#070b14',
        display: 'standalone',
        orientation: 'any',
        start_url: '/',
        scope: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{html,css,svg,png,ico,webmanifest}'],
        globIgnores: ['**/assets/game-*.js'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/socket\.io\//, /^\/custom-games\//, /^\/gamenest(\/|$)/],
        runtimeCaching: [
          {
            urlPattern: /\/assets\/game-.*\.js$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'ngl-games-v1',
              expiration: { maxEntries: 64, maxAgeSeconds: 60 * 60 * 24 * 90 },
            },
          },
          {
            urlPattern: /\/assets\/.*\.(js|css)$/,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'nra-shell-v1',
              expiration: { maxEntries: 64, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
          {
            urlPattern: /\/game-chunks\.json$/,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'ngl-meta-v1',
            },
          },
          {
            urlPattern: /\/api\/cores\/.+\.(js|wasm)$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'nra-cores-v1',
              expiration: { maxEntries: 32, maxAgeSeconds: 60 * 60 * 24 * 180 },
            },
          },
          {
            urlPattern: /\/api\/covers\/.+$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'nra-covers-v1',
              expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 90 },
            },
          },
          {
            urlPattern: /\/gamenest\/(assets|vendor)\/.+$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'nra-gamenest-assets-v1',
              expiration: { maxEntries: 250, maxAgeSeconds: 60 * 60 * 24 * 90 },
            },
          },
          {
            urlPattern: /\/api\/(roms|minigames\/catalog)$/,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'nra-api-v1',
              networkTimeoutSeconds: 4,
            },
          },
        ],
      },
    }),
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/packages/shared/') || id.includes('/apps/web/src/minigames/lib/')) {
            return 'core-shared';
          }
          for (const [fileStem, gameId] of Object.entries(GAME_FILE_TO_ID)) {
            if (id.includes('/minigames/games/') && id.includes(`/${fileStem}.`)) {
              return `game-${gameId}`;
            }
          }
          if (id.includes('node_modules')) {
            if (id.includes('react') || id.includes('scheduler')) return 'vendor-react';
            if (id.includes('socket.io') || id.includes('engine.io')) return 'vendor-socket';
            if (id.includes('lucide-react')) return 'vendor-icons';
          }
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5174,
    proxy: {
      '/api': 'http://127.0.0.1:3000',
      '/custom-games': 'http://127.0.0.1:3000',
      '/gamenest': { target: 'http://127.0.0.1:3000', ws: true },
      '/socket.io': { target: 'http://127.0.0.1:3000', ws: true },
    },
  },
});
