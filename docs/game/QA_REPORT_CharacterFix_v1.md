# 角色修复 QA — 菲八 / 糯糯 / 牛马

日期：2026-12-22  
范围：三个“通用基础骨骼（Ashen Base Rig）”新角色的侧面/背面修复、三人官方命名与角色预览/游戏注册；不重做既有怪物、迷宫、道具与音频系统。

> **后续说明（2026-12-23）：** 本报告记录第一轮修复。菲八右侧镜像补绘的接缝问题已在第二轮通过重新生成解决；糯糯改为 H3.5 四视图与 4K 贴图。最新状态见 [QA_REPORT_CharacterOpt_v1.md](QA_REPORT_CharacterOpt_v1.md)。

## 结论

**通过，附已知限制（Ship with notes）。**

- **糯糯**（内部 ID \`mint\`，红色衣服）：已用纠正的 \`front / left / back / right\` 四视图重新生成。旧的“背面是第二张正脸、侧面畸形”问题消失；新模型正面、两侧、背面均正常。
- **菲八**（内部 ID \`blonde\`，黄色头发）：长发塌陷已修复（长发壳层绑定 \`head\`）；右侧大面积黑色/暗色贴图已用左侧表面镜像补绘。**仍有少量补绘接缝状纹理线**（见“已知限制”）。
- **牛马**（内部 ID \`ram\`，原羊角警员）：模型、贴图、骨骼与动作未改，只把显示名统一为“牛马”，并在开始页/角色预览/游戏内注册为可选角色。
- 浏览器内新角色专项 QA 与四向 turnaround QA 均 \`ISSUES []\`；三个最终 GLB 均通过 glTF Validator（0 errors，各 1 条与原版本相同的 \`NODE_SKINNED_MESH_NON_ROOT\` warning）。

内部 ID 继续使用 \`blonde / mint / ram\`，以兼容已有角色预设（IndexedDB）、\`localStorage\` 选择、GLB URL 与 QA 脚本；显示名改为 **菲八 / 糯糯 / 牛马**。官方名称与文件、ID 的对应关系：

| 显示名 | 内部 ID | 最终 GLB | 最终 blend |
| --- | --- | --- | --- |
| 菲八 | \`blonde\` | [blonde.glb](../../game/assets/models/characters/blonde.glb) | \`tools/character-base/chibi_blonde_final.blend\` |
| 糯糯 | \`mint\` | [mint.glb](../../game/assets/models/characters/mint.glb) | \`tools/character-base/chibi_mint_final.blend\` |
| 牛马 | \`ram\` | [ram.glb](../../game/assets/models/characters/ram.glb) | \`tools/character-base/chibi_ram_final.blend\` |

## 修复内容

### 菲八（blonde）

**原因**：最初用三视图（front / left / back）生成，没有右侧参考；模型四向几何本身一致，但右侧基础色贴图缺图/过暗。同时自动绑骨结果把大量长发壳层绑到手臂/手部骨骼，动作时被拉塌。

**处理**：

- 贴图：\`tools/character-base/repair_blonde_color_atlas.py\` 以右半身表面为输入，在镜像后的左半身表面取色，回填基础色图集的右侧暗部；不改 UV，保留原正常面与不对称细节。最终使用 \`--diff 0.1 --srcmax 0.9\`，输出 \`tools/character-base/textures/blonde_basecolor_fixed_v3.png\`。
- 权重：\`tools/character-base/stabilize_blonde_hair_islands.py\` 把 37 个长发壳层（头发颜色判定，含发梢）整体绑定到 \`head\`；修复前长发大面积由 \`R_upperarm / L_upperarm / hand\` 控制。
- 保留：23 骨基础骨架、\`AN_Base_Idle / Walk / Run\` 三个动作、正面造型与不对称发饰/衣饰。

**证据**：

- 修复前 / 后对比：[compare_blonde_before_after.jpg](character_fix_final/compare_blonde_before_after.jpg)
- 最终游戏 GLB 四向图：[final_blonde_sheet.jpg](character_fix_final/final_blonde_sheet.jpg)（原图 \`final_blonde_v0/v90/v180/v270.png\`）
- 修复前基线：[baseline_blonde_front.png](character_fix_baseline/baseline_blonde_front.png)、[baseline_blonde_right.png](character_fix_baseline/baseline_blonde_right.png)、[baseline_blonde_back.png](character_fix_baseline/baseline_blonde_back.png)
- 根因诊断：[sheet_diag_basecolor_blonde.png](character_fix_baseline/sheet_diag_basecolor_blonde.png)、[sheet_trip_raw_blonde.png](character_fix_baseline/sheet_trip_raw_blonde.png)、[blonde_hair_island_fix_log.txt](character_fix_baseline/blonde_hair_island_fix_log.txt)
- 浏览器四向：[characterfix_turn_blonde_sheet.jpg](characterfix_turn_blonde_sheet.jpg)（View 0~3，约每 90°）

### 糯糯（mint）

**原因**：最初三视图输入把“朝右”的侧面参考放进 \`left\` 槽，缺少真正的左视图，导致模型背面几何直接重复正面、侧面错乱。问题属于原始生成模型，不是权重映射造成。

**处理**：

- 输入：\`tools/dania-tripo/prepare_mint_refs_v2.py\` 归一化现有 front/side/back，并把“朝右”侧面镜像补成左视图，得到 [refs_v2 四视图面板](../../tools/dania-tripo/chibi/mint/refs_v2/panel_4views.png)。
- 生成：\`tools/dania-tripo/tripo_mint_v2_generate.py\`，H3.1 \`multiview-to-model\`（\`v3.1-20260211\`），标准几何、标准贴图、PBR；任务 \`cee43409-d61d-4365-80e8-e1b6404304f6\`，消耗 30 积分（余额 35 → 5）。
- 新原始模型：\`tools/dania-tripo/chibi/mint/raw_v2/mint_tripo_v2.glb\`；159,328 顶点 / 296,254 三角面 / 2048 贴图。旧模型保留在 \`old_v1/\`。
- 重新拟合基础骨架、重定向 \`AN_Base_Idle / Walk / Run\`；未再消费积分做自动绑骨，使用 \`transfer_tripo_weights_to_base.py\` 的最近顶点迁移沿用旧绑定权重，然后对齐朝向并导出。
- 头像：\`game/assets/characters/mint_avatar.png\` 已换成新模型的 Tripo 正面预览。

**证据**：

- 修复前 / 后对比：[compare_mint_before_after.jpg](character_fix_final/compare_mint_before_after.jpg)（背面由“第二张正脸”变成头发与红色衣摆）
- 最终游戏 GLB 四向图：[final_mint_sheet.jpg](character_fix_final/final_mint_sheet.jpg)
- 修复前基线：[baseline_mint_back.png](character_fix_baseline/baseline_mint_back.png)、[baseline_mint_left.png](character_fix_baseline/baseline_mint_left.png)
- 原始四向对照：[sheet_trip_raw_mint_v2.png](character_fix_baseline/sheet_trip_raw_mint_v2.png)
- 浏览器四向：[characterfix_turn_mint_sheet.jpg](characterfix_turn_mint_sheet.jpg)

### 牛马（ram）

**模型/权重/材质未改。** 三处注册与卡片显示名由“羊角警员”统一为“牛马”；头像仍为 \`game/assets/characters/ram_avatar.png\`。浏览器预览卡片与游戏内 \`PLAYABLE_CHARACTERS.ram\` 均显示“牛马”。

## 自动验证

- **GLB 结构校验**：\`node tools/qa-tools/validate_glb.mjs game/assets/models/characters/{blonde,mint,ram}.glb\`，见 [character_fix_gltf_validation.json](character_fix_gltf_validation.json)。结果：三个 GLB 均为 **0 errors / 1 warning**（\`NODE_SKINNED_MESH_NON_ROOT\`，继承自原角色绑定结构），\`animationCount=3\`、\`materials=1\`、\`hasSkins=true\`。
- **角色预览 + 游戏内加载 QA**：\`node tools/qa-tools/new_characters_qa.mjs\`，日志 [character_fix_new_characters_qa_log.txt](character_fix_new_characters_qa_log.txt)。5 张卡片顺序/ID 正常，显示名正确；\`LOAD / PREVIEW_VISIBLE\` 正常；游戏内分别加载 \`mint / blonde / ram\` 并读取到正确 \`name / label / AN_Base_*\` 动作；\`ISSUES []\`。截图：\`newchar_preview_blonde.png\`、\`newchar_preview_mint.png\`、\`newchar_preview_ram.png\` 等。
- **浏览器四向 QA**：\`node tools/qa-tools/character_turnaround_qa.mjs\`，日志 [character_fix_turnaround_qa_log.txt](character_fix_turnaround_qa_log.txt)。对三名角色各旋转约 90° 四次并截图，\`ISSUES []\`。
- **主流程回归 QA**：\`node tools/qa-tools/game_cdp_qa.mjs\`，日志 [character_fix_game_cdp_qa_log.txt](character_fix_game_cdp_qa_log.txt)。结果：**FINAL_ISSUES []**。
- **角色预览既有回归**：\`characters_cdp_qa.mjs\`（Dania/机器人基础功能）——见下文部署更新时补充。
- 角色预览/开始页/游戏 HUD 中的名字由代码里的 \`CHARACTERS\`、静态卡片和 \`PLAYABLE_CHARACTERS\` 同步更新；旧显示名只保留在历史 QA 日志与旧版资产备份中。

## 已知限制

1. **菲八右侧为本地镜像补绘**：原始参考没有右视图，右半身颜色是按左半身镜像推断的，且是在不重做 UV/不增加 Tripo 生成步骤的前提下补绘。大块黑色/暗色已消除，但右半身在近看时仍能看到少量补绘边界/纹理线；帽子与长发的局部明暗也与左侧不完全一致。若要把右侧做成与 Tripo 原生成质量一致，需要再以纠正四视图重生成菲八；当前 Tripo 余额仅 5 积分，不足以执行（标准四视图生成需 30 积分）。
2. **糯糯贴图分辨率为 2048**：为控制本轮积分消耗，重新生成时使用 H3.1 标准贴图档（2K），旧模型为 4K；形状、颜色与分件正确，但细节放大时清晰度低于旧版。
3. **动作表现不在本轮修复范围**：三个角色继续使用既有 23 骨基础骨架和 \`AN_Base_Idle / Walk / Run\`。其中 Run 动作在极端帧下仍可能让下装/长发出现拉伸（这是共享基础动作与角色权重体系的既有问题，本轮没有重做动作）。角色预览默认 Idle 与静态侧面/背面检查正常。
4. **历史 QA 文件保留原名**：\`docs/game/new_characters_qa_log.txt\`、旧版 QA 报告中的“金发礼帽 / 薄荷发少女 / 羊角警员”为当时记录；当前版本以本报告和新的 \`character_fix_*\` 日志为准。本轮只把工作目录/游戏/文档的官方显示名改为新名字，模型内部 ID 不变。

## 复现入口

- 根因分析：[CHARACTER_FIX_REFERENCE_ANALYSIS.md](CHARACTER_FIX_REFERENCE_ANALYSIS.md)
- 角色基础管线：[tools/character-base/README.md](../../tools/character-base/README.md)
- 生成记录：[tools/dania-tripo/chibi/README.md](../../tools/dania-tripo/chibi/README.md)
- 详细修复脚本：\`tools/character-base/\`（\`stabilize_blonde_hair_islands.py\`、\`repair_blonde_color_atlas.py\`、\`transfer_tripo_weights_to_base.py\` 等）与 \`tools/dania-tripo/\`（\`prepare_mint_refs_v2.py\`、\`tripo_mint_v2_generate.py\`）。
- 若复现菲八贴图修复：使用 v3 头发权重后的 blend 与 \`repair_blonde_color_atlas.py --diff 0.1 --srcmax 0.9 --image ... --out ...\`，然后运行 \`orient_character_to_base.py\` / \`render_and_export_new_character.py\`（在对应构建版本上）。

## 部署记录

- 本地 QA 服务器：\`http://127.0.0.1:8123/game/\`。
- GitHub Pages 与源码包：见本次提交/构建后的 \`github_pages_deploy_summary.json\`、\`github_release_update_summary.json\`，以及 [README](../../README.md) 的下载/在线游玩链接。发布前请以本报告与对应日志为准。

---

更新记录：
- 2026-12-22：首版角色修复 QA（本报告）。
