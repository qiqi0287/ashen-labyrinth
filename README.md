# 灰幕回廊 · 余烬试炼（扩域版）

**⬇ 直接下载完整游戏与源码包（ZIP）：** <https://github.com/qiqi0287/ashen-labyrinth/releases/download/v1.9.1/DaniaAshenLabyrinth_Game_Source_v1.zip>

**直接在线游玩：** <https://qiqi0287.github.io/ashen-labyrinth/>

**增量更新（不用重下整包）：** <https://qiqi0287.github.io/ashen-labyrinth/updater/> — 已下载过完整游戏或仓库的用户，选择本地游戏根目录后，工具会按线上清单只添加、更新或清理变化的文件。建议用 Edge / Chrome；更新范围是 game/、tools/、vendor/、updater/，只清理 game/、updater/ 中废弃的运行文件，tools/、vendor/ 的额外源码与 README、docs 不会被删除或改动。

**角色预览：** <https://qiqi0287.github.io/ashen-labyrinth/game/characters/>

**怪物档案：** <https://qiqi0287.github.io/ashen-labyrinth/game/monsters/>

Dania v4.1 HQ + Ashen Labyrinth v2 的浏览器 3D 小游戏（课程选题 2）。最新更新（2026-12-23，v1.9.1）：

- **希夷半透明幽灵材质**：长袍 / 兜帽改为 RGBA 贴图驱动的 alpha BLEND 半透明幽灵布（alpha 约 0.50–0.69），同一贴图作为自发光（factor 0.30）；新增不透明暗色兜帽内衬 / 眼窝材质，让骨面具、眼缝与断环保持对比。模型仍为 9,600 tris / 17 骨、4 个动画不变；材质 5、primitive 5、透明材质 2，GLB 2,571,160 B。

此前更新（2026-12-23，v1.9.0）：

- **5 怪物随机对局**：3 台示警机器人 + 1 只希盲 + 1 只希夷，开局在全图可通行格随机刷新且远离出生/复活点；机器人保留 2 秒视野记忆。
- **希盲 / 希夷**：绷带蒙眼、约 80 m 圆形听觉、循声 8 m/s A* 寻路、0.5 秒静默脱离；近地悬浮、无视墙门、26 m 核心与攻击索敌、接触致盲减速、光照 2 秒驱散 / 5 秒随机重生。均为本地 Blender 自制模型。
- **手电筒与物品丢弃**：手电筒累计 20 秒电量、左键 / R 开关；快捷栏与背包物品（含核心）可按 G、拖到丢弃区或右键丢弃，丢下后可再次拾取；交互与丢弃产生声音事件。
- **宝箱**：仍每箱只抽 1 件，白眼 / 复活甲 / 手电筒权重 50 / 50 / 25（归一化约 40% / 40% / 20%）。
- **怪物档案**：改为三种怪物类型页签，可切换自制模型与动作，并展示扇形视野 / 圆形听觉 / 圆形感知示意图。

此前历史更新：v1.8.1 正脸嘴型对称修复、v1.8 四视图优化与更新器安全修订、夜云与镜头、角色修复、怪物系统、可进入核心塔、7 个宝箱、Dania v4.1 等。

- 公网入口会跳转到 `/game/`；`/updater/manifest.json` 在每次部署时由 `tools/deploy/game_update_manifest.mjs` 自动生成（描述 game/tools/vendor/updater 中每个文件的路径、大小与 SHA-256）；源码包包含游戏源码、运行时资产、最终角色 GLB、希盲 / 希夷源文件与预览、QA 证据与课程 README。
- 2026-12-23 最新 QA：`docs/game/QA_REPORT_XiyiGhost_v1.md`（希夷半透明幽灵材质；官方 glTF Validator 0 errors、Three.js 15/15、怪物档案 17/17、怪物 AI 42/42）、`docs/game/QA_REPORT_MonstersItems_v1.md`（5 怪物、手电筒、物品丢弃、致盲）、`docs/game/QA_REPORT_CharacterMouthFix_v1.md`（正脸嘴型对称修复）、`docs/game/QA_REPORT_CharacterOpt_v1.md`（角色四视图优化）、`docs/game/QA_REPORT_IncrementalUpdater_v1.md`（更新器安全修订）。
- 角色：菲八 / 糯糯 / 牛马（内部 ID blonde / mint / ram）；怪物：3 台示警机器人（RobotExpressive，CC0）与项目自制希盲 / 希夷（Blender 源文件在 `tools/monster-assets/`，预览在 `docs/game/monster_assets_preview/`）。
- 第三方：Three.js（MIT）；RobotExpressive（Tomás Laulhé / Don McCurdy，CC0 1.0，用作示警机器人模型）；Dania 为课程非商业同人模型；三名新角色由用户提供参考图经 Tripo 生成并在本地适配基础骨骼，仅课程非商业使用；音频为项目内程序化合成；希盲 / 希夷为本地 Blender 自制项目资产。
- 限制：当前为单机，没有其他玩家；“复活甲对准倒地队友尸体仅复活”仅预留数据 / 接口；地面怪物寻路使用 32×32 导航格，不处理楼层 / 垂直空间；希夷按设计无视墙体与门；希盲 / 希夷的局内感知范围不绘制，档案页与提示文本中有说明。
