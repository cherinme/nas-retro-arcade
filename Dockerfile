# syntax=docker/dockerfile:1.7

FROM --platform=$BUILDPLATFORM node:24-alpine AS core-fetcher
WORKDIR /cores-stage
COPY scripts/download-cores.mjs ./download-cores.mjs
COPY scripts/download-starter-roms.mjs ./download-starter-roms.mjs
COPY scripts/download-gamenest.mjs ./download-gamenest.mjs
RUN node ./download-cores.mjs /bundled-cores && node ./download-starter-roms.mjs /bundled-roms && node ./download-gamenest.mjs /bundled-gamenest

FROM --platform=$BUILDPLATFORM node:24-alpine AS builder
WORKDIR /app

COPY package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/

RUN npm install --no-audit --no-fund

COPY packages/shared packages/shared
COPY apps/web apps/web
COPY apps/server apps/server

RUN npm run build

FROM node:24-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV DATA_DIR=/data
ENV BUNDLED_CORES_DIR=/app/bundled-cores
ENV BUNDLED_ROMS_DIR=/app/bundled-roms
ENV BUNDLED_GAMENEST_DIR=/app/bundled-gamenest
ENV TZ=Asia/Shanghai

COPY package.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/

RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force

COPY --from=core-fetcher /bundled-cores /app/bundled-cores
COPY --from=core-fetcher /bundled-roms /app/bundled-roms
COPY --from=core-fetcher /bundled-gamenest /app/bundled-gamenest
COPY --from=builder /app/packages/shared/dist packages/shared/dist
COPY --from=builder /app/apps/server/dist apps/server/dist
COPY --from=builder /app/apps/web/dist apps/web/dist

RUN mkdir -p /data/roms /data/library-roms /data/covers /data/saves /data/cores /data/bios /data/custom-games

EXPOSE 3000
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "apps/server/dist/index.js"]
