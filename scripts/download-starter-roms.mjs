#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const EMUDECK_BASES = [
  'https://cdn.jsdelivr.net/gh/EmuDeck/emudeck-homebrew@main',
  'https://fastly.jsdelivr.net/gh/EmuDeck/emudeck-homebrew@main',
  'https://cdn.jsdmirror.com/gh/EmuDeck/emudeck-homebrew@main',
  'https://raw.githubusercontent.com/EmuDeck/emudeck-homebrew/main',
];

const STARTER_CATALOG = [
  // ================= FC / NES (5 款) =================
  {
    id: 'nes-blade-buster',
    title: '刀锋爆破手 · Blade Buster',
    platform: 'nes',
    core: 'fceumm',
    fileName: 'BladeBuster.nes',
    region: '开源经典',
    year: 2010,
    tags: ['射击', '弹幕', '高分挑战'],
    description: 'High Level Challenge 打造的 FC 极限 5 分钟纵版弹幕射击名作，密集弹幕与 Boss 连战手感极佳（免费自制开源游戏）。',
    source: { kind: 'emudeck', romPath: 'nes/BladeBuster.zip', coverPaths: ['downloaded_media/nes/miximages/homebrew/BladeBuster.png', 'downloaded_media/nes/titlescreens/homebrew/BladeBuster.png'] },
  },
  {
    id: 'nes-alter-ego',
    title: '镜像分身 · Alter Ego',
    platform: 'nes',
    core: 'fceumm',
    fileName: 'AlterEgo.nes',
    region: '开源经典',
    year: 2011,
    tags: ['动作', '解谜', '经典'],
    description: 'Shiru & Denis Grachev 打造的 FC 动作解谜名作，操作主角与镜像分身互换位置破解关卡机关（免费自制游戏）。',
    source: { kind: 'emudeck', romPath: 'nes/Alter_Ego.zip', coverPaths: ['downloaded_media/nes/miximages/homebrew/Alter_Ego.png', 'downloaded_media/nes/titlescreens/homebrew/Alter_Ego.png'] },
  },
  {
    id: 'nes-abbaye-des-morts',
    title: '亡者修道院 · Abbaye des Morts',
    platform: 'nes',
    core: 'fceumm',
    fileName: 'AbbayeDesMorts.nes',
    region: '开源经典',
    year: 2019,
    tags: ['动作', '平台', '恶魔城风'],
    description: '经典哥特像素风格 FC 动作平台冒险，致敬 8-bit 复古探索玩法（开源免费移植）。',
    source: { kind: 'emudeck', romPath: 'nes/Abbaye des Morts.zip', coverPaths: ['downloaded_media/nes/miximages/homebrew/Abbaye des Morts.png', 'downloaded_media/nes/titlescreens/homebrew/Abbaye des Morts.png'] },
  },
  {
    id: 'nes-lan-master',
    title: '网络管道工 · Lan Master',
    platform: 'nes',
    core: 'fceumm',
    fileName: 'LanMaster.nes',
    region: '开源经典',
    year: 2011,
    tags: ['益智', '休闲', '闯关'],
    description: 'Shiru 制作的经典 FC 接水管/接网线益智闯关小游戏，节奏轻快、单局解压（免费自制游戏）。',
    source: { kind: 'emudeck', romPath: 'nes/Lan_Master.zip', coverPaths: ['downloaded_media/nes/miximages/homebrew/Lan_Master.png', 'downloaded_media/nes/titlescreens/homebrew/Lan_Master.png'] },
  },
  {
    id: 'nes-streemerz',
    title: '钩爪奇兵 · Streemerz',
    platform: 'nes',
    core: 'fceumm',
    fileName: 'Streemerz.nes',
    region: '开源经典',
    year: 2012,
    tags: ['动作', '抓钩', '闯关'],
    description: '类似经典抓钩动作玩法的 FC 精品攀爬闯关游戏，操作灵敏、关卡设计精妙（免费自制游戏）。',
    source: { kind: 'emudeck', romPath: 'nes/Streemerz.zip', coverPaths: ['downloaded_media/nes/miximages/homebrew/Streemerz.png', 'downloaded_media/nes/titlescreens/homebrew/Streemerz.png'] },
  },

  // ================= SFC / SNES (4 款) =================
  {
    id: 'snes-super-boss-gaiden',
    title: '超级 Boss 外传 · Super Boss Gaiden',
    platform: 'snes',
    core: 'snes9x',
    fileName: 'SuperBossGaiden.sfc',
    region: '开源经典',
    year: 2016,
    tags: ['动作', 'Boss战', '16位'],
    description: 'SFC 经典 16 位横版动作 Boss 连战游戏，打击感扎实、像素动画精细（免费自制游戏）。',
    source: { kind: 'emudeck', romPath: 'snes/Super Boss Gaiden.zip', coverPaths: ['downloaded_media/snes/miximages/homebrew/Super Boss Gaiden.png', 'downloaded_media/snes/titlescreens/homebrew/Super Boss Gaiden.png'] },
  },
  {
    id: 'snes-jet-pilot-rising',
    title: '喷气机王牌 · Jet Pilot Rising',
    platform: 'snes',
    core: 'snes9x',
    fileName: 'JetPilotRising.sfc',
    region: '开源经典',
    year: 2017,
    tags: ['射击', '空战', '16位'],
    description: 'SFC 华丽 16 位纵版飞行射击游戏，支持多段火力升级与高速卷轴空战（免费自制游戏）。',
    source: { kind: 'emudeck', romPath: 'snes/Jet Pilot Rising.zip', coverPaths: ['downloaded_media/snes/miximages/homebrew/Jet Pilot Rising.png', 'downloaded_media/snes/titlescreens/homebrew/Jet Pilot Rising.png'] },
  },
  {
    id: 'snes-supercooked',
    title: '超级大厨 · Supercooked',
    platform: 'snes',
    core: 'snes9x',
    fileName: 'Supercooked.sfc',
    region: '开源经典',
    year: 2020,
    tags: ['休闲', '派对', '料理'],
    description: '16 位复古“分手厨房”风格料理大作战，切菜、烹饪、上菜手忙脚乱停不下来（免费自制游戏）。',
    source: { kind: 'emudeck', romPath: 'snes/Supercooked.zip', coverPaths: ['downloaded_media/snes/miximages/homebrew/Supercooked.png', 'downloaded_media/snes/titlescreens/homebrew/Supercooked.png'] },
  },
  {
    id: 'snes-uwol',
    title: '寻宝大冒险 · UWOL Quest for Money',
    platform: 'snes',
    core: 'snes9x',
    fileName: 'UwolQuestForMoney.sfc',
    region: '开源经典',
    year: 2013,
    tags: ['动作', '平台', '寻宝'],
    description: 'Mojon Twins & Shiru 经典 16 位像素平台寻宝闯关，多路线城堡房间挑战（开源免费游戏）。',
    source: { kind: 'emudeck', romPath: 'snes/Uwol Quest for Money.zip', coverPaths: ['downloaded_media/snes/miximages/homebrew/Uwol Quest for Money.png', 'downloaded_media/snes/titlescreens/homebrew/Uwol Quest for Money.png'] },
  },

  // ================= Game Boy (3 款) =================
  {
    id: 'gb-tobu-tobu-girl',
    title: '飞翔少女 · Tobu Tobu Girl',
    platform: 'gb',
    core: 'gambatte',
    fileName: 'TobuTobuGirl.gb',
    region: '开源经典',
    year: 2017,
    tags: ['街机', '跳跃', '神作'],
    description: 'Tangram Games 出品的 MIT 开源 Game Boy 动作街机名作，冲刺踩弹一路飞向太空救回小猫！',
    source: { kind: 'emudeck', romPath: 'gb/tobu.zip', coverPaths: ['downloaded_media/gb/titlescreens/homebrew/tobu.png', 'downloaded_media/gb/screenshots/homebrew/tobu.png'] },
  },
  {
    id: 'gb-dangan',
    title: '弹丸射击 · Dangan GB',
    platform: 'gb',
    core: 'gambatte',
    fileName: 'DanganGB.gb',
    region: '开源经典',
    year: 2018,
    tags: ['射击', '弹幕', '掌机'],
    description: '掌机端硬核纵版弹幕射击 Boss Rush，把 Game Boy 机能榨干的爽快弹幕小游戏（开源免费）。',
    source: { kind: 'emudeck', romPath: 'gb/dangan.zip', coverPaths: ['downloaded_media/gb/miximages/homebrew/dangan.png', 'downloaded_media/gb/titlescreens/homebrew/dangan.png'] },
  },
  {
    id: 'gb-retroid',
    title: '复古打砖块 · Retroid',
    platform: 'gb',
    core: 'gambatte',
    fileName: 'Retroid.gb',
    region: '开源经典',
    year: 2018,
    tags: ['打砖块', '街机', '休闲'],
    description: '经典 Game Boy 复古打砖块街机，多道具掉落与经典掌机电子音效（免费自制游戏）。',
    source: { kind: 'emudeck', romPath: 'gb/Retroid.zip', coverPaths: ['downloaded_media/gb/miximages/homebrew/Retroid.png', 'downloaded_media/gb/titlescreens/homebrew/Retroid.png'] },
  },

  // ================= Game Boy Color (3 款) =================
  {
    id: 'gbc-last-crown-warriors',
    title: '王冠战士 · Last Crown Warriors',
    platform: 'gbc',
    core: 'gambatte',
    fileName: 'LastCrownWarriors.gbc',
    region: '开源经典',
    year: 2020,
    tags: ['动作', 'RPG', '塞尔达风'],
    description: 'GBC 经典俯视角彩色动作冒险，融合无双割草与迷宫据点攻防体验（免费自制游戏）。',
    source: { kind: 'emudeck', romPath: 'gbc/Last Crown Warriors.zip', coverPaths: ['downloaded_media/gbc/titlescreens/homebrew/Last Crown Warriors.png'] },
  },
  {
    id: 'gbc-ucity',
    title: '掌上都市 · uCity',
    platform: 'gbc',
    core: 'gambatte',
    fileName: 'uCity.gbc',
    region: '开源经典',
    year: 2018,
    tags: ['模拟经营', '建造', '策略'],
    description: '开源 Game Boy Color 模拟城市建造游戏，规划住宅、电力、交通打造像素大都会！',
    source: { kind: 'emudeck', romPath: 'gbc/ucity.zip', coverPaths: ['downloaded_media/gbc/miximages/homebrew/ucity.png', 'downloaded_media/gbc/titlescreens/homebrew/ucity.png'] },
  },
  {
    id: 'gbc-jetpak-dx',
    title: '喷气背包 DX · JetPak DX',
    platform: 'gbc',
    core: 'gambatte',
    fileName: 'JetPakDX.gbc',
    region: '开源经典',
    year: 2019,
    tags: ['街机', '射击', '动作'],
    description: '致敬经典街机 Jetpac 的彩色掌机加强版，收集火箭燃料对抗外星怪物（免费自制游戏）。',
    source: { kind: 'emudeck', romPath: 'gbc/JetPakDX.zip', coverPaths: ['downloaded_media/gbc/titlescreens/homebrew/JetPakDX.png'] },
  },

  // ================= Game Boy Advance (4 款) =================
  {
    id: 'gba-apotris',
    title: '极速方块 · Apotris',
    platform: 'gba',
    core: 'mgba',
    fileName: 'Apotris.gba',
    region: '开源经典',
    year: 2023,
    tags: ['益智', '方块', '神作'],
    description: '公认最强 GBA 现代开源方块神作，支持 T-Spin、40 行竞速、闪电战与超丝滑自定义手感！',
    source: { kind: 'emudeck', romPath: 'gba/apotris.zip', coverPaths: ['downloaded_media/gba/titlescreens/homebrew/apotris.png'] },
  },
  {
    id: 'gba-anguna',
    title: '安古纳地牢 · Anguna',
    platform: 'gba',
    core: 'mgba',
    fileName: 'Anguna.gba',
    region: '开源经典',
    year: 2008,
    tags: ['RPG', '地牢', '冒险'],
    description: 'Nathan Tolbert 开发的经典 GBA 塞尔达风格动作地牢冒险，探索五大地下城与机关 Boss（免费开源）。',
    source: { kind: 'emudeck', romPath: 'gba/anguna.zip', coverPaths: ['downloaded_media/gba/miximages/homebrew/anguna.png', 'downloaded_media/gba/titlescreens/homebrew/anguna.png'] },
  },
  {
    id: 'gba-blast-arena',
    title: '爆破竞技场 · Blast Arena Advance',
    platform: 'gba',
    core: 'mgba',
    fileName: 'BlastArenaAdvance.gba',
    region: '开源经典',
    year: 2005,
    tags: ['炸弹人', '动作', '竞技'],
    description: 'GBA 炸弹人风格爽快迷宫爆破小游戏，炸砖捡火力道具消灭全图对手（免费自制游戏）。',
    source: { kind: 'emudeck', romPath: 'gba/BlastArenaAdvance.zip', coverPaths: ['downloaded_media/gba/titlescreens/homebrew/BlastArenaAdvance.png'] },
  },
  {
    id: 'gba-flappy-bird',
    title: '像素飞鸟 · Flappy Bird GBA',
    platform: 'gba',
    core: 'mgba',
    fileName: 'FlappyBird.gba',
    region: '开源经典',
    year: 2014,
    tags: ['休闲', '街机', '挑战'],
    description: '经典虐手像素飞鸟 GBA 掌机移植版，即开即玩挑战最高分（开源免费）。',
    source: { kind: 'emudeck', romPath: 'gba/flappybird.zip', coverPaths: ['downloaded_media/gba/titlescreens/homebrew/flappybird.png'] },
  },

  // ================= SEGA MD / Genesis (3 款) =================
  {
    id: 'md-old-towers',
    title: '古老高塔 · Old Towers',
    platform: 'md',
    core: 'genesis_plus_gx',
    fileName: 'OldTowers.md',
    region: '开源经典',
    year: 2019,
    tags: ['解谜', '动作', '16位'],
    description: 'RetroSouls 出品的世嘉五代精致 16 位动作解谜名作，飞檐走壁收集金币通关高塔（免费自制）。',
    source: { kind: 'emudeck', romPath: 'genesis/oldtowers.zip', coverPaths: ['downloaded_media/genesis/titlescreens/homebrew/oldtowers.png'] },
  },
  {
    id: 'md-project-md',
    title: '极速计划 · Project MD',
    platform: 'md',
    core: 'genesis_plus_gx',
    fileName: 'ProjectMD.md',
    region: '开源经典',
    year: 2012,
    tags: ['高速', '平台', '动作'],
    description: '世嘉五代 16 位索尼克风高速横版动作闯关，流畅卷轴与动感 FM 合成配乐（免费自制）。',
    source: { kind: 'emudeck', romPath: 'genesis/Project MD.zip', coverPaths: ['downloaded_media/genesis/miximages/homebrew/Project MD.png', 'downloaded_media/genesis/titlescreens/homebrew/Project MD.png'] },
  },
  {
    id: 'md-omega-blast',
    title: '欧米茄冲击 · Omega Blast',
    platform: 'md',
    core: 'genesis_plus_gx',
    fileName: 'OmegaBlast.md',
    region: '开源经典',
    year: 2021,
    tags: ['射击', '弹幕', '16位'],
    description: '世嘉五代硬核 16 位星际弹幕射击大作，同屏高速弹幕与强劲 FM 金属电音（免费自制）。',
    source: { kind: 'emudeck', romPath: 'genesis/Omega Blast.zip', coverPaths: ['downloaded_media/genesis/titlescreens/homebrew/Omega Blast.png'] },
  },

  // ================= SEGA Master System (2 款) =================
  {
    id: 'sms-astro-force',
    title: '星际战机 · Astro Force',
    platform: 'sms',
    core: 'genesis_plus_gx',
    fileName: 'AstroForce.sms',
    region: '开源经典',
    year: 2017,
    tags: ['射击', '太空', '街机'],
    description: '世嘉 Master System 顶级 8-bit 纵版太空射击，六大关卡与多形态机械 Boss（免费自制）。',
    source: { kind: 'emudeck', romPath: 'mastersystem/AstroForce.sms.zip', coverPaths: ['downloaded_media/mastersystem/miximages/homebrew/AstroForce.sms.png', 'downloaded_media/mastersystem/titlescreens/homebrew/AstroForce.sms.png'] },
  },
  {
    id: 'sms-silver-valley',
    title: '银谷大冒险 · Silver Valley',
    platform: 'sms',
    core: 'genesis_plus_gx',
    fileName: 'SilverValley.sms',
    region: '开源经典',
    year: 2018,
    tags: ['动作', '平台', '冒险'],
    description: '世嘉 Master System 经典 8-bit 横版动作冒险，穿梭银谷地牢与森林挑战怪物（免费自制）。',
    source: { kind: 'emudeck', romPath: 'mastersystem/silvervalley.sms.zip', coverPaths: ['downloaded_media/mastersystem/miximages/homebrew/silvervalley.sms.png', 'downloaded_media/mastersystem/titlescreens/homebrew/silvervalley.sms.png'] },
  },

  // ================= SEGA Game Gear (2 款) =================
  {
    id: 'gg-wing-warriors',
    title: '空战勇士 · Wing Warriors',
    platform: 'gg',
    core: 'genesis_plus_gx',
    fileName: 'WingWarriors.gg',
    region: '开源经典',
    year: 2016,
    tags: ['射击', '空战', '掌机'],
    description: '世嘉 Game Gear 经典彩色掌机空战射击，流畅双武器切换与复古街机手感（免费自制）。',
    source: { kind: 'emudeck', romPath: 'gamegear/WingWarriors.zip', coverPaths: ['downloaded_media/gamegear/miximages/homebrew/WingWarriors.png', 'downloaded_media/gamegear/titlescreens/homebrew/WingWarriors.png'] },
  },
  {
    id: 'gg-fire-track',
    title: '烈焰赛道 · Fire Track',
    platform: 'gg',
    core: 'genesis_plus_gx',
    fileName: 'FireTrack.gg',
    region: '开源经典',
    year: 2019,
    tags: ['竞速', '街机', '掌机'],
    description: '世嘉 Game Gear 复古俯视角街机赛车，极速过弯漂移冲线挑战（免费自制）。',
    source: { kind: 'emudeck', romPath: 'gamegear/Fire Track.zip', coverPaths: ['downloaded_media/gamegear/miximages/homebrew/Fire Track by Ben Ryves.png', 'downloaded_media/gamegear/titlescreens/homebrew/Fire Track.png'] },
  },

  // ================= PlayStation 1 (1 款) =================
  {
    id: 'ps1-breakout',
    title: 'PS1 砖块大作战 · PSX Breakout',
    platform: 'ps1',
    core: 'pcsx_rearmed',
    fileName: 'PSXBreakout.exe',
    region: '开源经典',
    year: 2022,
    tags: ['打砖块', '32位', '街机'],
    description: '开源 PlayStation 1 复古打砖块游戏（PS-X EXE 直启格式，免商业 BIOS 即可试玩 PS1 引擎）。',
    source: {
      kind: 'direct',
      romUrls: [
        'https://github.com/NDR008/psxBreakout/releases/download/v1.0/cs50x.exe',
        'https://gh-proxy.com/https://github.com/NDR008/psxBreakout/releases/download/v1.0/cs50x.exe',
        'https://ghfast.top/https://github.com/NDR008/psxBreakout/releases/download/v1.0/cs50x.exe',
      ],
      coverUrls: [],
    },
  },
];

const targetDir = path.resolve(process.argv[2] || './bundled-roms');
const coversDir = path.join(targetDir, 'covers');
fs.mkdirSync(coversDir, { recursive: true });

function extractFirstMatchingFromZip(zipBuf) {
  let eocd = -1;
  const minOffset = Math.max(0, zipBuf.length - 65557);
  for (let i = zipBuf.length - 22; i >= minOffset; i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) return zipBuf;

  const total = zipBuf.readUInt16LE(eocd + 10);
  let cursor = zipBuf.readUInt32LE(eocd + 16);
  const romExts = new Set(['.nes', '.sfc', '.smc', '.gb', '.gbc', '.gba', '.md', '.gen', '.smd', '.bin', '.sms', '.gg', '.exe']);

  let best = null;
  for (let i = 0; i < total; i++) {
    if (cursor + 46 > zipBuf.length || zipBuf.readUInt32LE(cursor) !== 0x02014b50) break;
    const method = zipBuf.readUInt16LE(cursor + 10);
    const compSize = zipBuf.readUInt32LE(cursor + 20);
    const uncompSize = zipBuf.readUInt32LE(cursor + 24);
    const nameLen = zipBuf.readUInt16LE(cursor + 28);
    const extraLen = zipBuf.readUInt16LE(cursor + 30);
    const commentLen = zipBuf.readUInt16LE(cursor + 32);
    const localOffset = zipBuf.readUInt32LE(cursor + 42);
    const name = zipBuf.toString('utf8', cursor + 46, cursor + 46 + nameLen);
    cursor += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/') || name.startsWith('__MACOSX')) continue;
    const ext = path.extname(name).toLowerCase();
    if (!romExts.has(ext)) continue;

    if (!best || uncompSize > best.uncompSize) {
      best = { name, method, compSize, uncompSize, localOffset };
    }
  }

  if (!best) throw new Error('ZIP 中未找到可运行的 ROM 文件');
  const lNameLen = zipBuf.readUInt16LE(best.localOffset + 26);
  const lExtraLen = zipBuf.readUInt16LE(best.localOffset + 28);
  const dataStart = best.localOffset + 30 + lNameLen + lExtraLen;
  const slice = zipBuf.subarray(dataStart, dataStart + best.compSize);
  if (best.method === 0) return Buffer.from(slice);
  if (best.method === 8) return zlib.inflateRawSync(slice);
  throw new Error(`Unsupported zip method: ${best.method}`);
}

function encodePathSegments(relPath) {
  return relPath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

async function fetchFirstOk(urls, minBytes = 1024) {
  let lastErr = '';
  for (const url of urls) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(45_000) });
      if (!res.ok) {
        lastErr = `HTTP ${res.status} (${url})`;
        continue;
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.byteLength < minBytes) {
        lastErr = `Too small (${buf.byteLength}B) from ${url}`;
        continue;
      }
      return buf;
    } catch (err) {
      lastErr = `${err instanceof Error ? err.message : String(err)} (${url})`;
    }
  }
  throw new Error(lastErr || 'No URLs succeeded');
}

async function main() {
  const manifest = [];
  let totalRomBytes = 0;
  let totalCoverBytes = 0;

  for (const item of STARTER_CATALOG) {
    const romDest = path.join(targetDir, item.fileName);
    let romBuf;
    if (fs.existsSync(romDest) && fs.statSync(romDest).size > 2048) {
      romBuf = fs.readFileSync(romDest);
      console.log(`[roms] cached ${item.fileName} (${Math.round(romBuf.byteLength / 1024)} KB)`);
    } else {
      const romUrls =
        item.source.kind === 'emudeck'
          ? EMUDECK_BASES.map((b) => `${b}/${encodePathSegments(item.source.romPath)}`)
          : item.source.romUrls;
      const rawBuf = await fetchFirstOk(romUrls, 2048);
      const isZip = rawBuf[0] === 0x50 && rawBuf[1] === 0x4b && rawBuf[2] === 0x03 && rawBuf[3] === 0x04;
      romBuf = isZip ? extractFirstMatchingFromZip(rawBuf) : rawBuf;
      const tmp = `${romDest}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, romBuf);
      fs.renameSync(tmp, romDest);
      console.log(`[roms] downloaded ${item.fileName} (${Math.round(romBuf.byteLength / 1024)} KB)`);
    }
    totalRomBytes += romBuf.byteLength;

    let coverFile = null;
    const coverDestName = `${item.id}.png`;
    const coverDest = path.join(coversDir, coverDestName);
    if (fs.existsSync(coverDest) && fs.statSync(coverDest).size > 512) {
      coverFile = coverDestName;
      totalCoverBytes += fs.statSync(coverDest).size;
    } else {
      const coverUrls =
        item.source.kind === 'emudeck'
          ? item.source.coverPaths.flatMap((cp) => EMUDECK_BASES.map((b) => `${b}/${encodePathSegments(cp)}`))
          : item.source.coverUrls;
      if (coverUrls.length > 0) {
        try {
          const covBuf = await fetchFirstOk(coverUrls, 512);
          fs.writeFileSync(coverDest, covBuf);
          coverFile = coverDestName;
          totalCoverBytes += covBuf.byteLength;
        } catch {
          console.log(`[roms] optional cover missing for ${item.id}, will use console art`);
        }
      }
    }

    manifest.push({
      id: item.id,
      title: item.title,
      platform: item.platform,
      core: item.core,
      fileName: item.fileName,
      fileSize: romBuf.byteLength,
      coverFile,
      region: item.region,
      year: item.year,
      tags: item.tags,
      description: item.description,
    });
  }

  fs.writeFileSync(path.join(targetDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  console.log(
    `[roms] ready: ${manifest.length} classic starter ROMs (${(totalRomBytes / 1024 / 1024).toFixed(2)} MB ROMs + ${(totalCoverBytes / 1024 / 1024).toFixed(2)} MB covers) in ${targetDir}`
  );
}

main().catch((err) => {
  console.error('[roms] ERROR:', err.message);
  process.exit(1);
});
