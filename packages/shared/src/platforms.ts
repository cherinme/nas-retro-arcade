import type { CoreSpec, PlatformId, PlatformSpec } from './types.js';

export const CORES: Record<string, CoreSpec> = {
  fceumm: { id: 'fceumm', name: 'FCEUmm (FC/NES)', platforms: ['nes'] },
  nestopia: { id: 'nestopia', name: 'Nestopia (FC/NES)', platforms: ['nes'] },
  snes9x: { id: 'snes9x', name: 'Snes9x (SFC/SNES)', platforms: ['snes'] },
  gambatte: { id: 'gambatte', name: 'Gambatte (GB/GBC)', platforms: ['gb', 'gbc'] },
  mgba: { id: 'mgba', name: 'mGBA (GBA)', platforms: ['gba'] },
  genesis_plus_gx: { id: 'genesis_plus_gx', name: 'Genesis Plus GX (MD/SMS/GG)', platforms: ['md', 'sms', 'gg'] },
  fbneo: { id: 'fbneo', name: 'FinalBurn Neo (街机)', platforms: ['arcade'] },
  mame2003_plus: { id: 'mame2003_plus', name: 'MAME 2003-Plus (街机)', platforms: ['arcade'] },
  pcsx_rearmed: { id: 'pcsx_rearmed', name: 'PCSX ReARMed (PS1)', platforms: ['ps1'] },
};

export const PLATFORMS: PlatformSpec[] = [
  {
    id: 'nes',
    name: '红白机 FC / NES',
    shortLabel: 'FC / NES',
    manufacturer: 'Nintendo',
    releaseYear: 1983,
    accent: 'from-rose-600 to-red-500',
    glow: 'shadow-rose-500/25',
    badgeColor: '#ef4444',
    extensions: ['.nes', '.fds', '.unif', '.unf'],
    folderAliases: ['nes', 'fc', 'famicom'],
    cores: ['fceumm', 'nestopia'],
    defaultCore: 'fceumm',
    aspectRatio: '4 / 3',
    actionButtons: [
      { id: 'b', label: 'B', color: '#dc2626' },
      { id: 'a', label: 'A', color: '#ef4444' },
    ],
    shoulderButtons: [],
  },
  {
    id: 'snes',
    name: '超级任天堂 SFC / SNES',
    shortLabel: 'SFC / SNES',
    manufacturer: 'Nintendo',
    releaseYear: 1990,
    accent: 'from-indigo-600 to-violet-500',
    glow: 'shadow-indigo-500/25',
    badgeColor: '#6366f1',
    extensions: ['.sfc', '.smc'],
    folderAliases: ['snes', 'sfc', 'superfamicom'],
    cores: ['snes9x'],
    defaultCore: 'snes9x',
    aspectRatio: '4 / 3',
    actionButtons: [
      { id: 'x', label: 'X', color: '#2563eb' },
      { id: 'y', label: 'Y', color: '#16a34a' },
      { id: 'a', label: 'A', color: '#dc2626' },
      { id: 'b', label: 'B', color: '#eab308', textColor: '#0f172a' },
    ],
    shoulderButtons: [
      { id: 'l', label: 'L', color: '#475569' },
      { id: 'r', label: 'R', color: '#475569' },
    ],
  },
  {
    id: 'gba',
    name: 'Game Boy Advance',
    shortLabel: 'GBA',
    manufacturer: 'Nintendo',
    releaseYear: 2001,
    accent: 'from-purple-600 to-indigo-500',
    glow: 'shadow-purple-500/25',
    badgeColor: '#8b5cf6',
    extensions: ['.gba'],
    folderAliases: ['gba', 'gameboyadvance'],
    cores: ['mgba'],
    defaultCore: 'mgba',
    aspectRatio: '3 / 2',
    actionButtons: [
      { id: 'b', label: 'B', color: '#6366f1' },
      { id: 'a', label: 'A', color: '#ec4899' },
    ],
    shoulderButtons: [
      { id: 'l', label: 'L', color: '#475569' },
      { id: 'r', label: 'R', color: '#475569' },
    ],
  },
  {
    id: 'gbc',
    name: 'Game Boy Color',
    shortLabel: 'GBC',
    manufacturer: 'Nintendo',
    releaseYear: 1998,
    accent: 'from-emerald-600 to-teal-500',
    glow: 'shadow-emerald-500/25',
    badgeColor: '#10b981',
    extensions: ['.gbc'],
    folderAliases: ['gbc', 'gameboycolor'],
    cores: ['gambatte'],
    defaultCore: 'gambatte',
    aspectRatio: '10 / 9',
    actionButtons: [
      { id: 'b', label: 'B', color: '#be185d' },
      { id: 'a', label: 'A', color: '#db2777' },
    ],
    shoulderButtons: [],
  },
  {
    id: 'gb',
    name: 'Game Boy',
    shortLabel: 'GB',
    manufacturer: 'Nintendo',
    releaseYear: 1989,
    accent: 'from-lime-600 to-emerald-600',
    glow: 'shadow-lime-500/25',
    badgeColor: '#84cc16',
    extensions: ['.gb'],
    folderAliases: ['gb', 'gameboy'],
    cores: ['gambatte'],
    defaultCore: 'gambatte',
    aspectRatio: '10 / 9',
    actionButtons: [
      { id: 'b', label: 'B', color: '#9f1239' },
      { id: 'a', label: 'A', color: '#be123c' },
    ],
    shoulderButtons: [],
  },
  {
    id: 'md',
    name: '世嘉五代 MD / Genesis',
    shortLabel: 'MD / GEN',
    manufacturer: 'SEGA',
    releaseYear: 1988,
    accent: 'from-sky-600 to-blue-600',
    glow: 'shadow-sky-500/25',
    badgeColor: '#0ea5e9',
    extensions: ['.md', '.gen', '.smd'],
    folderAliases: ['md', 'megadrive', 'genesis', 'sega'],
    cores: ['genesis_plus_gx'],
    defaultCore: 'genesis_plus_gx',
    aspectRatio: '4 / 3',
    actionButtons: [
      { id: 'x', label: 'X', color: '#334155' },
      { id: 'y', label: 'Y', color: '#334155' },
      { id: 'l', label: 'Z', color: '#334155' },
      { id: 'b', label: 'A', color: '#0284c7' },
      { id: 'a', label: 'B', color: '#2563eb' },
      { id: 'r', label: 'C', color: '#4f46e5' },
    ],
    shoulderButtons: [],
  },
  {
    id: 'arcade',
    name: '经典街机 Arcade',
    shortLabel: 'ARCADE',
    manufacturer: 'FBNeo / MAME',
    releaseYear: 1985,
    accent: 'from-fuchsia-600 to-pink-500',
    glow: 'shadow-fuchsia-500/25',
    badgeColor: '#d946ef',
    extensions: ['.zip'],
    folderAliases: ['arcade', 'fbneo', 'mame', 'neogeo', 'cps1', 'cps2'],
    cores: ['fbneo', 'mame2003_plus'],
    defaultCore: 'fbneo',
    requiresBios: true,
    biosHint: 'NeoGeo 等基板可能需要 neogeo.zip，可在管理后台 BIOS 区上传',
    aspectRatio: '4 / 3',
    actionButtons: [
      { id: 'b', label: 'A', color: '#ef4444' },
      { id: 'a', label: 'B', color: '#f59e0b', textColor: '#0f172a' },
      { id: 'y', label: 'C', color: '#22c55e' },
      { id: 'x', label: 'D', color: '#3b82f6' },
    ],
    shoulderButtons: [
      { id: 'l', label: 'E', color: '#64748b' },
      { id: 'r', label: 'F', color: '#64748b' },
    ],
  },
  {
    id: 'ps1',
    name: 'PlayStation 1',
    shortLabel: 'PS1',
    manufacturer: 'Sony',
    releaseYear: 1994,
    accent: 'from-cyan-600 to-blue-700',
    glow: 'shadow-cyan-500/25',
    badgeColor: '#06b6d4',
    extensions: ['.bin', '.cue', '.chd', '.pbp', '.iso', '.exe'],
    folderAliases: ['ps1', 'psx', 'playstation'],
    cores: ['pcsx_rearmed'],
    defaultCore: 'pcsx_rearmed',
    requiresBios: true,
    biosHint: '推荐在管理后台上传 scph5501.bin / scph1001.bin 以提升兼容性',
    aspectRatio: '4 / 3',
    actionButtons: [
      { id: 'x', label: '△', color: '#10b981' },
      { id: 'y', label: '□', color: '#ec4899' },
      { id: 'a', label: '○', color: '#ef4444' },
      { id: 'b', label: '✕', color: '#3b82f6' },
    ],
    shoulderButtons: [
      { id: 'l', label: 'L1', color: '#475569' },
      { id: 'r', label: 'R1', color: '#475569' },
      { id: 'l2', label: 'L2', color: '#334155' },
      { id: 'r2', label: 'R2', color: '#334155' },
    ],
  },
  {
    id: 'sms',
    name: '世嘉 Master System',
    shortLabel: 'SMS',
    manufacturer: 'SEGA',
    releaseYear: 1985,
    accent: 'from-blue-600 to-indigo-700',
    glow: 'shadow-blue-500/25',
    badgeColor: '#3b82f6',
    extensions: ['.sms'],
    folderAliases: ['sms', 'mastersystem'],
    cores: ['genesis_plus_gx'],
    defaultCore: 'genesis_plus_gx',
    aspectRatio: '4 / 3',
    actionButtons: [
      { id: 'b', label: '1', color: '#2563eb' },
      { id: 'a', label: '2', color: '#ef4444' },
    ],
    shoulderButtons: [],
  },
  {
    id: 'gg',
    name: '世嘉 Game Gear',
    shortLabel: 'GG',
    manufacturer: 'SEGA',
    releaseYear: 1990,
    accent: 'from-amber-600 to-orange-600',
    glow: 'shadow-amber-500/25',
    badgeColor: '#f59e0b',
    extensions: ['.gg'],
    folderAliases: ['gg', 'gamegear'],
    cores: ['genesis_plus_gx'],
    defaultCore: 'genesis_plus_gx',
    aspectRatio: '10 / 9',
    actionButtons: [
      { id: 'b', label: '1', color: '#2563eb' },
      { id: 'a', label: '2', color: '#f59e0b', textColor: '#0f172a' },
    ],
    shoulderButtons: [],
  },
];

export const PLATFORM_MAP: Record<PlatformId, PlatformSpec> = Object.fromEntries(
  PLATFORMS.map((p) => [p.id, p])
) as Record<PlatformId, PlatformSpec>;

export function detectPlatformFromFile(fileName: string, folderHint?: string): PlatformId {
  if (folderHint) {
    const clean = folderHint.trim().toLowerCase();
    for (const p of PLATFORMS) {
      if (p.id === clean || p.folderAliases.includes(clean)) return p.id;
    }
  }
  const lower = fileName.toLowerCase();
  const dotIdx = lower.lastIndexOf('.');
  const ext = dotIdx >= 0 ? lower.slice(dotIdx) : '';
  for (const p of PLATFORMS) {
    if (p.extensions.includes(ext)) return p.id;
  }
  return 'arcade';
}

export function cleanRomTitle(fileName: string): string {
  return fileName
    .replace(/\.[^.]+$/, '')
    .replace(/\s*[\(\[][^\)\]]*[\)\]]/g, '')
    .replace(/[_-]+/g, ' ')
    .trim() || fileName;
}
