# Ashen 通用基础建模（Ashen Base Rig）

这是项目全部后续角色复用的 23 骨通用人形基础。2026-12-22 起，它不再只是隐藏模板：**菲八、糯糯、牛马**三名 Q 版角色已经套用这套基础骨骼与 Idle / Walk / Run 动作，可在角色预览页与游戏内选择。2026-12-23 的 v1.8.1 修复了菲八 / 糯糯 4K 贴图中的正脸嘴型不对称，详见 [嘴型修复 QA](../../docs/game/QA_REPORT_CharacterMouthFix_v1.md)。

## 基础资产

- `AshenCharacterBase_v1.blend`：23 根骨骼的 A-pose 人体人偶、3 个循环动作、用于检查的相机/灯光。
- `AshenCharacterBase_v1.glb`：同一资产（1 mesh / 7124 tris / 23 joints / 3 actions，材质无贴图）。
- `AshenCharacterBase_v1_manifest.json`：骨骼/动作/面数检查记录。
- `renders/base_run_34_sheet.jpg`、`renders/base_run_side_sheet.jpg`：跑步动作检查图。
- `build_base_v1.py` / `render_base.py`：可复现的生成和渲染脚本。

## 骨骼（Blender 朝向：正面 -Y；glTF 标准 Y-up）

```
root
└─ hips
   ├─ spine_01 → spine_02 → chest → neck → head
   │                          ├─ L_clavicle → L_upperarm → L_lowerarm → L_hand
   │                          └─ R_clavicle → R_upperarm → R_lowerarm → R_hand
   ├─ L_thigh → L_shin → L_foot → L_toe
   └─ R_thigh → R_shin → R_foot → R_toe
```

- 23 骨，全部可变形；高约 1.80m，没有指骨、发链、布料/脸部附加骨。
- 动作：`AN_Base_Idle`（3s）、`AN_Base_Walk`（1s）、`AN_Base_Run`（0.667s，20 帧双步循环）。跑步动作有交替腿摆、抬膝、摆臂和躯干前倾/回转。

## 三名新角色的最终资产

| 角色 | 拟合/烘焙 blend | 最终游戏 GLB | 说明 |
| --- | --- | --- | --- |
| 菲八（内部 ID `blonde`） | `chibi_blonde_opt_final.blend` | `game/assets/models/characters/blonde.glb` | 约 25.7 MB，299,088 tris / 159,482 verts，4K，23 骨，3 个 `AN_Base_*` 动作；2026-12-23 正脸嘴型修复，2026-12-22/23 H3.1 四视图二次优化 |
| 糯糯（内部 ID `mint`） | `chibi_mint_opt_final.blend` | `game/assets/models/characters/mint.glb` | 约 23.5 MB，289,178 tris / 156,072 verts，4K，23 骨，3 个 `AN_Base_*` 动作；2026-12-23 正脸嘴型修复，2026-12-22/23 H3.5 四视图二次优化 |
| 牛马（内部 ID `ram`） | `chibi_ram_final.blend` | `game/assets/models/characters/ram.glb` | 约 24.7 MB，4K，23 骨，3 个 `AN_Base_*` 动作；几何与材质未改，仅更名 |

- **2026-12-23 正脸嘴型对称修复（v1.8.1）**：菲八 / 糯糯的最终 4K baseColor 嘴部以双眼中心为中线重绘为对称居中款式（菲八对称小张口、糯糯单弧微笑），并同步平滑 NormalGL / ORM 中的旧嘴浮雕与阴影；最终 GLB、静态头像与源 blend 已更新。可复现源纹理在 `tools/character-base/textures/mouthfix/{blonde,mint}_{basecolor.jpg,normal.png,orm.jpg}`。glTF Validator 0 errors / 1 已知 warning，浏览器 QA `ISSUES []`；详见 [QA_REPORT_CharacterMouthFix_v1.md](../../docs/game/QA_REPORT_CharacterMouthFix_v1.md) 与 [前后对照](../../docs/game/character_mouthfix_final/)。旧版 blend/GLB/头像在 `tools/character-base/pre_mouthfix_assets/`。
- **源码包说明**：发布源码包包含本 README、全部生产脚本、最终游戏 GLB、嘴型修复源纹理（`textures/mouthfix/`）与最终角色的动作检查图（本轮优化图在 `tools/character-base/chibi_opt_proof/`，上一轮在 `chibi_final_proof/`）；每个约 57 MB 的 `chibi_*_final.blend` / `chibi_*_opt_final.blend`、Tripo 原始生成/自动绑骨 GLB 以及拟合/重定向中间文件保留在工作目录，不重复打入 zip（体积原因）。
- 上一轮最终 blend（`chibi_blonde_final.blend`、`chibi_mint_final.blend`）与旧 GLB 备份（`pre_opt_assets/`）仍在工作目录，供历史对照。
- 模型本体来自 `tools/dania-tripo/chibi/<name>/raw/<name>_tripo.glb`（按用户提供的参考图多视图生成）。后续轮次的原始模型：糯糯修复版 `mint/raw_v2/mint_tripo_v2.glb`；本轮采用的菲八 `blonde/raw_v2_h31/blonde_tripo_v2_h31.glb`、糯糯 `mint/raw_v3/mint_tripo_v3.glb`；本轮弃用的菲八 H3.5 候选 `blonde/raw_v2/blonde_tripo_v2.glb`。旧模型保留在各自的 `old_v1/` 或对应目录。
- 三角面 28.9 万–29.9 万、1 个材质、3 张贴图，**三轮最终模型均为 4K**。三名角色在角色预览页与游戏中都可选择；游戏内新增角色的 HUD 仍会显示默认武器栏（当前没有法杖 / StaffAttack 动作）。

## 当前角色生产管线

1. **基础骨架拟合**：`import_chibi_to_base.py` 将 Tripo 网格规整到 1.80m、替换人偶、把 23 骨移动到 Q 版比例（含手臂自然下垂的 rest pose）。该脚本内置自动权重只是初始占位。
2. **基础动作重定向**：`retarget_base_actions_to_chibi.py` 保留 Ashen Base 的 Idle / Walk / Run 动作，但把动作以“相对 Idle 参考帧的世界空间旋转差”烘焙到 fitted rest 上；这解决了原 A-pose 动作在 Q 版下垂手臂上折叠、撕裂的问题。
3. **蒙皮权重来源**：在 Blender 中通过 `tripo_chibi_rig.py` / `tripo_chibi_rig_many.py` 调用 Tripo 自动绑骨（Mixamo 命名，25 积分/角色），得到对头发与大裙摆更稳定的权重。
4. **权重映射**：`transfer_tripo_weights_to_base.py` 把 Tripo 权重映射回 23 根基础骨骼（Mixamo 手指 / 末端骨骼并入 `*_hand` / `*_toe`，每顶点最多 4 个影响并归一化）。完全一致的顶点数沿用索引对应；当角色网格被重新生成、顶点数不一致时，脚本自动改用归一化空间的最近顶点迁移（2026-12-22 糯糯重建即用此路径）。最终模型仍使用 `ARM_AshenBase` 及其动作，而不是把 Tripo 骨架带进游戏。
   - 2026-12-22 修复补充：菲八把 37 个长发壳层（含发梢，头发颜色/皮肤颜色判定）整体绑定到 `head`，避免长发被手臂/手部权重拉塌；详见下文“修复记录”。
   - 2026-12-22/23 优化轮：两个新网格采用最近顶点权重迁移（零权重顶点均为 0）；菲八再做头发稳定化，159 个岛中选中 41 个、62,725 个顶点整体绑定 `head`。
5. **朝向对齐**：`orient_character_to_base.py` 把 Tripo 网格绕 Z 轴旋转 -90°（其正面 +X → 基础骨架正面 -Y），再落地/居中。
6. **导出与校验**：`render_and_export_new_character.py` 输出带贴图和 3 个动作的 GLB，并渲染 Idle / Run 检查图。最终 GLB 已在本机浏览器、角色预览和游戏内加载验证（见 `docs/game/QA_REPORT_CharacterFix_v1.md` 与 `docs/game/QA_REPORT_CharacterOpt_v1.md`）。

> 旧样机文件（`mint_base.blend`、`chibi_*_fitted.blend`、`chibi_*_retarget.blend`、`chibi_*_rigid.blend` 等）只保留为过程记录，不是最终角色；最终使用的是上表所列资产。

## 2026-12-22/23 四视图二次优化（当前最终）

- **视图推理**：菲八缺 right（left 镜像后去除蓝色发夹），糯糯缺 left（right 镜像）；脚本 `tools/dania-tripo/prepare_chibi_refs_inferred.py`，参考与推理证据见 `docs/game/CHARACTER_OPT_REFERENCE_V2.md` 与 `docs/game/character_opt_baseline/`。
- **生成选型**：H3.5 四视图（菲八 65 credits，结果因正面/背面中央接缝弃用；糯糯 65 credits，采用）+ 菲八 H3.1 四视图回退（60 credits，采用）；总 190 credits，余额 605→475→415。任务 ID 与日志在 `docs/game/QA_REPORT_CharacterOpt_v1.md`。
- **最终资产**：菲八 `game/assets/models/characters/blonde.glb`（26,269,580 B / 299,088 tris / 159,482 verts / 4K）；糯糯 `game/assets/models/characters/mint.glb`（24,344,268 B / 289,178 tris / 156,072 verts / 4K）。保留 23 骨 `ARM_AshenBase`、1 材质与 `AN_Base_Idle / Walk / Run`；头像同步更新；旧资产在 `pre_opt_assets/`。
- **QA**：`character_opt_new_characters_qa.mjs` 与 `character_opt_turnaround_qa.mjs` 均 exit 0、`ISSUES []`；两个最终 GLB glTF Validator 0 errors + 各 1 个已知 `NODE_SKINNED_MESH_NON_ROOT` warning。截图与四向图在 `docs/game/character_opt_*` 与 `docs/game/character_opt_final/`。
- **已知限制**：Run 动作下裙摆/发梢仍有旧版权重/基础动作带来的拉伸与破面；本轮没有重新自动绑骨，也没有重做基础动作。

## 直接复用

- 角色预览与游戏选择：`game/characters/characters.js` 的 `CHARACTERS`、`game/play/play.js` 的 `PLAYABLE_CHARACTERS`、`game/characters/presetStore.js` 的 `VALID` 列表已经包含 `blonde / mint / ram`。
- 如需新增角色，按上面的 1–6 步生产后，把 GLB 放到 `game/assets/models/characters/`，在角色预览与游戏两处注册即可；参考图中的角色名、预设涂装与缩略图会自动生成（首次选中/加载后）。
- `import_new_character.py` 仍是原始的可选确认脚本；真实生产请使用完整管线，自动权重仅作起点。

## 2026-12-22 角色修复记录（上一轮）

- **内部 ID 与显示名**：`blonde → 菲八`、`mint → 糯糯`、`ram → 牛马`。文件名、旧预设键和 QA 脚本继续使用 `blonde/mint/ram`，只改显示名；角色预览卡片、开始界面与游戏内 HUD 已同步。
- **菲八**：原模型四向几何一致，右侧贴图缺少右参考而发黑，且大量长发壳层被手臂/手部权重带动而在动作中塌陷。修复：
  - 采用颜色+连通壳层判定，把长发壳层整体绑定到 `head`（`docs/game/character_fix_baseline/blonde_hair_island_fix_log.txt`）；
  - 以左半身表面镜像采样右半身贴图并回填基础色图集，未改动 UV 布局（`tools/character-base/textures/blonde_basecolor_fixed_v3.png`，最终 blend 中已重指该贴图）；
  - 保留帽子/衣服的不对称细节与原有骨架动作。
- **糯糯**：原模型背面几何本身是重复正脸，侧面错乱。修复：
  - 输入纠正为四视图（front / left / back / right；原侧面参考是朝右的右视图，左视图由其镜像补齐），见 `tools/dania-tripo/chibi/mint/refs_v2/panel_4views.png`；
  - 使用 `tripo_mint_v2_generate.py` 重新生成（H3.1 多视图、标准几何/贴图），新原始模型 159,328 顶点、296,254 三角面；
  - 重新拟合骨架、重定向动作，并以 `transfer_tripo_weights_to_base.py` 的最近顶点模式迁移旧绑定权重；第二轮无预算再做自动绑骨，故权重源沿用原薄荷角色的自动绑骨结果；
  - 旧原始模型与新模型都保留（`raw_v2/` 与 `old_v1/`），以便对照；
  - 背面重复正脸消失，侧面轮廓正常。2K 贴图是本次标准贴图档的结果。
- **牛马**：素材未改，仅在角色预览、游戏 HUD、文档和头像上更名为牛马。
- **QA 证据**：`docs/game/QA_REPORT_CharacterFix_v1.md`、`docs/game/character_fix_baseline/`、`docs/game/character_fix_final/`、`docs/game/character_fix_*_qa_log.txt`；最新一轮见 `docs/game/QA_REPORT_CharacterOpt_v1.md`。
