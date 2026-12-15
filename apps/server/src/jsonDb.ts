import crypto from 'node:crypto';
import fs from 'node:fs';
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

interface StoredPlayer {
  id: string;
  tokenHash: string;
  nickname: string;
  avatar: string;
  createdAt: number;
  updatedAt: number;
}

interface StoredRom extends RomRecord {
  storagePath: string;
  coverFile: string | null;
}

interface StoredSave extends SaveStateRecord {
  filePath: string;
}

interface StoredSoloScore extends SoloScoreEntry {
  clientRecordId: string | null;
}

interface JsonArcadeData {
  nextScoreId: number;
  nextMatchId: number;
  nextWordId: number;
  nextQuizId: number;
  players: StoredPlayer[];
  roms: StoredRom[];
  saves: StoredSave[];
  cheats: CheatEntry[];
  soloScores: StoredSoloScore[];
  matchRecords: MatchRecordEntry[];
  wordBanks: WordBankItem[];
  quizQuestions: QuizQuestionItem[];
}

export class JsonArcadeStore {
  private filePath: string;
  private data: JsonArcadeData;

  constructor(dbPath: string) {
    this.filePath = dbPath.endsWith('.json') ? dbPath : dbPath.replace(/\.db$/i, '') + '-store.json';
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    this.data = this.load();
    this.seedMinigameDefaults();
  }

  private empty(): JsonArcadeData {
    return {
      nextScoreId: 1,
      nextMatchId: 1,
      nextWordId: 1,
      nextQuizId: 1,
      players: [],
      roms: [],
      saves: [],
      cheats: [],
      soloScores: [],
      matchRecords: [],
      wordBanks: [],
      quizQuestions: [],
    };
  }

  private load(): JsonArcadeData {
    if (!fs.existsSync(this.filePath)) return this.empty();
    try {
      const p = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Partial<JsonArcadeData>;
      return {
        ...this.empty(),
        ...p,
        players: Array.isArray(p.players) ? p.players : [],
        roms: Array.isArray(p.roms) ? p.roms : [],
        saves: Array.isArray(p.saves) ? p.saves : [],
        cheats: Array.isArray(p.cheats) ? p.cheats : [],
        soloScores: Array.isArray(p.soloScores) ? p.soloScores : [],
        matchRecords: Array.isArray(p.matchRecords) ? p.matchRecords : [],
        wordBanks: Array.isArray(p.wordBanks) ? p.wordBanks : [],
        quizQuestions: Array.isArray(p.quizQuestions) ? p.quizQuestions : [],
      };
    } catch {
      return this.empty();
    }
  }

  private seedMinigameDefaults(): void {
    const now = Date.now();
    let changed = false;

    if (!this.data.wordBanks.some((w) => w.bankType === 'draw')) {
      for (const item of DEFAULT_DRAW_WORDS) {
        this.data.wordBanks.push({
          id: this.data.nextWordId++,
          bankType: 'draw',
          category: item.category,
          primaryText: item.word,
          secondaryText: null,
          createdAt: now,
        });
      }
      changed = true;
    }

    if (!this.data.wordBanks.some((w) => w.bankType === 'undercover')) {
      for (const pair of DEFAULT_UNDERCOVER_PAIRS) {
        this.data.wordBanks.push({
          id: this.data.nextWordId++,
          bankType: 'undercover',
          category: pair.category,
          primaryText: pair.civilian,
          secondaryText: pair.spy,
          createdAt: now,
        });
      }
      changed = true;
    }

    if (this.data.quizQuestions.length === 0) {
      for (const q of DEFAULT_QUIZ_QUESTIONS) {
        this.data.quizQuestions.push({
          id: this.data.nextQuizId++,
          category: q.category,
          question: q.question,
          options: q.options,
          answerIndex: q.answerIndex,
          createdAt: now,
        });
      }
      changed = true;
    }

    if (changed) this.persist();
  }

  private persist(): void {
    try {
      const tmp = `${this.filePath}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data), 'utf8');
      fs.renameSync(tmp, this.filePath);
    } catch {
      // ignore transient write errors
    }
  }

  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  private toPublicRom(r: StoredRom): RomRecord {
    const { storagePath: _sp, coverFile: _cf, ...pub } = r;
    return pub;
  }

  createOrUpdatePlayer(params: { token?: string; nickname: string; avatar: string }): { player: PlayerProfile; token: string } {
    const now = Date.now();
    const nickname = params.nickname.trim().slice(0, 16) || '复古玩家';
    const avatar = params.avatar.trim() || '🕹️';

    if (params.token) {
      const hash = this.hashToken(params.token);
      const found = this.data.players.find((p) => p.tokenHash === hash);
      if (found) {
        found.nickname = nickname;
        found.avatar = avatar;
        found.updatedAt = now;
        this.persist();
        return { player: { id: found.id, nickname, avatar, createdAt: found.createdAt }, token: params.token };
      }
    }

    const id = 'p_' + crypto.randomBytes(6).toString('hex');
    const token = crypto.randomBytes(24).toString('hex');
    this.data.players.push({ id, tokenHash: this.hashToken(token), nickname, avatar, createdAt: now, updatedAt: now });
    this.persist();
    return { player: { id, nickname, avatar, createdAt: now }, token };
  }

  getPlayerByToken(token: string): PlayerProfile | null {
    if (!token) return null;
    const found = this.data.players.find((p) => p.tokenHash === this.hashToken(token));
    return found ? { id: found.id, nickname: found.nickname, avatar: found.avatar, createdAt: found.createdAt } : null;
  }

  listRoms(filter?: { platform?: string; query?: string; favoriteOnly?: boolean }): RomRecord[] {
    let list = [...this.data.roms].sort((a, b) => {
      if (Number(b.favorite) !== Number(a.favorite)) return Number(b.favorite) - Number(a.favorite);
      const lpDiff = (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0);
      return lpDiff !== 0 ? lpDiff : b.createdAt - a.createdAt;
    });
    if (filter?.platform && filter.platform !== 'all') {
      list = list.filter((r) => r.platform === filter.platform);
    }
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
    return list.map((r) => this.toPublicRom(r));
  }

  getRomCount(): number {
    return this.data.roms.length;
  }

  getRom(id: string): (RomRecord & { storagePath: string; coverFile: string | null }) | null {
    const found = this.data.roms.find((r) => r.id === id);
    return found ? { ...found } : null;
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
    const existing = this.data.roms.find((r) => r.storagePath === params.storagePath);
    if (existing) return this.toPublicRom(existing);

    const id = 'rom_' + crypto.randomBytes(6).toString('hex');
    const spec = PLATFORM_MAP[params.platform] ?? PLATFORM_MAP.arcade;
    const core = params.core && spec.cores.includes(params.core) ? params.core : spec.defaultCore;
    const coverFile = params.coverFile ?? null;
    const record: StoredRom = {
      id,
      title: (params.title?.trim() || cleanRomTitle(params.fileName)).slice(0, 80),
      platform: params.platform,
      core,
      fileName: params.fileName,
      storagePath: params.storagePath,
      fileSize: params.fileSize,
      source: params.source,
      coverFile,
      coverUrl: coverFile ? `/api/covers/${encodeURIComponent(coverFile)}` : null,
      description: params.description ?? '',
      region: params.region ?? '通用',
      year: params.year ?? null,
      tags: params.tags ?? [],
      favorite: false,
      playCount: 0,
      lastPlayedAt: null,
      createdAt: Date.now(),
    };
    this.data.roms.push(record);
    this.persist();
    return this.toPublicRom(record);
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
    const target = this.data.roms.find((r) => r.id === id);
    if (!target) return null;
    if (patch.title !== undefined) target.title = patch.title.trim().slice(0, 80);
    if (patch.platform !== undefined) target.platform = patch.platform;
    const spec = PLATFORM_MAP[target.platform] ?? PLATFORM_MAP.arcade;
    if (patch.core && spec.cores.includes(patch.core)) target.core = patch.core;
    if (patch.description !== undefined) target.description = patch.description.slice(0, 500);
    if (patch.region !== undefined) target.region = patch.region.slice(0, 24);
    if (patch.year !== undefined) target.year = patch.year;
    if (patch.tags !== undefined) target.tags = patch.tags;
    if (patch.favorite !== undefined) target.favorite = patch.favorite;
    if (patch.coverFile !== undefined) {
      target.coverFile = patch.coverFile;
      target.coverUrl = patch.coverFile ? `/api/covers/${encodeURIComponent(patch.coverFile)}` : null;
    }
    this.persist();
    return this.toPublicRom(target);
  }

  touchRomPlayed(id: string): void {
    const target = this.data.roms.find((r) => r.id === id);
    if (!target) return;
    target.playCount += 1;
    target.lastPlayedAt = Date.now();
    this.persist();
  }

  deleteRom(id: string, coversDir: string): boolean {
    const idx = this.data.roms.findIndex((r) => r.id === id);
    if (idx === -1) return false;
    const rom = this.data.roms[idx];
    if (rom.source === 'upload' && fs.existsSync(rom.storagePath)) {
      try { fs.unlinkSync(rom.storagePath); } catch { /* ignore */ }
    }
    if (rom.coverFile) {
      const cf = path.join(coversDir, rom.coverFile);
      if (fs.existsSync(cf)) {
        try { fs.unlinkSync(cf); } catch { /* ignore */ }
      }
    }
    this.data.roms.splice(idx, 1);
    this.data.saves = this.data.saves.filter((s) => s.romId !== id);
    this.data.cheats = this.data.cheats.filter((c) => c.romId !== id);
    this.persist();
    return true;
  }

  scanLibraryFolder(libraryRomsDir: string): { added: number; totalScanned: number } {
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
          if (this.data.roms.some((r) => r.storagePath === full)) continue;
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
      if (this.data.roms.some((r) => r.storagePath === romFull)) continue;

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
    return this.data.saves
      .filter((s) => s.romId === romId && s.playerId === playerId)
      .sort((a, b) => a.slot - b.slot)
      .map(({ filePath: _fp, ...pub }) => pub);
  }

  getSaveState(id: string): (SaveStateRecord & { filePath: string }) | null {
    const found = this.data.saves.find((s) => s.id === id);
    return found ? { ...found } : null;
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
    const existing = this.data.saves.find(
      (s) => s.romId === params.romId && s.playerId === params.playerId && s.slot === slot
    );
    if (existing) {
      existing.label = label;
      existing.filePath = params.filePath;
      existing.fileSize = params.fileSize;
      existing.screenshotDataUrl = params.screenshotDataUrl ?? null;
      existing.updatedAt = now;
      this.persist();
      const { filePath: _fp, ...pub } = existing;
      return pub;
    }

    const record: StoredSave = {
      id: 'sav_' + crypto.randomBytes(6).toString('hex'),
      romId: params.romId,
      playerId: params.playerId,
      slot,
      label,
      filePath: params.filePath,
      fileSize: params.fileSize,
      screenshotDataUrl: params.screenshotDataUrl ?? null,
      updatedAt: now,
    };
    this.data.saves.push(record);
    this.persist();
    const { filePath: _fp, ...pub } = record;
    return pub;
  }

  deleteSaveState(id: string, playerId: string): boolean {
    const idx = this.data.saves.findIndex((s) => s.id === id && s.playerId === playerId);
    if (idx === -1) return false;
    const item = this.data.saves[idx];
    if (fs.existsSync(item.filePath)) {
      try { fs.unlinkSync(item.filePath); } catch { /* ignore */ }
    }
    this.data.saves.splice(idx, 1);
    this.persist();
    return true;
  }

  listCheats(romId: string): CheatEntry[] {
    return this.data.cheats.filter((c) => c.romId === romId).sort((a, b) => b.createdAt - a.createdAt);
  }

  addCheat(romId: string, name: string, code: string): CheatEntry {
    const entry: CheatEntry = {
      id: 'cht_' + crypto.randomBytes(5).toString('hex'),
      romId,
      name: name.trim().slice(0, 40),
      code: code.trim().slice(0, 120),
      enabled: true,
      createdAt: Date.now(),
    };
    this.data.cheats.push(entry);
    this.persist();
    return entry;
  }

  toggleCheat(id: string, enabled: boolean): boolean {
    const found = this.data.cheats.find((c) => c.id === id);
    if (!found) return false;
    found.enabled = enabled;
    this.persist();
    return true;
  }

  deleteCheat(id: string): boolean {
    const before = this.data.cheats.length;
    this.data.cheats = this.data.cheats.filter((c) => c.id !== id);
    if (this.data.cheats.length !== before) {
      this.persist();
      return true;
    }
    return false;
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
    const createdAt = params.createdAt && Number.isFinite(params.createdAt) ? params.createdAt : Date.now();
    const recordId = params.clientRecordId?.trim() || null;

    if (recordId) {
      const existing = this.data.soloScores.find((s) => s.clientRecordId === recordId);
      if (existing) {
        const { clientRecordId: _ignored, ...rest } = existing;
        return rest;
      }
    }

    const entry: StoredSoloScore = {
      id: this.data.nextScoreId++,
      clientRecordId: recordId,
      gameId: params.gameId,
      playerId: params.player.id,
      nickname: params.player.nickname,
      avatar: params.player.avatar,
      score: params.score,
      meta: params.meta,
      createdAt,
    };
    this.data.soloScores.push(entry);
    if (this.data.soloScores.length > 5000) {
      this.data.soloScores = this.data.soloScores.slice(-5000);
    }
    this.persist();
    const { clientRecordId: _ignored, ...publicEntry } = entry;
    return publicEntry;
  }

  getSoloLeaderboard(params: {
    gameId: string;
    scope: 'all' | 'today';
    direction: 'higher' | 'lower';
    limit?: number;
  }): SoloScoreEntry[] {
    const limit = Math.min(50, Math.max(1, params.limit ?? 20));
    const since = params.scope === 'today' ? new Date(new Date().setHours(0, 0, 0, 0)).getTime() : 0;

    const bestByPlayer = new Map<string, SoloScoreEntry>();
    for (const s of this.data.soloScores) {
      if (s.gameId !== params.gameId || s.createdAt < since) continue;
      const prev = bestByPlayer.get(s.playerId);
      const isBetter =
        !prev ||
        (params.direction === 'lower' ? s.score < prev.score : s.score > prev.score) ||
        (s.score === prev.score && s.createdAt < prev.createdAt);
      if (isBetter) {
        const { clientRecordId: _ignored, ...clean } = s;
        bestByPlayer.set(s.playerId, clean);
      }
    }

    return Array.from(bestByPlayer.values())
      .sort((a, b) => {
        const diff = params.direction === 'lower' ? a.score - b.score : b.score - a.score;
        return diff !== 0 ? diff : a.createdAt - b.createdAt;
      })
      .slice(0, limit);
  }

  recordMatch(params: {
    roomCode: string;
    gameId: string;
    players: Array<{ id: string; nickname: string; avatar: string; isBot?: boolean }>;
    winnerIds: string[];
    summary: string;
    durationSec: number;
  }): MatchRecordEntry {
    const entry: MatchRecordEntry = {
      id: this.data.nextMatchId++,
      roomCode: params.roomCode,
      gameId: params.gameId,
      players: params.players,
      winnerIds: params.winnerIds,
      summary: params.summary,
      durationSec: Math.max(0, Math.round(params.durationSec)),
      createdAt: Date.now(),
    };
    this.data.matchRecords.unshift(entry);
    if (this.data.matchRecords.length > 500) {
      this.data.matchRecords.length = 500;
    }
    this.persist();
    return entry;
  }

  getRecentMatches(limit = 30, gameId?: string): MatchRecordEntry[] {
    const safeLimit = Math.min(100, Math.max(1, limit));
    const list = gameId
      ? this.data.matchRecords.filter((m) => m.gameId === gameId)
      : this.data.matchRecords;
    return list.slice(0, safeLimit);
  }

  listWords(bankType: 'draw' | 'undercover'): WordBankItem[] {
    return this.data.wordBanks
      .filter((w) => w.bankType === bankType)
      .sort((a, b) => b.id - a.id);
  }

  addWord(params: {
    bankType: 'draw' | 'undercover';
    category: string;
    primaryText: string;
    secondaryText?: string;
  }): WordBankItem {
    const item: WordBankItem = {
      id: this.data.nextWordId++,
      bankType: params.bankType,
      category: params.category.trim() || '自定义',
      primaryText: params.primaryText.trim(),
      secondaryText: params.bankType === 'undercover' ? (params.secondaryText?.trim() || '') : null,
      createdAt: Date.now(),
    };
    this.data.wordBanks.push(item);
    this.persist();
    return item;
  }

  deleteWord(id: number): boolean {
    const before = this.data.wordBanks.length;
    this.data.wordBanks = this.data.wordBanks.filter((w) => w.id !== id);
    if (this.data.wordBanks.length !== before) {
      this.persist();
      return true;
    }
    return false;
  }

  listQuizQuestions(): QuizQuestionItem[] {
    return [...this.data.quizQuestions].sort((a, b) => b.id - a.id);
  }

  addQuizQuestion(params: {
    category: string;
    question: string;
    options: [string, string, string, string];
    answerIndex: number;
  }): QuizQuestionItem {
    const item: QuizQuestionItem = {
      id: this.data.nextQuizId++,
      category: params.category.trim() || '自定义',
      question: params.question.trim(),
      options: params.options,
      answerIndex: Math.max(0, Math.min(3, Math.floor(params.answerIndex))),
      createdAt: Date.now(),
    };
    this.data.quizQuestions.push(item);
    this.persist();
    return item;
  }

  deleteQuizQuestion(id: number): boolean {
    const before = this.data.quizQuestions.length;
    this.data.quizQuestions = this.data.quizQuestions.filter((q) => q.id !== id);
    if (this.data.quizQuestions.length !== before) {
      this.persist();
      return true;
    }
    return false;
  }

  close(): void {
    this.persist();
  }
}
