# NAS Retro Arcade — Stitch Design System & Implementation Spec

> **Generated via Google Stitch MCP** for `NAS Retro Arcade` (`NAS 复古游戏厅`) — fusing RomM's sleek ROM shelf, Childhood Arcade's 14-console emulator & tactile handheld cockpit, and NESBox's instant WebRTC/Relay multiplayer lobby.
>
> Ready for direct implementation in **React + Vite + Tailwind CSS v4**.

---

## 1. Stitch Project & Screen Registry

| Metadata | Value |
| :--- | :--- |
| **Stitch Project Name** | `NAS Retro Arcade — Retro Cloud & Netplay` |
| **Stitch Project ID** | `13472138666630095291` |
| **Project Resource Name** | `projects/13472138666630095291` |
| **Design System Asset ID** | `assets/2677469261270823301` (`NAS Retro Arcade — Obsidian CRT Design System`) |
| **Generation Model** | `GEMINI_3_8_FLASH` (`MOBILE`, `DARK`, `FIDELITY`) |

### Generated Screens & Saved Assets

| # | Screen Name | Stitch Screen ID | Viewport (2×) | Raw Stitch HTML | Screenshot PNG |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | **Retro Console Library & ROM Shelf** (`NAS 复古游戏厅 - 游戏库`) | `7fa7da24e9ff4a43ba9badf085ac7e80` | `780 × 2884` | [screen-1-library.html](./screen-1-library.html) | [screen-1-library.png](./screenshots/screen-1-library.png) |
| 2 | **Game Detail, Cloud Saves & Netplay Sheet** (`NAS 复古游戏厅 - 游戏详情与云存档`) | `38c0ed34b417452684cdf9cbbdda5116` | `780 × 3086` | [screen-2-detail.html](./screen-2-detail.html) | [screen-2-detail.png](./screenshots/screen-2-detail.png) |
| 3 | **Mobile Emulator Cockpit & Virtual Gamepad** (`NAS 复古游戏厅 - 模拟器驾驶舱与虚拟手柄`) | `c29d758357f744509365db54f0e49392` | `780 × 1768` | [screen-3-emulator.html](./screen-3-emulator.html) | [screen-3-emulator.png](./screenshots/screen-3-emulator.png) |
| 4 | **Online Netplay Lobby & Room** (`NAS 复古游戏厅 - 联机大厅与实时房间`) | `9641dc3482a84a7c840b8bf879f0a26f` | `780 × 1916` | [screen-4-netplay.html](./screen-4-netplay.html) | [screen-4-netplay.png](./screenshots/screen-4-netplay.png) |

---

## 2. Exact Color Palette & Elevation System

Stitch synthesized a cohesive dark-mode Material 3 tonal hierarchy from our seed tokens (`#070b14` neutral, `#6366f1` primary electric indigo, `#22d3ee` secondary arcade cyan, `#ec4899` tertiary neon magenta) alongside our semantic highlight (`#f59e0b` warm cartridge gold).

### 2.1 Obsidian Surface Elevation Ladder (Extracted from Stitch)

| Token Name | Hex | Role & Usage |
| :--- | :--- | :--- |
| `canvas-obsidian` (Brand Base) | `#070b14` | Deepest OLED viewport canvas / emulator shell |
| `surface-container-lowest` | `#0a0e17` | Primary screen backdrop (`body`), CRT inner glass, input wells, badge scrims |
| `background` / `surface` / `surface-dim` | `#0f131d` | Sheet backdrop (Screen 2), hero fade target |
| `surface-container-low` | `#171c25` | CRT monitor bezel frame, empty save slot card (`bg-surface-container-low/50`) |
| `surface-container` | `#1b2029` | Primary glassmorphic card & sticky bar surface (always `@ 80%–90%` opacity + `backdrop-blur-xl`) |
| `surface-container-high` | `#262a34` | Secondary interactive buttons, chips, pills, hover wells, tactile joystick nub |
| `surface-container-highest` / `surface-variant` | `#31353f` | Inactive toggle track, elevated toast container |
| `surface-bright` | `#353944` | Active/hover bright button state |

### 2.2 Text & Border Tokens

| Token Name | Hex | Usage |
| :--- | :--- | :--- |
| `on-surface` / `on-background` | `#dfe2f0` | Primary crisp text & active icons |
| `on-surface-variant` | `#c7c4d7` | Secondary descriptions, inactive nav items, timestamps |
| `outline` | `#908fa0` | Input placeholders, muted room IDs |
| `outline-variant` | `#464554` | Hairline 1px glass borders (used at `/25`–`/40` opacity) |

### 2.3 Brand & Semantic Accents (Stitch Extracted + Exact Brand Anchors)

| Semantic Role | Stitch M3 Token | Stitch Hex | Brand Hex Anchor | Usage |
| :--- | :--- | :--- | :--- | :--- |
| **Electric Indigo (Primary)** | `primary` / `primary-container` / `inverse-primary` | `#c0c1ff` / `#8083ff` / `#494bd6` | `#6366f1` | Primary CTAs (`继续`, `单人即刻开玩`, `+ 上传 ROM`, `加入`), active tab highlight, P1 badge, Rewind/toggle ON, `Y` button |
| **On Primary Container** | `on-primary-container` / `on-primary` | `#0d0096` / `#1000a9` | `#ffffff` (on `#6366f1`) | High-contrast text on `primary-container` (`#8083ff`); use `#ffffff` when fill is `#6366f1` or `#494bd6` |
| **Arcade Cyan (Secondary)** | `secondary` / `secondary-fixed-dim` / `secondary-container` | `#5de6ff` / `#2fd9f4` / `#00cbe6` | `#22d3ee` | Live ping pills (`18ms`, `22ms`), `WebRTC P2P`, `60 FPS`, QR brackets, `创建联机房间` outline CTA, `CRT 扫描线` active pill, D-Pad glow, `X` button, P3 badge |
| **Neon Magenta (Tertiary)** | `tertiary` / `tertiary-container` / `tertiary-fixed` | `#ffb0cd` / `#f751a1` / `#ffd9e4` | `#ec4899` | Favorite hearts (filled), `P2` badge, `在线联机` live pill, unread chat dot, `A` button |
| **Warm Cartridge Gold (Highlight)** | *(Brand extension — map to `gold`)* | *(Stitch mapped to `tertiary-fixed` `#ffd9e4`)* | `#f59e0b` | `街机FBNeo` badges, `连发 Turbo` active ring, `金手指 Cheats` drawer accent, `B` button, `NAS Relay` latency (`50–99ms`) warning |
| **Error / Danger** | `error` / `error-container` | `#ffb4ab` / `#93000a` | `#ef4444` | `退出` emulator icon, delete save hover, `FC红白机` badge, high ping (`>120ms`) |

### 2.4 Console Platform Color Map (14-Console Ready)

| Console | Label | Dot / Badge Accent | Text Color |
| :--- | :--- | :--- | :--- |
| **FC / NES** | `FC红白机` | `#ef4444` (`bg-red-500/20 border-red-400/40` or solid `bg-[#93000a]/90`) | `#ffdad6` |
| **SFC / SNES** | `SFC超任` | `#8b5cf6` / `#8083ff` (`primary-container/90`) | `#0d0096` / `#f5f3ff` |
| **GBA** | `GBA` | `#6366f1` / `#494bd6` (`inverse-primary/90`) | `#e1e0ff` |
| **GBC / GB** | `GBC` | `#10b981` (Emerald Pocket) | `#d1fae5` |
| **MD / Genesis** | `MD世嘉` | `#3b82f6` / `#2f2ebe` | `#dbeafe` |
| **FBNeo / MAME** | `街机FBNeo` | `#f59e0b` (Warm Cartridge Gold — recommended over Stitch's magenta fallback) | `#fef3c7` / `#1c1917` |
| **PS1 / PSX** | `PS1` | `#22d3ee` / `#00cbe6` (`secondary-container/90`) | `#00363e` |
| **N64 / NDS / PSP / PCE / NeoGeo / SMS / GG** | *(Extended cores)* | Use indigo/cyan/amber/emerald tonal variants keeping ≥4.5:1 contrast | `#f8fafc` |

---

## 3. Typography Scale & Font Stack

### Font Families
- **Display / Headline (`font-headline`)**: `'Space Grotesk', 'Noto Sans SC', system-ui, sans-serif`
- **Body / UI (`font-body`)**: `'Inter', 'Noto Sans SC', system-ui, sans-serif`
- **Mono / Labels / HUD (`font-label`)**: `'JetBrains Mono', ui-monospace, SFMono-Regular, monospace` (always enable `font-variant-numeric: tabular-nums` for room codes, FPS, ms latency, play time, and timestamps!)

> **NAS LAN / Offline PWA Note**: Because NAS Retro Arcade runs on local home networks (often without internet access or behind firewalls), load Google Fonts optionally or bundle WOFF2 subsets (`Space Grotesk`, `JetBrains Mono`) locally, and keep `Noto Sans SC` / `PingFang SC` / `Microsoft YaHei` as system fallbacks. Replace `Material Symbols Outlined` with `lucide-react` icons in production React so icons work 100% offline.

### Extracted Type Scale

| Level | Tailwind Utility | Font & Weight | Tracking / Leading | Usage |
| :--- | :--- | :--- | :--- | :--- |
| **Room Code Hero** | `text-4xl sm:text-5xl` (36–48px) | `font-label font-extrabold` | `tracking-[0.22em]` | 4-digit netplay invite code (`8429`) with cyan drop-shadow |
| **Detail Game Title** | `text-3xl` (30px) | `font-headline font-bold` | `tracking-tight` | Screen 2 full-bleed hero title (`合金弹头 3`) |
| **App Bar Title** | `text-lg` / `text-xl` (18–20px) | `font-headline font-bold` | `tracking-tight leading-none` | `NAS Retro Arcade`, `联机大厅` |
| **Section Heading** | `text-base` / `text-lg` (16–18px) | `font-headline font-bold` | `tracking-tight` | `继续游玩`, `全部游戏`, `云端即时存档`, `活跃联机房间` |
| **Card Title / CTA** | `text-sm` (14px) | `font-headline font-bold` or `font-semibold` | normal | Boxart title, dual CTAs, settings row title, room title |
| **Control / Body Small** | `text-xs` (12px) | `font-body font-medium` | normal | Chips, save slot titles, bottom nav labels, chat text, room action CTA |
| **Micro Meta / Badge** | `text-[10px]`–`text-[11px]` | `font-label font-semibold` | `tracking-wider` / `tracking-tight` | Console tags, `60 FPS`, `P1 · 22ms`, timestamps, `LAST PLAYED`, `CLOUD SAVES 3/4` |
| **Hardware Micro LED** | `text-[9px]` | `font-label font-semibold` | `tracking-wider` | `P1` / `TURBO` indicator captions, compact `P1`/`P2` room slot chips |

---

## 4. Spacing, Border Radius, Elevation & Custom Effects

### Spacing & Layout Rhythm
- **Page Max-Width**: `max-w-5xl mx-auto` (Library), `max-w-4xl mx-auto` (Netplay), `max-w-md mx-auto` (Detail Sheet mobile; responsive `md:max-w-2xl` modal/sheet on desktop), `w-screen h-dvh overflow-hidden` (Emulator Cockpit).
- **Horizontal Gutters**: `px-4` (`16px`) across content views; `px-2.5` (`10px`) around CRT bezel & quick bar on Screen 3 for maximum screen real estate.
- **Section Spacing**: `space-y-5` to `space-y-6` (`20px–24px`) between sections; `gap-3` (`12px`) to `gap-3.5` (`14px`) in 2-column boxart & save slot grids.
- **Bottom Safe Padding**: `pb-24 md:pb-10` to clear the fixed mobile bottom nav bar + `env(safe-area-inset-bottom)`.
- **Touch Targets**: Minimum `44×44px` (`w-11 h-11`) for floating action circles; `48×48px` (`w-12 h-12`) for SNES/Arcade action buttons; `144×144px` (`w-36 h-36`) for floating D-Pad/joystick pad.

### Border Radius Tokens (Extracted)
- **Hero / Cartridge / Room / Chat Cards**: `rounded-2xl` (`16px`)
- **Primary Buttons, Nav Active Pills, Save Slot Cards, Inputs, CRT Inner Screen**: `rounded-xl` (`12px`)
- **Mini Action Buttons (`读取`/`保存`), Console Chips on Detail, Slot Pills**: `rounded-lg` (`8px`)
- **Micro Platform Tags (`FC红白机`, `街机FBNeo`, `LAST PLAYED`)**: `rounded-md` (`6px`) or `rounded` (`4px`)
- **Filter Chips, Status Pills, Resume CTA, Gamepad Buttons & Triggers**: `rounded-full` (`9999px`)

### Signature Visual Surfaces & CSS Effects

```css
/* 1. Glassmorphic Surface (Cards, Sticky Header, Bottom Nav, Quick Bar) */
.glass-card {
  background: color-mix(in srgb, var(--color-surface-container) 80%, transparent);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  border: 1px solid color-mix(in srgb, var(--color-outline-variant) 30%, transparent);
}

/* 2. Subtle CRT Scanlines (0.22 opacity on covers/cards, 0.28 on CRT bezel) */
.crt-scanlines {
  background: linear-gradient(
    to bottom,
    rgba(255, 255, 255, 0),
    rgba(255, 255, 255, 0) 50%,
    rgba(0, 0, 0, 0.24) 50%,
    rgba(0, 0, 0, 0.24)
  );
  background-size: 100% 4px;
}

/* 3. CRT Curved Glass Vignette (Emulator Screen) */
.crt-vignette {
  box-shadow: inset 0 0 28px rgba(0, 0, 0, 0.75);
}

/* 4. Handheld Matte Hardware Deck Dot Texture (Emulator Gamepad Zone) */
.deck-texture {
  background-image: radial-gradient(rgba(192, 193, 255, 0.04) 1px, transparent 1px);
  background-size: 12px 12px;
}

/* 5. Tactile Press Feedback */
.btn-press:active,
.btn-pressed {
  transform: scale(0.92);
}
```

### Ambient Phosphor Glow Layer (Shared Backdrop)
Place behind every view (`pointer-events-none fixed inset-0 overflow-hidden z-0`):
- Top-left Electric Indigo orb: `-top-24 -left-24 w-80 h-80 rounded-full bg-primary-container/15 blur-3xl`
- Top-right Arcade Cyan orb: `-top-20 right-0 w-72 h-72 rounded-full bg-secondary-container/15 blur-3xl`
- Optional bottom-left Neon Magenta orb (Netplay): `bottom-24 left-1/4 w-64 h-64 rounded-full bg-tertiary-container/10 blur-3xl`

### Shell Border Ban Rule (From Stitch)
Sticky top app bars and fixed bottom navigation bars rely on **tonal surface lift + `backdrop-blur-xl`** (`bg-surface-container/80`) rather than heavy `border-b` / `border-t` divider lines, keeping the mobile OLED viewport seamless and museum-clean.

---

## 5. Drop-In Tailwind CSS v4 `@theme` Configuration

Copy directly into `src/index.css` for React + Tailwind CSS v4:

```css
@import "tailwindcss";

@theme {
  /* === Core Brand Anchors === */
  --color-obsidian: #070b14;
  --color-indigo-brand: #6366f1;
  --color-cyan-arcade: #22d3ee;
  --color-magenta-neon: #ec4899;
  --color-gold-cartridge: #f59e0b;

  /* === Stitch Material 3 Obsidian Surface Ladder === */
  --color-surface-container-lowest: #0a0e17;
  --color-background: #0f131d;
  --color-surface: #0f131d;
  --color-surface-dim: #0f131d;
  --color-surface-container-low: #171c25;
  --color-surface-container: #1b2029;
  --color-surface-container-high: #262a34;
  --color-surface-container-highest: #31353f;
  --color-surface-variant: #31353f;
  --color-surface-bright: #353944;

  /* === Typography & Outline Tokens === */
  --color-on-background: #dfe2f0;
  --color-on-surface: #dfe2f0;
  --color-on-surface-variant: #c7c4d7;
  --color-outline: #908fa0;
  --color-outline-variant: #464554;

  /* === Primary (Electric Indigo) === */
  --color-primary: #c0c1ff;
  --color-primary-container: #8083ff;
  --color-inverse-primary: #494bd6;
  --color-primary-fixed: #e1e0ff;
  --color-on-primary: #1000a9;
  --color-on-primary-container: #0d0096;
  --color-on-primary-fixed-variant: #2f2ebe;

  /* === Secondary (Arcade Cyan) === */
  --color-secondary: #5de6ff;
  --color-secondary-fixed-dim: #2fd9f4;
  --color-secondary-container: #00cbe6;
  --color-secondary-fixed: #a2eeff;
  --color-on-secondary: #00363e;
  --color-on-secondary-container: #00515d;
  --color-on-secondary-fixed: #001f25;

  /* === Tertiary (Neon Magenta) === */
  --color-tertiary: #ffb0cd;
  --color-tertiary-container: #f751a1;
  --color-tertiary-fixed: #ffd9e4;
  --color-on-tertiary: #640039;
  --color-on-tertiary-container: #570032;

  /* === Error === */
  --color-error: #ffb4ab;
  --color-error-container: #93000a;
  --color-on-error-container: #ffdad6;

  /* === Fonts === */
  --font-headline: "Space Grotesk", "Noto Sans SC", system-ui, sans-serif;
  --font-display: "Space Grotesk", "Noto Sans SC", system-ui, sans-serif;
  --font-body: "Inter", "Noto Sans SC", system-ui, sans-serif;
  --font-label: "JetBrains Mono", ui-monospace, SFMono-Regular, monospace;
}
```

---

## 6. Screen-by-Screen Component Hierarchy & Implementation Notes

### Screen 1: Retro Console Library & ROM Shelf ([screen-1-library.html](./screen-1-library.html))
```
LibraryPage (bg-surface-container-lowest, pb-24 md:pb-10)
├── AmbientGlowBackdrop (indigo + cyan blur-3xl orbs)
├── TopAppBar (sticky top-0, bg-surface-container/80 backdrop-blur-xl)
│   ├── BrandCluster (40×40 rounded-xl icon well + "NAS Retro Arcade" + single-line mono subtitle)
│   ├── DesktopNav (hidden md:flex, 4 links mirroring BottomNavBar)
│   └── ActionCluster (Passcode/Profile Pill + "+ 上传 ROM" primary button)
├── SearchBarSection (rounded-2xl glass input + right filter trigger)
├── ConsoleFilterRow (overflow-x-auto no-scrollbar, pill chips w/ colored 8px status dot)
├── ResumeHeroSection ("继续游玩" + "LAST PLAYED" cyan pill + "NAS 同步正常")
│   └── HeroResumeCard (rounded-2xl glass card, flex-col sm:flex-row)
│       ├── CRTThumbnail (h-40 sm:w-56, crt-scanlines + gradient scrim + console chip)
│       └── InfoAndPlayCTA (game title, mono save slot/time/hours, core+sync micro-pills, rounded-full Play CTA)
├── GameShelfSection ("全部游戏 (N)" + sort pill)
│   └── CartridgeGrid (grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5)
│       └── GameCard (aspect-[3/4] rounded-2xl, hover:scale-105 img, crt-scanlines, bottom gradient)
│           ├── TopOverlay (console badge top-left + 32×32 frosted favorite heart top-right)
│           └── BottomFooter (truncate bold title + multiplayer/sync/offline micro-pill + release year)
└── BottomNavBar (md:hidden fixed bottom-0, 4 tabs: 游戏库 / 联机大厅[cyan pulse dot] / 离线缓存 / 管理)
```
**QA Polish Note for React Implementation**:
- In `screen-1-library.png`, the header subtitle wrapped on narrow screens and the `玩家·Alex` passcode/profile pill had `hidden sm:flex`. In React, shorten the mobile topbar subtitle to `14 机种 · NAS 云库` with `whitespace-nowrap`, and show a compact lock/avatar passcode pill (`px-2 py-1.5`) next to `+ 上传 ROM` even on mobile (`375px+`) so users can verify/switch passcode profiles immediately.
- Use `gold-cartridge` (`#f59e0b`) for `街机FBNeo` badges so Arcade stands visually distinct from Neon Magenta favorites.

---

### Screen 2: Game Detail, Cloud Saves & Netplay Sheet ([screen-2-detail.html](./screen-2-detail.html))
```
GameDetailSheet (max-w-md md:max-w-2xl mx-auto, bg-background)
├── HeroBanner (relative h-80, full-bleed cover + crt-scanlines opacity-45 + gradient-to-t from-background)
│   ├── FloatingTopActions (44×44 glass circles: Back left; Favorite Heart + ROM Info right)
│   └── OverlappingMetaBlock (-mt-20 px-4)
│       ├── BadgeRow (console chip + "SNK · 2000 · 1-2P 联机" mono chip)
│       ├── Title + MonoSubtitle ("METAL SLUG 3 · mslug3.zip · 已离线缓存 78.4 MB")
│       └── StatsStrip (grid-cols-4 glass bar w/ hairline vertical dividers: 已游玩 / 发行 / 云存档 / 实时倒带)
├── DualCTABar (grid-cols-2 gap-3)
│   ├── PrimaryPlayButton (bg-primary-container, glow shadow: "单人即刻开玩")
│   └── SecondaryNetplayButton (glass + border-secondary/60 text-secondary: "创建联机房间")
├── CloudSavesSection ("云端即时存档 · NAS 同步" + pulsing cyan "已同步" + "CLOUD SAVES 3/4")
│   └── SaveSlotGrid (grid-cols-2 gap-3)
│       ├── PopulatedSaveCard ×3 (h-24 screenshot w/ crt-scanlines + "槽位 N" tag + label/timestamp + [读取][保存][删除])
│       └── EmptySaveSlot (border-dashed border-outline-variant/60, "+" icon circle, min-h-[172px])
├── EmulatorEnhancementsCard (glass card w/ divide-y)
│   ├── RewindToggleRow ("实时倒带 Rewind" + "最长回溯 60s" + 44×24 pill switch)
│   ├── ShaderSegmentedRow (grid-cols-3 inside surface-container-lowest/80: 原画 | CRT 扫描线 | LCD 像素)
│   └── AutoSyncToggleRow ("自动同步云存档" + "退出游戏时自动上传 NAS")
└── CheatQuickDrawer (rounded-xl glass card w/ gold/magenta accent border)
    ├── DrawerHeader (sparkle icon + "金手指 · 已启用 2/6" + "CHEATS" mono badge)
    ├── CheatToggleList (compact 36×20 switches per cheat)
    └── ExpandFooterButton ("展开全部 N 条金手指 / 自定义作弊码 →")
```
**QA Polish Note for React Implementation**:
- Style the Cheat drawer accent icon, border, and `CHEATS` badge using `gold-cartridge` (`#f59e0b`, e.g., `border-gold-cartridge/35 bg-gold-cartridge/10 text-gold-cartridge`) to differentiate cheats visually from favorite hearts.

---

### Screen 3: Mobile Emulator Cockpit & Virtual Gamepad ([screen-3-emulator.html](./screen-3-emulator.html))
```
EmulatorCockpit (h-dvh w-screen overflow-hidden flex flex-col justify-between bg-surface-container-lowest deck-texture)
├── AmbientCRTPhosphorGlow (top indigo + cyan blur-3xl orbs)
├── TopHUDStrip (px-3 py-1.5 bg-surface-container-lowest/80 backdrop-blur-md)
│   ├── LeftTitle (pulsing cyan dot + "合金弹头 3 · FBNeo")
│   └── RightTelemetry ("60 FPS" cyan mono pill + "P1 · 22ms" netplay pill + mute toggle + battery/network icon)
├── CRTScreenBezel (px-2.5 pt-0.5 pb-1.5, aspect-[4/3] max-h-[42dvh] rounded-2xl bg-surface-container-low p-1.5 border)
│   └── InnerCurvedCanvasContainer (rounded-xl overflow-hidden bg-surface-container-lowest)
│       ├── <canvas> (Nostalgist / RetroArch WebGL/Canvas output)
│       ├── CRTScanlinesOverlay (optional toggle, pointer-events-none)
│       ├── CRTVignetteOverlay (inset 0 0 28px rgba(0,0,0,0.75))
│       └── FloatingHUDToast (top-2 centered pill for save/load/turbo/rewind feedback)
├── SlimQuickControlBar (px-2.5 py-1, rounded-xl bg-surface-container/80 backdrop-blur-xl border)
│   └── 8 Compact Icon+Label Buttons: 存档 | 读档 | 倒带(indigo ring) | 快进 | 连发(gold active ring) | BGM | 聊天(magenta unread dot) | 退出(error)
└── VirtualGamepadDeck (flex-1 flex flex-col justify-between px-4 pb-5 pt-2, touch-action: none)
    ├── ShoulderRow (L left, R right — w-20 h-9 rounded-full frosted pills)
    ├── ThumbZoneRow (flex justify-between my-auto)
    │   ├── FloatingJoystickPad (w-36 h-36 rounded-full glass + cyan directional chevrons + draggable 56px thumb nub)
    │   └── DiamondActionCluster (w-36 h-36 relative, 4× w-12 h-12 translucent luminous rings)
    │       ├── X (top, Arcade Cyan #22d3ee)
    │       ├── Y (left, Electric Indigo #6366f1 / #8083ff)
    │       ├── A (right, Neon Magenta #ec4899 / #f751a1)
    │       └── B (bottom, Warm Cartridge Gold #f59e0b)
    └── CenterSystemStrip (SELECT & START -rotate-6 pills + micro LED dots: P1 cyan, TURBO gold)
```
**QA Polish Note for React Implementation**:
- Replace Stitch's fixed `h-[884px]` with `h-dvh` (`100dvh`) + `pb-[max(1.25rem,env(safe-area-inset-bottom))]` and `pt-[env(safe-area-inset-top)]`.
- Add `touch-action: none` on the gamepad deck & multi-touch `PointerEvent` tracking so players can hold D-pad + press `A`/`B` simultaneously without browser scroll/zoom interference.
- Support landscape orientation (`landscape:flex-row`) by docking controls transparently on left/right wings around a full-height 4:3 CRT canvas.
- Use `gold-cartridge` (`#f59e0b`) for the `B` action button ring/label, `连发` active glow, and `TURBO` status LED.

---

### Screen 4: Online Netplay Lobby & Room ([screen-4-netplay.html](./screen-4-netplay.html))
```
NetplayLobbyPage (bg-surface-container-lowest, pb-24 md:pb-8)
├── AmbientGlowBackdrop (indigo + cyan + subtle magenta blur-3xl orbs)
├── TopAppBar (sticky top-0, bg-surface-container/80 backdrop-blur-xl)
│   ├── LeftTitle ("联机大厅" + "WEBRTC P2P · 6 房间活跃" cyan mono subtitle)
│   └── RightActions (Live Node Ping Pill "NAS Relay · 18ms" + "+ 创建房间" button)
├── ActiveRoomHeroBanner (p-[1px] gradient rim from-primary-container/60 to-secondary/60 rounded-2xl)
│   └── InnerGlassCard (bg-surface-container/90 backdrop-blur-xl p-4, subtle crt-scanlines opacity-20)
│       ├── TopMetaRow (Live Room Pill + Console Badge + "WebRTC 直连 · 22ms" cyan pill + Spectator count)
│       ├── SplitInviteRow
│       │   ├── LeftCodeColumn ("4 位房间邀请码" + giant tracking-[0.22em] "8429" + [复制邀请码] [口令加入])
│       │   └── RightQRCard (framed w/ 4 cyan corner brackets + scannable QR SVG/Canvas + "扫码加入")
│       └── ControllerSlotBar (P1 Indigo / P2 Magenta / P3 Dashed / P4 Dashed)
├── LiveRoomsListSection ("活跃联机房间" + filter pills "全部 (6) / 可入座 / 可观战" + refresh button)
│   └── RoomCardStack (space-y-2.5)
│       └── RoomCard (p-3 rounded-2xl glass, flex justify-between)
│           ├── LeftCluster (56×56 boxart w/ crt-scanlines + console/ping/protocol row + title + P1–P4 mini badges + 👁 count)
│           └── RightCTA ("加入" solid indigo OR "观战" cyan outline pill)
├── LiveRoomChatStrip (rounded-2xl glass p-3, compact 2–3 line feed + inline input + send button)
└── BottomNavBar (shared mobile nav, "联机大厅" active w/ top indigo→cyan gradient accent bar)
```
**QA Polish Note for React Implementation**:
- In `screen-4-netplay.png`, the 4 player slot pills (`P1`–`P4`) sit in a horizontal strip next to `3 观战`, causing `P3` to clip on `390px` width. In React, either move the `👁 3 观战` pill up to the TopMetaRow or render P1–P4 as a `grid grid-cols-2 sm:grid-cols-4 gap-1.5` so all 4 player slots remain 100% legible without horizontal clipping.
- Color-code latency pings dynamically: `<40ms` → Arcade Cyan (`#22d3ee`), `40–99ms` / `NAS Relay` → Warm Cartridge Gold (`#f59e0b`), `≥100ms` → Error Coral (`#ffb4ab` / `#ef4444`).
- Render a real scannable QR code (e.g., lightweight `qrcode` SVG) encoding `https://<nas-host>/netplay/join/8429` inside the cyan corner-bracket frame.

---

## 7. Implementation Checklist for Parent Agent

1. **Theme Setup**: Paste the `@theme` block from Section 5 + utility classes from Section 4 (`.glass-card`, `.crt-scanlines`, `.crt-vignette`, `.deck-texture`, `.btn-press`, `.no-scrollbar`) into `src/index.css`.
2. **Shared Layout Shell**: Build reusable `<AppShell>` combining `<AmbientGlowBackdrop>`, `<TopAppBar>`, and `<BottomNavBar>` so switching between `游戏库`, `联机大厅`, `离线缓存`, and `管理` preserves exact spacing and frosted glass continuity.
3. **Offline-First Assets**: Use `lucide-react` icons mapped 1:1 from Stitch's Material Symbols (`Gamepad2`, `Globe`, `CloudDownload`, `SlidersHorizontal`, `Upload`, `Search`, `Heart`, `Play`, `Wifi`, `History`, `FastForward`, `Zap`, `Music`, `MessageSquare`, `Power`, `Copy`, `QrCode`, `Eye`, `Send`).
4. **Reference HTML**: Open any of the 4 raw Stitch HTML files (`screen-1-library.html` through `screen-4-netplay.html`) whenever verifying micro-spacing, hover/active animations, or responsive breakpoints (`sm:` / `md:` / `lg:`).
