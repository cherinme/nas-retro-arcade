import type {
  AuthStatus,
  CheatEntry,
  CoreCacheInfo,
  CoreMirrorOption,
  NetplayRoomSummary,
  PlatformId,
  PlatformSpec,
  PlayerProfile,
  RomRecord,
  SaveStateRecord,
} from '@retro-arcade/shared';

const K_UNLOCK = 'nra_unlock_token';
const K_ADMIN = 'nra_admin_token';
const K_PLAYER_TOKEN = 'nra_player_token';
const K_PLAYER_PROFILE = 'nra_player_profile';

export const localStore = {
  getUnlockToken: () => localStorage.getItem(K_UNLOCK) || '',
  setUnlockToken: (t: string) => localStorage.setItem(K_UNLOCK, t),
  getAdminToken: () => localStorage.getItem(K_ADMIN) || '',
  setAdminToken: (t: string) => localStorage.setItem(K_ADMIN, t),
  getPlayerToken: () => localStorage.getItem(K_PLAYER_TOKEN) || '',
  setPlayerToken: (t: string) => localStorage.setItem(K_PLAYER_TOKEN, t),
  getCachedProfile: (): PlayerProfile | null => {
    try {
      const raw = localStorage.getItem(K_PLAYER_PROFILE);
      return raw ? (JSON.parse(raw) as PlayerProfile) : null;
    } catch {
      return null;
    }
  },
  setCachedProfile: (p: PlayerProfile) => localStorage.setItem(K_PLAYER_PROFILE, JSON.stringify(p)),
};

export function authHeaders(extra?: Record<string, string>): Headers {
  const headers = new Headers(extra);
  const unlock = localStore.getUnlockToken();
  if (unlock) headers.set('x-unlock-token', unlock);
  const admin = localStore.getAdminToken();
  if (admin) headers.set('x-admin-token', admin);
  const player = localStore.getPlayerToken();
  if (player) headers.set('x-player-token', player);
  return headers;
}

async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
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
  getAuthStatus: () => apiFetch<AuthStatus>('/api/auth/status'),
  unlockPasscode: async (passcode: string) => {
    const res = await apiFetch<{ ok: boolean; unlocked: boolean; unlockToken?: string }>('/api/auth/unlock', {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    });
    if (res.unlockToken) localStore.setUnlockToken(res.unlockToken);
    return res;
  },
  unlockAdmin: async (passcode: string) => {
    const res = await apiFetch<{ ok: boolean; adminUnlocked: boolean; adminToken?: string }>('/api/auth/admin/unlock', {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    });
    if (res.adminToken) localStore.setAdminToken(res.adminToken);
    return res;
  },
  saveProfile: async (nickname: string, avatar: string) => {
    const res = await apiFetch<{ ok: boolean; player: PlayerProfile; playerToken: string }>('/api/player/profile', {
      method: 'POST',
      body: JSON.stringify({ token: localStore.getPlayerToken() || undefined, nickname, avatar }),
    });
    localStore.setPlayerToken(res.playerToken);
    localStore.setCachedProfile(res.player);
    return res.player;
  },
  getMe: () => apiFetch<{ ok: boolean; player: PlayerProfile | null; currentRoomCode: string | null }>('/api/player/me'),
  getPlatforms: () =>
    apiFetch<{ ok: boolean; platforms: PlatformSpec[]; coreCache: CoreCacheInfo[] }>('/api/platforms'),
  listRoms: (params?: { platform?: string; q?: string; favorite?: boolean }) => {
    const sp = new URLSearchParams();
    if (params?.platform && params.platform !== 'all') sp.set('platform', params.platform);
    if (params?.q) sp.set('q', params.q);
    if (params?.favorite) sp.set('favorite', '1');
    const qs = sp.toString();
    return apiFetch<{ ok: boolean; roms: RomRecord[] }>(`/api/roms${qs ? `?${qs}` : ''}`);
  },
  getRomDetail: (id: string) =>
    apiFetch<{ ok: boolean; rom: RomRecord; saves: SaveStateRecord[]; cheats: CheatEntry[] }>(`/api/roms/${encodeURIComponent(id)}`),
  uploadRom: (formData: FormData) =>
    apiFetch<{ ok: boolean; rom: RomRecord }>('/api/roms/upload', { method: 'POST', body: formData }),
  scanLibrary: () =>
    apiFetch<{ ok: boolean; added: number; totalScanned: number; romCount: number }>('/api/roms/scan', { method: 'POST' }),
  seedStarterRoms: () =>
    apiFetch<{ ok: boolean; added: number; total: number; romCount: number }>('/api/roms/seed-starter', { method: 'POST' }),
  updateRom: (id: string, patch: Partial<Pick<RomRecord, 'title' | 'platform' | 'core' | 'description' | 'region' | 'year' | 'favorite' | 'tags'>>) =>
    apiFetch<{ ok: boolean; rom: RomRecord }>(`/api/roms/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteRom: (id: string) => apiFetch<{ ok: boolean }>(`/api/roms/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  uploadSaveState: (romId: string, slot: number, payload: { stateBase64: string; label?: string; screenshotDataUrl?: string }) =>
    apiFetch<{ ok: boolean; save: SaveStateRecord }>(`/api/saves/${encodeURIComponent(romId)}/${slot}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteSaveState: (saveId: string) =>
    apiFetch<{ ok: boolean }>(`/api/saves/${encodeURIComponent(saveId)}`, { method: 'DELETE' }),
  addCheat: (romId: string, name: string, code: string) =>
    apiFetch<{ ok: boolean; cheat: CheatEntry }>(`/api/cheats/${encodeURIComponent(romId)}`, {
      method: 'POST',
      body: JSON.stringify({ name, code }),
    }),
  toggleCheat: (id: string, enabled: boolean) =>
    apiFetch<{ ok: boolean }>(`/api/cheats/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    }),
  deleteCheat: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/cheats/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getCoreStatus: () => apiFetch<{ ok: boolean; cores: CoreCacheInfo[]; mirrors: CoreMirrorOption[] }>('/api/cores/status'),
  prefetchCores: (coreIds?: string[], mirror?: string) =>
    apiFetch<{ ok: boolean; results: Array<{ id: string; ok: boolean; source?: string; error?: string }>; cores: CoreCacheInfo[] }>('/api/cores/prefetch', {
      method: 'POST',
      body: JSON.stringify({ coreIds, mirror }),
    }),
  listBios: () => apiFetch<{ ok: boolean; files: Array<{ name: string; size: number }> }>('/api/bios'),
  uploadBios: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return apiFetch<{ ok: boolean; name: string; size: number }>('/api/bios/upload', { method: 'POST', body: fd });
  },
  listRooms: () => apiFetch<{ ok: boolean; onlineCount: number; rooms: NetplayRoomSummary[] }>('/api/rooms'),
  adminListRooms: () => apiFetch<{ ok: boolean; rooms: NetplayRoomSummary[] }>('/api/admin/rooms'),
  adminCloseRoom: (code: string) => apiFetch<{ ok: boolean }>(`/api/admin/rooms/${encodeURIComponent(code)}`, { method: 'DELETE' }),
};

export function fetchAuthorizedBlob(url: string): Promise<Blob> {
  return fetch(url, { headers: authHeaders(), credentials: 'include' }).then((res) => {
    if (!res.ok) throw new Error(`下载失败 (${res.status})`);
    return res.blob();
  });
}

export function platformLabel(platform: PlatformId): string {
  return platform.toUpperCase();
}
