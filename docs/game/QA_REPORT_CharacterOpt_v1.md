# 菲八 / 糯糯二次优化 QA 报告（Character Opt v1）

日期：2026-12-22 至 2026-12-23（Asia/Shanghai）  
范围：角色预览与游戏内可选的 **菲八（`blonde`）**、**糯糯（`mint`）** 的参考视图补齐、模型/贴图更新、骨骼动作保留与回归验证。  
相关：[参考分析 CHARACTER_OPT_REFERENCE_V2.md](CHARACTER_OPT_REFERENCE_V2.md)、[上一轮 CharacterFix QA](QA_REPORT_CharacterFix_v1.md)、[角色基础资产说明](../../tools/character-base/README.md)。

> **2026-12-23 v1.8.1 后续修订：** 本报告中菲八 / 糯糯的正面嘴型、嘴部区域的 4K 贴图以及最终 GLB 字节数已被 [正脸嘴型修复 QA](QA_REPORT_CharacterMouthFix_v1.md) 更新；当前最终 GLB 为 25,655,416 B（blonde）/23,533,840 B（mint）。角色网格、三角面/顶点数、23 骨、单一材质、3 个动作以及参考视图生成结论仍然有效。

## 1. 结论

- 已按视图约定推理并补齐缺失侧面：菲八缺 **right**，糯糯缺 **left**；四视图推理面板分别在
  [blonde_4view_inferred.png](character_opt_baseline/blonde_4view_inferred.png) 与
  [mint_4view_inferred.png](character_opt_baseline/mint_4view_inferred.png)。
- 重新生成并采用了两套优化模型：**菲八采用 H3.1 四视图（无中缝）**，**糯糯采用 H3.5 四视图（4K 贴图）**。
  菲八的 H3.5 生成结果因正面/背面存在明显黑色竖向接缝，被作为弃用候选保留。
- 两个角色均保留 `ARM_AshenBase` 23 骨、`AN_Base_Idle / Walk / Run` 三个动作与 1 个材质；游戏内、角色预览、GLB 校验与浏览器 QA 通过。
- 本次优化共消耗 **190 Tripo credits**（605 → 475 → 415；以接口余额为准）；没有使用新的自动绑骨任务。
- 已知沿用限制：Run 动作下裙摆/发梢的拉伸与破面仍然存在，与上一版相同；本次没有重新绑定或重做基础动作。

## 2. 视图推理

| 角色 | 用户提供的侧面图 | 缺失视图 | 推理方式 |
| --- | --- | --- | --- |
| 菲八 | 朝画面左侧 | right | 以 left 镜像补出 right；使用暗色连通区域遮罩移除左视图中蓝色十字发夹，再做扩散式 inpaint，保留正面右侧帽子白色带环/发束 |
| 糯糯 | 朝画面右侧 | left | 以 right 镜像补出 left；角色发饰/服装两侧对称 |

实现脚本为 [prepare_chibi_refs_inferred.py](../../tools/dania-tripo/prepare_chibi_refs_inferred.py)，输出：

- `tools/dania-tripo/chibi/blonde/refs_v2/`
- `tools/dania-tripo/chibi/mint/refs_v3/`
- 各自 `panel_4views.png` 与推理视图 `front/left/back/right.png`

菲八发夹的正面证据：蓝色十字发夹只出现在角色自身左侧（画面右侧），角色右侧是白色帽檐折叠/带环。因此 right 视图必须去除发夹；遮罩与去除前后的窗口对照见
[blonde_pin_removal_mask.png](character_opt_baseline/blonde_pin_removal_mask.png) 与
[blonde_left_pin_removed_window.png](character_opt_baseline/blonde_left_pin_removed_window.png)。

## 3. 生成与选型

生成脚本：

- [tripo_chibi_optimize_generate.py](../../tools/dania-tripo/tripo_chibi_optimize_generate.py)（H3.5 四视图，两个角色）
- [tripo_blonde_h31_generate.py](../../tools/dania-tripo/tripo_blonde_h31_generate.py)（H3.1 四视图，菲八回退）

| 角色/候选 | Tripo 模型 | 费用 | 任务 ID | 结果 |
| --- | --- | ---: | --- | --- |
| 菲八（H3.5 四视图） | `v3.5-20261108` | 65 | `c0f7a333-f96c-4f49-ae7d-a0393cb90b4e` | **弃用**：正面/背面中央出现明显黑色竖向 UV 接缝 |
| 糯糯（H3.5 四视图） | `v3.5-20261108` | 65 | `bd3768d1-14aa-4350-b8e1-a17e97513b7b` | **采用** |
| 菲八（H3.1 四视图） | `v3.1-20260211` | 60 | `3eeb875a-e458-433b-be72-ba24b42681b0` | **采用** |

余额轨迹：605 → 475（H3.5 两个任务）→ 415（H3.1 菲八），合计 190。生成日志：
[character_opt_tripo_generate_log.txt](character_opt_tripo_generate_log.txt)、
[character_opt_blonde_h31_generate_log.txt](character_opt_blonde_h31_generate_log.txt)。

原始输出：

- H3.1 菲八：`tools/dania-tripo/chibi/blonde/raw_v2_h31/blonde_tripo_v2_h31.glb`（20,981,448 B，299,088 三角面 / 159,482 顶点，4K 贴图）
- H3.5 糯糯：`tools/dania-tripo/chibi/mint/raw_v3/mint_tripo_v3.glb`（19,165,252 B，289,178 三角面 / 156,072 顶点，4K 贴图）
- 弃用的 H3.5 菲八：`tools/dania-tripo/chibi/blonde/raw_v2/blonde_tripo_v2.glb`（20,329,592 B）

弃用原因证据（正面/背面接缝）：[raw_blonde_sheet.jpg](character_opt_baseline/raw_blonde_sheet.jpg)、
[character_opt_candidates/blondopt_sheet.jpg](character_opt_candidates/blondopt_sheet.jpg)。  
采用版本的最终四向渲染见 [character_opt_final](character_opt_final/)。

## 4. 最终资产

| 角色 | 最终 blend | 游戏 GLB | 大小 | 几何 / 贴图 | 动作 |
| --- | --- | --- | ---: | --- | --- |
| 菲八 | `tools/character-base/chibi_blonde_opt_final.blend` | `game/assets/models/characters/blonde.glb` | 26,269,580 B | 299,088 tris / 159,482 verts / 23 bones；4K | `AN_Base_Idle`, `AN_Base_Walk`, `AN_Base_Run` |
| 糯糯 | `tools/character-base/chibi_mint_opt_final.blend` | `game/assets/models/characters/mint.glb` | 24,344,268 B | 289,178 tris / 156,072 verts / 23 bones；4K | 同上 |

- 菲八旧版 36,072,604 B / 297,553 tris；糯糯旧版 18,308,552 B / 296,254 tris（2K 贴图）。新版保留内部 ID `blonde`、`mint` 与游戏 URL。
- 头像同步更新为本次 Tripo 预览：`game/assets/characters/blonde_avatar.png` (167,091 B) 与 `mint_avatar.png` (163,908 B)；候选头像副本在 [character_opt_candidates](character_opt_candidates/)。
- 旧游戏 GLB 与旧头像备份在 `tools/character-base/pre_opt_assets/`；旧最终 blend 仍保留在 `chibi_blonde_final.blend`、`chibi_mint_final.blend`，仅作历史对照。
- 导出与校验脚本沿用：
  - `import_chibi_to_base.py`
  - `retarget_base_actions_to_chibi.py`
  - `transfer_tripo_weights_to_base.py`
  - `stabilize_blonde_hair_islands.py`
  - `orient_character_to_base.py`
  - `render_and_export_new_character.py`
- 日志在 `docs/game/character_opt_baseline/`（`*_opt_1_fitted_log.txt` 至 `*_opt_*_export_log.txt`、`character_opt_gltf_validation.txt`）。

### 权重与动作

- 两个新网格均以归一化空间最近顶点迁移旧 Tripo 绑定权重：菲八源 158,579 / 目标 159,482 顶点，糯糯源 159,429 / 目标 156,072 顶点，**零权重顶点均为 0**。
- 菲八额外执行头发稳定化：159 个头发壳层岛中选中 41 个、62,725 个顶点整体绑定到 `head`，避免长发被手臂/手部权重拉塌。
- 三个基础动作均重新重定向到基础骨架；GLB 中动作为 3 个、皮肤为 1 个、关节 23 个。未引入 Tripo 骨架。

## 5. QA 结果

| 项目 | 结果 |
| --- | --- |
| glTF Validator（两个最终 GLB） | 0 errors，1 个已知 `NODE_SKINNED_MESH_NON_ROOT` warning |
| `character_opt_new_characters_qa.mjs`（预览 + 游戏内） | exit 0，`ISSUES []`，角色预览依次加载 blonde / mint / ram；游戏可进入、可移动，动作名仍为 `AN_Base_Idle / Walk / Run` |
| `character_opt_turnaround_qa.mjs`（浏览器四向预览） | exit 0，`ISSUES []` |
| 旧角色/其他角色回归 | 牛马模型与动作未改；Dania、Robot 未改；本轮的浏览器预览已加载全部卡片 |

日志：[character_opt_new_characters_qa_log.txt](character_opt_new_characters_qa_log.txt)、
[character_opt_turnaround_qa_log.txt](character_opt_turnaround_qa_log.txt)、
[character_opt_gltf_validation.txt](character_opt_baseline/character_opt_gltf_validation.txt)。

浏览器截图/四向对照：

- 预览：[菲八](character_opt_newchar_preview_blonde.png)、[糯糯](character_opt_newchar_preview_mint.png)
- 游戏内：[mint spawn](character_opt_newchar_game_mint_spawn.png)、[mint run](character_opt_newchar_game_mint_run.png)、[blonde](character_opt_newchar_game_blonde.png)
- 四向浏览器图：[character_opt_final](character_opt_final/)，含 `blonde_browser_turnaround.jpg`、`mint_browser_turnaround.jpg`

## 6. 已知限制

- **Run 动作变形**：两个新网格在 Run 的少数帧仍有裙摆/发梢拉伸或尖刺；旧版也有，且基础动作和最近顶点迁移方式未变。这是既有动作/权重能力限制，不是本轮新增回归。本次没有购买新的 Tripo 自动绑骨，也没有重做基础动作或裙摆权重。
- H3.5 菲八存在明显中央竖直接缝，故回退到 H3.1；H3.1 虽为较旧模型版本，但四向表面更干净。
- 缺失视图由确定性镜像与图像处理推断，未经过美术人工重绘；菲八的发夹不对称按正面证据处理，其余左右差异未凭空添加。
- 最终贴图保持 4K，网页加载体积相应提高；本轮游戏 QA 可正常载入。

## 7. 文件与复现

- 参考/推理：`tools/dania-tripo/prepare_chibi_refs_inferred.py`、`docs/game/CHARACTER_OPT_REFERENCE_V2.md`、`docs/game/character_opt_baseline/`
- 生成：`tools/dania-tripo/tripo_chibi_optimize_generate.py`、`tools/dania-tripo/tripo_blonde_h31_generate.py`
- 管线（Blender，绝对路径）：`import_chibi_to_base.py` → `retarget_base_actions_to_chibi.py` → `transfer_tripo_weights_to_base.py` →（菲八）`stabilize_blonde_hair_islands.py` → `orient_character_to_base.py` → `render_and_export_new_character.py`
- QA：`node tools/qa-tools/validate_glb.mjs <glb>`、`node tools/qa-tools/character_opt_new_characters_qa.mjs`、`node tools/qa-tools/character_opt_turnaround_qa.mjs`
- 对比图：[blonde_before_after.jpg](character_opt_final/blonde_before_after.jpg)、[mint_before_after.jpg](character_opt_final/mint_before_after.jpg)

## 8. 发布

v1.8 站点已部署：提交 `092ca77c4cde8d1103ba8e0f976a018791b0a0b7`，Pages build=built；线上 `/updater/manifest.json` 的 64 个文件中已包含优化后的 `blonde.glb`、`mint.glb` 与头像。站点与更新器安全修订合并发布为 **v1.8**。Release tag `v1.8`（release id 494185253）已发布，资产 `DaniaAshenLabyrinth_Game_Source_v1.zip` 为 484,445,933 B（资产 id 926515267，SHA-256 `7cb49170636e3c0635edacb6fbeb98fcdde5e7aa827b41b992f99873f03d067e`）。源码包与站点同批比对：**0 新增 / 0 更新 / 0 删除 / 64 一致**。发布记录：`docs/game/github_release_upload_log.txt`。
