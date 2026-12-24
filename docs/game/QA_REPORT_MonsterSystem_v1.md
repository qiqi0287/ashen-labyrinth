# QA Report — 怪物系统、达妮娅水泡与复活甲（v1）

日期：2026-12-22 · 项目：《灰幕回廊 · 余烬试炼》
> **v1.9.0 更新：** 怪物系统现为 5 只随机刷新的三种怪物（3 台示警机器人 / 1 只希盲 / 1 只希夷），并加入 2 秒视野记忆、A* 寻路、手电筒、物品丢弃和致盲等。本报告保留为 v1 历史记录；最新结果见 [QA_REPORT_MonstersItems_v1.md](QA_REPORT_MonstersItems_v1.md)。


> **2026-12-22 后续更新：** 角色随身点光已移除；宝箱改为每箱只抽 1 件，白眼与复活甲各 50%。本文宝箱/光照相关结论已按新规则更新，完整复测见 [QA_REPORT_NightCloud_Loot_v1.md](QA_REPORT_NightCloud_Loot_v1.md)。
>
> 相关实现：`game/play/monsters.js`、`game/play/bubble.js`、`game/play/audio.js`、`game/data/monsters.json`、`game/data/items.json`、`game/data/loot_tables.json`、`game/monsters/`。专项脚本：`tools/qa-tools/monster_qa.mjs`。

## 1. 范围

- 3 台示例机器人怪物（示警机器人）加载、巡逻、朝向扇形视野、进入/离开视野、锁定、追击、捕获。
- 锁定音效与追击音乐（Web Audio API）的触发、切换和停止。
- 达妮娅水泡攻击（飞行轨迹、命中、浮空困住 2 秒、重量 1 级数据、困住期间停止追击）。
- 宝箱新增被动道具复活甲（获取、自动免死、消耗 1 件、5 秒隐匿、不可主动索敌、隐匿结束后重新索敌、无甲死亡）。
- 主界面“怪物档案”入口与 3D 怪物预览页面（动作切换、能力/视野/重量数据）。
- 旧游戏回归与 QA 模式隔离。

## 2. 最终结果

**专项结果：`FINAL_ISSUES []`、`PAGE_ISSUES []`（0 异常/0 警告）。**

- 怪物系统：`loaded=true`、3 台均 `modelLoaded=true`、`fanVisible=true`，独立加载示例机器人 GLB 实例。
- 朝向扇形检测：玩家位于怪物背后（面向反方向时）→ `canSee=false`；移动到正面 6 m 内 → `state=chase`、`action=chase`、`canSee=true`，地面扇形由琥珀色切为红色。
- 锁定与音乐：第一次发现时 `lockCues` 0→1；`contextState=running`、`chaseRequested=true`、`musicPlaying=true`，HUD 显示“被怪物锁定 · 1”。
- 脱离视野：传送到背后后一个采样周期内 `state=return`、`canSee=false`，`chaseRequested=false`、`musicPlaying=false`，HUD 隐藏。
- 水泡：按下 F 后 220 ms，`spells=1` 且截图到蓝色透明水泡；命中后怪物 `state=trapped`、`action=idle`、`y≈0.998 m`（浮空）、`trappedRemaining≈0.99 s`、`fanVisible=false`，`chaseRequested=false`、`musicPlaying=false`，`weightLevel=1`、`bubbleTrapSeconds=2`。
- 困住结束：约 2.6 s 后 `state=chase`、`y=0`，若玩家仍在视野中则重新追击；期间没有攻击玩家。
- 复活甲（真实捕获路径）：在 1.45 m 近身让机器人自然蓄力捕获，`mode` 仍为 `playing`；`stealth.active=true`、`remaining≈3.96 s`、`armorCount` 1→0、`triggers=1`、`captureCount=1`；追击和追击音乐立即停止；`auraVisible=true`、HUD 显示“隐匿 · 4s”。
- 隐匿索敌：隐匿期间把玩家留在正面 6 m，怪物保持不可见（`canSee=false`、不进入 chase）；等待 5.4 s 隐匿结束后自动重新追击（`lockCues` 增加到 4）。
- 无甲死亡：第二次近身捕获且没有复活甲时 `mode=lost`，结算副本出现“示警机器人抓住了你…”的怪物捕获文案，`chaseRequested=false`。
- 宝箱：钟楼院宝箱真实按 E 开启后只掉 1 件并弹出对应提示（白眼/复活甲各 50%）；若本次抽到白眼，QA 用调试接口补 1 件复活甲以继续测试后续免死分支。
- 怪物档案：开始界面“03 怪物档案”按钮存在；从主菜单点击后 3D 模型加载成功，名称“示警机器人”，4 条能力特性，6 个数值卡（14 m、70°、3.55 m/s、1.9 m、1 级·最轻、2 s），视野 SVG 标签“70 度 / 14 米”，动作按钮 4 个，`chase` 动作可切换；页面无 console error/warning。
- 复活甲数据：`autoRevive.stealthSeconds=5`、`teammateRevive={enabled:true, stealthSeconds:0, effect:'revive_only'}`、`passive=true` 已校验（仅数据/接口层，见“限制”）。
- QA 隔离：不带 `monsters=1` 的 `?qa` 页面 `getMonsterInfo().enabled=false`，旧测试不受怪物干扰。

### 证据文件

- 日志：`docs/game/monster_qa_log.txt`、摘要：`docs/game/monster_qa_summary.json`（`checks: PASS`）。
- 截图：`monster_qa_01_chest_loot.png`、`monster_qa_02_directional_vision_chase.png`、`monster_qa_03_bubble_flight.png`、`monster_qa_03b_bubble_trap.png`、`monster_qa_04_stealth_after_revive_armor.png`、`monster_qa_05_monster_capture_loss.png`、`monster_qa_06_monster_archive.png`、`monster_qa_07_monster_archive_chase_action.png`。

## 3. 回归测试（在怪物关闭的旧 `?qa` 模式下）

- `game_cdp_qa.mjs`：`FINAL_ISSUES []`（完整加载、门/核心/宝箱/背包/白眼/高台/暂停页/结算重试等；钟楼院宝箱现在只掉 1 件，白眼/复活甲各 50%）。
- `night_xray_qa.mjs`：`ISSUES []`；`upgrade_xray_01_outline.png` 仍为 30 个标记 / 182 个轮廓网格，`labels:false`。
- `tower_qa.mjs`：`ISSUES []`；核心塔进入、楼梯高度和塔顶核心测试通过。
- `new_characters_qa.mjs`：`ISSUES []`；三名角色预览与游戏内动作通过。
- `sprint_mode_qa.mjs`：`ISSUES []`。
- `characters_cdp_qa.mjs`：`ISSUES []`。
- `map_visual_qa.mjs`：`ISSUES []`。
- 旧 QA 日志分别为 `game_cdp_qa_log.txt`、`night_xray_qa_log.txt`、`tower_qa_log.txt`、`new_characters_qa_log.txt`、`sprint_mode_qa_log.txt`、`characters_cdp_qa_log.txt`、`map_visual_qa_log.txt`。

## 4. 关键实现说明

- 每台怪物独立加载 RobotExpressive GLB 实例（不复用蒙皮克隆），各自拥有骨架、动画动作（Idle/Walking/Running/Punch）。
- 视野检测用 2D 射线与布局墙体线段、当前关闭的门以及高大的运行时碰撞体求交；地面扇形每 65 ms 用同一批障碍重算（24 条采样射线），因此看到的扇形与检测拓扑一致。
- 状态机：`patrol / chase / attack / return / trapped`；锁定音效在“本帧可见且上一帧不可见”时触发，追击音乐按是否有怪物处于 chase/attack 聚合开关；捕获蓄力在 1.9 m 触发、0.45 s 命中判定。
- 水泡：速度约 17.5 m/s，泡体半径约 0.35 m，沿浅弧 Cubic Bézier 飞行；与怪物命中体或墙体相交时爆裂，命中调用 `trapMonsterAt()`；禁锢时间 = 类型基础秒数 × 重量系数，当前重量 1 系数 1.0，因此 2.0 s。
- 复活甲：`handleMonsterCapture()` 检查 `itemCount('revive_armor')`；命中消耗并设置 `stealthUntil`。怪物逐帧通过 `playerTargetableByMonsters()` 读取隐匿，因此已追击的怪物也会立即丢失目标；陷阱/水泡则是把怪物直接切换到 `trapped`。
- 音频：`audio.js` 用 Web Audio API 创建并解码 5 个 WAV，`keydown`/`pointerdown` 时解锁；暂停、背包、失去焦点时挂起，继续游戏时恢复；追击音乐循环约 15 秒。

## 5. 已知限制与待确认

1. **单机对局没有其他玩家**：复活甲的“多人模式中，对准其他玩家尸体复活（仅复活、不附带隐匿）”仅落地了数据字段 `teammateRevive`、`reviveDownedPlayer()` 接口与相应说明；正常单机流程不会触发该分支，也没有专属 UI/网络同步。要完整验证需先实现联机或本地多人。
2. 当前只有 1 种怪物（Example Robot 作为“示警机器人”临时模型，3 个实例）；不同怪物特性的数据结构已支持（视野距离/角度、巡逻/追击速度、捕获参数、动作、重量等级、特性列表），但尚未新增更多怪物模型与数值。
3. 怪物不进行 A* 寻路：巡逻为两点的固定路线，追击要求玩家始终在视野内，视野丢失后沿记录足迹返回；当障碍/门改变后可能停在原地。高楼层/楼梯不参与索敌。
4. 视野默认显示，可用 `?novision` 或 `window.__ashen.setMonsterVisionVisible(false)` 调试；尚无普通玩家可见的“隐藏视野”设置 UI。
5. QA 的音频验证是状态与资源层面的（5 个 WAV 成功解码，`chaseRequested/musicPlaying` 状态切换、锁定触发计数），无头环境无法主观试听；建议在真实扬声器/耳机上再确认一次音量与音质。
6. 怪物/水泡的 `F` 攻击仅达妮娅拥有；其他角色没有法杖攻击动作，沿用原有限制。
7. 怪物在 `?qa` 页面默认停用属测试约定；普通开始界面进入游戏时默认启用。

## 6. 复现命令

```powershell
# 先在项目根目录启动本地服务器
node tools/serve.mjs
# 怪物专项（会真实送往视野、触发捕获、检查宝箱与档案）
node tools/qa-tools/monster_qa.mjs
# 旧回归
node tools/qa-tools/game_cdp_qa.mjs
node tools/qa-tools/night_xray_qa.mjs
node tools/qa-tools/tower_qa.mjs
node tools/qa-tools/new_characters_qa.mjs
node tools/qa-tools/sprint_mode_qa.mjs
node tools/qa-tools/characters_cdp_qa.mjs
node tools/qa-tools/map_visual_qa.mjs
```

---

## 7. 发布信息

- 公网游戏：<https://qiqi0287.github.io/ashen-labyrinth/>；怪物档案：<https://qiqi0287.github.io/ashen-labyrinth/game/monsters/>；角色预览：<https://qiqi0287.github.io/ashen-labyrinth/game/characters/>。
- GitHub Pages 本轮提交：`785cf8ced1de891ef3545a507fc7d7f35e02b2f1`，构建状态 **built**；部署清单与文件大小见 `docs/game/github_pages_deploy_summary.json`。
- 源码包：`dist/DaniaAshenLabyrinth_Game_Source_v1.zip`，并在 Release <https://github.com/qiqi0287/ashen-labyrinth/releases/tag/v1.2-expanded> 以 `DaniaAshenLabyrinth_Game_Source_v1.zip` 发布；包含本轮怪物/水泡/复活甲代码、音频、怪物档案、文档、QA 证据、最终角色 GLB 与课程 README。
- 新增（本轮）文件：`game/play/monsters.js`、`game/play/bubble.js`、`game/play/audio.js`、`game/data/monsters.json`、`game/assets/audio/*.wav`、`game/monsters/*`、`tools/qa-tools/monster_qa.mjs`、`tools/qa-tools/generate_audio_assets.py`、`docs/game/QA_REPORT_MonsterSystem_v1.md`。

