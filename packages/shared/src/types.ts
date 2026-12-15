export type PlatformId =
  | 'nes'
  | 'snes'
  | 'gb'
  | 'gbc'
  | 'gba'
  | 'md'
  | 'sms'
  | 'gg'
  | 'arcade'
  | 'ps1';

export type RetroButtonId =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'a'
  | 'b'
  | 'x'
  | 'y'
  | 'l'
  | 'r'
  | 'l2'
  | 'r2'
  | 'start'
  | 'select';

export interface PlatformButtonSpec {
  id: RetroButtonId;
  label: string;
  color: string;
  textColor?: string;
}

export interface PlatformSpec {
  id: PlatformId;
  name: string;
  shortLabel: string;
  manufacturer: string;
  releaseYear: number;
  accent: string;
  glow: string;
  badgeColor: string;
  extensions: string[];
  folderAliases: string[];
  cores: string[];
  defaultCore: string;
  requiresBios?: boolean;
  biosHint?: string;
  aspectRatio: string;
  actionButtons: PlatformButtonSpec[];
  shoulderButtons: PlatformButtonSpec[];
}

export interface CoreSpec {
  id: string;
  name: string;
  platforms: PlatformId[];
}

export interface RomRecord {
  id: string;
  title: string;
  platform: PlatformId;
  core: string;
  fileName: string;
  fileSize: number;
  source: 'upload' | 'library';
  coverUrl: string | null;
  description: string;
  region: string;
  year: number | null;
  tags: string[];
  favorite: boolean;
  playCount: number;
  lastPlayedAt: number | null;
  createdAt: number;
}

export interface SaveStateRecord {
  id: string;
  romId: string;
  playerId: string;
  slot: number; // 1..4
  label: string;
  fileSize: number;
  screenshotDataUrl: string | null;
  updatedAt: number;
}

export interface CheatEntry {
  id: string;
  romId: string;
  name: string;
  code: string;
  enabled: boolean;
  createdAt: number;
}

export interface PlayerProfile {
  id: string;
  nickname: string;
  avatar: string;
  createdAt?: number;
}

export interface NetplayMember {
  playerId: string;
  nickname: string;
  avatar: string;
  role: 'host' | 'player' | 'spectator';
  port: number | null; // 1..4 for host/player, null for spectator
  connected: boolean;
  pingMs?: number;
}

export interface NetplayRoomSummary {
  code: string;
  romId: string;
  romTitle: string;
  platform: PlatformId;
  coverUrl: string | null;
  hostId: string;
  hostName: string;
  isPublic: boolean;
  playerCount: number;
  maxPlayers: number;
  spectatorCount: number;
  createdAt: number;
}

export interface NetplayRoomSnapshot extends NetplayRoomSummary {
  core: string;
  members: NetplayMember[];
  chat: NetplayChatMessage[];
}

export interface NetplayChatMessage {
  id: string;
  playerId: string;
  nickname: string;
  text: string;
  createdAt: number;
}

export interface AuthStatus {
  passcodeRequired: boolean;
  unlocked: boolean;
  adminEnabled: boolean;
  adminUnlocked: boolean;
  appVersion: string;
  onlineCount: number;
  activeRoomCount: number;
  romCount: number;
}

export interface CoreCacheInfo {
  id: string;
  name: string;
  jsCached: boolean;
  wasmCached: boolean;
  bundled: boolean;
  totalBytes: number;
}

export interface CoreMirrorOption {
  id: string;
  label: string;
  region: 'cn' | 'global';
  baseUrl: string;
}
