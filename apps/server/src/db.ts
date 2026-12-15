import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  cleanRomTitle,
  detectPlatformFromFile,
  PLATFORM_MAP,
  type CheatEntry,
  type PlatformId,
  type PlayerProfile,
  type RomRecord,
  type SaveStateRecord,
} from '@retro-arcade/shared';

export class ArcadeDatabase {
  private db: DatabaseSync;

  constructor(dbPath: string) {
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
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
    `);
  }

  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  // ============== Players ==============
  createOrUpdatePlayer(params: { token?: string; nickname: string; avatar: string }): { player: PlayerProfile; token: string } {
    const now = Date.now();
    const nickname = params.nickname.trim().slice(0, 16) || '复古玩家';
    const avatar = params.avatar.trim() || '🕹️';

    if (params.token) {
      const existing = this.getPlayerByToken(params.token);
      if (existing) {
        this.db.prepare(`UPDATE players SET nickname = ?, avatar = ?, updated_at = ? WHERE id = ?`).run(nickname, avatar, now, existing.id);
        return { player: { ...existing, nickname, avatar }, token: params.token };
      }
    }

    const id = 'p_' + crypto.randomBytes(6).toString('hex');
    const token = crypto.randomBytes(24).toString('hex');
    this.db
      .prepare(`INSERT INTO players (id, token_hash, nickname, avatar, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(id, this.hashToken(token), nickname, avatar, now, now);
    return { player: { id, nickname, avatar, createdAt: now }, token };
  }

  getPlayerByToken(token: string): PlayerProfile | null {
    if (!token) return null;
    const row = this.db
      .prepare(`SELECT id, nickname, avatar, created_at FROM players WHERE token_hash = ?`)
      .get(this.hashToken(token)) as { id: string; nickname: string; avatar: string; created_at: number } | undefined;
    return row ? { id: row.id, nickname: row.nickname, avatar: row.avatar, createdAt: row.created_at } : null;
  }

  // ============== ROM Library (RomM-inspired) ==============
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
    const rows = this.db.prepare(`SELECT * FROM roms ORDER BY favorite DESC, last_played_at DESC, created_at DESC`).all() as any[];
    let list = rows.map((r) => this.mapRomRow(r));
    if (filter?.platform && filter.platform !== 'all') {
      list = list.filter((r) => r.platform === filter.platform);
    }
    if (filter?.favoriteOnly) {
      list = list.filter((r) => r.favorite);
    }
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
    const row = this.db.prepare(`SELECT COUNT(*) AS cnt FROM roms`).get() as { cnt: number };
    return row.cnt;
  }

  getRom(id: string): (RomRecord & { storagePath: string; coverFile: string | null }) | null {
    const row = this.db.prepare(`SELECT * FROM roms WHERE id = ?`).get(id) as any;
    if (!row) return null;
    return {
      ...this.mapRomRow(row),
      storagePath: row.storage_path,
      coverFile: row.cover_file || null,
    };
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
    const existing = this.db.prepare(`SELECT * FROM roms WHERE storage_path = ?`).get(params.storagePath) as any;
    if (existing) return this.mapRomRow(existing);

    const id = 'rom_' + crypto.randomBytes(6).toString('hex');
    const spec = PLATFORM_MAP[params.platform] ?? PLATFORM_MAP.arcade;
    const core = params.core && spec.cores.includes(params.core) ? params.core : spec.defaultCore;
    const title = (params.title?.trim() || cleanRomTitle(params.fileName)).slice(0, 80);
    const now = Date.now();

    this.db
      .prepare(
        `INSERT INTO roms (id, title, platform, core, file_name, storage_path, file_size, source, cover_file, description, region, year, tags_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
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

    return this.mapRomRow(this.db.prepare(`SELECT * FROM roms WHERE id = ?`).get(id));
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
    const current = this.getRom(id);
    if (!current) return null;
    const nextPlatform = patch.platform ?? current.platform;
    const nextSpec = PLATFORM_MAP[nextPlatform] ?? PLATFORM_MAP.arcade;
    const nextCore = patch.core && nextSpec.cores.includes(patch.core) ? patch.core : current.core;

    this.db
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
    const updated = this.getRom(id);
    return updated ? this.mapRomRow(this.db.prepare(`SELECT * FROM roms WHERE id = ?`).get(id)) : null;
  }

  touchRomPlayed(id: string): void {
    this.db.prepare(`UPDATE roms SET play_count = play_count + 1, last_played_at = ? WHERE id = ?`).run(Date.now(), id);
  }

  deleteRom(id: string, coversDir: string): boolean {
    const rom = this.getRom(id);
    if (!rom) return false;
    if (rom.source === 'upload' && fs.existsSync(rom.storagePath)) {
      try {
        fs.unlinkSync(rom.storagePath);
      } catch {
        // ignore
      }
    }
    if (rom.coverFile) {
      const cf = path.join(coversDir, rom.coverFile);
      if (fs.existsSync(cf)) {
        try {
          fs.unlinkSync(cf);
        } catch {
          // ignore
        }
      }
    }
    this.db.prepare(`DELETE FROM save_states WHERE rom_id = ?`).run(id);
    this.db.prepare(`DELETE FROM cheats WHERE rom_id = ?`).run(id);
    const res = this.db.prepare(`DELETE FROM roms WHERE id = ?`).run(id);
    return Number(res.changes) > 0;
  }

  scanLibraryFolder(libraryRomsDir: string): { added: number; totalScanned: number } {
    if (!fs.existsSync(libraryRomsDir)) return { added: 0, totalScanned: 0 };
    const supportedExts = new Set(
      Object.values(PLATFORM_MAP).flatMap((p) => p.extensions)
    );
    let added = 0;
    let totalScanned = 0;

    const walk = (dir: string, folderHint?: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name.startsWith('.')) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full, folderHint ?? entry.name);
        } else if (entry.isFile()) {
          const ext = path.extname(entry.name).toLowerCase();
          if (!supportedExts.has(ext)) continue;
          totalScanned += 1;
          const exists = this.db.prepare(`SELECT id FROM roms WHERE storage_path = ?`).get(full);
          if (exists) continue;
          const stat = fs.statSync(full);
          const platform = detectPlatformFromFile(entry.name, folderHint);
          this.createRom({
            platform,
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

  // ============== Cloud Save States (4 slots per ROM per player) ==============
  listSaveStates(romId: string, playerId: string): SaveStateRecord[] {
    const rows = this.db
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
    const r = this.db.prepare(`SELECT * FROM save_states WHERE id = ?`).get(id) as any;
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
    const slot = Math.max(1, Math.min(4, Math.floor(params.slot)));
    const now = Date.now();
    const label = (params.label?.trim() || `云存档 #${slot}`).slice(0, 32);
    const existing = this.db
      .prepare(`SELECT id FROM save_states WHERE rom_id = ? AND player_id = ? AND slot = ?`)
      .get(params.romId, params.playerId, slot) as { id: string } | undefined;

    if (existing) {
      this.db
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
    this.db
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
    const row = this.getSaveState(id);
    if (!row || row.playerId !== playerId) return false;
    if (fs.existsSync(row.filePath)) {
      try {
        fs.unlinkSync(row.filePath);
      } catch {
        // ignore
      }
    }
    const res = this.db.prepare(`DELETE FROM save_states WHERE id = ?`).run(id);
    return Number(res.changes) > 0;
  }

  // ============== Cheats ==============
  listCheats(romId: string): CheatEntry[] {
    const rows = this.db.prepare(`SELECT * FROM cheats WHERE rom_id = ? ORDER BY created_at DESC`).all(romId) as any[];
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
    const id = 'cht_' + crypto.randomBytes(5).toString('hex');
    const now = Date.now();
    this.db
      .prepare(`INSERT INTO cheats (id, rom_id, name, code, enabled, created_at) VALUES (?, ?, ?, ?, 1, ?)`)
      .run(id, romId, name.trim().slice(0, 40), code.trim().slice(0, 120), now);
    return { id, romId, name: name.trim().slice(0, 40), code: code.trim().slice(0, 120), enabled: true, createdAt: now };
  }

  toggleCheat(id: string, enabled: boolean): boolean {
    const res = this.db.prepare(`UPDATE cheats SET enabled = ? WHERE id = ?`).run(enabled ? 1 : 0, id);
    return Number(res.changes) > 0;
  }

  deleteCheat(id: string): boolean {
    const res = this.db.prepare(`DELETE FROM cheats WHERE id = ?`).run(id);
    return Number(res.changes) > 0;
  }

  close(): void {
    this.db.close();
  }
}
