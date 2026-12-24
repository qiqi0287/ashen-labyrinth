# 角色预览与开始界面 QA（v2 — v4 精修 + 分区涂装工具）

> **2026-12-22 更新：** 角色列表新增菲八、糯糯、牛马三名 Q 版角色（共 5 张卡片，新角色按需加载并显示静态头像/实时缩略图）。三名角色随后经修复与统一命名：菲八（黄色头发）、糯糯（红色衣服）、牛马；最终验证见 [QA_REPORT_CharacterFix_v1.md](QA_REPORT_CharacterFix_v1.md)、`character_fix_new_characters_qa_log.txt` 与 `character_fix_turnaround_qa_log.txt`。下文为 Dania/机器人两角色时期的历史记录。

日期：2026-12-21（v4） / 2026-12-22（v4.1 + 预设/选择）  
入口：`/game/characters/` 与开始页 `/game/`；测试脚本：`tools/qa-tools/characters_cdp_qa.mjs`（Edge headless + CDP）。  
测试方式：最新完整运行针对本地源目录（Edge headless + CDP），游戏角色页面使用 `?qa` 跳过 Pointer Lock；旧一轮曾针对部署包本地副本验证。最新公网部署 `16c85f4`。真实 CDP 鼠标事件 + DOM 按钮点击 + 页面内调试 API 采样；测试中的 idle 动画通过 `window.__characters.setPaused(true)` 暂停，保证屏幕坐标与 UV 采样可重复，测试结束后恢复。  
模型 QA：[QA_REPORT_v4_Refine.md](../dania-tripo/QA_REPORT_v4_Refine.md)；角色说明：[README_v4.md](../../tools/dania-tripo/README_v4.md)。


> 2026-12-22 最新一轮地图/门禁/宝箱/战利品修复完成后再次运行角色 QA：仍为 **ISSUES []**。

## 2026-12-22 角色预设保存、选择与游戏角色 QA（最新）

脚本：`tools/qa-tools/characters_cdp_qa.mjs`（Edge headless/CDP，角色页 + 进入游戏页）。最新日志：[characters_cdp_qa_log.txt](characters_cdp_qa_log.txt)；测试期间无 console error/warning。**0 issues**。

| 项目 | 结果 |
| --- | --- |
| Dania v4.1 加载 | 通过；五部位仍为 头发 / 面部五官 / 身体 / 衣服 / 法杖；v4.1 回读 5 mesh / 140,002 tris / 118 joints / 5 actions |
| 编辑工具回归 | 120px 圆心隔离、橡皮擦、撤回/恢复、圆形笔刷 28→120px、机器人球面 UV 涂装仍通过 |
| 保存 UI | 编辑界面右下角 **保存** 可见（列表时隐藏），列表右下角 **选择确定** 可见（编辑时隐藏）；底部**恢复原预设**按钮存在 |
| 保存预设 | 点击保存后 IndexedDB 记录 `dania` 有 1 个 overlay（衣服 `SM_DaniaTripo_Clothes_v4::0`）；状态 `presetDirty=false`、`savingPreset=false` |
| 未保存修改 | 保存后再“恢复原预设”并退出（未再次保存），工具自动还原到上次保存的衣物 overlay（paintedMaterials=1），presetDirty=false；列表重新展示已保存版本 |
| 选择确定 | 点击 Dania 的“选择确定”后 localStorage `ashen.selectedCharacter=dania`、提示文字“当前进入游戏角色：达妮娅”；机器人卡片显示“游戏角色”角标 |
| 机器人保存/选择 | 机器人涂装保存为 `robot` 的 overlay（`Torso_3::0`），选择确定后 localStorage=`robot`；卡片显示游戏角色角标 |
| 刷新预览 | 重新加载角色页后，Dania overlay 1 个、机器人 overlay 1 个自动加载；列表缩略图/3D 预览优先显示保存涂装 |
| 游戏加载机器人 | `window.__ashen.getCharacter()` → id=robot、weapon=false、presetOverlaysApplied=1；body class=character-robot；武器框 display=none；动画只有 Idle/Walking/Running，无 attack |
| 游戏加载 Dania | id=dania、weapon=true、presetOverlaysApplied=1；body class=character-dania；武器框 display=block；动画为 AN_Dania_Idle/Walk/Run/StaffAttack |
| 开始界面设置 | 新增窗口模式选择（windowed/fullscreen），默认 windowed；保存/恢复默认写入 localStorage |
| 新截图 | [保存预设](characters_qa_11_preset_saved.png)、[选择确定](characters_qa_12_confirm_dania.png)、[机器人预设保存](characters_qa_13_robot_preset_saved.png)、[刷新后预设](characters_qa_14_preset_reload.png)、[机器人进入游戏](characters_qa_15_game_robot.png)、[Dania 进入游戏并叠加涂装](characters_qa_16_game_dania_saved.png) |

> 说明：预设仅写入当前浏览器的 IndexedDB，不写回 GLB；退出时未保存的编辑会被还原。模型 QA 仍见 [QA_REPORT_v4_Refine.md](../dania-tripo/QA_REPORT_v4_Refine.md)，v4.1 动作见 [QA_REPORT_v4_1_Animation.md](../dania-tripo/QA_REPORT_v4_1_Animation.md)。

## v4 部件与工具的检查

| 项目 | 结果 |
| --- | --- |
| Dania v4 加载 | 通过；预览子标题显示 **Dania · Tripo v4 HQ · 5 部位**；`window.__characters.records()` 返回 5 个部件：**身体 / 衣服 / 面部五官 / 头发 / 法杖**，来自 `SM_DaniaTripo_*_v4` 的 extras |
| 工具条 | 四个按钮：**画笔、橡皮擦、撤回、恢复**；每个均有内联 SVG 图标（撤回/恢复为 U 形掉头箭头，左右相反）；四个按钮初始时撤回/恢复 disabled |
| 画笔范围 | Slider：min 6 / max 120 / 初始 28；输出 `28 px`；CSS cursor 在角色画布上为 `none`（由自定义圆环代替） |
| 圆形笔刷预览 | 鼠标移到角色上后 `#brush-cursor` 显示为 28×28px，圆心部位显示为“衣服”；滑块调到 120 后圆环实时变为 120×120px；圆环 `pointer-events:none`，不拦截笔画 |
| 圆心部位隔离 | 暂停动画后搜索屏幕点：中心点为**头发**，40px 处为**面部五官**（本次 `distance=40.0`，120px 画笔圆必然覆盖该点）。以头发为中心画一笔后：头发记录 overlay = RGBA(255,153,96,255)，面部 overlay = [0,0,0,0]，面部记录未创建贴图；`paintedMaterials=1`。**圆圈覆盖脸部但脸部未被上色** |
| 撤回 | 点击“撤回”按钮后：`undoDepth 1→0`、`redoDepth 0→1`；同一 UV 的头发 overlay 从橙色变回 [0,0,0,0]（合成贴图显示原始发色），面部仍未被涂彩；截图 `characters_qa_09_redo.png`（恢复后）、隔离截图 `characters_qa_08_part_isolation.png` |
| 恢复 | 点击“恢复”按钮后：`undoDepth 0→1`、`redoDepth 1→0`；同一 UV 的 overlay 恢复为 [255,153,96,255] |
| 橡皮擦 | 切换到橡皮擦后工具高亮，圆环变虚线；以同一 120px 圆擦除后头发 overlay = [0,0,0,0]，面部仍未涂色；工具状态 `tool="eraser"`、`undoDepth=2`；截图 `characters_qa_10_eraser.png` |
| 橡皮擦撤回 | 对橡皮擦动作点击撤回后 overlay 恢复为 [255,153,96,255]，证明擦除与涂色共用同一撤回栈 |
| 测试后复位 | 还原原始贴图后：`undoDepth=0`、`redoDepth=0`、`paintedMaterials=0`、`canvasCount=0`；画笔工具/28px 恢复 |
| 旧功能回归 | Dania 真实鼠标涂装、调色板、重置、退出、RobotExpressive 涂装（生成 UV）、缩略头像、双击进入、开始四键菜单、设置保存/恢复默认、开发者说明弹层全部通过；控制台 errors/warnings = **0** |
| 截图尺寸 | 1574×907（CDP 截图） |

## 实现要点（与检查对应）

- **部件拆分**：v4 GLB 的 5 个 mesh 各有 `paint_group` / `paint_label` extras；角色预览首次加载时为每个 mesh 克隆材质，使每个部件拥有独立的 CanvasTexture，因此 `paint`/`erase` 只修改命中记录。见 [v4 模型 QA](../dania-tripo/QA_REPORT_v4_Refine.md)。
- **圆心判定**：鼠标左键的 Raycaster 中心命中哪条记录，就只在那条记录上落笔；拖拽中圆心换到另一个部件时，上一部件的最后一次 UV 路径不会跨部件插值。圆圈仅作为画笔粗细可视化，外圈跨部件不会串色。
- **笔刷大小 = 屏幕圆直径**：由命中三角的三个顶点（含蒙皮/形态）投影到屏幕，结合三角形 UV 反推局部屏幕→UV 映射；按当前圆直径把径向渐变笔刷变换到 UV 画布。因此圆圈直径与 28→120px 设置一致。
- **橡皮擦**：在同一 overlay 层使用 `destination-out`，底层原始贴图保持不变；比“直接覆盖原图”更可靠。
- **撤回/恢复**：每次指针按下到抬起的笔画存为该部件 overlay 的脏矩形补丁；一个笔画可以跨部件（分别存补丁），撤回/恢复按反序应用；上限 24 步。`Ctrl+Z` / `Ctrl+Y`（以及 `Ctrl+Shift+Z`）与按钮共用同一栈。
- **图层结构**：每个部件记录拥有 base（原始色贴图或纯色）、overlay（透明涂装层）、composite（合成后给 material.map 的 CanvasTexture）；在脏矩形内重新合成，避免每笔重画全图。

## 证据

以下均已重新生成（v4）：

- [Dania v4 预览](characters_qa_01_dania.png)
- [示例机器人预览](characters_qa_02_robot.png)
- [角色界面/工具条](characters_qa_03_custom_dania.png)
- [角色涂装（旧回归）](characters_qa_04_custom_painted.png)
- [机器人涂装](characters_qa_04b_robot_painted.png)
- [开始界面四键](characters_qa_05_start_menu.png)
- [设置弹层](characters_qa_06_settings.png)
- [开发者说明弹层](characters_qa_07_devnotes.png)
- **[120px 圆心隔离：中心头发、40px 外脸部未上色](characters_qa_08_part_isolation.png)**
- [撤回后恢复](characters_qa_09_redo.png)
- [橡皮擦擦除](characters_qa_10_eraser.png)
- QA 日志：[characters_cdp_qa_log.txt](characters_cdp_qa_log.txt)（UTF-8）

## 已知限制

- **五官**：Tripo 原模型没有独立眼球/眼睑/口腔几何，五官贴在面部贴图上；因此“面部五官”与面部皮肤是同一部件，五官不是独立可上色对象。
- **发饰**：头带、翅形发饰、蝴蝶结（原模型归在头发区域）属于“头发”部件。
- 角色预览右側相机是自研轨道相机；涂装只保留在当前会话，不写回 GLB/Blend，刷新后恢复；机器人球面 UV 的接缝可能有轻微拉伸。
- 橡皮擦对原始贴图做软边恢复，但截图的最终判断仍受材质光照/贴图分辨率影响；QA 通过 overlay 的 RGBA 采样区分了“未涂”和“已擦除”。
- Dania 约 22.3MB、140,002 tris；RobotExpressive 约 0.46MB。首次加载需要一些时间；本轮没有重导 v4 FBX 或重跑引擎导入。
