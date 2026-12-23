# 灰幕回廊 · 余烬试炼（网页 3D 小游戏 · 扩域版 + v4.1）

**⬇ 直接下载完整游戏与源码包（ZIP）：** <https://github.com/qiqi0287/ashen-labyrinth/releases/download/v1.12.0/DaniaAshenLabyrinth_Game_Source_v1.zip>  
达妮娅 Tripo v4.1 HQ 精修角色与《灰幕回廊》v2 迷宫扩展后的浏览器 3D 小游戏（课程选题 2：3D 小游戏）。

> **最新（2026-12-23，v1.12.0）：菲八「礼帽」、牛马「蛮牛冲撞」与统一 10 秒技能冷却。** 菲八的 HUD 武器栏为「礼帽 / 投掷礼帽 · 右手」：按 <kbd>F</kbd> 播放新动作 `AN_Base_HatThrow`，右手摘下独立建模的同款礼帽 `blonde_hat.glb` 并向前回旋掷出、返回右手；头顶礼帽始终保留，命中敌人会把它击退到礼帽飞行最远处。牛马 HUD 显示专属技能「蛮牛冲撞」：按 <kbd>F</kbd> 低头前倾冲刺，速度为奔跑的 2 倍（10 m/s），撞到的敌人被顶飞。达妮娅水泡、菲八礼帽、牛马冲撞冷却统一为 10 秒并在 HUD 显示倒计时；示例机器人与糯糯暂未装备专属技能，不显示武器/技能栏。详见 [角色技能 QA](../docs/game/QA_REPORT_CharacterSkills_v1.md)。
>
> **此前更新（2026-12-23，v1.11.0）教程关：** 开始界面的新手教学入口。主菜单现为七项（开始游戏 / **教程关** / 角色预览 / 怪物档案 / 设置 / 开发者说明 / 检查更新）；“02 教程关”进入独立互动教学页 `game/tutorial/`。左侧菜单分“游戏流程 / 敌人攻击行为演示”两组：整体流程（选角、进入回廊、7 个宝箱、三枚核心、5 只怪物、10:00 撤离与失败条件）、操作与视角（17 个可真实按下的键帽练习；F 水泡仅达妮娅可用）、宝箱与道具（白眼 / 复活甲 / 手电筒、快捷栏与背包）；三种敌人用项目现有 GLB 与 `game/data/monsters.json` 数据演示攻击行为：示警机器人扇形视野 → 追击 → Punch 抓捕，希盲 80 m 听觉 → 8 m/s 循声 → Attack 抓击，希夷核心/攻击感知 → 接触致盲 → 手电筒 2 s 驱散 / 5 s 随机重生。演示带视野扇、声纹环、感知环、手电光束、致盲遮罩、步骤条、自动循环与重播；访问进度保存在 localStorage。详见 [教程关 QA](../docs/game/QA_REPORT_Tutorial_v1.md)。
>
> **此前更新（2026-12-23，v1.10.0）全局氛围音乐《灰幕回廊 · 余烬长夜》：** 新增 60 秒无缝循环原创暗黑氛围曲（d小调 / 60 BPM / 3/4，垫音 + 低音 drone + 玻璃八音盒 + 远钟 + 气声 + 大厅混响），音频为 32 kHz 立体声 WAV、7,680,044 B。四个游戏页面都通过 `game/ambient.js` 接入：首次点击 / 按键后启动，Web Audio 无缝循环，会话内跨页续播；追猎音乐出现时自动压低（0.36→0.11）；`M` 切换静音 / 开启（localStorage 持久化）。音乐是项目原创合成，抖音 / 汽水音乐只用于找参考，未使用第三方录音。详见 [氛围音乐 QA](../docs/game/QA_REPORT_AmbientMusic_v1.md)。
>
> **此前更新（2026-12-23，v1.9.1）希夷半透明幽灵材质修订：** 希夷长袍 / 兜帽改为 RGBA 贴图驱动的 alpha BLEND 半透明幽灵布（alpha 约 0.50–0.69），同一纹理作自发光（factor 0.30）；加入暗色不透明兜帽内衬与眼窝材质，保留面具 / 眼缝对比。材质 5 个、primitive 5 个、透明材质 2 个；几何 9,600 tris / 17 骨与 4 个动画不变。详见 [Xiyi 幽灵材质 QA](../docs/game/QA_REPORT_XiyiGhost_v1.md)。
>
> **此前更新（2026-12-23，v1.9.0）5 怪物 / 手电筒 / 物品丢弃 / 致盲更新：** 对局固定 5 只怪物——3 台示警机器人 + 1 只希盲 + 1 只希夷，开局在全图可通行格随机刷新且远离出生/复活点。新增的希盲（蒙眼、约 80 m 圆形听觉、8 m/s 循声 A* 寻路、0.5 秒静默脱离）与希夷（近地悬浮、无视墙门、26 m 核心 / 攻击索敌、接触致盲减速、光照 2 秒驱散 / 5 秒随机重生）均为本项目本地 Blender 自制模型（`game/assets/models/monsters/`、`tools/monster-assets/`、`docs/game/monster_assets_preview/`）。示警机器人新增 2 秒视野记忆。新宝箱道具手电筒（累计 20 秒电量，鼠标左键 / R 开关）与余烬核心都进入行囊；快捷栏 G 丢弃、背包拖拽 / 右键丢弃、丢弃发声并可重新拾取。宝箱仍每箱只出一件，白眼 / 复活甲 / 手电筒权重 50 / 50 / 25（约 40% / 40% / 20%）。详见 [QA 报告](../docs/game/QA_REPORT_MonstersItems_v1.md)。
>
> **此前更新（2026-12-23，v1.8.1）正脸嘴型对称修复：** 以双眼中心为中线重新绘制两角色正面嘴型（菲八为对称小张口、糯糯为单弧微笑），并同步平滑旧嘴区域的 NormalGL / ORM，去除残留的旧嘴线阴影。保留 23 骨、单一材质与 Idle/Walk/Run，最终 GLB、4K 贴图与静态头像更新已通过 glTF Validator 与角色预览/浏览器 QA。详见 [嘴型修复 QA](../docs/game/QA_REPORT_CharacterMouthFix_v1.md) 与 [前后对照](../docs/game/character_mouthfix_final/)。
>
> **2026-12-22/23 菲八 / 糯糯四视图优化：** 按正面发夹/帽带等证据推理补齐菲八缺失的 **right**、镜像补齐糯糯缺失的 **left** 视图；菲八 H3.5 结果因正面/背面中央竖缝弃用，改用 H3.1 四视图，糯糯采用 H3.5 四视图。最终 GLB 保留 23 骨基础骨架与 Idle/Walk/Run，4K 贴图与头像同步更新，角色预览/游戏内 QA 通过。详见 [角色优化 QA](../docs/game/QA_REPORT_CharacterOpt_v1.md) 与 [前后对照图](../docs/game/character_opt_final/)。

> **2026-12-22 增量更新器（含安全修订）：** 开始界面新增 **06 检查更新**，选择本地游戏根目录即可与线上最新清单比较，只新增/更新/清理变化的运行文件，无需重下整包；也可直接访问 <https://qiqi0287.github.io/ashen-labyrinth/updater/>。只清理 `game/`、`updater/` 中废弃的运行文件；`tools/`、`vendor/` 的额外源码/第三方文件与 README/docs 不会被删除或更新。详见 [增量更新器 QA](../docs/game/QA_REPORT_IncrementalUpdater_v1.md) 与 [误报修复记录](../docs/game/updater_hotfix_qa_log.txt)。
>
> **2026-12-22 夜云、角色灯光、宝箱掉率与镜头修复更新：** 移除跟随角色的随身点光（人物不再自带光晕）；夜空重构为 4 层射线平面云 + 连续薄雾，云层更浓密、近月侧有银色边缘光，云影会随机遮挡月光并按透光率调制月光强度；宝箱改为每次只抽 1 件，白眼与复活甲各 50%；并修复在补给舱等小道具旁旋转第三人称镜头时的突然放大。详见 [QA_REPORT_NightCloud_Loot_v1.md](../docs/game/QA_REPORT_NightCloud_Loot_v1.md)。
>
> **2026-12-22 角色修复：** 菲八（黄色头发）修复侧面缺失贴图与长发塌陷；糯糯（红色衣服）用纠正的四视图重建，修复背面重复正脸；三名新角色统一命名为 **菲八 / 糯糯 / 牛马**。详见 [QA_REPORT_CharacterFix_v1.md](../docs/game/QA_REPORT_CharacterFix_v1.md)。
>
> **2026-12-22 怪物系统升级：** 3 台示例机器人怪物、朝向扇形视野、锁定音效与追击音乐、达妮娅水泡浮空禁锢、宝箱复活甲、怪物档案页、程序化音频。当次 QA 见 [QA_REPORT_MonsterSystem_v1.md](../docs/game/QA_REPORT_MonsterSystem_v1.md)。
>
> **2026-12-22 夜景 / 核心塔 / 新角色升级：** 10 分钟循环夜空（云、星、月亮、冷蓝月光与随剩余时间收拢的雾）、无文字的白眼轮廓透视、世界空间灰烬 + 火炬沿光向余烬、可进入的多层核心塔（顶层第二枚核心）、长按/切换奔跑设置，以及菲八、糯糯、牛马三名基础骨骼新角色。当次 QA 见 [QA_REPORT_Upgrade_v1.md](../docs/game/QA_REPORT_Upgrade_v1.md)。后文较早的 300 秒/南侧大道等条目为历史记录。  
**公网 URL**：<https://qiqi0287.github.io/ashen-labyrinth/>（当前为 v1.12.0，含菲八回旋礼帽、牛马蛮牛冲撞、三角色统一 10 秒技能冷却、教程关、5 怪物随机分布、希盲 / 希夷、手电筒、物品丢弃、致盲、希夷半透明幽灵长袍与全局氛围音乐；根链接自动跳转到 `/game/`）。
**部署**：提交 `a2b2bce2b36039bd2cf71ecb543b150658a14f49`（Pages build=built；线上清单 79 文件 / 195,839,195 B / label v1.11.0，站点 87 文件 / 195,925,939 B）；教程关 `game/tutorial/`、7 项主菜单与全局音乐文件均已上线。
**Release v1.11.0**：<https://github.com/qiqi0287/ashen-labyrinth/releases/tag/v1.11.0>（release id 494687909）；源码包 `DaniaAshenLabyrinth_Game_Source_v1.zip` 为 680,406,163 B（asset id 928434785，SHA-256 `d250313a4e4444b0b34da2abb2245832e9984050e3a9feb5adba3c8f5d145f3d`）。
**Release v1.10.0**：<https://github.com/qiqi0287/ashen-labyrinth/releases/tag/v1.10.0>（release id 494620508）；源码包 `DaniaAshenLabyrinth_Game_Source_v1.zip` 为 676,295,966 B（asset id 928159490，SHA-256 `fb466baa0a96525eaa4684114a700be657392429affc141d70aa69fa7fcf250f`）。  
**在线增量更新器**：<https://qiqi0287.github.io/ashen-labyrinth/updater/>  
**GitHub 仓库**：<https://github.com/qiqi0287/ashen-labyrinth>  
本地入口：`http://127.0.0.1:8123/game/` → 开始界面；启动：项目根目录运行 `node tools/serve.mjs`。

## 2026-12-23 菲八礼帽、牛马冲撞与统一 10 秒冷却（v1.12.0，最新）

- **菲八 · 礼帽 / 回旋礼帽**：武器栏显示「礼帽 / 投掷礼帽 · 右手」，技能行显示「F 回旋礼帽」。按 F 播放 `AN_Base_HatThrow`（右手抬到头顶外侧帽檐 → 摘帽前掷 → 收势）；独立礼帽模型 `blonde_hat.glb` 在摘帽时从头顶位置出现，随后随右手运动并被掷出，沿镜头方向飞出 7 m 后回旋返回右手并隐藏。角色头顶礼帽保持显示。飞行路径按碰撞与墙体截断最远点；命中敌人时将其抛飞到最远点并短暂眩晕。
- **牛马 · 蛮牛冲撞**：技能栏显示「专属技能 / F 蛮牛冲撞」。按 F 播放 `AN_Base_Charge`（在 Run 上叠加脊柱 / 颈 / 头前倾），以 10 m/s 冲刺约 0.65 秒（奔跑速度 5 m/s 的两倍）；命中的敌人沿冲刺方向顶飞 3.4 m。
- **统一冷却**：`beginSkillCast()` 统一设置 10 秒技能冷却；达妮娅水泡、菲八礼帽、牛马冲撞共用这套冷却。HUD 显示冷却倒计时与进度条，冷却中按 F 弹出剩余秒数提示。示例机器人与糯糯没有专属技能，武器/技能面板隐藏。
- **资产与实现**：`game/assets/models/characters/blonde.glb`（25,701,484 B，新增第 4 个动画 `AN_Base_HatThrow`，36 帧 / 30 fps）、`ram.glb`（24,686,260 B，新增 `AN_Base_Charge`，21 帧 / 30 fps）；独立礼帽 `blonde_hat.glb`（1,121,384 B，x 1.36 m × 深 1.2 m × 高 0.307 m，深紫帽冠 + 银白帽檐 + 菱格帽带）；`game/play/play.js` 新增 `setupHatProp / configureSkillUi / useCharacterSkill / castHatThrow / updateHatSkill / castCharge / updateChargeMovement`；`monsters.js` 新增 `launchMonsterAt / findHittableMonsterAt` 与 `launched / stunned` 状态。Blender 烘焙脚本在 `tools/character-base/build_blonde_hatthrow_anim.py`、`build_ram_charge_anim.py`、`build_blonde_hat_model.py`。
- **QA**：新增 [character_skills_qa.mjs](../tools/qa-tools/character_skills_qa.mjs) **50/50**（HUD 与图标、真实 F 键、摘帽位置与飞行、命中击退到最远点、牛马 2× 移速与顶飞、10 秒冷却与倒计时、控制台无异常）；教程 F 文案更新后 `tutorial_qa.mjs` **46/46**。完整说明、截图与回归结果见 [角色技能 QA](../docs/game/QA_REPORT_CharacterSkills_v1.md)。

## 2026-12-23 教程关（v1.11.0，上一版）

- **入口**：开始界面“02 教程关”（`game/tutorial/`）；旧菜单项顺延为 03 角色预览 / 04 怪物档案 / 05 设置 / 06 开发者说明 / 07 检查更新。
- **教程菜单**：`game/tutorial/` 分两组章节——整体流程、操作与视角、宝箱与道具；示警机器人、希盲、希夷。每个章节可自由切换，上方显示已查看进度（`localStorage` 的 `ashen.tutorial.seen`）。
- **页面内容**：7 个宝箱与三件道具；核心 / 撤离 / 失败条件；17 个可真实按下的键帽练习；三种敌人的行为数据与攻击动作演示。所有演示取自 `game/data/monsters.json`，复用现有 `RobotExpressive.glb`、`ximang.glb`、`xiyi.glb`，未新增第三方资产。
- **3D 演示**：WebGL 舞台包含目标木桩与三种敌人的自动循环攻击演示：机器人扇形视野 → 追击 → Punch；希盲听觉声纹 → 8 m/s 冲来 → Attack；希夷感知环 → Loom → 接触致盲 → 手电筒 Dispel。演示有步骤条、阶段说明、重播按钮与三组 GLB 的实际动画剪辑。
- **QA**：`tools/qa-tools/tutorial_qa.mjs` 45/45（详见 [教程关 QA](../docs/game/QA_REPORT_Tutorial_v1.md)）；主菜单布局兼容 1600×1000 / 1366×768，更新器页 QA 49/49、氛围音乐 QA 19/19 回归通过。

## 2026-12-23 全局氛围音乐《灰幕回廊 · 余烬长夜》（v1.10.0，上一版）

- **音乐文件**：`game/assets/audio/ambient_grey_veil.wav`，60.000 秒无缝循环，32 kHz 立体声 16-bit，7,680,044 B；作曲参数（D 小调、60 BPM、3/4、四段和声、52 个八音盒音符）保存在 `tools/qa-tools/generate_ambient_music.py` 与 `ambient_music_report.json`。
- **全站接入**：`game/ambient.js` 作为一个 classic script 同时加载到开始界面、游戏本体、角色预览与怪物档案。首次 `pointerdown` / `keydown` 后启动；Web Audio 循环、会话内以 `sessionStorage` 保持播放位置，切换页面后继续。
- **联动 / 控制**：追猎音乐通过 `GameAudio.setChaseMusic()` 通知氛围音乐自动压低（0.36 → 0.11），追猎结束恢复；`M` 键静音 / 开启并写入 `localStorage`，重新刷新生效；开始界面开发者说明和游戏内“操作”页都列出 M。
- **原创与版权**：均为项目内 NumPy 程序化合成；抖音 / 汽水音乐检索到的恐怖悬疑、扭曲华尔兹曲目只作气质参考，未下载、未采样、未使用其旋律或录音。
- 详见 [氛围音乐 QA](../docs/game/QA_REPORT_AmbientMusic_v1.md)。

## 2026-12-23 希夷半透明幽灵材质修订（v1.9.1，上一版）

- **半透明长袍**：`MAT_xiyi_robe` 改为 alpha BLEND、双面，使用 `textures/xiyi_robe.png` 的 RGBA alpha（0.50–0.69）；同一贴图作为 `emissiveTexture`，符文与布面在暗处微亮，斑驳透光处可以看到里层袖片、雾尾与背景。
- **暗部保持**：新增不透明 `MAT_xiyi_void` 用于兜帽内衬与眼窝；骨面具、发光眼缝、断环与雾尾不变，暗部对比保留。
- **技术数据**：9,600 tris / 17 骨 / 3 内嵌 PNG（robe、mist 为 RGBA）/ 5 材质 / 5 primitives；GLB 2,571,160 B，透明材质 2 个。glTF Validator 0 errors、Three.js 15/15、怪物档案 17/17、怪物 AI 42/42。详见 [Xiyi 幽灵材质 QA](../docs/game/QA_REPORT_XiyiGhost_v1.md)。

## 2026-12-23 怪物扩容、手电筒、物品丢弃与致盲（v1.9.0，上一版）

- **5 只随机怪物**：每局开始时由 `game/play/monsters.js` 在 32×32 导航格中随机挑选可站立、可通行且彼此相隔的出生点（远离玩家出生 / 复活点 30 m 以上），配置 3 台示警机器人 + 1 只希盲 + 1 只希夷。机器人沿随机导航点游荡，仍使用 14 m / 70° 扇形视野与 2 秒视野记忆；地面怪物使用 32×32 网格 A* 寻路，并在每帧按门开关过滤阻断边。
- **希盲（Ximang）**：无视觉、双眼完全被绷带蒙住的瘦长怪物；半径约 80 m 的圆形听觉接收奔跑、开箱、攻击、拾取 / 使用 / 丢弃、开关门与手电筒声音；听见后以约 8 m/s 沿 A* 路径绕开墙与关闭的门追击，最后一声后静默 0.5 秒失去锁定。自制约 15,336 tris / 26 骨，动作 Idle / Walk / Run / Attack。
- **希夷（Xiyi）**：近地悬浮的古老灵魂，直接穿过所有墙与门；常态速度 2.6 m/s（等于玩家步行），索敌时约 1.7 m/s。普通状态下被动；被攻击后约 8 秒激怒，或玩家携带余烬核心进入 26 m 圆形感知范围时索敌。接触不造成伤害，而是令玩家视野收缩、移速 ×0.5 并显示致盲遮罩；丢下全部核心解除核心索敌。手电筒持续照满 2 秒可驱散，5 秒后在可通行随机位置重生。自制约 9,600 tris / 17 骨 / 5 材质（半透明长袍 + 雾带）/ Float / Drift / Loom / Dispel。
- **手电筒**：宝箱专属道具，`stackLimit=1`，每件独立保存 20 秒电量；开启时耗电、关闭时不耗电，耗尽自动关闭；选中后鼠标左键或 R 开关，切换到其它快捷栏自动关闭。光照采用 SpotLight + 加色光锥，并对怪物系统暴露光锥信息用于希夷驱散。
- **物品丢弃**：快捷栏选中的道具按 G 丢 1 个；背包内把道具拖到丢弃区丢整叠，或右键菜单丢弃 1 个 / 全部。非核心物品生成可经 E / 左键拾取的场景掉落物；余烬核心丢弃后还原为场景中原来的核心对象并相应扣减 `state.shardCount`。所有丢弃都会触发 `drop` 声音事件；延迟到暂停恢复后的背包丢弃也会被希盲听到（隐匿时除外）。
- **宝箱**：仍为 `weighted_pick` 每箱单件；`loot_tables.json` 已升至 version 3，白眼 / 复活甲 / 手电筒权重 50 / 50 / 25（实际约 40% / 40% / 20%），仅保留槽位 4 为预留。
- **QA**：`monster_qa.mjs`、`v19_monster_ai_qa.mjs`、`v19_item_ui_qa.mjs`、`v19_monster_archive_qa.mjs` 与 `chest_access_cdp_qa.mjs` 通过；详见 [QA_REPORT_MonstersItems_v1.md](../docs/game/QA_REPORT_MonstersItems_v1.md)。
- **新音频**：`generate_audio_assets.py` 追加 8 个交互音效（player_step / chest_open / item_pickup / item_use / item_drop / door_open / door_close / flashlight_click），总计 13 个 WAV。

## 2026-12-23 正脸嘴型对称修复（v1.8.1，此前）

- **问题与修复**：菲八 / 糯糯正面嘴型原先不对称（菲八张口右高左低且有额外嘴角，糯糯为偏右的双弧 “ω”）。本轮在正面嘴部特写相机下把旧嘴清除后，用参考图的嘴型比例重新绘制为对称、居中的嘴型（菲八约 58×38 px 小张口，糯糯宽约 104 px 单弧微笑），并同步平滑 NormalGL / ORM 中的旧嘴浮雕和阴影。
- **最终资产**：`game/assets/models/characters/blonde.glb`（25,655,416 B / 299,088 tris / 159,482 verts / 4K）与 `mint.glb`（23,533,840 B / 289,178 tris / 156,072 verts / 4K）。两者保留 `ARM_AshenBase` 23 骨、单一材质与 3 个动作，游戏内 ID 与 URL 不变；静态头像 `game/assets/characters/{blonde,mint}_avatar.png` 同步替换为修复后模型的渲染。源纹理在 `tools/character-base/textures/mouthfix/`，修复后 blend 为 `chibi_{blonde,mint}_opt_final.blend`（v1.8 备份在 `pre_mouthfix_assets/`）。
- **QA**：两个 GLB 的 glTF Validator 为 0 errors / 1 个已知非根蒙皮网格 warning；浏览器角色预览/游戏/四向 QA（`character_mouthfix_*`，日志 `docs/game/character_mouthfix_*_qa_log.txt`）均以 exit 0、`ISSUES []` 结束。详见 [嘴型修复 QA](../docs/game/QA_REPORT_CharacterMouthFix_v1.md)、[前后对照](../docs/game/character_mouthfix_final/) 与 `character_mouthfix_preview_{blonde,mint}.png`。

## 2026-12-22/23 菲八 / 糯糯四视图优化（v1.8，上一版）

> 下方是 v1.8 的生成与选型记录；当前 GLB/头像的嘴型与字节数已被上方 v1.8.1 修复更新。


- **参考补齐**：用户给出的侧面图约定为菲八朝画面左 = left、糯糯朝画面右 = right；因此分别推理补齐缺失的 **right**（菲八）与 **left**（糯糯）。菲八的蓝色十字发夹只在角色自身左侧，right 由镜像后去除发夹的暗色连通块并做扩散式 inpaint；糯糯左右对称镜像。推理脚本 `tools/dania-tripo/prepare_chibi_refs_inferred.py`，分析与 4 视图面板见 [CHARACTER_OPT_REFERENCE_V2.md](../docs/game/CHARACTER_OPT_REFERENCE_V2.md) 与 [角色优化 QA](../docs/game/QA_REPORT_CharacterOpt_v1.md)。
- **生成与选型**：H3.5 四视图 detailed 生成两角色（65 credits/个），菲八结果因正面/背面中央黑色竖缝弃用，糯糯采用；菲八回退 H3.1 四视图 detailed（60 credits）并采用。本轮共 190 credits，余额 605 → 475 → 415。
- **最终资产**：`game/assets/models/characters/blonde.glb`（26,269,580 B / 299,088 tris / 159,482 verts / 4K）与 `mint.glb`（24,344,268 B / 289,178 tris / 156,072 verts / 4K）。两者保留 `ARM_AshenBase` 23 骨、单一材质与 3 个动作 `AN_Base_Idle / Walk / Run`，游戏内 ID 与 URL 不变；头像 `game/assets/characters/{blonde,mint}_avatar.png` 同步替换。前版 GLB/头像备份在 `tools/character-base/pre_opt_assets/`，最终 blend 为 `tools/character-base/chibi_{blonde,mint}_opt_final.blend`。
- **网格与权重**：以最近顶点迁移旧 Tripo 权重，零权重顶点为 0；菲八额外把 41 个头发岛（62,725 顶点）整体绑定 `head`。run 动作下裙摆/发梢的拉伸与破面仍是既有局限，本次没有重做权重或基础动作。
- **QA**：`node tools/qa-tools/character_opt_new_characters_qa.mjs` 与 `character_opt_turnaround_qa.mjs` 均 exit 0、`ISSUES []`；两个最终 GLB glTF Validator 均为 0 errors / 1 个已知非根蒙皮网格 warning。日志 `docs/game/character_opt_new_characters_qa_log.txt`、`docs/game/character_opt_turnaround_qa_log.txt`，截图与四向浏览器图见 `docs/game/character_opt_final/`。

## 2026-12-22 增量更新器（含安全修订）

- **入口**：开始界面第 07 项“检查更新”会打开 `/updater/`；也可直接访问线上的 <https://qiqi0287.github.io/ashen-labyrinth/updater/>。此前下载的旧版本没有该按钮，直接从网页入口打开更新器即可；第一次更新后，本地的 `updater/` 与第 07 项也会同步到位。
- **增量流程**：部署时由 `tools/deploy/game_update_manifest.mjs` 生成 `updater/manifest.json`，登记受管目录中每个文件的相对路径、字节数和 SHA-256。浏览器选定本地游戏根目录后扫描本地文件、按大小与 SHA-256 分类为新增/更新/未变/废弃，再只下载发生变化或缺失的文件；下载得到的字节数与哈希必须匹配清单，写入完成后才删除废弃文件。扫描与写入使用 File System Access API，界面会先列出全部计划变更并要求确认。
- **管理范围**：`game/`、`tools/`、`vendor/`、`updater/`。默认**只清理 `game/`、`updater/`** 中不在最新清单里的旧运行文件；`tools/`、`vendor/` 中不属于线上版本的额外源码/第三方文件始终保留，不再提供严格 tools 清理。所有 `*.md`/README、`docs/`、QA 文件、根目录其他文件、`*.log`、隐藏文件和 `updater/manifest.json` 不参与删除或更新。更新至少包含 `.js/.css/.html/.json` 文本与二进制资产；清单不包含文档和 QA 工具。
- **浏览器要求**：Microsoft Edge / Google Chrome（支持 `showDirectoryPicker` 与 OPFS/File System Access API），必须通过 HTTPS 或 localhost 打开并联网；首次选择文件夹会请求读写权限。Firefox / Safari 不支持。从本机已有 `updater/` 打开时，页面会从官方站点的 `/updater/manifest.json` 读取最新清单（GitHub Pages 允许跨域读取）。
- **防呆与安全**：只接受清单声明范围内的相对路径，拒绝 `..`、绝对路径、重复路径和不在格式内的哈希；路径文本全部用 `textContent` 渲染。下载失败或哈希校验失败会中止，已成功的写入不回滚，重新扫描即可继续；只有当前选中的文件夹可被读写，本地数据不上传。
- **部署后验证**：`updater_live_qa_log.txt` 记录线上 `/updater/` 清单载入、本机 `127.0.0.1:8123/updater/` 通过 CORS 读取官方最新清单、线上 `/game/` 第 07 项等；当前 v1.11.0 线上清单为 79 文件（排除 README/markdown），v1.7 源码包复核为 0 变化。
- **QA**：`node tools/qa-tools/updater_core_qa.mjs` 验证差异规划（新增/大小变化/同大小哈希变化/默认清理/安全范围/忽略日志与缓存目录）及部署清单生成；12 项通过。`node tools/qa-tools/updater_page_qa.mjs` 使用无头 Edge + OPFS 运行更新器页面：真实 79 文件清单载入、合成清单下默认 2 新增/2 更新/1 删除计划、无严格 tools 开关、下载 4 个变化文件并写入（SHA-256 校验）、删除 1 个游戏废弃文件、保留 logs/tools 额外源码/vendor 额外文件/README/game README、重扫后 0 变更、开始菜单第 07 项与 1366×768 适配；**49 项通过 / 0 失败 / ISSUES []**。日志 `docs/game/updater_core_qa_log.txt`、`docs/game/updater_page_qa_log.txt`，报告 [QA_REPORT_IncrementalUpdater_v1.md](../docs/game/QA_REPORT_IncrementalUpdater_v1.md)。

## 2026-12-22 夜空云雾 / 角色灯光 / 宝箱掉率 / 镜头修复（历史）

- **移除角色随身灯光**：删除跟随角色的 `PointLight`（原强度 18、作用距离 22、衰减 1.6），人物现在只受月光、60 盏固定火炬、环境光和补光照明，不再自带发光光晕。`getLightingInfo().playerLight` 返回 `null`；`sky_cloud_qa.mjs` 校验通过，`game_cdp_qa.mjs` 完整回归通过（`FINAL_ISSUES []`）。
- **夜空与云**：`game/play/nightSky.js` 使用新的 2048×1024 无缝程序化云纹理（`game/assets/sky/night_clouds.png`），重构为 4 层射线平面云叠加 + 连续高空薄雾；删除了旧版月亮周围强制留空与天顶淡出，因此屏幕中央和天顶不再出现人为空洞。每层云按不同尺度/高度/风向漂移，厚度大的云体内部更暗，近月侧叠加银蓝色边缘光。
- **随机月光遮挡**：云场与月光共用同一层采样。每帧在月亮方向计算云层可见度，`state.sun` 的强度按 `0.30 + 0.70 × 可见度` 调制（基准 0.98）；`getSkyInfo()` 暴露 `cloudLayers`、`moonTransmission` 与 `moonLightIntensity`。10 分钟扫描中月光透过率约 0.20–0.94，月光直射约 0.43–0.94 随云层变化。
- **宝箱掉率**：`loot_tables.json` 改为 `rollMode: "weighted_pick"`，每次开箱只从有效槽位抽 1 件；默认表白眼与复活甲各 `chance=50`（各 50%）。槽位 3–4 继续预留；7 个宝箱全部使用默认表。
- **第三人称镜头修复**：玩家在补给舱/掉落舱（碰撞标签 `loot:`）旁旋转视角时，镜头收线会把舱体当成遮挡物，把相机压到最近 1.05 m 特写。现在 `collidesAt` 支持 `ignoreSmallProps`，镜头检查会忽略 `loot:`、`chest:` 与 `debris:` 等小型道具碰撞，墙体、关闭门、房间/地标与断墙仍正常阻挡。新增 `getCameraInfo()` 调试接口与 `camera_zoom_qa.mjs`：补给舱旁 360° 每 20° 均保持 5.2 m 镜头距离，结构阻挡仍在 4.33 m 处生效。
- **回归与 QA 适配**：`monster_qa.mjs` 校验了 50/50 数据、单箱只出 1 件，并在当次未抽到复活甲时用调试接口补齐以继续测试复活甲分支；`chest_access_cdp_qa.mjs` 记录 7 个宝箱每箱恰好 1 件并计入白眼/复活甲两种累计数量。新增 `sky_cloud_qa.mjs`；日志与截图见 [QA_REPORT_NightCloud_Loot_v1.md](../docs/game/QA_REPORT_NightCloud_Loot_v1.md)。

## 2026-12-22 怪物系统升级（历史）

- **怪物系统**：对局中加入 3 台“示警机器人”（`game/data/monsters.json`，当前临时使用示例机器人 RobotExpressive 模型），分别沿西南廊、东廊与南廊固定路线巡逻。每台机器人拥有 14 m / 70° 的朝向扇形视野，按视线射线裁切到墙体、关闭的门与大型障碍；当前把视野直接画在地面（常态琥珀色、追击红色），后续可用调试接口隐藏。
- **状态机**：玩家进入视野 → 锁定音效并开始循环追击音乐、切换 Running 追击动作；玩家离开扇形/被遮挡/进入隐匿/被水泡困住 → 立刻退出追击并停止音乐；贴近后播放捕获挥击，命中时触发捕获事件（无复活甲即失败）。视野丢失后会沿追击足迹返回巡逻路线。
- **音频**：新增 `game/play/audio.js`，Web Audio API 播放 5 个由 `tools/qa-tools/generate_audio_assets.py` 程序化合成的 WAV：锁定音效、约 15 秒追击循环、水泡施放、水泡命中/困住、复活甲触发。暂停/打开背包会挂起音频，继续时恢复。
- **达妮娅水泡**：`F` 技能替换为向前发射特殊水泡——保留浅弧 Cubic Bézier 轨迹，带多层透明泡体与光晕；命中怪物会把它套入大水泡并浮空困住 2 秒（重量 1 级，最轻）。重量更高的未来怪物会通过 `weightTrapFactor` 缩短禁锢时间。被困期间停止追猎/攻击/视野；结束落地后若玩家仍在视野中可重新索敌。
- **复活甲**：新增宝箱被动道具（`revive_armor`，图标/数据位于 `items.json` / `loot_tables.json`）。携带时第一次致命捕获改为存活、自动消耗 1 件并进入 5 秒隐匿；隐匿期间怪物无法主动锁定，使用渐隐水泡护罩与 HUD 倒计时表示。当前掉率为每箱只抽 1 件、白眼/复活甲各 50%（旧版 100% 保底已在后续更新中调整）。数据与接口还预留了多人模式“瞄准倒地队友尸体 → 仅复活、不附带隐匿”的 `teammateRevive` 字段与 `reviveDownedPlayer()` 调用；本单机版没有其他玩家，对局中不会触发这条分支。
- **怪物档案**：开始界面新增“怪物档案”入口，`game/monsters/` 读取怪物数据，提供 3D 模型预览、可切换的常态/巡行/追击/捕获动作、能力特性、视野示意图、重量/水泡禁锢数据与应对建议；只登记了 1 种临时怪物，后续可在 JSON 中追加。
- **QA 与调试**：`node tools/qa-tools/monster_qa.mjs`，日志 `docs/game/monster_qa_log.txt`，报告 [QA_REPORT_MonsterSystem_v1.md](../docs/game/QA_REPORT_MonsterSystem_v1.md)。当前结果为 **FINAL_ISSUES []**。为让旧的 `?qa` 回归测试稳定，`?qa` 默认停用怪物；怪物专项使用 `?qa&monsters=1`。可用 `window.__ashen.getMonsterInfo()`、`setMonsterVisionVisible(bool)`、`setMonstersEnabled(bool)`、`debugPlaceMonster(...)`、`getAudioInfo()` 与 `getStealthInfo()` 检查/调试。
- **回归**：game_cdp_qa / night_xray_qa / tower_qa / new_characters_qa / sprint_mode_qa / characters_cdp_qa / map_visual_qa 全部通过。

## 2026-12-22 地图、门禁、宝箱与战利品修复（历史）

- **固定壁挂火炬**：改为 60 盏数据表驱动的固定墙面火炬（`game/data/torch_placements.json`，由 `tools/dania-maze/scripts/generate_torch_placements_v2.mjs` 生成）；挂点全部是实际墙体，覆盖所有主区域（钟楼院、匠坊院、淬火井院、堆场院、四座地标院、巢穴、撤离门厅、补给库、军械室、落点庭院）。绘制时视觉上全部存在，照明使用跟随玩家最近的 12 盏点光池（强度 20、距离 18、衰减 1.8），避免 60 个点光源带来的着色器开销。源 GLB 不变。
- **核心可达性**：第二枚核心从藤蔓温室（verdant）建筑实体内移到**南侧大道中央**（cell [16,11]）；三枚核心均不再位于建筑 footprint 内，离线可达性审计确认都能走到拾取/自动拾取范围。目标提示与引导同步改为“南侧大道”。
- **真实门禁**：钟楼院、匠坊院、淬火井院、堆场院、熔炉院侧翼（e_plaza）以及两间军械室的原开放通道被封成石墙，只保留可交互门/铁闸门；共新增 21 段运行时石墙（含军械室 8 段）。原 S01–S05 五扇只提供环路的“捷径闸门”改为**常开通道**（不能关/不计分/不挡路）。现在只有控制真实区域的 9 扇室内门与 4 座撤离门可交互；`door_gate_check.mjs` 验证关闭各门组时其内容不可达、打开后可达。
- **宝箱交互**：修复 E 交互逻辑：准星对准时 E 优先作用于该宝箱/门；没有对准目标但靠近时，准星下方显示“附近 · E 开启宝箱”并可通过 E/点击开启。7 个宝箱逐一通过靠近 + E 测试（含高台宝箱、普通院落、两间军械室宝箱）。
- **宝箱建模与开箱表现**：宝箱完全重做为地城奇幻风格：圆拱形木盖、木纹贴图、五道金色箍带与铆钉、盾形锁盘、青色宝石锁芯、侧环提手、金属包角与爪足；使用合并几何降低 draw call。开箱时箱盖以缓动打开约 110°，箱底出现金色地光、八束光柱、34 个金色粒子与逐渐衰减的点光；开盖后保留箱内微光。屏幕上方弹出 TREASURE FOUND 提示，显示道具图标、名称与数量。
- **战利品数据表**：详见 [战利品与道具数据说明](../docs/game/LOOT_DATA_GUIDE.md)；新增 `game/data/items.json`（道具定义/堆叠上限/使用效果）与 `game/data/loot_tables.json`（宝箱→表映射、槽位、概率、数量范围、预留槽位）。当前 `rollMode="weighted_pick"`，每次开箱只抽 1 件，白眼与复活甲各 `chance=50`（各 50%）；槽位 3–4 预留给后续宝箱道具；7 个宝箱全部显式映射到默认表。物品与概率字段可从“后台”数据直接扩展，无需改 `play.js`。
- **数量无上限**：移除 99 堆叠上限；同类道具无限合并，测试中 401/2001 个白眼都保持单格堆叠。背包 3×4 格与“快捷栏满（4 种道具）自动入包”逻辑保留。
- **测试结论**：完整游戏 QA `FINAL_ISSUES []`；7/7 宝箱通过靠近+E；3 枚核心可拾取；门组门禁检查全部为 true；60 个固定火炬挂点全部通过墙面/法线/非门洞/非运行时封墙检查，所有主要区域至少 1 盏。日志与结果见下文“自动 QA”。

## 2026-12-22 交互、系统与动作升级

- **视角与鼠标**：修复第一人称视角拖出边界后卡住的问题；进入游戏后点击画面即可锁定鼠标（Pointer Lock），之后移动鼠标就能转动视角，无需长按鼠标键；按住 `Alt` 显示光标，松开后重新锁定。
- **暂停菜单**：按 `Esc` 打开左侧边栏菜单，包含**设置 / 操作 / 画面 / 玩法介绍**四页；原 HUD 底部操作提示已移除并统一放进“操作”页；底部保留快捷栏、左下武器框和右下可点击的行囊图标。
- **窗口/全屏**：开始界面设置和局内“画面”页都提供**窗口化 / 全屏**选项，默认窗口化；桌面启动脚本不再传入 `--start-maximized`。全屏通过浏览器 Fullscreen API 请求。
- **准星提示**：视角中心对准可交互门、核心、宝箱时，在准星下方显示按键提示（如“E · 开启宝箱”），达妮娅显示 `F` 技能提示；第三人称同样显示准星。
- **动作**：Dania v4.1 重烘 Run（更大步幅、抬膝、摆臂）与 StaffAttack（蓄势—挥杖—收势）；示例机器人不新增武器或技能动作。
- **夜间照明**：FogExp2 夜色、较低环境光；**不再有跟随角色的随身点光 / 自发光**，由 60 盏固定壁挂火炬和就近 12 盏点光池提供局部照明，离开光源越远越暗；月光直射会随云层遮挡变化。
- **宝箱与实体**：宝箱 5 → **7**，新增西北/东南封闭军械室宝箱。`game/play/sealedRooms.js` 定义区域封闭边，`setupSealedArmories()` 在运行时注入 21 段石墙并封闭对应墙体网格，**仅保留交互门作为入口**；同时把封闭军械室内的军械柜碰撞改为真实柜体尺寸、并重新摆放宝箱，门到宝箱路径可达。共 100 个实体碰撞项（93 个静态 + 7 个宝箱）。
- **白眼**：从宝箱获得；选中后按 `R` 消耗 1 个，30 秒内透视所有未收集核心、全部房门、关键建筑（9 个）和四座撤离门；HUD 倒计时，到期自动关闭。
- **快捷栏与背包**：4 格快捷栏 + **3×4 背包**；同类道具自动堆叠，**堆叠数量无上限**；快捷栏 4 个道具格都占用后，新道具自动进入背包；点击背包格移入当前快捷栏。
- **角色预设**：角色列表右下角**选择确定**，编辑界面右下角**保存**；保存至浏览器 IndexedDB，替换该角色上一次预设；退出未保存会还原，恢复原预设按钮仍在；列表预览、头像缩略图与 3D 预览优先加载已保存涂装。
- **游戏控制角色**：选择确定写入 localStorage；游戏可加载 Dania v4.1 或示例机器人并叠加已保存涂装。示例机器人当前无法杖/技能动作，武器框隐藏。
- **通用基础建模**：`tools/character-base/AshenCharacterBase_v1.blend/.glb`：23 骨 A-pose 人偶 + Idle/Walk/Run，不在角色预览展示；`import_new_character.py` 在用户确认（yes 或 `--yes`）后把新模型按 1.8m 规整并自动绑定基础骨骼与动作。详见 [基础建模说明](../tools/character-base/README.md)。

## 扩域功能（保留）

- **第一 / 第三人称切换**：按 `Z` 切换；第一人称镜头在角色眼睛高度（1.62m），隐藏角色模型并显示准星；第三人称保留跟随、镜头收线与滚轮缩放。
- **迷宫扩域**：原 v2 迷宫 GLB 在运行时缩放 **2× XZ / 1.4× Y**，道路净宽由约 2.4–2.5m 扩到约 5m，墙体由 3.6m 升到约 5.04m，世界约 192×192m；因路程加倍，局内倒计时由 180s 调整为 300s。门、地标、房间等随根节点等比扩大。
- **实体碰撞**：`setupStaticColliders()` 生成 93 个静态碰撞体（4 个房间地标、5 个中央地标、75 个物资/补给点、3 段断墙、6 处碎石），加上 7 个宝箱共 **100 个实体碰撞项**；墙体、关闭门与高台另有专用碰撞。镜头与玩家移动都使用这些碰撞（镜头带高度过滤），已通过 Muster Yard 地标阻挡与全路径可达性测试。
- **高处与楼梯**：Muster Yard 新建 3.2m 石台（顶高 2.2m）、11 级台阶/坡道（视觉为阶砖，移动由连续地面高度函数驱动）、护栏与火盆。高台宝箱在顶部；玩家必须沿楼梯登台才能打开（地面高度逻辑会阻止穿进台体或从边缘掉落）。
- **距离 HUD**：左上目标卡改为“下一枚余烬核心 / 撤离门 · 直线 xx m”，不再显示方向箭头和罗盘。
- **宝箱与道具**：7 个可交互宝箱（含高台与两个带铁闸门的封闭军械室），当前每箱只抽 1 件，白眼 / 复活甲 / 手电筒权重 50 / 50 / 25（归一化约 40% / 40% / 20%）；宝箱数据见 `game/data/loot_tables.json`。快捷栏 / 背包、堆叠规则、丢弃与手电筒道具见 v1.9.0 章节；左下武器框在达妮娅时为烬光法杖，示例机器人时隐藏。
- **环境**：运行时程序化的不规则 Voronoi 石材贴图；1152 片曲面藤蔓叶片 + 藤茎；60 盏固定壁挂火炬（视觉火焰/光晕/体积光锥；12 盏就近点光源池；无碰撞/不可拾取）和高台火盆。夜景下月光（可被云层遮挡）、火炬局部光、环境光与距离雾衰减共同决定能见度。**全部环境细节在浏览器内生成，不修改源 GLB。**
- **开始界面**：左侧标题 + 七键菜单：开始游戏 / 教程关 / 角色预览 / 怪物档案 / 设置 / 开发者说明 / 检查更新。设置包含默认视角、鼠标灵敏度、画质和窗口模式（窗口化/全屏）；写入 localStorage，下局生效。开发者说明包含操作、技术点、素材/许可和已知限制。
- **教程关**：`game/tutorial/` 是独立互动教学页：左侧菜单包括游戏整体流程、操作与视角、宝箱与道具，以及示警机器人 / 希盲 / 希夷的 3D 攻击行为演示。对手行为从 `game/data/monsters.json` 读取；演示加载项目现有 GLB 并播放 Punch / Attack / Loom / Dispel 等真实动画。页面中的按键练习区可响应真实键盘输入，查看过的章节保存在 localStorage。教程不会修改对局进度；对局流程的数值仍由游戏本体的数据文件决定。
- **角色预览**：`game/characters/`。单击头像切换、双击进入角色界面；左键涂抹、右键旋转、滚轮缩放；编辑界面右下**保存**、底部**恢复原预设**与返回；列表右下**选择确定**。保存至 IndexedDB 并替换旧预设，未保存退出会还原；列表、缩略图与 3D 预览优先加载保存涂装。Dania 用真实 UV，RobotExpressive 生成球面 UV；都不会写回 GLB。
- **角色 v4.1 HQ 精修与分区涂装**：Dania 拆成 **头发 / 面部五官 / 身体 / 衣服 / 法杖** 5 个独立 mesh（140,002 tris，双面材质）；预览按圆心命中部件隔离，外圈不串色；橡皮擦、撤回/恢复（掉头箭头，Ctrl+Z/Ctrl+Y）、圆形笔刷预览（6–120 px）保留。v4.1 更新 Run/StaffAttack 与预设保存；详见 [v4 角色 README](../../tools/dania-tripo/README_v4.md)、[模型 v4 QA](../../docs/dania-tripo/QA_REPORT_v4_Refine.md) 与 [v4.1 动画 QA](../../docs/dania-tripo/QA_REPORT_v4_1_Animation.md)。
- **新增资产/文件**：`game/assets/models/RobotExpressive.glb`、`game/play/environment.js`、`game/play/sealedRooms.js`、`game/data/{items,loot_tables,torch_placements}.json`、`game/characters/`（含 `presetStore.js`）、`tools/dania-tripo/export/DaniaTripo_Game_v4_1_HQ.glb`、`tools/qa-tools/{game_cdp_qa,characters_cdp_qa,controls_cdp_qa,chest_access_cdp_qa,chest_deep_qa,door_gate_check,maze_expanded_nav_check,torch_placement_check}.mjs`、`tools/character-base/`。

## 操作

| 输入 | 功能 |
| --- | --- |
| W / A / S / D | 相对镜头方向移动 |
| Shift | 奔跑（2.6 → 5.0 m/s） |
| 鼠标移动（锁定后） | 转动视角；第三人称滚轮缩放 |
| 按住 Alt | 临时显示鼠标光标，松开后重新锁定 |
| Z | 第一 / 第三人称切换 |
| M | 全局氛围音乐静音 / 开启（状态保存在 localStorage） |
| 鼠标左键 | 准星交互 / 拾取；对准目标显示按键提示；选中手电筒时开关手电筒 |
| E | 交互最近的门 / 宝箱 / 撤离门 / 核心 / 掉落物 |
| B 或右下角行囊图标 | 打开 / 关闭 3×4 背包；可把道具拖到丢弃区或右键丢弃 1 个 / 全部 |
| 1–4 | 选择快捷道具栏槽位 |
| R | 使用快捷栏选中的道具（白眼：30 秒透视；手电筒：开关；复活甲是被动道具，携带即自动触发） |
| F | 角色专属技能（冷却统一 10 秒）：达妮娅水泡禁锢（重量 1/2/3 级约 2.0/1.7/1.4 秒）；菲八回旋礼帽（把敌人击退到礼帽飞行最远处）；牛马蛮牛冲撞（低头冲刺为奔跑 2 倍速并顶飞敌人）。示例机器人与糯糯暂无专属技能 |
| G | 丢弃当前快捷栏选中的道具 1 个（含核心） |
| Esc | 暂停 / 继续 |

## 玩法与计分

- 目标：3 枚余烬核心（匠坊院 → 核心塔顶 → 撤离门前）+ 7 个宝箱；倒计时 **10:00**（600s）。
- 计分：核心 ×100；每扇门首次开启 +20；成功撤离 +500；撤离时剩余每秒 +5。宝箱不直接加分，只给道具。
- 胜利/失败：撤离成功显示最终得分、通关用时、核心、开门数；倒计时归零进入“撤离失败”，显示当前分数/核心/门数。两者都可重新加载一局或返回开始界面。
- 场景中的未收集核心仍会自动拾取（1.45m）或点击 / E 拾取（3.4m），拾取后作为任务物品进入行囊；丢弃的核心还原为场景核心后需要重新手动拾取。宝箱用 E 或点击（2.7m，高台需在同一高度层附近）。

## 环境与渲染（本机 GPU）

- 渲染、蒙皮、粒子、光线拾取、墙体贴图生成、藤蔓实例、火炬/宝箱灯光全部在访问游戏的这台主机的浏览器中完成；服务器只提供静态文件，无服务端渲染/像素流。
- 实测：约 **507 draw calls / 704,982 triangles / 760 个粒子**（初始，含阴影 pass、v4.1 角色双面阴影、7 个宝箱、60 盏固定火炬与 21 段封闭石墙；扩展前为 292 / 508,402）；1152 片藤叶曲面实例、12 盏就近火炬点光（60 盏视觉火炬）、7 个宝箱、9 扇室内可交互门 + 4 座撤离门（另有 5 段常开捷径）；按帧耗时自动把内部像素比从 1.5 降到 1（画质=自动时）。画质高/均衡可覆盖像素比和阴影分辨率。
- 运行时扩域是等比缩放整张迷宫（门、房间、地标同样放大），因此路宽、墙高与门洞宽度都变大；如后续只要道路变宽，而门/建筑保持原比例，需要进一步在 Blender/布局生成器里重建 LOD/比例。

## 自动 QA

- 增量更新器核心/清单 QA：`node tools/qa-tools/updater_core_qa.mjs`——验证 `planUpdate` 的新增/更新/未变/删除分类、相同大小但哈希不同、省略清理范围、安全清理范围（仅 game/updater）、忽略日志/隐藏文件/依赖缓存/markdown、路径与清单校验，以及 `buildSiteManifest` 的文件筛选和 SHA-256；**12 项通过**。日志 `docs/game/updater_core_qa_log.txt`。
- 增量更新器浏览器 QA：`node tools/qa-tools/updater_page_qa.mjs`——无头 Edge 实际载入 staging 站点的 `/updater/` 与真实清单，再用合成清单与 OPFS 文件夹走完“扫描 → 差异面板 → 下载/哈希校验/写入 → 删除 → 重扫”的完整 UI 流程，验证 vendors/tools 额外文件与 markdown 保留、开始菜单第 07 项、1366×768 适配与控制台无异常；**49 项通过 / 0 失败 / ISSUES []**。日志 `docs/game/updater_page_qa_log.txt`，截图 `updater_page_qa_01_real_manifest.png`、`updater_page_qa_02_plan.png`、`updater_page_qa_03_after_sync.png`、`updater_page_qa_04_start_menu.png`。报告 [QA_REPORT_IncrementalUpdater_v1.md](../docs/game/QA_REPORT_IncrementalUpdater_v1.md)。
- 菲八 / 糯糯二次优化 QA：`node tools/qa-tools/character_opt_new_characters_qa.mjs`（预览与游戏内加载、动作、角色选择、开始菜单入口；exit 0 / `ISSUES []`）与 `node tools/qa-tools/character_opt_turnaround_qa.mjs`（浏览器四向预览；exit 0 / `ISSUES []`）。日志 `docs/game/character_opt_*_qa_log.txt`，截图 `docs/game/character_opt_*`，报告 [QA_REPORT_CharacterOpt_v1.md](../docs/game/QA_REPORT_CharacterOpt_v1.md)。
- 第三人称镜头 QA：`node tools/qa-tools/camera_zoom_qa.mjs`（日志 `docs/game/camera_zoom_qa_log.txt`，截图 `camera_zoom_qa_01_after.png`；修复前复现截图 `camera_zoom_qa_before.png`）——验证补给舱旁不再被拉近，结构遮挡仍然保留。
- 夜空云雾与角色灯光 QA：`node tools/qa-tools/sky_cloud_qa.mjs`（日志 `docs/game/sky_cloud_qa_log.txt`，截图 `sky_cloud_qa_*.png`）——扫描 10 分钟夜空并校验 `cloudLayers=4`、云纹理/CPU 采样可用、月光透过率与月光直射同步变化，同时检查角色随身点光为 `null`；**CHECKS 0 failed / ISSUES []**。见 [QA_REPORT_NightCloud_Loot_v1.md](../docs/game/QA_REPORT_NightCloud_Loot_v1.md)。
- 网页游戏：`node tools/qa-tools/game_cdp_qa.mjs`（Edge CDP，QA 模式 `?qa` 跳过指针锁定以测试旧交互；`?qa` 默认停用怪物，因此旧回归不受怪物影响）。日志：`docs/game/game_cdp_qa_log.txt`；报告：`docs/game/QA_REPORT_WebGame_v1.md`。覆盖加载、门碰撞/E、核心、撤离、暂停四个页签、法术、真实鼠标拾取、分数、倒计时失败、重试、Z 视角、7 个宝箱、3×4 背包、无限堆叠、白眼/30 秒透视、附近 E 提示、第一人称 360°、门封区域、固定 60 火炬与灯光参数、角色档案；**0 console errors/warnings、`FINAL_ISSUES []`**。
- 宝箱交互 QA：`node tools/qa-tools/chest_access_cdp_qa.mjs`（日志 `docs/game/chest_access_cdp_qa_log.txt`）——打开全部真实房间门后，7/7 宝箱均通过靠近 + 瞄准 + E 打开；记录每箱恰好掉落 1 件且为白眼 / 复活甲 / 手电筒之一，并汇总三种道具的累计数量。
- 宝箱模型 / 战利品数据 QA：`node tools/qa-tools/chest_deep_qa.mjs`（日志 `docs/game/chest_deep_qa_log.txt`）——战利品表读取、预留槽位、开箱弹窗与堆叠验证；`monster_qa.mjs` 另校验 50 / 50 / 25 权重、槽位 4 预留与单箱只出 1 件；`game_cdp_qa.mjs` 亦包含附近提示、开箱弹窗、7 宝箱与 60 火炬。
- 封闭军械室门禁 QA：`node tools/qa-tools/sealed_room_access_check.mjs`（结果 `docs/game/sealed_room_access_check.json`）——全部 4 个性能项均为 true：仅闸门边保留为边界开口、闸门关闭时两箱不可达、打开后可达、其它宝箱始终可达。
- 地图门禁 QA：`node tools/qa-tools/door_gate_check.mjs`（结果 `docs/game/door_gate_check.json`）——9 扇室内交互门按 6 个区域分组，关闭任一门组其核心/宝箱/侧翼不可达、打开后可达，且没有未分组的可交互室内门；S01–S05 常开通道验证通过。
- 火炬与内容可达性：`torch_placement_check.mjs`（结果 `docs/game/torch_placement_check.json`）——60/60 火炬挂点都是墙、法线合法、非门洞/封墙且覆盖所有主区域；`map_content_access_audit.mjs` 验证三枚核心与七处宝箱在开门后均可走到可交互距离；`maze_expanded_nav_check.mjs` 结果见 `docs/game/maze_expanded_nav_check.json`。
- 角色预览/预设/游戏角色：`node tools/qa-tools/characters_cdp_qa.mjs`。日志：`docs/game/characters_cdp_qa_log.txt`；报告：`docs/game/QA_REPORT_CharacterPreview_v1.md`。覆盖 Dania v4.1 五部位、圆心隔离、橡皮擦/撤回恢复/圆形笔刷、保存预设、未保存还原、选择确定、刷新后加载保存涂装、机器人与 Dania 进入游戏并叠加保存涂装、开始菜单、设置（含窗口模式）与开发者说明；**0 issues**。
- 指针锁定/Alt/暂停菜单：`node tools/qa-tools/controls_cdp_qa.mjs`（无头）与 `node tools/qa-tools/controls_headed_cdp_qa.mjs`（有头，页面需在前台）；有头实测点击锁定鼠标、移动鼠标转视角、按住/松开 Alt、Esc 暂停/恢复；日志 `docs/game/controls_headed_cdp_qa_log.txt`，**0 issues**。
- v1.12.0 角色技能 QA：`character_skills_qa.mjs` **50/50**（达妮娅 / 菲八 / 牛马 HUD、真实 F 键与冷却提示、礼帽从头顶摘取并飞行、命中击退至最远点、牛马低头 2× 速冲撞并顶飞、10 秒冷却到期恢复；ISSUES []）；报告 [QA_REPORT_CharacterSkills_v1.md](../docs/game/QA_REPORT_CharacterSkills_v1.md)，日志 `docs/game/character_skills_qa_log.txt`，报告数据 `docs/game/character_skills_qa_report.json`，截图 `docs/game/skills_qa_*.png`。
- v1.12.0 教程关 QA：`tutorial_qa.mjs` **46/46**（在 v1.11.0 的 7 项主菜单、6 章教程、17 个键帽、三种敌人 3D 攻击演示、进度持久化与教程页氛围音乐之上，追加 F 专属技能与统一 10 秒冷却文案校验；ISSUES []）；报告 [QA_REPORT_Tutorial_v1.md](../docs/game/QA_REPORT_Tutorial_v1.md)，日志 `docs/game/tutorial_qa_log.txt`、`docs/game/tutorial_qa_report.json`，截图 `docs/game/tutorial_qa_*.png`。
- v1.10.0 全局氛围音乐 QA：`ambient_music_qa.mjs` **19/19**（开始界面 / 角色预览 / 怪物档案 / 游戏本体四页首次手势启动、60 秒无缝循环、跨页位置续播、M 静音持久化、追猎自动压低 0.36→0.11；ISSUES []）；报告 [QA_REPORT_AmbientMusic_v1.md](../docs/game/QA_REPORT_AmbientMusic_v1.md)，日志 `docs/game/ambient_music_qa_log.txt`、`docs/game/ambient_music_qa_report.json`；音乐报告 `tools/qa-tools/ambient_music_report.json`。
- v1.9.1 希夷半透明幽灵材质 QA：`tools/monster-assets/qa/three_glb_qa.mjs` 15/15（含 alpha robe 检查）、官方 glTF Validator 0 errors、`v19_monster_archive_qa.mjs` 17/17、`v19_monster_ai_qa.mjs` 42/42；详见 [QA_REPORT_XiyiGhost_v1.md](../docs/game/QA_REPORT_XiyiGhost_v1.md)、日志 `docs/game/v19_*_qa_log.txt` 与 `tools/monster-assets/qa/`。
- v1.9.0 怪物 / 道具 QA：`monster_qa.mjs`（45 项：5 怪物加载与类型组成、随机出生、2 秒视野记忆、三选一权重、水泡、复活甲、怪物档案与旧 QA 隔离；**FINAL_ISSUES []**）、`v19_monster_ai_qa.mjs`（42 项：随机出生、导航墙 / 门过滤、希盲约 80 m 听觉 / 0.5 秒静默 / A* 寻路、希夷 26 m 索敌 / 致盲 / 光照 2 秒驱散 / 5 秒随机重生）、`v19_item_ui_qa.mjs`（28 项：左键手电筒、20 秒电量、G / 右键 / 拖拽丢弃、核心回场景、拾取与声音）、`v19_monster_archive_qa.mjs`（17 项：三类型、模型、动作、感知文案与页签切换）；报告 [QA_REPORT_MonstersItems_v1.md](../docs/game/QA_REPORT_MonstersItems_v1.md)，日志 `docs/game/monster_qa_log.txt`、`docs/game/v19_*_qa_log.txt`，截图 `docs/game/v19_qa_*.png`、`archive_qa_*.png`。
- 测试截图：`docs/game/game_qa_*.png`（含 `game_qa_11_backpack.png`、`game_qa_15_whiteeye.png`、`game_qa_16_aim_prompt.png`、`game_qa_17_sealed_armory.png`、`game_qa_18_chest_closed.png`、`game_qa_19_chest_open.png`）、`docs/game/map_qa_01_spawn.png`、`map_qa_02_core2.png`、`map_qa_03_torch.png`、`map_qa_04_chest_closed.png`、`map_qa_05_chest_open.png`、`docs/game/chest_qa_*.png`、`docs/game/characters_qa_*.png`、`docs/game/controls_headed_qa_*.png`；模型对比：[DaniaTripo_v4_before_after_head.jpg](../docs/dania-tripo/DaniaTripo_v4_before_after_head.jpg)；动作对比：[v41_run_side_sheet.jpg](../docs/dania-tripo/v4_1_refine/renders/v41_run_side_sheet.jpg)。

## 已知限制

- 增量更新器仅管理运行目录（game/tools/vendor/updater），不会同步 README、docs、源码包的 QA 工具或根目录其他文件；需要 Edge/Chrome、HTTPS/localhost 与联网，浏览器目录选择弹窗需用户手动确认。GitHub Pages 上的旧下载包若缺少第 07 项，仍需先手动打开 `/updater/`。
- 教程关是菜单式互动教学页（整体流程、按键练习、三种敌人的 3D 攻击行为演示），不是一张可自由行走的独立关卡；3D 演示中的模型比例、范围与动作按讲解需要缩放/剪辑，实际碰撞、AI 判定与数值以游戏本体的 `game/play/` 和 `game/data/monsters.json` 为准。
- 当前音频包含 13 个程序化短音效 WAV 与 1 条 60 秒全局氛围音乐（`ambient_grey_veil.wav`）；M 可静音 / 恢复音乐，尚未加入音量滑杆、环境音分轨与角色语音；宝箱产出白眼 / 复活甲 / 手电筒三选一（权重 50 / 50 / 25，实际约 40% / 40% / 20%），`loot_tables.json` 的槽位 4 用于后续道具。
- 对局中有 3 种 / 5 只怪物：3 台示警机器人与各 1 只希盲、希夷；没有联机，复活甲对“其他玩家的尸体仅复活”的分支只完成了数据与接口预留，正常单机对局不会触发。
- 地面怪物使用 32×32 导航格 A* 寻路，不处理上下楼 / 垂直空间；希夷按设计无视墙门与楼层直飞。希盲的听觉圈、希夷的感知圈和驱散进度不在局内场景中绘制（档案页与提示文本中有说明）。
- 地图扩域通过运行时缩放完成，门洞和地标同步放大；源 `DaniaMaze_v2.glb` / `maze_layout_v2.json` 未改。专属 `/maze/` 预览仍是 v2 原比例。
- 墙体石纹是运行时替换贴图，仍使用原 UV 铺贴；没有重新烘焙光照贴图；大范围看似随机（Voronoi 块 + 苔藓/裂纹），但贴图仍会在墙面重复。 
- 藤蔓/叶片和火炬是额外程序化装饰，不参与碰撞/拾取；火炬挂点来自数据表而非 GLB 源文件，原 `SM_Foliage_IvyCards` 仍保留。
- RobotExpressive 的球面生成 UV 在接缝 / 极点可能有轻微变形；可随角色预设保存，但示例机器人暂无法杖 / 技能动作。示例机器人与糯糯没有专属技能；拥有专属技能的达妮娅 / 菲八 / 牛马统一 10 秒冷却。菲八投掷用礼帽是独立建模的同款复刻，不是从角色头顶礼帽网格上切出的同一份几何。希盲 / 希夷模型没有 LOD、IK、布料模拟或独立碰撞代理；极端姿势下肩髋与袖根有轻微线性蒙皮收缩（详见 `tools/monster-assets/README.md`）。 
- Unity/Unreal 中导入的仍是源 v2 迷宫和 v3 角色（本扩域版只改了网页运行时逻辑）。
- Dania v4.1 的 “五官” 仍与面部皮肤同一 mesh（源模型没有独立眼球/眼睑/口腔几何）；发饰归入“头发”部件。翅形发饰/流苏的装饰开孔属于原高模设计，保留不封。v4.1 尚未重导 FBX 或重跑引擎导入。
- 初始场景三角面约 70.5 万（含阴影 pass、60 个固定火炬与 21 段封墙）；低端集显可能需要“均衡”画质或后续专门制作更省的游戏 LOD。角色预设存在当前浏览器的 IndexedDB，不写回 GLB；清除站点数据会丢失保存的涂装/选择。
- 通用基础建模的 `import_new_character.py` 自动绑权流程尚未用真实新角色实测，使用前请先在副本检查权重；基础模型不在角色预览展示，后续角色如需成为网页玩家角色还需手动接入。
- 组员姓名、最终分工与开题报告正文仍待补。

## 素材与许可

- Three.js r187（MIT，本地 vendored）。
- Dania Tripo v4 HQ（LOD0 级几何 + 5 部位拆分；课程非商业同人）。
- RobotExpressive：Tomás Laulhé / Don McCurdy，CC0 1.0（详见 `game/assets/models/RobotExpressive-README.md`）。
- 项目迷宫、界面、运行时环境细节、怪物名册/逻辑、复活甲与程序化音频（`game/assets/audio/`，短音效由 `tools/qa-tools/generate_audio_assets.py` 合成；氛围音乐《余烬长夜》由 `tools/qa-tools/generate_ambient_music.py` 原创合成，不使用第三方录音或采样）为本工程自制/程序化生成。
