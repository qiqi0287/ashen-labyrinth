# 网页游戏 QA — 灰幕回廊 · 余烬试炼（扩域版 + Dania v4.1 HQ + 地图/门禁/宝箱修复）

> **最新一轮（2026-12-22 夜云 / 角色灯光 / 宝箱掉率）见 [QA_REPORT_NightCloud_Loot_v1.md](QA_REPORT_NightCloud_Loot_v1.md)。** 本报告保留为历史记录；其中「角色短程点光」「白眼与复活甲 100% 同时掉落」「旧两层云雾/恒定月光」等数值已被后续更新替代，当前值以上述最新报告和 MASTER README 为准。

测试时间：2026-12-21（v4 轮） / 2026-12-22（最新交互与系统升级轮）  
测试方式：Edge + Chrome DevTools Protocol。最新一轮在本地源目录执行 `game_cdp_qa.mjs`（URL 带 `?qa` 以跳过 Pointer Lock，便于旧点击交互回归）、`controls_headed_cdp_qa.mjs`（有头/前台）和 `fullscreen_cdp_qa.mjs`；更早一轮曾针对部署包 `dist/dania-web` 的本地 8124 副本执行。  
测试入口：`http://127.0.0.1:8123/game/play/?qa` 与开始页 → 游戏导航；有头 Pointer Lock 测试使用不带 `?qa` 的入口。
最新公网部署：`16c85f4`（37 文件 / 96.4MB；最终源码包另含 QA 资产）。  
公网地址：<https://qiqi0287.github.io/ashen-labyrinth/>（GitHub Pages；最新提交以 `docs/game/github_pages_deploy_summary.json` 与 `game/README.md` 为准，根路径跳转到 `/game/`）。


## 2026-12-22 地图、门禁、宝箱与战利品修复 QA（历史）

测试脚本：
- `game_cdp_qa.mjs`（完整回归，日志 `game_cdp_qa_log.txt`）
- `chest_access_cdp_qa.mjs`（7 个宝箱逐一靠近+E，日志 `chest_access_cdp_qa_log.txt`）
- `chest_deep_qa.mjs`（战利品数据/开箱模型/无限堆叠，日志 `chest_deep_qa_log.txt`）
- 离线校验：`door_gate_check.mjs`、`torch_placement_check.mjs`、`map_content_access_audit.mjs`、`maze_expanded_nav_check.mjs`、`sealed_room_access_check.mjs`

| 项目 | 结果 |
| --- | --- |
| 系统统计（初始） | **507 draw calls / 704,982 tris / 760 points / 60 火把（12 盏点光池）/ 1152 藤叶 / 7 宝箱 / 100 实体碰撞项 / 378 拾取网格**；控制台 **0 error** 且 `FINAL_ISSUES []` |
| 固定壁挂火炬 | `game/data/torch_placements.json` 固定 **60** 个挂点；`torch_placement_check.json`：allTorchesOnWall / allNormalsValid / noneOnDoorOrSeal / allPass 全为 true；每类主区域至少 1 盏（含 n_plaza、n_evac、4 个补给库/军械室、巢穴喉道）；游戏内 `listTorches().length=60`、`torchLightCount=12`，点光强度 20 / 距离 18 / 衰减 1.8 |
| 三枚核心 | 第二枚核心移到南侧大道中央（cell [16,11]，世界 x=99,z=-69），原位置（藤蔓温室 footprint 内）不再有核心；`map_content_access_open.json` 三枚核心全部 `accessiblePick=true`（最近可达距离 0.18 layout m，远小于 1.7 拾取阈值）。全部门关闭时 core1 不可达、core2/core3 可达（`map_content_access_closed.json`） |
| 门禁 | `door_gate_check.json`：钟楼院（WD01/WD02）、匠坊院（WD03/WD04）、淬火井院+熔炉院侧翼（WD05）、堆场院（WD06/WD07）、西北/东南军械室（S06/S07）六组门；关闭任一门组时其核心/宝箱/侧翼不可达，打开后可达；`noUngroupedInteractiveDoors=true`。S01–S05 为常开通道，`openDoor(Sxx,false,true)` 返回 false，游戏 QA `PASS_THROUGH_DOORS` 确认 open=true。新增 21 段运行时石墙（含军械室 8 段） |
| 门关闭时内容 | `map_content_access_closed.json`：7 个宝箱全部 inaccessible，core1 inaccessible；core2/core3 可达；开全部门后 7 箱与 3 核心全部 accessible。说明“装饰性替代通道”已被封住，双门院落仍是两个真实入口 |
| 宝箱交互 | `chest_access_cdp_qa` 打开所有真实房间门后，逐一在 7 个位置（含高台 y=2.2m 与两间军械室）以准星瞄准+E 打开：7/7 `opened=true,loot=true`；白眼最终为快捷栏第 1 格 ×7；全程 `ISSUES []`。`game_cdp_qa` 还验证“附近 · E 开启宝箱”提示，对准时 E 进入正确目标 |
| 宝箱模型/表现 | 新圆拱盖地城宝箱（木纹贴图、五道金箍、盾牌宝石锁、侧环、铆钉、金属脚）；开盖缓动至约 110°，金色地光、光柱、粒子与衰减点光同时播放；屏幕上方出现 TREASURE FOUND 弹窗（图标/名称/数量）。截图 `map_qa_04_chest_closed.png`、`map_qa_05_chest_open.png`。所有宝箱均生成独立模型并用 7 个合并材质组减少 draw call |
| 战利品数据 | `items.json` 登记白眼（stackLimit=null）；`loot_tables.json`：白眼 chance=100、min=max=1，槽位 2–4 为 reserved 占位；7 个宝箱 ID 全部显式映射到默认表 + default。`getLootData()` 返回数据与原样 reservedSlots。 |
| 堆叠无上限 | `INVENTORY_STACKS`：401 个白眼仍在 1 格；`chest_deep_qa` 给 2000 后为 2001 也在同一格；快捷栏/背包 UI 正常。4 种不同道具占满快捷栏后的自动入包分支保留（当前内容只有 1 种道具，因此该截图里背包为空） |
| 补充截图 | `map_qa_01_spawn.png`（夜景+固定火炬）、`map_qa_02_core2.png`（南侧大道核心）、`map_qa_03_torch.png`（壁挂火炬）、`game_qa_18_chest_closed.png`、`game_qa_19_chest_open.png`、`chest_qa_06_open_chest_example.png` |

> 说明：本次没有新增整栋房间几何；“带门封闭”来自将已有院落的非门通道封住。两入口房间（如钟楼院）保留的两个门仍是备用入口，关闭该组所有门时房间不可达。旧的 5 个捷径闸门已改为常开通道，不再可关闭/计分。

## 2026-12-22 交互与系统升级 QA（上一轮，保留作历史）

测试脚本：`tools/qa-tools/game_cdp_qa.mjs`（Edge headless + CDP；QA 模式访问 `/game/play/?qa` 跳过 Pointer Lock，便于真实鼠标旧交互回归），以及 `tools/qa-tools/controls_cdp_qa.mjs` / `controls_headed_cdp_qa.mjs`。最新运行针对本地源目录（`http://127.0.0.1:8123`）；公网发布包使用同一批文件。所有测试 console errors/warnings = **0**。

| 项目 | 结果 |
| --- | --- |
| 最新系统统计 | 初始 321 draw calls / 680,086 tris / 760 points；可拾取物 456；实体碰撞 100（room 4、landmark 5、loot 75、ruin 3、debris 6、chest 7）；7 个宝箱 |
| 暂停菜单 | `Esc` 打开暂停；左侧页签为 **设置 / 操作 / 画面 / 玩法介绍**；HUD 底部控制提示节点数 0；“操作”页含鼠标锁定、Alt、鼠标移动、E/F/R/B 等完整说明；“画面”页有 windowed/fullscreen 与画质选项 |
| 角色/模型 | `getCharacter`：Dania v4.1、武器可用；`getAnimationInfo`：Idle 3s、Walk 1s、Run 0.6667s、StaffAttack 1.2s |
| 准星提示 | 第一人称瞄准宝箱得到 `E · 开启宝箱`，提示可见，F 技能提示可见；第三人称准星同样显示 |
| 第一人称 360° | 连续 look 旋转 360° 后 forward dot = **1.0**，yaw 回到 0；不再出现到达一定角度卡住 |
| 快捷栏/背包 | 给 401 个白眼后：4 格快捷栏各 99 个，背包第 1 格 5 个；背包 UI 12 格、当前占 1 格，badge `1 / 12`；点击背包格成功移入当前快捷栏（快捷栏 98+1 → 99，背包 5→4） |
| 白眼 | 按 R 消耗 1 个并生效；HUD 显示 `白眼 · 透视 30s`；标记数 core 3 / door 14 / evac 4 / building 9 / total 30，`depthTestOff=true`；30s 到期后 active=false、visible=false、HUD 隐藏；`setXrayRemaining(1)` 后自动到期 |
| 新宝箱 | 通过 E 打开新增的西北封闭军械室宝箱（[30.0, 71.2]）并拿到战利品；东南宝箱位于 [63.0, 20.8]。 |
| 封闭军械室 | 8 段新增石墙（每室 4 段，8 段视觉均为 `SealedArmoryWalls` 且加入拾取遮挡）；`SEALED_COLLISION`：每室 4 条封闭边 `canStand=false`、闸门关闭 `canStand=false`、调用开门后 `doorOpened=true`、`doorOpenCanStand=true`；`SEALED_ROOMS` 的 S06/S07 初始 doorOpen=false。`sealed_room_access_check.json` 四项 verdict 全为 true（仅门洞保留、关闭时不可达、打开后可达、其它宝箱仍可达）。新截图 [game_qa_17_sealed_armory.png](game_qa_17_sealed_armory.png) |
| 夜间照明 | background #04070d、FogExp2 density 0.015、hemi 0.34、sun 0.95、fill 0.12、玩家短程光 18/22、12 盏火炬局部光；截图 [game_qa_14_torch.png](game_qa_14_torch.png)、[game_qa_01_start.png](game_qa_01_start.png) |
| 角色档案接入 | 游戏页与角色预览加载 `DaniaTripo_Game_v4_1_HQ.glb`；角色预设 QA 另证实可切换到示例机器人、隐藏武器框、无 attack 动画，并叠加保存涂装（见角色预览 QA） |
| 有头 Pointer Lock / Alt / Esc | 通过：点击 Canvas 后 pointerLocked=true；鼠标移动改变 yaw（0 → -0.52）；按住 Alt → altCursor=true、pointerLocked=false；松开 Alt → 重新锁定；Esc → 暂停菜单；Esc 再次按下 → 恢复游戏。日志 [controls_headed_cdp_qa_log.txt](controls_headed_cdp_qa_log.txt) |
| 无头控制 QA | 无头/无焦点环境不会授予 Pointer Lock；页面按浏览器规范显示“点击画面锁定鼠标”提示，其它设置/菜单检查通过。日志 [controls_cdp_qa_log.txt](controls_cdp_qa_log.txt) |
| 全屏设置流程 | 有头测试：localStorage 设 fullscreen 后加载游戏，首页点击 → `document.fullscreenElement=HTML`、事件 entered；退出全屏后设置自动回到 windowed（事件 left）；0 issues。日志 [fullscreen_cdp_qa_log.txt](fullscreen_cdp_qa_log.txt) |
| 说明 | 在 fullscreen 模式，若浏览器把同一手势用于全屏切换会拒绝同时的 Pointer Lock；页面提示再次点击画面即可。窗口模式下点击一次即可获得锁定（有头 Pointer Lock 测试通过）。 |
| 新截图 | [3×4 背包](game_qa_11_backpack.png)、[白眼透视 HUD](game_qa_15_whiteeye.png)、[准星按键提示](game_qa_16_aim_prompt.png)、[暂停操作页](controls_headed_qa_03_pause_menu.png)、[窗口模式设置](controls_headed_qa_05_start_settings_window.png) |

> 另：角色预设 QA（`characters_cdp_qa.mjs`）从 2026-12-22 起覆盖保存/选择/刷新/游戏加载并叠加涂装，见 [QA_REPORT_CharacterPreview_v1.md](QA_REPORT_CharacterPreview_v1.md)；v4.1 动作回读见 [QA_REPORT_v4_1_Animation.md](../dania-tripo/QA_REPORT_v4_1_Animation.md)。

## 上一轮结果（2026-12-21 v4 轮，保留作历史）

| 项目 | 结果 |
| --- | --- |
| 加载 / 资产 | 通过；`window.__ashenReady === true`，loader 隐藏，HUD 显示；页面 console 错误/警告 **0** |
| 可交互门读取 | 18 组 / 32 扇门扇全部找到，缺失 0 |
| 门碰撞 / E 开启 | 在扩域后 WD03 处被挡住（x≈59.18），按 E 后 `open=true`，可穿过进入匠坊院 |
| 核心收集 / 撤离 | 传送到核心与撤离点：3/3 核心、`extracting → won`，最终结算层出现 |
| 分数 / 倒计时 | HUD 初始分数 0、剩余 04:59；300 秒计时；倒数归零进入 lost 并出现失败层；重试后重新载入 |
| **Z 视角切换** | 按 Z 后 `viewMode='first'`、`body.view-first`、相机位于玩家眼高 1.62m、角色隐藏；再按恢复第三人称 |
| **左上距离 HUD** | `下一枚余烬核心 · 直线 68 m`；方向罗盘 DOM 已删除；随目标变为撤离门直线距离 |
| **真实鼠标拾取** | 点击投屏核心后 核心 0→1、分数 0→100、HUD 分数同步更新 |
| **宝箱** | 5 个：钟楼院/匠坊院/淬火井院/堆场院 + 高台；靠近钟楼院宝箱显示“E / 点击 · 开启宝箱”；按 E 后 `opened=true`、`lootGiven=true`、获得白眼 ×1；盖板打开、底部金光/光束出现；`game_qa_10_chest_glow.png` |
| **背包 / 快捷栏** | 按 2 选中第 2 格；按 B 进入 `inventory` 模式，行囊界面列出“白眼 ×1”；点击行囊道具成功移到第 2 格，按 B 返回游戏；1–4 切换选中槽位 |
| **武器框** | 左下角显示“当前武器 · 烬光法杖 · 法术 · 右手”，始终可见 |
| **楼梯 / 高台宝箱** | 从 Muster Yard 台阶底部按住 W 3.6s 后到达 (x≈136.09,z=-36.9,y=2.2)；高台宝箱在 y=2.2；按 E 后打开并获得第二枚白眼 |
| **建筑实体碰撞** | Muster Yard 地标前：起点 z=-35.2，向北走 2.3s 被挡在 z≈-37.877（`blocked=true`），未穿透建筑 |
| **环境** | 12 盏不参与拾取/碰撞的挂壁火炬，1152 片藤叶实例，13 个迷宫对象换上随机石墙贴图；`game_qa_14_torch.png` 可见火炬与暖色体积光 |
| 渲染规模（初始） | **294 draw calls、679,734 triangles**（含阴影 pass）、760 points；进入拾取/背包后的瞬时统计约为 377 draw calls。v3 LOD3 时代为 292 / 508,402；本轮 +2 calls 与约 +17.1 万 tris 来自 5 部件 Dania v4 HQ（LOD3→LOD0、双面阴影）与曲面藤叶（1152 片） |
| **Dania v4 HQ** | 游戏 `HERO_GLB_URL` 指向 `DaniaTripo_Game_v4_HQ.glb`；加载后 5 个 SkinnedMesh（头发/面部五官/身体/衣服/法杖）由 `setupHero` 正常蒙皮、缩放与动画播放；后续门/核心/楼梯/宝箱/撤离与失败流程不受影响；本页所有测试角色均为 v4 |
| Ch10 / Ch11 课程点 | 760 GPU 粒子 + 值噪声/FBM；程序化 Voronoi 石纹/藤叶；F 键触发 Cubic Bezier 法术（`spells=1`） |
| 暂停 / 法杖动作 | Esc paused → resume；F 键触发攻击并生成法术 |
| 设置持久化 | 设置页写入 `defaultView=first / sensitivity=1.5 / quality=balanced` 后刷新游戏：`viewMode="first"`、`body.view-first`、角色模型隐藏；设置已写入 `ashen.settings` |
| 角色模型 QA | v4 GLB 回读通过：5 mesh / 140,002 tris / 118 joints / 5 动作 / 3×4096 贴图 / 双面材质；见 [QA_REPORT_v4_Refine.md](../dania-tripo/QA_REPORT_v4_Refine.md) |
| 全图可达性 | 0.5m 网格 nav check：spawn、三枚核心、撤离点、五处宝箱、楼梯入口全部可达；`docs/game/maze_expanded_nav_check.json`；玩家无法穿入建筑 |

## 证据

- 日志：[game_cdp_qa_log.txt](game_cdp_qa_log.txt)（UTF-8）
- 角色预览日志：[characters_cdp_qa_log.txt](characters_cdp_qa_log.txt)
- 截图：
  - [开始大厅/HUD](game_qa_01_start.png)（分数、距离、武器框、四格快捷栏）
  - [开箱金光](game_qa_10_chest_glow.png)
  - [行囊/背包](game_qa_11_backpack.png)
  - [第一人称视角](game_qa_12_view_first.png)
  - [楼梯高台与高台宝箱](game_qa_13_platform.png)
  - [挂壁火炬与体积光](game_qa_14_torch.png)
  - [鼠标拾取前](game_qa_08_pick_before.png) / [拾取后](game_qa_09_pick_after.png)
  - [撤离成功](game_qa_05_win.png) / [失败后重试相关](game_qa_07_lose.png)
  - 开始界面/角色预览见 [QA_REPORT_CharacterPreview_v1.md](QA_REPORT_CharacterPreview_v1.md)；v4 角色模型见 [QA_REPORT_v4_Refine.md](../dania-tripo/QA_REPORT_v4_Refine.md)
  - [v4 角色隔离上色验证](characters_qa_08_part_isolation.png)（120px 圆心在头发、40px 外脸部未上色）

## 说明与已知限制

- 为了把路线拉长后可玩，扩域版把 180s 倒计时调成 300s；该调整属于本次改造，不影响核心/门/分数机制。
- 扩域是运行时对整座 v2 迷宫等比放大（XZ×2、Y×1.4），源 GLB 和布局 JSON 未改；专属 `/maze/` 预览仍是 v2 比例。后续如只希望道路变宽、门/建筑保持原尺寸，需要在生成器/Blender 中重新按道路宽度建模。
- 当前“白眼”没有使用效果；宝箱随机只从当前战利品表（仅白眼）抽取，战利品表已预留 weight 扩展。
- 楼梯的地面高度使用连续坡道函数，台阶视觉为阶梯；相机和目标高度跟随玩家脚底高度。
- 火把为运行时视觉装饰，点光源数量为 12；无碰撞、不可拾取；体积光通过加性光锥/光晕实现。
- 本页游戏 QA 针对本地源目录（8123）执行；发布前在对应 GitHub Pages 构建完成后还要核对静态资源存在。
- Dania v4 为 LOD0 级几何，初始三角面上升至约 68 万（含阴影）；低端集显建议使用均衡画质。v4 未重导 FBX/引擎。

