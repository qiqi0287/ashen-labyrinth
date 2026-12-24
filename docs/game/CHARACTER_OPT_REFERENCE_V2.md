# Reference Analysis — 菲八 / 糯糯 第二轮优化（2026-12-22 / 23）

**Reference:** 用户提供的两张三视图手机截图：菲八（黄发白帽）与糯糯（薄荷发红衣），以及项目裁切文件 `tools/dania-tripo/character_refs/{blonde,mint}_ref_{front,side,back,panel}.png`。  
**Existing files:** `tools/character-base/chibi_blonde_final.blend`、`chibi_mint_final.blend`，`game/assets/models/characters/{blonde,mint}.glb`，旧生成 `tools/dania-tripo/chibi/blonde/raw/blonde_tripo.glb`、`.../mint/raw_v2/mint_tripo_v2.glb`。  
**Target:** 游戏内可操控角色 + 角色预览；保留 23 骨 `ARM_AshenBase` 和 `AN_Base_Idle / Walk / Run`。  
**Match goal:** 保持正面造型与 Q 版比例，补齐缺失侧的参考信息，消除已记录的右/左侧缺陷，并提高贴图与细节质量。

## 0. 本轮要解决的问题（来自 QA_REPORT_CharacterFix_v1）

| 角色 | 已知问题 | 本轮策略 |
| --- | --- | --- |
| 菲八 | 原始只有 front/left/back，右侧没有参考；右侧贴图为镜像补绘，仍有接缝纹理线；帽带后侧有破碎/缺口 | 推理右侧四视图，4 视图重新生成 H3.5 候选；若更优则重绑基础骨架 |
| 糯糯 | 上轮为省积分采用 standard 档，贴图 2K、细节弱；左侧参考由右侧镜像推理 | 沿用并复核推理的左侧视图；用 H3.5 detailed 四视图重新生成候选 |

## 1. 缺失视图推理（核心决策）

### 1.1 视角约定

- 正面：角色面向相机。
- 左侧：相机看到角色左侧，脸部在画面中朝左。
- 右侧：相机看到角色右侧，脸部在画面中朝右。
- 背面：相机看到角色背后。

项目的基础骨架正面为 Blender `-Y`；导出 GLB 时使用 glTF Y-up。

### 1.2 菲八：缺失的右侧视图

- 提供的 `blonde_ref_side.png` 中脸朝画面左，因此它是 **LEFT**，原始三视图缺 **RIGHT**。
- 直接镜像左侧会得到一个左右对称的右侧，这是本轮的推理基线；但正面/背面参考揭示了不对称细节：
  - 蓝色十字形发夹只出现在角色左侧（正面图的画面右侧、LEFT 侧视图可见）。
  - 角色右侧在正面图（画面左上方）和背面图（画面右侧帽檐下）表现为浅色/白色的帽带或蝴蝶结折片，没有蓝色十字发夹。
- 因此右侧视图按以下方式推理：
  1. 以 LEFT 视图为形体依据镜像得到右侧轮廓；
  2. 在镜像后的右侧视图中移除蓝色十字发夹，避免在角色右侧伪造一个不存在的蓝色发饰；
  3. 白色帽带折片的可见部分继续由正面/背面参考约束（不手绘到侧视图，交给多视图生成阶段结合）。
- 实现脚本：`tools/dania-tripo/prepare_chibi_refs_inferred.py`。发夹移除使用局部深色连通域 + 内部填充 + 扩散式补色，结果在帽子/头发区域没有留下明显色块。
- 输出四视图：`tools/dania-tripo/chibi/blonde/refs_v2/{front,left,back,right}.png` 与 `panel_4views.png`。
- 诊断图：`docs/game/character_opt_baseline/blonde_4view_inferred.png`；发夹移除掩膜与窗口：`blonde_pin_removal_mask.png`、`blonde_left_pin_removed_window.png`。

### 1.3 糯糯：缺失的左侧视图

- 提供的 `mint_ref_side.png` 中脸朝画面右，因此它是 **RIGHT**，原始三视图缺 **LEFT**。
- 糯糯的参考中胸前蝴蝶结、白色袖口、红裙与头发波浪大体左右对称，没有可辨认的单侧发饰；左侧按 RIGHT 视图镜像推理。
- 输出四视图：`tools/dania-tripo/chibi/mint/refs_v3/{front,left,back,right}.png` 与 `panel_4views.png`。
- 诊断图：`docs/game/character_opt_baseline/mint_4view_inferred.png`。

> 本轮没有使用生成式图像填补缺失视图；视图推理是可复现的确定性 2D 处理。真正的 3D 推测交给多视图重建模型。

## 2. Subject Identification

- **Type:** Q 版（约 2–2.5 头身）动漫角色，游戏内可操控 / 角色预览资产。
- **Style:** 扁平动漫/赛璐璐色块，粗黑轮廓；写实 PBR 贴图但颜色应服从参考。
- **Forward axis:** 角色正面朝向相机；基础骨骼面向 Blender `-Y`。
- **Scale:** 游戏内约 1.8 m；现有 Q 版骨架高度 1.8。

## 3. Silhouette & Proportions

### 菲八
- 大白色宽檐帽、帽冠紫色锯齿带；浅黄色长直发垂到腰/裙摆。
- 白色钟形上衣、蓝色领结/领带、深色手套与腰部挂件；白袜灰黑条纹、深色鞋。
- 不对称点：蓝色十字发夹只在左侧；右侧为浅色帽带/折片；长发在两侧形成大块垂直轮廓。

### 糯糯
- 极大薄荷绿波浪长发，长度到裙摆；厚刘海、两侧卷发、背后成束波浪。
- 红色外套 + 白色领口/胸襟 + 胸前大红蝴蝶结；白袖口；红裙中央深色开口；深棕靴。

## 4. Camera & Rendering Match

- 参考是近似正交的正面/侧面/背面立绘，无透视强缩短。
- 项目 QA 使用 Blender 正交相机、4 个水平方向（0/90/180/270°），以及 3/4 视角检查；最终对比以四向 turnaround 为主。
- 游戏预览为透视相机 + 环境光/月光；本轮验证同时检查 Blender 正交图与浏览器游戏/角色预览。

## 5. Color Palette（参考采样近似值）
| 角色 | 头发主色 | 头发阴影 | 布料主色 | 强调色 | 皮肤 | 眼睛 |
| --- | --- | --- | --- | --- | --- | --- |
| 菲八 | #F3E3A1 | #D8C37F | #F2F2F2 | 蓝 #6CA7DB / 紫 #3B2A63 / 紫 #A57DC9 | #FCEBDD | 紫 |
| 糯糯 | #B8E3DD | #8EC7C2 | 红 #D9353A / 白 #F4F0EB | 深棕 #3A2F2B | #FBEAE1 | 红 #D85A5D |

参考背景为纯白；作为 3D 生成输入时保留白底。

## 6. Materials

- **Surface types:** 动漫布料、头发、皮肤；高饱和色块，黑色描边；硬质帽檐、皮带、金属扣、鞋。
- **Roughness:** 布料/头发中高粗糙，皮肤柔和高光，眼睛高光由贴图表现；不希望出现金属全反射的塑料感。
- **Weathering:** 无，不应有脏污黑块或材质缺失。
- **Unique features:** 菲八的蓝色领结、帽带紫色锯齿、发光紫眼；糯糯的红蝴蝶结、白色袖口、红裙和薄荷波浪发。

## 7. Hero Features（本轮必须保持）
- [x] 菲八：宽檐白马帽、紫色锯齿带、长金发、蓝领结、白上衣、条纹袜、深色手套/鞋。
- [x] 糯糯：薄荷波浪长发、红蝴蝶结、红白外衣、白袖口、红裙、深棕靴。

## 8. Gap vs Current（本轮输入）

| Area | Reference | Current before this round | Priority |
| --- | --- | --- | --- |
| 菲八右侧 | 右侧没有蓝十字发夹；白色帽带折片在正面/背面可见；长发完整 | 右侧为镜像贴图补绘，存在接缝纹理线；帽带后侧有破碎 | P0 |
| 菲八背面 | 完整浅黄色后发；帽带均匀 | 帽带左后有破损、贴图不连续 | P0 |
| 糯糯细节 | 2K 贴图不够表现发丝和衣褶 | 标准档、2K 贴图偏糊；头发高光细节少 | P1 |
| 两侧 | 两侧结构连续，无重复正脸 | 糯糯两侧轮廓已正常，但右侧来源视图分辨率有限 | P1 |

## 9. Active Skills
1. `blender-director`
2. `character-artist` + `chibi-style`
3. `reference-image-match` / `references/reference-analysis-template`
4. `texture-workflow` / `rigging` / `asset-optimization` / `qa-review` / `export-pipeline`

## 10. Production Plan

1. **视图推理**：生成 4 视图参考（已完成，见第 1 节）。
2. **候选生成**：Tripo H3.5（`v3.5-20261108`）四视图生成，`geometry_quality=detailed`、`texture_quality=detailed`、`upscale=true`、`face_limit=300000`、`texture_alignment=original_image`；费用 2 × 65 = 130 credits。
3. **候选评估**：Blender 四向 turnaround + 3/4 视角，和参考及当前版本对比；记录优缺点。只替换更优候选。
4. **拟合**：`import_chibi_to_base.py` 归一化到 1.8m；`retarget_base_actions_to_chibi.py` 重定向 Idle/Walk/Run。
5. **权重**：优先用新 Tripo 绑骨结果迁移；评估 `Run` 帧的头发/裙摆是否拉伸；必要时修正（菲八长发的 head 绑定脚本）。
6. **导出与 QA**：GLB 验证、四向渲染、角色预览、游戏内加载；对比参考资料和游戏 HUD。
7. **交付**：替换前备份；更新头像（如需要）、QA 报告、角色资产文档、站点与源码包。

### 验收门槛
- 菲八右侧不再有明显蓝色/黑色镜像补绘带与帽带断裂；双眼、帽檐、发夹和领结保持；23 骨、3 个动作。
- 糯糯保持背面无脸、左右轮廓正常；发丝/衣褶细节不得低于旧版；23 骨、3 个动作。
- Tripo 自动绑骨/权重迁移后 Idle 与 Run 的头发/裙摆不出现明显塌陷或撕裂。
- GLB 通过 glTF Validator（0 errors）；浏览器角色预览与游戏内加载均正常。

---
更新记录：2026-12-22 创建本轮参考分析与缺失视图推理。
