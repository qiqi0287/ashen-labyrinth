# 灰幕回廊 · 余烬试炼（扩域版）

**⬇ 直接下载完整游戏与源码包（ZIP）：** <https://github.com/qiqi0287/ashen-labyrinth/releases/download/v1.12.0/DaniaAshenLabyrinth_Game_Source_v1.zip>

**直接在线游玩：** <https://qiqi0287.github.io/ashen-labyrinth/>

**在线站点更新（2026-12-24）：** 站点已更新到最新本地版本：开始游戏后可选普通 / 困难（10:00 / 05:00）、主界面背景加入牛马与达妮娅、血月改用上半脸巨脸并按夜空原云层渐显、保留边缘渐隐与低不透明度红色前景薄幕。下方仍为 v1.12.0 源码包与 Release，最新源码尚未重新打包发布。

**增量更新（不用重下整包）：** <https://qiqi0287.github.io/ashen-labyrinth/updater/> — 已下载过完整游戏或仓库的用户，选择本地游戏根目录后，工具会按线上清单只添加、更新或清理变化的文件。建议用 Edge / Chrome；更新范围是 game/、tools/、vendor/、updater/，只清理 game/、updater/ 中废弃的运行文件，tools/、vendor/ 的额外源码与 README、docs 不会被删除或改动。

**角色预览：** <https://qiqi0287.github.io/ashen-labyrinth/game/characters/>

**怪物档案：** <https://qiqi0287.github.io/ashen-labyrinth/game/monsters/>

**教程关：** <https://qiqi0287.github.io/ashen-labyrinth/game/tutorial/>

Dania v4.1 HQ + Ashen Labyrinth v2 的浏览器 3D 小游戏（课程选题 2）。**v1.12.0 发布说明（2026-12-23）：**

- **菲八 / 牛马专属技能与统一 10 秒冷却**：菲八的武器栏新增「礼帽 / 投掷礼帽 · 右手」，按 F 播放 AN_Base_HatThrow 由右手从头顶外侧摘下单独建模的同款礼帽 blonde_hat.glb 并回旋掷出，命中敌人击退到礼帽飞行最远点，头顶礼帽始终保留；牛马新增 F 蛮牛冲撞，在 AN_Base_Charge 中低头前倾，以奔跑 2 倍速度（10 m/s）冲刺并顶飞敌人；达妮娅水泡 / 菲八礼帽 / 牛马冲撞冷却统一 10 秒，HUD 显示倒计时。示例机器人与糯糯没有专属技能。角色技能 QA character_skills_qa 50/50、tutorial_qa 46/46。

此前更新（2026-12-23，v1.11.0）：

- **教程关**：开始界面新增第 02 项“教程关”，进入独立互动教学页（game/tutorial/）。左侧菜单含游戏整体流程、操作与视角、宝箱与道具，以及示警机器人 / 希盲 / 希夷的 3D 攻击行为演示。敌人演示读取 game/data/monsters.json，加载项目现有 GLB 并播放 Punch / Attack / Loom / Dispel 等真实动画；带视野扇、声纹环、感知环、手电光束、致盲遮罩、步骤条、自动循环与重播。章节进度保存在 localStorage；教程页同样加载全站氛围音乐。

此前更新（2026-12-23，v1.10.0）：
- **全局氛围音乐《灰幕回廊 · 余烬长夜》**：60 秒无缝循环原创暗黑氛围曲，32 kHz 立体声 WAV、7,680,044 B。首次点击 / 按键后启动；覆盖开始界面、游戏本体、角色预览与怪物档案；Web Audio 循环、跨页续播；追猎音乐响起时自动压低（0.36 → 0.11）并在结束后恢复；M 键静音 / 开启，状态持久化。
- **找歌说明**：在抖音 / 汽水音乐检索到恐怖悬疑 / 扭曲华尔兹曲目（如猫七小闪电《疯宴：扭曲华尔兹》《血色迷雾：禁断仪式》），仅作气质参考；因为它们有版权，没有下载或使用；最终曲目为项目内 NumPy 原创合成（tools/qa-tools/generate_ambient_music.py）。

此前更新（2026-12-23，v1.9.1）：希夷长袍改为 RGBA alpha BLEND 半透明幽灵布（0.50–0.69）+ 同纹理自发光；新增不透明兜帽内衬 / 眼窝材质；材质 5、primitive 5、透明材质 2，GLB 2,571,160 B。

此前更新（2026-12-23，v1.9.0）：5 只随机怪物（3 台示警机器人 + 希盲 + 希夷）、2 秒视野记忆、80 m 圆形听觉、A* 寻路、手电筒、物品丢弃、致盲、13 个交互音效和三种怪物的档案页。

此前历史更新：v1.8.1 正脸嘴型修复、v1.8 四视图优化与更新器安全修订、夜云与镜头、角色修复、怪物系统、可进入核心塔、7 个宝箱、Dania v4.1 等。

- 公网入口会跳转到 `/game/`；`/updater/manifest.json` 在每次部署时由 `tools/deploy/game_update_manifest.mjs` 自动生成（描述 game/tools/vendor/updater 中每个文件的路径、大小与 SHA-256）；源码包包含游戏源码、运行时资产、最终角色 GLB、希盲 / 希夷源文件与预览、QA 证据与课程 README。
- 2026-12-23 最新 QA：`docs/game/QA_REPORT_CharacterSkills_v1.md`（角色技能；character_skills_qa 50/50、ISSUES []）、`docs/game/QA_REPORT_Tutorial_v1.md`（教程关；tutorial_qa 46/46、ISSUES []）、`docs/game/QA_REPORT_AmbientMusic_v1.md`（全局氛围音乐；ambient_music_qa 19/19、ISSUES []）、`docs/game/QA_REPORT_XiyiGhost_v1.md`（希夷半透明幽灵材质：glTF Validator 0 errors、Three.js 15/15、怪物档案 17/17、怪物 AI 42/42）、`docs/game/QA_REPORT_MonstersItems_v1.md`（5 怪物、手电筒、物品丢弃、致盲）、`docs/game/QA_REPORT_IncrementalUpdater_v1.md`（更新器）。
- 角色：菲八 / 糯糯 / 牛马（内部 ID blonde / mint / ram；菲八与牛马分别有礼帽投掷与冲撞专属技能，三角色技能冷却均为 10 秒，示例机器人与糯糯没有专属技能）；怪物：3 台示警机器人（RobotExpressive，CC0）与项目自制希盲 / 希夷（Blender 源文件在 `tools/monster-assets/`，预览在 `docs/game/monster_assets_preview/`）。
- 第三方：Three.js（MIT）；RobotExpressive（Tomás Laulhé / Don McCurdy，CC0 1.0，用作示警机器人模型）；Dania 为课程非商业同人模型；三名新角色由用户提供参考图经 Tripo 生成并在本地适配基础骨骼，仅课程非商业使用；音频为项目内程序化合成；希盲 / 希夷为本地 Blender 自制项目资产。
- 限制：当前为单机，没有其他玩家；示例机器人与糯糯没有专属技能；菲八投掷用礼帽为独立建模的同款复刻；“复活甲对准倒地队友尸体仅复活”仅预留数据 / 接口；地面怪物寻路使用 32×32 导航格，不处理楼层 / 垂直空间；希夷按设计无视墙体与门；希盲 / 希夷的局内感知范围不绘制，档案页与提示文本中有说明。
