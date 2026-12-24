# QA Report — v1.9.0 怪物扩容、手电筒、物品丢弃与致盲

> **2026-12-24 后续修订：** 本文记录的宝箱 50 / 50 / 25 权重、每格 1 枚的余烬核心与希夷 26 m 常态感知已被后续版本更新：现在三件宝箱道具等概率（各 1/3），余烬核心可同格堆叠且每次只丢 1 枚，希夷常态感知约 17.33 m（血月事件时恢复到 26 m）。最新测试见 [QA_REPORT_BloodMoon_v1.md](QA_REPORT_BloodMoon_v1.md)。

日期：2026-12-23 · 项目：《灰幕回廊 · 余烬试炼》 · 版本：v1.9.0  
范围：5 怪物随机出生与 AI（示警机器人视野记忆、希盲听觉 / A* 寻路、希夷幽灵 / 致盲 / 光照）、手电筒、物品丢弃与再拾取、宝箱三选一权重、怪物档案三种类型，以及旧回归与增量更新器复核。

> **v1.9.1 修订（2026-12-23）：** 希夷长袍已改为半透明幽灵材质：材质 4→5（新增不透明 `MAT_xiyi_void`）、primitive 4→5、透明材质 1→2，GLB 2,428,900→2,571,160 B；几何、骨骼、动画与玩法不变。本文中的 v1.9.0 模型统计（4 材质 / 1 个透明材质）为当时记录；最新模型 QA 见 [QA_REPORT_XiyiGhost_v1.md](QA_REPORT_XiyiGhost_v1.md)。

## 1. 结论

**全部专项与回归 QA 通过，最终日志无未处理失败。**

| QA | 结果 | 断言 / 项目 | 日志 |
| --- | --- | --- | --- |
| `monster_qa.mjs` | PASS | 45 项；FINAL_ISSUES [] | `docs/game/monster_qa_log.txt` |
| `v19_monster_ai_qa.mjs` | PASS | 42 项；ISSUES [] | `docs/game/v19_monster_ai_qa_log.txt` |
| `v19_item_ui_qa.mjs` | PASS | 28 项；ISSUES [] | `docs/game/v19_item_ui_qa_log.txt` |
| `v19_monster_archive_qa.mjs` | PASS | 17 项；ISSUES [] | `docs/game/v19_monster_archive_qa_log.txt` |
| `chest_access_cdp_qa.mjs` | PASS | 7/7 宝箱；0 问题 | `docs/game/chest_access_cdp_qa_log.txt` |
| `game_cdp_qa.mjs` | PASS | FINAL_ISSUES [] | `docs/game/game_cdp_qa_log.txt` |
| `updater_core_qa.mjs` | PASS | 12 项；failed=0 | `docs/game/updater_core_qa_log.txt` |
| `updater_page_qa.mjs` | PASS | 49 项；failed=0；UPDATER_PAGE_QA PASS | `docs/game/updater_page_qa_log.txt` |

> 手电筒真实光照强度（SpotLight intensity 45）与希夷接触停止距离（约 0.78 × contactRadius）两项收尾修复后，AI 专项与 `game_cdp_qa.mjs` 回归已复跑通过；物品 UI 专项在手电筒光照修复后复跑；怪物综合、怪物档案与宝箱专项在功能逻辑冻结前通过（这些修复不改变它们的断言范围）。

## 2. 玩法规格与实现

### 2.1 五只随机怪物

- 对局固定 5 只：**3 台示警机器人 + 1 只希盲 + 1 只希夷**（`game/data/monsters.json` version 3）。`monsters.js` 在 32×32 导航格中筛选可站立、非孤立的格子随机放置；出生点距玩家出生 / 复活点 ≥ 30 m，任意两只初始怪物间距 ≥ 8 m。
- 地面怪物（机器人 / 希盲）使用 32×32 格 A* 导航；每帧根据 `getDoors()` 把关闭且阻断通行的门映射为导航阻断边，A* 会绕开它们。墙体、封闭军械室与运行时静态碰撞同样在寻路与直接视线检测中生效。
- 机器人保留旧扇形视野（14 m / 70°）与遮挡规则；离开视野后仍以 **2 秒视野记忆** 继续追击记忆中的最后位置，期间再次看见玩家立即刷新记忆；隐匿 / 水泡仍立即打断。

### 2.2 希盲 Ximang

- 无视觉；约 80 m 圆形听觉。`monsters.js` 的 `notifyPlayerNoise(event)` 接收玩家噪声，记录最后听见时间；每帧判断 `now - lastHeardAt <= graceSeconds`（0.5 s），超时立即失去锁定并回到巡逻。
- 听见后以约 8 m/s 沿 A* 路径追逐玩家；被水泡困住时忽略新噪声，解控后需重新听见声音。`2` 级重量使水泡禁锢约 1.7 s。
- 玩家噪声覆盖：奔跑（每 0.30 s 脚步）、开箱、攻击、拾取（含自动拾取与战利品发放）、使用道具、丢弃（含背包暂停中的丢弃）、开关门、手电筒开关。背包暂停期间发出的丢弃声会以暂停时钟时间戳延迟到恢复后可被听见（隐匿状态下仍被屏蔽）。
- 模型：`game/assets/models/monsters/ximang.glb`，15,336 tris，26 骨，4 材质 / 4 张内嵌贴图，动作 Idle / Walk / Run / Attack；眼睛区域由 6 条叠压绷带环与 4 条越顶绷带完全覆盖。预览见 `docs/game/monster_assets_preview/ximang_turnaround.png`。

### 2.3 希夷 Xiyi

- 近地悬浮，移动时不检查墙体 / 门碰撞，可在全地图随机漫游；常态 2.6 m/s（等于 `WALK_SPEED`），锁定时 1.7 m/s。视觉高度由 `ghost.hoverHeightM = 0.45` 加上体态动画提供。
- 被动索敌条件：
  - 玩家携带至少一枚余烬核心且进入 26 m 圆形感知半径；或
  - 被攻击：`ghost.attackAggroSeconds = 8.0`，期间在 26 m 内会锁定。
- 条件成立后持续锁定，直到条件消失；携带核心条件通过丢下全部核心立即解除，攻击激怒在 8 秒后解除。接触不造成伤害，而是把 `m.blinding` 置为 true：玩家相机 FOV 由 52° 收缩到 24°，移动速度 ×0.5，`#blind-veil` 暗角覆盖并出现提示；条件消失后全部恢复。接触停止距离为 `0.78 × contactRadiusM`（约 0.94 m），避免模型穿入玩家镜头。
- 手电筒：`play.js` 的选中快捷栏手电筒开启后向 `monsters.js` 发送真实 SpotLight 位置 / 朝向 / 范围 / 半角；`monsters.js` 以 3D 光锥角度 + 2D 墙体射线遮挡判定照射，受照累计 2 秒驱散，未受照时按 2/s 衰减；驱散后隐藏 5 秒，再在远离玩家的可通行格随机重生。
- 模型：`game/assets/models/monsters/xiyi.glb`，9,600 tris，17 骨，4 材质 / 3 张内嵌贴图（透明 BLEND 雾带），动作 Float / Drift / Loom / Dispel；预览见 `docs/game/monster_assets_preview/xiyi_turnaround.png`。

### 2.4 手电筒、宝箱与物品丢弃

- 手电筒为宝箱道具：`stackLimit=1`、`batterySeconds=20`、`lightIntensity=45`；选中后鼠标左键（或 R）开关，开启时按游戏时间扣电，关闭不扣电，耗尽自动关闭；切换到其它快捷栏也会自动关闭。
- 宝箱仍为每箱单件：白眼 / 复活甲 / 手电筒权重 **50 / 50 / 25**，归一化实际概率约 **40% / 40% / 20%**；`loot_tables.json` version 3，仅槽位 4 预留。
- 丢弃路径：快捷栏 G 丢 1 个；背包拖到丢弃区丢整叠；背包右键菜单丢弃 1 个 / 全部。普通道具进入 `state.droppedItems`，可通过 E / 左键射线再次拾取并保留数量与手电筒电量；余烬核心丢弃会从行囊移除并把原世界核心对象还原到玩家前方，需重新手动拾取，重复拾取不重复计分且 `state.shardCount` 同步。
- 所有丢弃（包括背包暂停）产生 `drop` 噪声并使用独立 HTMLAudio 播放丢弃音效。

### 2.5 怪物档案

- `game/monsters/` 支持三种类型页签与各自的模型 / 动作按钮：`ximang` 希盲（Idle / Walk / Run / Attack 的“常态 / 行走 / 冲刺 / 抓击”）、希夷（Float / Drift / Loom / Dispel 的“悬浮 / 飘荡 / 索敌 / 驱散”）、机器人（既有 Idle / Walking / Running / Punch）。页签带阵营数量 ×3 / ×1 / ×1。
- 感知区改为动态图示：机器人 70° / 14 m 扇形、希盲 80 m 圆形听觉（无视觉 / 墙门不隔绝）、希夷 26 m 核心 / 攻击圆形感知。数值卡、能力特点、重量与水泡时长从怪物数据读取。
- 自制的两个模型保留 PBR 材质与透明 BLEND 雾带；档案页不强制把双面材质改回单面。

## 3. QA 详述

### 3.1 `monster_qa.mjs`（45 项，PASS）

- 5 只怪物加载成功，类型组成为 3 / 1 / 1；仅视野怪物带扇形 fan。
- 随机出生：初始位置距出生点满足 30 m 排除，初始间距 ≥ 8 m（本局实测最小距离见日志）。
- 视野 2 秒记忆：离开扇形后 0.9 s 仍为 chase、HUD / 音乐保持；2.37 s 后回到 patrol，音乐与 HUD 关闭。
- 水泡：命中后 `state=trapped`、浮空、困住期间隐藏 fan 并停止音乐；2 秒后回落。
- 复活甲：真实捕获路径消耗 1 件、进入 5 秒隐匿、玩家状态保持 playing；隐匿结束再次可锁定；无甲第二次捕获进入 lost。
- 宝箱权重：活动槽位为白 / 复 / 手电 50 / 50 / 25，保留槽位 1 个，单箱恰好一件。
- 怪物档案默认机器人与动作预览；旧 `?qa` 模式仍停用怪物。

### 3.2 `v19_monster_ai_qa.mjs`（42 项，PASS）

- 初始 5 只、类型组成、模型全部加载；出生距离与间距断言通过；导航 1024 节点、9 条关闭门阻断边。
- A* 绕墙：相邻格之间被墙隔开时，路径长度为 4（绕行）而非直接穿墙。
- 希盲：发出 `qa_run` 噪声后进入 chase；重复发声刷新锁定；停止发声 0.65 s 后回到 patrol；追击时 `navPathLength > 0` 且 `navDirect=false` 表明使用寻路绕行。
- 希夷：无核心 / 未受击时保持被动；被攻击（debug 水泡）后 8 秒激怒并索敌；携带余烬核心进入 26 m 后索敌并接触致盲；丢下核心后锁定与致盲同时清除；FOV 回到 52°；手电筒光锥命中后曝光累积、约 2 秒驱散、根节点隐藏；5 秒后在距玩家 ≥ 14 m 的随机格重生并恢复巡逻。
- 真实模型：三台机器人 / 希盲 / 希夷均加载成功；截图 `v19_qa_xiyi_blind.png`、`v19_qa_flashlight_xiyi.png`。

![希夷致盲状态](v19_qa_xiyi_blind.png)

![手电筒照射希夷](v19_qa_flashlight_xiyi.png)

### 3.3 `v19_item_ui_qa.mjs`（28 项，PASS）

- 用真实鼠标指针事件（CDP 点击画面中心）测试选中手电筒左键开关；`getFlashlightInfo` 确认 on / off、光锥可见性、SpotLight 强度（on=45 / off=0）与噪声记录。
- 电量：开 2 s 后约 17.9 s；关 2 s 后不变；耗尽时自动关闭并隐藏光源；空电点击不再开启。
- G 丢弃新选中的手电筒后生成保留电量 20 s 的世界掉落，E 可再次拾取；背包内手电筒右键菜单可丢弃 1 个；拖拽白眼整叠到丢弃区丢弃数量为 3；拖拽核心到丢弃区会还原场景核心，`listShards()[0].collected` true→false。
- 背包内拖放 / 右键测试跨过 4 格满快捷栏 + 3×4 背包状态；收集核心时快捷栏已满，核心自动进入背包；所有流程无 console issues。
- 截图：`v19_qa_backpack_items.png`、`v19_qa_inventory_menu.png`、`v19_ui_inventory_after_drops.png`。

### 3.4 `v19_monster_archive_qa.mjs`（17 项，PASS）

- 机器人 / 希盲 / 希夷三种模型可加载与切换；类型页签计数 ×3 / ×1 / ×1；每个类型对应动作按钮与时长/夹名可预览。
- 页签点击切换、感知标题与文案从数据更新；希盲“巨大圆形听觉 / 无视觉”、希夷“核心与攻击 / 致盲 / 光照 2 s / 5 s 重生”均在页面上出现。
- 希夷透明材质保持 `transparentMaterials=1`，X 光/雾带未被误改成不透明；模型统计：希盲 15,336 tris / 26 骨 / 4 mesh，希夷 9,600 tris / 17 骨 / 4 skinned mesh。

### 3.5 宝箱与旧回归

- `chest_access_cdp_qa.mjs`：7/7 宝箱可靠近 + 瞄准 + E 打开，每箱恰好掉 1 件（本次抽到白眼 / 复活甲 / 手电筒均出现），无空箱 / 多件；规则字符串和实测一致；PASS_THROUGH S01–S05 仍常开不可关。
- `game_cdp_qa.mjs`：完整旧网页流程（开始界面、加载、门 / 核心 / 宝箱、背包、白眼、视角、结算、重试等）通过，`FINAL_ISSUES []`。
- 旧 `?qa`（不带 `monsters=1`）下怪物仍默认禁用，旧测试不受 AI 干扰。

### 3.6 增量更新器

- staging 站点、清单与 updater QA 的最终复验：本机生成的清单为 **74 个文件 / 187,912,963 B**，标签 `v1.9.0`；`updater_core_qa.mjs` 12 项、`updater_page_qa.mjs` 49 项（实际载入 staging 真实清单）均通过。部署时清单由部署脚本重新生成。

## 4. 模型资产验收

| 项目 | 希盲 Ximang | 希夷 Xiyi |
| --- | --- | --- |
| GLB | `game/assets/models/monsters/ximang.glb`（3,268,260 B） | `game/assets/models/monsters/xiyi.glb`（2,428,900 B） |
| 三角面 / 顶点（glTF POSITION） | 15,336 tris / 14,262 | 9,600 tris / 8,035 |
| 骨骼 / 材质 / 内嵌贴图 | 26 / 4 / 4 | 17 / 4 / 3（1 个 BLEND 雾带） |
| 动作 | Idle / Walk / Run / Attack | Float / Drift / Loom / Dispel |
| 高度 | 2.05 m | 1.85 m |
| 关键设计 | 无眼球；6 条叠压绷带 + 4 条越顶绷带完全蒙眼 | 兜帽开裂面具、发光眼缝、断裂光环、雾带下摆、近地悬浮 |
| 校验 | glTF Validator 0 errors / 1 accepted warning；Three.js GLTFLoader / 无头 WebGL2 13/13 PASS | 同左 |

- Blender 源文件、生成脚本、贴图与 QA 产物在 `tools/monster-assets/`；18 张预览渲染在 `docs/game/monster_assets_preview/`；说明文档 `tools/monster-assets/README.md`。
- 模型为本地 Blender 4.5.9 程序化制作，未调用外部生成服务；运行时通过 `GLTFLoader` 独立加载，不共享骨架。

![希盲 Ximang 四视图](monster_assets_preview/ximang_turnaround.png)

![希夷 Xiyi 四视图](monster_assets_preview/xiyi_turnaround.png)

## 5. 复现命令

```powershell
# 项目根目录启动静态服务（本次也可使用已运行的本地服务）
node tools/serve.mjs

node tools/qa-tools/monster_qa.mjs
node tools/qa-tools/v19_monster_ai_qa.mjs
node tools/qa-tools/v19_item_ui_qa.mjs
node tools/qa-tools/v19_monster_archive_qa.mjs
node tools/qa-tools/chest_access_cdp_qa.mjs
node tools/qa-tools/game_cdp_qa.mjs

# 模型校验（可选）
node tools/qa-tools/validate_glb.mjs game/assets/models/monsters/ximang.glb
node tools/qa-tools/validate_glb.mjs game/assets/models/monsters/xiyi.glb
```

## 6. 已知限制与后续

1. 怪物地面 / 楼层寻路为地面 2D 网格；机器人 / 希盲不上下楼。希夷按设定忽略全部墙体、门和楼层。 
2. 希盲听觉圈、希夷感知圈和希夷光照进度不渲染在局内场景中（仅在档案页与提示文本里说明）；如未来需要可视化需增加专用地面圆环 / 进度条。
3. 希盲、希夷和机器人的相机 / 模型均未做 LOD / IK / 布料模拟；希盲与希夷没有独立碰撞代理与掉落物。
4. 希夷被攻击激怒的 8 秒计时与核心条件相互独立；携带核心时丢下全部核心会立刻解除核心锁敌，但攻击激怒可能在计时结束前继续锁敌。
5. 宝箱只出一件的需求下，白眼与复活甲不再各占绝对 50%；本版保持两者权重相等（各 50），手电筒权重 25，因此实际为 40% / 40% / 20%。
6. 更新器只管理 `game/`、`tools/`、`vendor/`、`updater/` 的运行目录；新增的希盲 / 希夷源码位于源码包 `tools/monster-assets/`，不进站点清单（站点只发布运行时模型）。
7. 音频为程序化 WAV，未做音量 / 静音设置，无头 QA 只能验证资源与状态层面，无法主观听感验收。
8. 当前单机仍没有多人；复活甲的“队友尸体仅复活”分支仍只有数据 / 接口预留。

## 7. 部署与文件

- 线上站点：<https://qiqi0287.github.io/ashen-labyrinth/>；本次 Pages 部署提交 `ee37ea15b675a87677a236e04e40eeba32a9f091`，Pages build=**built**。部署文件记录：`docs/game/github_pages_deploy_summary.json`（文件 82 个，187989094 B）与 `docs/game/github_pages_deploy_log_v1.9.0.txt`。
- 线上清单：`/updater/manifest.json` 已复核为 **label v1.9.0 / 74 文件 / 187,912,963 B (179.21 MB)**，含 `game/assets/models/monsters/ximang.glb` 与 `xiyi.glb`；开始界面、游戏页、怪物档案页和更新器页均返回 200。
- Release：tag **v1.9.0**（release id 494488665），源码包 `DaniaAshenLabyrinth_Game_Source_v1.zip` 为 **659,593,629 B**（asset id 927678848，SHA-256 `7da264df875e5106a2d07d3f5a8949e44ffa2cca7056d7ae334b89382c5c0606`）；源码包包含 `tools/monster-assets/` 的 Blender 源文件 / 生成脚本 / 预览与 QA 证据。
- updater QA：部署前对 staging 清单运行 `updater_core_qa.mjs` 12/12、`updater_page_qa.mjs` 49/49 通过；部署后的线上 manifest label 已复核为 `v1.9.0`。

## 8. 证据文件（本轮主要）

- 日志：`monster_qa_log.txt`、`v19_monster_ai_qa_log.txt`、`v19_item_ui_qa_log.txt`、`v19_monster_archive_qa_log.txt`、`chest_access_cdp_qa_log.txt`、`game_cdp_qa_log.txt`、`updater_core_qa_log.txt`、`updater_page_qa_log.txt`。
- 截图：`monster_qa_01_chest_loot.png`、`monster_qa_02_directional_vision_chase.png`、`monster_qa_03_bubble_flight.png`、`monster_qa_04_stealth_after_revive_armor.png`、`monster_qa_05_monster_capture_loss.png`、`monster_qa_06_monster_archive.png`、`monster_qa_07_monster_archive_chase_action.png`、`archive_qa_{robot,ximang,xiyi,ximang_attack,xiyi_dispel}.png`、`v19_qa_xiyi_blind.png`、`v19_qa_flashlight_xiyi.png`、`v19_qa_backpack_items.png`、`v19_qa_inventory_menu.png`、`v19_ui_inventory_after_drops.png`、`chest_qa_06_open_chest_example.png`。
- 模型预览 / 源资产：`docs/game/monster_assets_preview/`（18 PNG）、`tools/monster-assets/README.md`、`tools/monster-assets/qa/`。
