import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import {
  cleanRomTitle,
  detectPlatformFromFile,
  PLATFORM_MAP,
  type CheatEntry,
  type MatchRecordEntry,
  type PlatformId,
  type PlayerProfile,
  type QuizQuestionItem,
  type RomRecord,
  type SaveStateRecord,
  type SoloScoreEntry,
  type WordBankItem,
} from '@retro-arcade/shared';
import { DEFAULT_DRAW_WORDS, DEFAULT_UNDERCOVER_PAIRS } from './minigames/data/defaultWords.js';
import { DEFAULT_QUIZ_QUESTIONS } from './minigames/data/defaultQuiz.js';
import { JsonArcadeStore } from './jsonDb.js';

interface SqliteStatementLike {
  run(...params: unknown[]): { lastInsertRowid: number | bigint; changes: number | bigint };
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
}

interface SqliteDatabaseLike {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatementLike;
  close(): void;
}

function tryOpenNodeSqlite(dbPath: string): SqliteDatabaseLike | null {
  if ((process.env.STORAGE_DRIVER || '').toLowerCase() === 'json') return null;
  try {
    const req =
      typeof require === 'function'
        ? require
        : createRequire(typeof import.meta !== 'undefined' && import.meta.url ? import.meta.url : process.cwd() + '/');
    const mod = req('node:sqlite') as { DatabaseSync?: new (p: string) => SqliteDatabaseLike };
    if (typeof mod?.DatabaseSync === 'function') return new mod.DatabaseSync(dbPath);
    return null;
  } catch {
    return null;
  }
}

export class ArcadeDatabase {
  private db: SqliteDatabaseLike | null;
  private jsonFallback: JsonArcadeStore | null;
  public readonly driver: 'sqlite' | 'json';

  constructor(dbPath: string) {
    const sqlite = tryOpenNodeSqlite(dbPath);
    if (sqlite) {
      this.db = sqlite;
      this.jsonFallback = null;
      this.driver = 'sqlite';
      this.initSchema();
      this.seedMinigameDefaults();
    } else {
      this.db = null;
      this.jsonFallback = new JsonArcadeStore(dbPath);
      this.driver = 'json';
    }
  }

  private initSchema(): void {
    this.db!.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;

      CREATE TABLE IF NOT EXISTS players (
        id TEXT PRIMARY KEY,
        token_hash TEXT NOT NULL UNIQUE,
        nickname TEXT NOT NULL,
        avatar TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS roms (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        platform TEXT NOT NULL,
        core TEXT NOT NULL,
        file_name TEXT NOT NULL,
        storage_path TEXT NOT NULL UNIQUE,
        file_size INTEGER NOT NULL,
        source TEXT NOT NULL,
        cover_file TEXT,
        description TEXT NOT NULL DEFAULT '',
        region TEXT NOT NULL DEFAULT '通用',
        year INTEGER,
        tags_json TEXT NOT NULL DEFAULT '[]',
        favorite INTEGER NOT NULL DEFAULT 0,
        play_count INTEGER NOT NULL DEFAULT 0,
        last_played_at INTEGER,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_roms_platform ON roms (platform);
      CREATE INDEX IF NOT EXISTS idx_roms_last_played ON roms (last_played_at DESC);

      CREATE TABLE IF NOT EXISTS save_states (
        id TEXT PRIMARY KEY,
        rom_id TEXT NOT NULL,
        player_id TEXT NOT NULL,
        slot INTEGER NOT NULL,
        label TEXT NOT NULL,
        file_path TEXT NOT NULL,
        file_size INTEGER NOT NULL,
        screenshot_data_url TEXT,
        updated_at INTEGER NOT NULL,
        UNIQUE(rom_id, player_id, slot)
      );
      CREATE INDEX IF NOT EXISTS idx_saves_rom_player ON save_states (rom_id, player_id);

      CREATE TABLE IF NOT EXISTS cheats (
        id TEXT PRIMARY KEY,
        rom_id TEXT NOT NULL,
        name TEXT NOT NULL,
        code TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_cheats_rom ON cheats (rom_id);

      CREATE TABLE IF NOT EXISTS solo_scores (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        client_record_id TEXT UNIQUE,
        game_id TEXT NOT NULL,
        player_id TEXT NOT NULL,
        nickname TEXT NOT NULL,
        avatar TEXT NOT NULL,
        score REAL NOT NULL,
        meta_json TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_solo_scores_game_time ON solo_scores (game_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_solo_scores_game_score ON solo_scores (game_id, score DESC);

      CREATE TABLE IF NOT EXISTS match_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        room_code TEXT NOT NULL,
        game_id TEXT NOT NULL,
        players_json TEXT NOT NULL,
        winner_ids_json TEXT NOT NULL,
        summary TEXT NOT NULL,
        duration_sec INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_match_records_time ON match_records (created_at DESC);

      CREATE TABLE IF NOT EXISTS word_banks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        bank_type TEXT NOT NULL,
        category TEXT NOT NULL,
        primary_text TEXT NOT NULL,
        secondary_text TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_word_banks_type ON word_banks (bank_type);

      CREATE TABLE IF NOT EXISTS quiz_questions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        category TEXT NOT NULL,
        question TEXT NOT NULL,
        options_json TEXT NOT NULL,
        answer_index INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
    `);
  }

  private seedMinigameDefaults(): void {
    const db = this.db!;
    const now = Date.now();
    const drawCountRow = db.prepare(`SELECT COUNT(*) AS cnt FROM word_banks WHERE bank_type = 'draw'`).get() as { cnt: number };
    if (drawCountRow.cnt === 0) {
      const insertWord = db.prepare(
        `INSERT INTO word_banks (bank_type, category, primary_text, secondary_text, created_at) VALUES (?, ?, ?, ?, ?)`
      );
      for (const item of DEFAULT_DRAW_WORDS) {
        insertWord.run('draw', item.category, item.word, null, now);
      }
    }

    const undercoverCountRow = db.prepare(`SELECT COUNT(*) AS cnt FROM word_banks WHERE bank_type = 'undercover'`).get() as { cnt: number };
    if (undercoverCountRow.cnt === 0) {
      const insertWord = db.prepare(
        `INSERT INTO word_banks (bank_type, category, primary_text, secondary_text, created_at) VALUES (?, ?, ?, ?, ?)`
      );
      for (const pair of DEFAULT_UNDERCOVER_PAIRS) {
        insertWord.run('undercover', pair.category, pair.civilian, pair.spy, now);
      }
    }

    const quizCountRow = db.prepare(`SELECT COUNT(*) AS cnt FROM quiz_questions`).get() as { cnt: number };
    if (quizCountRow.cnt === 0) {
      const insertQuiz = db.prepare(
        `INSERT INTO quiz_questions (category, question, options_json, answer_index, created_at) VALUES (?, ?, ?, ?, ?)`
      );
      for (const q of DEFAULT_QUIZ_QUESTIONS) {
        insertQuiz.run(q.category, q.question, JSON.stringify(q.options), q.answerIndex, now);
      }
    }
  }

  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  createOrUpdatePlayer(params: { token?: string; nickname: string; avatar: string }): { player: PlayerProfile; token: string } {
    if (this.jsonFallback) return this.jsonFallback.createOrUpdatePlayer(params);
    const db = this.db!;
    const now = Date.now();
    const nickname = params.nickname.trim().slice(0, 16) || '复古玩家';
    const avatar = params.avatar.trim() || '🕹️';

    if (params.token) {
      const existing = this.getPlayerByToken(params.token);
      if (existing) {
        db.prepare(`UPDATE players SET nickname = ?, avatar = ?, updated_at = ? WHERE id = ?`).run(nickname, avatar, now, existing.id);
        return { player: { ...existing, nickname, avatar }, token: params.token };
      }
    }

    const id = 'p_' + crypto.randomBytes(6).toString('hex');
    const token = crypto.randomBytes(24).toString('hex');
    db.prepare(`INSERT INTO players (id, token_hash, nickname, avatar, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`).run(
      id,
      this.hashToken(token),
      nickname,
      avatar,
      now,
      now
    );
    return { player: { id, nickname, avatar, createdAt: now }, token };
  }

  getPlayerByToken(token: string): PlayerProfile | null {
    if (this.jsonFallback) return this.jsonFallback.getPlayerByToken(token);
    if (!token) return null;
    const row = this.db!
      .prepare(`SELECT id, nickname, avatar, created_at FROM players WHERE token_hash = ?`)
      .get(this.hashToken(token)) as { id: string; nickname: string; avatar: string; created_at: number } | undefined;
    return row ? { id: row.id, nickname: row.nickname, avatar: row.avatar, createdAt: row.created_at } : null;
  }

  private mapRomRow(row: any): RomRecord {
    return {
      id: row.id,
      title: row.title,
      platform: row.platform as PlatformId,
      core: row.core,
      fileName: row.file_name,
      fileSize: row.file_size,
      source: row.source,
      coverUrl: row.cover_file ? `/api/covers/${encodeURIComponent(row.cover_file)}` : null,
      description: row.description || '',
      region: row.region || '通用',
      year: row.year ?? null,
      tags: JSON.parse(row.tags_json || '[]'),
      favorite: Boolean(row.favorite),
      playCount: row.play_count || 0,
      lastPlayedAt: row.last_played_at ?? null,
      createdAt: row.created_at,
    };
  }

  listRoms(filter?: { platform?: string; query?: string; favoriteOnly?: boolean }): RomRecord[] {
    if (this.jsonFallback) return this.jsonFallback.listRoms(filter);
    const rows = this.db!.prepare(`SELECT * FROM roms ORDER BY favorite DESC, last_played_at DESC, created_at DESC`).all() as any[];
    let list = rows.map((r) => this.mapRomRow(r));
    if (filter?.platform && filter.platform !== 'all') list = list.filter((r) => r.platform === filter.platform);
    if (filter?.favoriteOnly) list = list.filter((r) => r.favorite);
    if (filter?.query?.trim()) {
      const q = filter.query.trim().toLowerCase();
      list = list.filter(
        (r) =>
          r.title.toLowerCase().includes(q) ||
          r.fileName.toLowerCase().includes(q) ||
          r.tags.some((t) => t.toLowerCase().includes(q))
      );
    }
    return list;
  }

  getRomCount(): number {
    if (this.jsonFallback) return this.jsonFallback.getRomCount();
    const row = this.db!.prepare(`SELECT COUNT(*) AS cnt FROM roms`).get() as { cnt: number };
    return row.cnt;
  }

  getRom(id: string): (RomRecord & { storagePath: string; coverFile: string | null }) | null {
    if (this.jsonFallback) return this.jsonFallback.getRom(id);
    const row = this.db!.prepare(`SELECT * FROM roms WHERE id = ?`).get(id) as any;
    if (!row) return null;
    return { ...this.mapRomRow(row), storagePath: row.storage_path, coverFile: row.cover_file || null };
  }

  createRom(params: {
    title?: string;
    platform: PlatformId;
    core?: string;
    fileName: string;
    storagePath: string;
    fileSize: number;
    source: 'upload' | 'library';
    coverFile?: string | null;
    description?: string;
    region?: string;
    year?: number | null;
    tags?: string[];
  }): RomRecord {
    if (this.jsonFallback) return this.jsonFallback.createRom(params);
    const db = this.db!;
    const existing = db.prepare(`SELECT * FROM roms WHERE storage_path = ?`).get(params.storagePath) as any;
    if (existing) return this.mapRomRow(existing);

    const id = 'rom_' + crypto.randomBytes(6).toString('hex');
    const spec = PLATFORM_MAP[params.platform] ?? PLATFORM_MAP.arcade;
    const core = params.core && spec.cores.includes(params.core) ? params.core : spec.defaultCore;
    const title = (params.title?.trim() || cleanRomTitle(params.fileName)).slice(0, 80);
    const now = Date.now();

    db.prepare(
      `INSERT INTO roms (id, title, platform, core, file_name, storage_path, file_size, source, cover_file, description, region, year, tags_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      title,
      params.platform,
      core,
      params.fileName,
      params.storagePath,
      params.fileSize,
      params.source,
      params.coverFile ?? null,
      params.description ?? '',
      params.region ?? '通用',
      params.year ?? null,
      JSON.stringify(params.tags ?? []),
      now
    );

    return this.mapRomRow(db.prepare(`SELECT * FROM roms WHERE id = ?`).get(id));
  }

  updateRom(
    id: string,
    patch: {
      title?: string;
      platform?: PlatformId;
      core?: string;
      description?: string;
      region?: string;
      year?: number | null;
      tags?: string[];
      favorite?: boolean;
      coverFile?: string | null;
    }
  ): RomRecord | null {
    if (this.jsonFallback) return this.jsonFallback.updateRom(id, patch);
    const current = this.getRom(id);
    if (!current) return null;
    const nextPlatform = patch.platform ?? current.platform;
    const nextSpec = PLATFORM_MAP[nextPlatform] ?? PLATFORM_MAP.arcade;
    const nextCore = patch.core && nextSpec.cores.includes(patch.core) ? patch.core : current.core;

    this.db!
      .prepare(
        `UPDATE roms SET title = ?, platform = ?, core = ?, description = ?, region = ?, year = ?, tags_json = ?, favorite = ?, cover_file = ? WHERE id = ?`
      )
      .run(
        patch.title !== undefined ? patch.title.trim().slice(0, 80) : current.title,
        nextPlatform,
        nextCore,
        patch.description !== undefined ? patch.description.slice(0, 500) : current.description,
        patch.region !== undefined ? patch.region.slice(0, 24) : current.region,
        patch.year !== undefined ? patch.year : current.year,
        JSON.stringify(patch.tags ?? current.tags),
        patch.favorite !== undefined ? (patch.favorite ? 1 : 0) : current.favorite ? 1 : 0,
        patch.coverFile !== undefined ? patch.coverFile : current.coverFile,
        id
      );
    const updated = this.db!.prepare(`SELECT * FROM roms WHERE id = ?`).get(id);
    return updated ? this.mapRomRow(updated) : null;
  }

  touchRomPlayed(id: string): void {
    if (this.jsonFallback) return this.jsonFallback.touchRomPlayed(id);
    this.db!.prepare(`UPDATE roms SET play_count = play_count + 1, last_played_at = ? WHERE id = ?`).run(Date.now(), id);
  }

  deleteRom(id: string, coversDir: string): boolean {
    if (this.jsonFallback) return this.jsonFallback.deleteRom(id, coversDir);
    const rom = this.getRom(id);
    if (!rom) return false;
    if (rom.source === 'upload' && fs.existsSync(rom.storagePath)) {
      try { fs.unlinkSync(rom.storagePath); } catch { /* ignore */ }
    }
    if (rom.coverFile) {
      const cf = path.join(coversDir, rom.coverFile);
      if (fs.existsSync(cf)) {
        try { fs.unlinkSync(cf); } catch { /* ignore */ }
      }
    }
    this.db!.prepare(`DELETE FROM save_states WHERE rom_id = ?`).run(id);
    this.db!.prepare(`DELETE FROM cheats WHERE rom_id = ?`).run(id);
    const res = this.db!.prepare(`DELETE FROM roms WHERE id = ?`).run(id);
    return Number(res.changes) > 0;
  }

  scanLibraryFolder(libraryRomsDir: string): { added: number; totalScanned: number } {
    if (this.jsonFallback) return this.jsonFallback.scanLibraryFolder(libraryRomsDir);
    if (!fs.existsSync(libraryRomsDir)) return { added: 0, totalScanned: 0 };
    const supportedExts = new Set(Object.values(PLATFORM_MAP).flatMap((p) => p.extensions));
    let added = 0;
    let totalScanned = 0;

    const walk = (dir: string, folderHint?: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name.startsWith('.')) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full, folderHint ?? entry.name);
        else if (entry.isFile()) {
          const ext = path.extname(entry.name).toLowerCase();
          if (!supportedExts.has(ext)) continue;
          totalScanned += 1;
          const exists = this.db!.prepare(`SELECT id FROM roms WHERE storage_path = ?`).get(full);
          if (exists) continue;
          const stat = fs.statSync(full);
          this.createRom({
            platform: detectPlatformFromFile(entry.name, folderHint),
            fileName: entry.name,
            storagePath: full,
            fileSize: stat.size,
            source: 'library',
          });
          added += 1;
        }
      }
    };
    walk(libraryRomsDir);
    return { added, totalScanned };
  }

  seedBundledStarterRoms(bundledRomsDir: string, coversDir: string): { added: number; total: number } {
    if (this.jsonFallback) return this.jsonFallback.seedBundledStarterRoms(bundledRomsDir, coversDir);
    const manifestPath = path.join(bundledRomsDir, 'manifest.json');
    if (!fs.existsSync(manifestPath)) return { added: 0, total: 0 };

    let entries: Array<{
      id: string;
      title: string;
      platform: PlatformId;
      core?: string;
      fileName: string;
      coverFile?: string | null;
      region?: string;
      year?: number | null;
      tags?: string[];
      description?: string;
    }>;
    try {
      entries = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      if (!Array.isArray(entries)) return { added: 0, total: 0 };
    } catch {
      return { added: 0, total: 0 };
    }

    fs.mkdirSync(coversDir, { recursive: true });
    let added = 0;
    for (const item of entries) {
      const romFull = path.join(bundledRomsDir, item.fileName);
      if (!fs.existsSync(romFull)) continue;

      const exists = this.db!.prepare(`SELECT id FROM roms WHERE storage_path = ?`).get(romFull);
      if (exists) continue;

      let coverFile: string | null = null;
      if (item.coverFile) {
        const srcCover = path.join(bundledRomsDir, 'covers', item.coverFile);
        if (fs.existsSync(srcCover)) {
          const destName = `starter_${path.basename(item.coverFile)}`;
          const destCover = path.join(coversDir, destName);
          if (!fs.existsSync(destCover)) {
            try { fs.copyFileSync(srcCover, destCover); } catch { /* ignore */ }
          }
          if (fs.existsSync(destCover)) coverFile = destName;
        }
      }

      const stat = fs.statSync(romFull);
      this.createRom({
        title: item.title,
        platform: item.platform,
        core: item.core,
        fileName: item.fileName,
        storagePath: romFull,
        fileSize: stat.size,
        source: 'library',
        coverFile,
        description: item.description,
        region: item.region || '开源经典',
        year: item.year ?? null,
        tags: item.tags ?? [],
      });
      added += 1;
    }

    return { added, total: entries.length };
  }

  listSaveStates(romId: string, playerId: string): SaveStateRecord[] {
    if (this.jsonFallback) return this.jsonFallback.listSaveStates(romId, playerId);
    const rows = this.db!
      .prepare(`SELECT * FROM save_states WHERE rom_id = ? AND player_id = ? ORDER BY slot ASC`)
      .all(romId, playerId) as any[];
    return rows.map((r) => ({
      id: r.id,
      romId: r.rom_id,
      playerId: r.player_id,
      slot: r.slot,
      label: r.label,
      fileSize: r.file_size,
      screenshotDataUrl: r.screenshot_data_url ?? null,
      updatedAt: r.updated_at,
    }));
  }

  getSaveState(id: string): (SaveStateRecord & { filePath: string }) | null {
    if (this.jsonFallback) return this.jsonFallback.getSaveState(id);
    const r = this.db!.prepare(`SELECT * FROM save_states WHERE id = ?`).get(id) as any;
    if (!r) return null;
    return {
      id: r.id,
      romId: r.rom_id,
      playerId: r.player_id,
      slot: r.slot,
      label: r.label,
      filePath: r.file_path,
      fileSize: r.file_size,
      screenshotDataUrl: r.screenshot_data_url ?? null,
      updatedAt: r.updated_at,
    };
  }

  upsertSaveState(params: {
    romId: string;
    playerId: string;
    slot: number;
    label?: string;
    filePath: string;
    fileSize: number;
    screenshotDataUrl?: string | null;
  }): SaveStateRecord {
    if (this.jsonFallback) return this.jsonFallback.upsertSaveState(params);
    const slot = Math.max(1, Math.min(4, Math.floor(params.slot)));
    const now = Date.now();
    const label = (params.label?.trim() || `云存档 #${slot}`).slice(0, 32);
    const existing = this.db!
      .prepare(`SELECT id FROM save_states WHERE rom_id = ? AND player_id = ? AND slot = ?`)
      .get(params.romId, params.playerId, slot) as { id: string } | undefined;

    if (existing) {
      this.db!
        .prepare(
          `UPDATE save_states SET label = ?, file_path = ?, file_size = ?, screenshot_data_url = ?, updated_at = ? WHERE id = ?`
        )
        .run(label, params.filePath, params.fileSize, params.screenshotDataUrl ?? null, now, existing.id);
      return {
        id: existing.id,
        romId: params.romId,
        playerId: params.playerId,
        slot,
        label,
        fileSize: params.fileSize,
        screenshotDataUrl: params.screenshotDataUrl ?? null,
        updatedAt: now,
      };
    }

    const id = 'sav_' + crypto.randomBytes(6).toString('hex');
    this.db!
      .prepare(
        `INSERT INTO save_states (id, rom_id, player_id, slot, label, file_path, file_size, screenshot_data_url, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, params.romId, params.playerId, slot, label, params.filePath, params.fileSize, params.screenshotDataUrl ?? null, now);
    return {
      id,
      romId: params.romId,
      playerId: params.playerId,
      slot,
      label,
      fileSize: params.fileSize,
      screenshotDataUrl: params.screenshotDataUrl ?? null,
      updatedAt: now,
    };
  }

  deleteSaveState(id: string, playerId: string): boolean {
    if (this.jsonFallback) return this.jsonFallback.deleteSaveState(id, playerId);
    const row = this.getSaveState(id);
    if (!row || row.playerId !== playerId) return false;
    if (fs.existsSync(row.filePath)) {
      try { fs.unlinkSync(row.filePath); } catch { /* ignore */ }
    }
    const res = this.db!.prepare(`DELETE FROM save_states WHERE id = ?`).run(id);
    return Number(res.changes) > 0;
  }

  listCheats(romId: string): CheatEntry[] {
    if (this.jsonFallback) return this.jsonFallback.listCheats(romId);
    const rows = this.db!.prepare(`SELECT * FROM cheats WHERE rom_id = ? ORDER BY created_at DESC`).all(romId) as any[];
    return rows.map((r) => ({
      id: r.id,
      romId: r.rom_id,
      name: r.name,
      code: r.code,
      enabled: Boolean(r.enabled),
      createdAt: r.created_at,
    }));
  }

  addCheat(romId: string, name: string, code: string): CheatEntry {
    if (this.jsonFallback) return this.jsonFallback.addCheat(romId, name, code);
    const id = 'cht_' + crypto.randomBytes(5).toString('hex');
    const now = Date.now();
    this.db!
      .prepare(`INSERT INTO cheats (id, rom_id, name, code, enabled, created_at) VALUES (?, ?, ?, ?, 1, ?)`)
      .run(id, romId, name.trim().slice(0, 40), code.trim().slice(0, 120), now);
    return { id, romId, name: name.trim().slice(0, 40), code: code.trim().slice(0, 120), enabled: true, createdAt: now };
  }

  toggleCheat(id: string, enabled: boolean): boolean {
    if (this.jsonFallback) return this.jsonFallback.toggleCheat(id, enabled);
    const res = this.db!.prepare(`UPDATE cheats SET enabled = ? WHERE id = ?`).run(enabled ? 1 : 0, id);
    return Number(res.changes) > 0;
  }

  deleteCheat(id: string): boolean {
    if (this.jsonFallback) return this.jsonFallback.deleteCheat(id);
    const res = this.db!.prepare(`DELETE FROM cheats WHERE id = ?`).run(id);
    return Number(res.changes) > 0;
  }

  // ================= Mini-Game Scores, Matches & Word/Quiz Banks =================
  submitSoloScore(params: {
    clientRecordId?: string;
    gameId: string;
    player: PlayerProfile;
    score: number;
    meta?: Record<string, unknown>;
    createdAt?: number;
  }): SoloScoreEntry {
    if (this.jsonFallback) return this.jsonFallback.submitSoloScore(params);
    const db = this.db!;
    const createdAt = params.createdAt && Number.isFinite(params.createdAt) ? params.createdAt : Date.now();
    const recordId = params.clientRecordId?.trim() || null;

    if (recordId) {
      const existing = db
        .prepare(
          `SELECT id, game_id, player_id, nickname, avatar, score, meta_json, created_at FROM solo_scores WHERE client_record_id = ?`
        )
        .get(recordId) as
        | {
            id: number;
            game_id: string;
            player_id: string;
            nickname: string;
            avatar: string;
            score: number;
            meta_json: string | null;
            created_at: number;
          }
        | undefined;
      if (existing) {
        return {
          id: existing.id,
          gameId: existing.game_id,
          playerId: existing.player_id,
          nickname: existing.nickname,
          avatar: existing.avatar,
          score: existing.score,
          meta: existing.meta_json ? JSON.parse(existing.meta_json) : undefined,
          createdAt: existing.created_at,
        };
      }
    }

    const res = db
      .prepare(
        `INSERT INTO solo_scores (client_record_id, game_id, player_id, nickname, avatar, score, meta_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        recordId,
        params.gameId,
        params.player.id,
        params.player.nickname,
        params.player.avatar,
        params.score,
        params.meta ? JSON.stringify(params.meta) : null,
        createdAt
      );

    return {
      id: Number(res.lastInsertRowid),
      gameId: params.gameId,
      playerId: params.player.id,
      nickname: params.player.nickname,
      avatar: params.player.avatar,
      score: params.score,
      meta: params.meta,
      createdAt,
    };
  }

  getSoloLeaderboard(params: {
    gameId: string;
    scope: 'all' | 'today';
    direction: 'higher' | 'lower';
    limit?: number;
  }): SoloScoreEntry[] {
    if (this.jsonFallback) return this.jsonFallback.getSoloLeaderboard(params);
    const db = this.db!;
    const limit = Math.min(50, Math.max(1, params.limit ?? 20));
    const order = params.direction === 'lower' ? 'ASC' : 'DESC';
    const since = params.scope === 'today' ? new Date(new Date().setHours(0, 0, 0, 0)).getTime() : 0;

    const aggFn = params.direction === 'lower' ? 'MIN' : 'MAX';
    const rows = db
      .prepare(
        `SELECT s.id, s.game_id, s.player_id, s.nickname, s.avatar, s.score, s.meta_json, s.created_at
         FROM solo_scores s
         INNER JOIN (
           SELECT player_id, ${aggFn}(score) AS best_score
           FROM solo_scores
           WHERE game_id = ? AND created_at >= ?
           GROUP BY player_id
         ) b ON s.player_id = b.player_id AND s.score = b.best_score
         WHERE s.game_id = ? AND s.created_at >= ?
         GROUP BY s.player_id
         ORDER BY s.score ${order}, s.created_at ASC
         LIMIT ?`
      )
      .all(params.gameId, since, params.gameId, since, limit) as Array<{
      id: number;
      game_id: string;
      player_id: string;
      nickname: string;
      avatar: string;
      score: number;
      meta_json: string | null;
      created_at: number;
    }>;

    return rows.map((row) => ({
      id: row.id,
      gameId: row.game_id,
      playerId: row.player_id,
      nickname: row.nickname,
      avatar: row.avatar,
      score: row.score,
      meta: row.meta_json ? JSON.parse(row.meta_json) : undefined,
      createdAt: row.created_at,
    }));
  }

  recordMatch(params: {
    roomCode: string;
    gameId: string;
    players: Array<{ id: string; nickname: string; avatar: string; isBot?: boolean }>;
    winnerIds: string[];
    summary: string;
    durationSec: number;
  }): MatchRecordEntry {
    if (this.jsonFallback) return this.jsonFallback.recordMatch(params);
    const createdAt = Date.now();
    const res = this.db!
      .prepare(
        `INSERT INTO match_records (room_code, game_id, players_json, winner_ids_json, summary, duration_sec, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        params.roomCode,
        params.gameId,
        JSON.stringify(params.players),
        JSON.stringify(params.winnerIds),
        params.summary,
        Math.max(0, Math.round(params.durationSec)),
        createdAt
      );

    return {
      id: Number(res.lastInsertRowid),
      roomCode: params.roomCode,
      gameId: params.gameId,
      players: params.players,
      winnerIds: params.winnerIds,
      summary: params.summary,
      durationSec: Math.max(0, Math.round(params.durationSec)),
      createdAt,
    };
  }

  getRecentMatches(limit = 30, gameId?: string): MatchRecordEntry[] {
    if (this.jsonFallback) return this.jsonFallback.getRecentMatches(limit, gameId);
    const db = this.db!;
    const safeLimit = Math.min(100, Math.max(1, limit));
    const rows = (
      gameId
        ? db.prepare(`SELECT * FROM match_records WHERE game_id = ? ORDER BY created_at DESC LIMIT ?`).all(gameId, safeLimit)
        : db.prepare(`SELECT * FROM match_records ORDER BY created_at DESC LIMIT ?`).all(safeLimit)
    ) as Array<{
      id: number;
      room_code: string;
      game_id: string;
      players_json: string;
      winner_ids_json: string;
      summary: string;
      duration_sec: number;
      created_at: number;
    }>;

    return rows.map((row) => ({
      id: row.id,
      roomCode: row.room_code,
      gameId: row.game_id,
      players: JSON.parse(row.players_json),
      winnerIds: JSON.parse(row.winner_ids_json),
      summary: row.summary,
      durationSec: row.duration_sec,
      createdAt: row.created_at,
    }));
  }

  listWords(bankType: 'draw' | 'undercover'): WordBankItem[] {
    if (this.jsonFallback) return this.jsonFallback.listWords(bankType);
    const rows = this.db!
      .prepare(`SELECT id, bank_type, category, primary_text, secondary_text, created_at FROM word_banks WHERE bank_type = ? ORDER BY id DESC`)
      .all(bankType) as Array<{
      id: number;
      bank_type: 'draw' | 'undercover';
      category: string;
      primary_text: string;
      secondary_text: string | null;
      created_at: number;
    }>;
    return rows.map((row) => ({
      id: row.id,
      bankType: row.bank_type,
      category: row.category,
      primaryText: row.primary_text,
      secondaryText: row.secondary_text,
      createdAt: row.created_at,
    }));
  }

  addWord(params: {
    bankType: 'draw' | 'undercover';
    category: string;
    primaryText: string;
    secondaryText?: string;
  }): WordBankItem {
    if (this.jsonFallback) return this.jsonFallback.addWord(params);
    const now = Date.now();
    const res = this.db!
      .prepare(`INSERT INTO word_banks (bank_type, category, primary_text, secondary_text, created_at) VALUES (?, ?, ?, ?, ?)`)
      .run(
        params.bankType,
        params.category.trim() || '自定义',
        params.primaryText.trim(),
        params.bankType === 'undercover' ? (params.secondaryText?.trim() || '') : null,
        now
      );
    return {
      id: Number(res.lastInsertRowid),
      bankType: params.bankType,
      category: params.category.trim() || '自定义',
      primaryText: params.primaryText.trim(),
      secondaryText: params.bankType === 'undercover' ? (params.secondaryText?.trim() || '') : null,
      createdAt: now,
    };
  }

  deleteWord(id: number): boolean {
    if (this.jsonFallback) return this.jsonFallback.deleteWord(id);
    const res = this.db!.prepare(`DELETE FROM word_banks WHERE id = ?`).run(id);
    return Number(res.changes) > 0;
  }

  listQuizQuestions(): QuizQuestionItem[] {
    if (this.jsonFallback) return this.jsonFallback.listQuizQuestions();
    const rows = this.db!
      .prepare(`SELECT id, category, question, options_json, answer_index, created_at FROM quiz_questions ORDER BY id DESC`)
      .all() as Array<{
      id: number;
      category: string;
      question: string;
      options_json: string;
      answer_index: number;
      created_at: number;
    }>;
    return rows.map((row) => ({
      id: row.id,
      category: row.category,
      question: row.question,
      options: JSON.parse(row.options_json) as [string, string, string, string],
      answerIndex: row.answer_index,
      createdAt: row.created_at,
    }));
  }

  addQuizQuestion(params: {
    category: string;
    question: string;
    options: [string, string, string, string];
    answerIndex: number;
  }): QuizQuestionItem {
    if (this.jsonFallback) return this.jsonFallback.addQuizQuestion(params);
    const now = Date.now();
    const res = this.db!
      .prepare(`INSERT INTO quiz_questions (category, question, options_json, answer_index, created_at) VALUES (?, ?, ?, ?, ?)`)
      .run(
        params.category.trim() || '自定义',
        params.question.trim(),
        JSON.stringify(params.options),
        Math.max(0, Math.min(3, Math.floor(params.answerIndex))),
        now
      );
    return {
      id: Number(res.lastInsertRowid),
      category: params.category.trim() || '自定义',
      question: params.question.trim(),
      options: params.options,
      answerIndex: Math.max(0, Math.min(3, Math.floor(params.answerIndex))),
      createdAt: now,
    };
  }

  deleteQuizQuestion(id: number): boolean {
    if (this.jsonFallback) return this.jsonFallback.deleteQuizQuestion(id);
    const res = this.db!.prepare(`DELETE FROM quiz_questions WHERE id = ?`).run(id);
    return Number(res.changes) > 0;
  }

  close(): void {
    if (this.jsonFallback) this.jsonFallback.close();
    else this.db?.close();
  }
}
