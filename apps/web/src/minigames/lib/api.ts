import type {
  CustomGameManifest,
  GameManifest,
  MatchRecordEntry,
  QuizQuestionItem,
  RoomSummary,
  SoloScoreEntry,
  WordBankItem,
} from '@retro-arcade/shared';
import { authHeaders } from '../../lib/api';

async function miniFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = authHeaders();
  if (init.headers) {
    new Headers(init.headers).forEach((v, k) => headers.set(k, v));
  }
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(url, { ...init, headers, credentials: 'include' });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || `请求失败 (${res.status})`);
  return data;
}

export const api = {
  getCatalog: () =>
    miniFetch<{ ok: boolean; builtin: GameManifest[]; custom: CustomGameManifest[] }>('/api/minigames/catalog'),
  getRooms: () =>
    miniFetch<{ ok: boolean; onlineCount: number; rooms: RoomSummary[] }>('/api/minigames/rooms'),
  getGameNestStatus: () =>
    miniFetch<{
      ok: boolean;
      available: boolean;
      gameCount: number;
      botCount: number;
      activeRoomCount: number;
      onlineCount: number;
      games: string[];
    }>('/api/gamenest/status'),
  submitSoloScore: (payload: {
    gameId: string;
    score: number;
    clientRecordId?: string;
    meta?: Record<string, unknown>;
    createdAt?: number;
  }) =>
    miniFetch<{ ok: boolean; entry: SoloScoreEntry }>('/api/minigames/scores/solo', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  syncSoloScoresBatch: (
    items: Array<{
      gameId: string;
      score: number;
      clientRecordId: string;
      meta?: Record<string, unknown>;
      createdAt: number;
    }>
  ) =>
    miniFetch<{ ok: boolean; syncedCount: number; syncedIds: string[] }>('/api/minigames/scores/solo/batch', {
      method: 'POST',
      body: JSON.stringify({ items }),
    }),
  getLeaderboard: (gameId: string, scope: 'all' | 'today') =>
    miniFetch<{ ok: boolean; gameId: string; scope: string; direction: 'higher' | 'lower'; entries: SoloScoreEntry[] }>(
      `/api/minigames/leaderboard/${encodeURIComponent(gameId)}?scope=${scope}`
    ),
  getMatches: (gameId?: string) =>
    miniFetch<{ ok: boolean; matches: MatchRecordEntry[] }>(
      `/api/minigames/matches${gameId ? `?gameId=${encodeURIComponent(gameId)}` : ''}`
    ),
  adminListWords: (type: 'draw' | 'undercover') =>
    miniFetch<{ ok: boolean; items: WordBankItem[] }>(`/api/minigames/admin/words?type=${type}`),
  adminAddWord: (payload: { bankType: 'draw' | 'undercover'; category: string; primaryText: string; secondaryText?: string }) =>
    miniFetch<{ ok: boolean; item: WordBankItem }>('/api/minigames/admin/words', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adminDeleteWord: (id: number) =>
    miniFetch<{ ok: boolean }>(`/api/minigames/admin/words/${id}`, { method: 'DELETE' }),
  adminListQuiz: () => miniFetch<{ ok: boolean; items: QuizQuestionItem[] }>('/api/minigames/admin/quiz'),
  adminAddQuiz: (payload: { category: string; question: string; options: [string, string, string, string]; answerIndex: number }) =>
    miniFetch<{ ok: boolean; item: QuizQuestionItem }>('/api/minigames/admin/quiz', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adminDeleteQuiz: (id: number) =>
    miniFetch<{ ok: boolean }>(`/api/minigames/admin/quiz/${id}`, { method: 'DELETE' }),
  adminListRooms: () =>
    miniFetch<{ ok: boolean; rooms: RoomSummary[]; customGames: CustomGameManifest[] }>('/api/minigames/admin/rooms'),
  adminCloseRoom: (code: string) =>
    miniFetch<{ ok: boolean }>(`/api/minigames/admin/rooms/${encodeURIComponent(code)}`, { method: 'DELETE' }),
};
