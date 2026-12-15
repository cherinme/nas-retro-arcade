# 🕹️ NAS Retro Arcade · 怀旧复古云游戏厅

> 由 **Google Stitch MCP**（项目 `13472138666630095291` · Obsidian CRT 设计体系）完成视觉设计与组件规范，融合 **[RomM](https://github.com/rommapp/romm)**、**[Childhood Arcade](https://github.com/yize8888/childhood-arcade)** 与 **[NESBox](https://github.com/mantou132/nesbox)** 核心亮点派生打造的 **NAS Docker + 手机 PWA 怀旧云游戏厅**。

---

## ✨ 融合亮点

- **🎨 Google Stitch MCP · Obsidian CRT 视觉体系**：深空黑曜石阶梯表面（`#070b14` → `#31353f`）+ 电光靛蓝/街机青/霓虹品红/卡带暖金四色语义、CRT 扫描线与玻璃暗角滤镜、磨砂无边框顶/底栏。设计规范与原始 Stitch 稿详见 [docs/stitch-design/DESIGN_SYSTEM.md](docs/stitch-design/DESIGN_SYSTEM.md)。
- **📚 RomM 风格博物馆级 ROM 库**：支持 **10 大怀旧主机与街机平台**（FC/NES、SFC/SNES、GBA、GBC、GB、MD 世嘉五代、SMS、GG、街机 FBNeo/MAME2003+、PS1）；支持拖拽上传 ROM 与自定义封面，也支持直接只读挂载 NAS 现有 ROM 目录（`./roms:/data/library-roms:ro`）一键自动建库；支持收藏、搜索与 NESBox 风格 **本地 ROM 免上传直玩**。
- **🎮 Childhood Arcade 风格 WASM 模拟器与手机驾驶舱**：基于 `Nostalgist 0.21`（RetroArch Libretro WASM 核心），支持 **NAS 本地核心自动缓存与一键预下载**（`/data/cores/` + 手机 IndexedDB 双层离线缓存，告别海外 CDN 依赖）；内置 **MOBA 多点触控 8 向浮动摇杆**、**按平台原厂按键配色**（NES 红双键 / SFC 四色菱形 / MD 六键 / 街机 ABCD / PS1 `△□○✕`+L1R1L2R2）、**连发 Turbo**、**实时倒带 Rewind**、**快进**、**CRT/LCD 滤镜**、**4 槽带缩略图云端即时存档** 与 **金手指管理**。
- **🌐 NESBox × Childhood Arcade 在线联机与观战**：4 位房号 + 青色取景框二维码邀请、WebRTC 60fps 房主串流 + 低延迟输入通道（自动带 Socket.IO 中继兜底）、P1–P4 手柄端口分配、观战席与房间实时聊天。
- **🔒 公网暗号保护与复古配乐**：支持 `ACCESS_PASSCODE` 服务端签名鉴权与防暴破限流；大厅内置复古 Synthwave 背景音乐，进入模拟器后自动静音让位给游戏原声。

---

## 📱 配套 Android S+C 一体 APK（脱离 NAS 独立服务端 + 客户端与网页 100% 互通）

可直接从 [Releases 页面](https://github.com/cherinme/nas-retro-arcade/releases/tag/android-latest) 下载最新签名版 **`nas-retro-arcade-android.apk`**（包名 `com.nasretroarcade.app`，可与 `nas-game-lobby` 同机共存）：

- **📡 S 端（手机独立做怀旧游戏服务端）**：APK 内嵌 Node.js 引擎与完整服务端（独立 `:arcadeserver` 进程 + 前台保活），脱离 NAS 也能在手机本地管理 ROM 库、4 槽即时存档、金手指、本地化 Libretro 核心与 WebRTC 60fps 联机房间；自动生成局域网/热点二维码，朋友用 **iPhone Safari / 安卓浏览器 / 电脑 / 本 APK** 扫码即可互通开战！
- **🌐 C 端（直连 NAS Docker 或好友手机）**：支持输入域名/IP、摄像头扫码直连、历史服务器一键切换，以及 Android 原生文件选择器（直接挑选手机本地 `.nes/.sfc/.gba/.md/.zip/.bin` 上传或免上传试玩）与横竖屏自适应旋转。
- **✈️ 纯离线怀旧掌机模式**：一键启动 `127.0.0.1` 本地回环引擎，飞行模式也能离线玩全平台怀旧游戏并保留即时存档。

---

## 🚀 NAS Docker 一键部署

镜像由 GitHub Actions 自动构建 `linux/amd64` + `linux/arm64` 双架构并发布至 GHCR：`ghcr.io/cherinme/nas-retro-arcade:latest`。

```yaml
services:
  nas-retro-arcade:
    image: ghcr.io/cherinme/nas-retro-arcade:latest
    container_name: nas-retro-arcade
    restart: unless-stopped
    ports:
      - "3001:3000"
    environment:
      - PORT=3000
      - DATA_DIR=/data
      - ACCESS_PASSCODE=arcade2026
      - ADMIN_PASSCODE=admin2026
      - MAX_UPLOAD_MB=128
      - TZ=Asia/Shanghai
    volumes:
      - ./data:/data
      # 可选：直接挂载你 NAS 现有的 ROM 文件夹（支持按 nes/snes/gba/md/arcade/ps1 子目录自动分类）
      # - /volume1/games/roms:/data/library-roms:ro
```

启动与更新：

```bash
docker compose up -d
# 升级镜像
docker compose pull && docker compose up -d
```

---

## 🛠️ 本地开发与验证

```bash
npm install
npm run typecheck
npm run build
npm test
npm start
```
