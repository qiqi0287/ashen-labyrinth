# 菲八 / 糯糯正脸嘴型对称修复 QA 报告（Character Mouth Fix v1）

日期：2026-12-23（Asia/Shanghai）  
范围：角色预览与游戏内可选的 **菲八（`blonde`）**、**糯糯（`mint`）** 正面嘴型的对称修复、4K 贴图/最终 GLB/静态头像更新、回归验证与 v1.8.1 部署。  
相关：[角色二次优化 QA](QA_REPORT_CharacterOpt_v1.md)、[参考视图分析](CHARACTER_OPT_REFERENCE_V2.md)、[角色基础资产说明](../../tools/character-base/README.md)、[增量更新器 QA](QA_REPORT_IncrementalUpdater_v1.md)。

## 1. 结论

- 用户反馈的“菲八跟糯糯的正脸嘴都是歪的”属实：歪斜来自最终 4K `baseColor` 贴图本身，不是相机、姿态或 GLB 导出造成。
- 两个角色均已按参考图风格重新绘制对称、居中的正面嘴型：
  - 菲八：旧的不对称张口及其右侧嘴角已去除，改为约 58 × 38 px（1024 头部特写尺度）的对称小张口；该处原有脸颊光影折痕仍可见，但不属于嘴型。
  - 糯糯：旧的双弧 “ω” 嘴已去除，改为宽约 104 px 的单弧微笑。
- 同时平滑了旧嘴部区域的法线与 ORM 贴图，清除了仅修改 baseColor 时仍残留的旧嘴轮廓阴影。
- 保留 `ARM_AshenBase` 23 骨、单一材质、`AN_Base_Idle / Walk / Run` 三个动作、角色 ID/URL 与三角面/顶点数；4K 贴图和静态头像同步更新。
- 两个最终 GLB 通过 glTF Validator：**0 errors / 1 个已知的非根蒙皮网格 warning**；角色预览与游戏内浏览器 QA 均 **`ISSUES []`**。
- 本版作为 **v1.8.1** 发布（站点清单 label、Release tag 与源码包版本均为 v1.8.1）。

## 2. 问题根因

1. **生成贴图本身不对称**：两角色的嘴部只存在于 4K baseColor 图集，没有独立嘴部几何。原贴图中糯糯为左右两段高低不一的 “ω” 弧，整体中心相对双眼中心偏右；菲八为右高左低、上缘发黑的张口，并在其右侧另有一条嘴角折痕。
2. **UV 岛碎片化且嘴部跨度很小**：嘴部区域被 UV 接缝切开，直接在图集上按矩形修改容易误改相邻岛。最终采用相机 UV 通道把正面嘴部逐像素映射回 4K 贴图。
3. **UV 通道精度不足会产生网点**：初版使用 Eevee 导出半精度 UV（约 1/2048 步进）时，4K 贴图会漏掉隔行 texel，实际渲染中呈现网点并残留旧嘴。改用 Cycles 32-bit UV 通道后，贴图覆盖完整，修正才稳定生效。
4. **仅改 baseColor 不够**：旧嘴的浮雕/阴影还存在于 NormalGL 与 ORM 贴图；即使 baseColor 已换成皮肤，旧嘴弧仍会以阴影形式出现。最终同步在法线和 ORM 的同一嘴部遮罩内做平滑填充。
5. **静态头像仍是旧 Tripo 预览**：旧 `*_avatar.png` 保留了生成时的旧嘴型；已用修复后的模型重新渲染 512×512 透明底全身头像替换。

## 3. 处理方式

- **相机与中线**：使用 2048² 正面嘴部特写相机（正交 0.26 m），以双眼中心为中线取目标中心；头部特写中线分别为菲八 x≈494、糯糯 x≈512。
- **参考比例**：原参考正视图（1040 px 宽）与最终 1024 头部特写的眼距比例约为 2.2×；对应参考嘴宽约为菲八 55 px、糯糯 99 px，最终采用菲八 58 × 38 px、糯糯宽 104 px，比例接近参考。
- **旧嘴清除与新嘴绘制**：
  - 在屏幕空间对旧嘴、嘴角及右侧折痕区域做调和填充（harmonic inpaint），遮住旧嘴后再绘制新嘴。
  - 菲八：以深色描边 + 暗红填充的对称小张口，曲线与参考一致。
  - 糯糯：以单条深色曲线绘制的微笑，中心与嘴宽按参考和眼距对齐。
- **写回 4K 图集**：使用 Cycles 32-bit UV pass 将修改后的屏幕图像按最近 texel 累加写回；baseColor、NormalGL、ORM 三张图均以同一遮罩处理。法线/ORM 区域只做平滑填充，不添加新的嘴部浮雕。
- **导出与头像**：更新材质中的三张图像并打包到 blend，重新导出 GLB；头像用修复后的 blend 以 1024² 渲染后缩小到 512×512 RGBA PNG。

脚本与中间 UV 通道属于本地修复流程；最终可复现资产为 4K 贴图源文件、修复后 blend 与 GLB（见下）。旧版 blend/GLB/头像保存在 `tools/character-base/pre_mouthfix_assets/`。

## 4. 最终资产

| 角色 | 最终 GLB | 字节数 | 三角面 / 顶点 | 贴图/骨架/动作 | 静态头像 |
| --- | --- | ---: | --- | --- | --- |
| 菲八 `blonde` | `game/assets/models/characters/blonde.glb` | 25,655,416 B | 299,088 / 159,482 | 4K ×3；23 骨；Idle/Walk/Run | 重新渲染的 512×512 RGBA |
| 糯糯 `mint` | `game/assets/models/characters/mint.glb` | 23,533,840 B | 289,178 / 156,072 | 4K ×3；23 骨；Idle/Walk/Run | 重新渲染的 512×512 RGBA |

- 几何、权重和基础动作未改；GLB 中材质仍为 1、图像/纹理 3、动画 3。
- 源纹理：`tools/character-base/textures/mouthfix/blonde_{basecolor.jpg,normal.png,orm.jpg}` 与 `mint_{basecolor.jpg,normal.png,orm.jpg}`。
- 当前最终 blend：`tools/character-base/chibi_{blonde,mint}_opt_final.blend`（与 `chibi_{blonde,mint}_mouthfix.blend` 内容一致）；v1.8 原版备份在 `pre_mouthfix_assets/`。
- glTF Validator 日志：[blonde](character_opt_baseline/character_mouthfix_gltf_validation_blonde.txt)、[mint](character_opt_baseline/character_mouthfix_gltf_validation_mint.txt)。

## 5. 视觉与浏览器 QA

- 实际模型（替换三张贴图后，Blender Eevee 光照）前后对照：
  - [菲八嘴部前后对照](character_mouthfix_final/mouth_before_after_blonde.png)
  - [糯糯嘴部前后对照](character_mouthfix_final/mouth_before_after_mint.png)
  - 最终头部特写：[blonde](character_opt_baseline/facefix_blonde_v3_lit_head.png)、[mint](character_opt_baseline/facefix_mint_v3_lit_head.png)。
- 最终 GLB 的 0/90/180/270° 诊断 turnaround 在 `docs/game/character_mouthfix_final/`，例如 [blondemouth_v0.png](character_mouthfix_final/blondemouth_v0.png)、[mintmouth_v0.png](character_mouthfix_final/mintmouth_v0.png)；静态头像源文件为 `avatar_{blonde,mint}_1024.png`，游戏内 512×512 文件为 `game/assets/characters/{blonde,mint}_avatar.png`。
- 浏览器角色预览/游戏 QA 使用新脚本 `tools/qa-tools/character_mouthfix_new_characters_qa.mjs` 与 `character_mouthfix_turnaround_qa.mjs`（保留 v1.8 的 QA 证据不覆盖）。结果均为 exit 0、`ISSUES []`，5 名角色卡片、选择、加载、游戏内 Idle/Walk/Run 与移动测试通过；截图与日志在 `docs/game/character_mouthfix_*` 与 `character_mouthfix_new_characters_qa_log.txt`、`character_mouthfix_turnaround_qa_log.txt`。
  - [浏览器预览（菲八）](character_mouthfix_preview_blonde.png)
  - [浏览器预览（糯糯）](character_mouthfix_preview_mint.png)
  - [游戏内加载截图（糯糯）](character_mouthfix_game_mint_spawn.png)
- 静态头像文件已替换为修复后模型的 512×512 渲染；浏览器在模型加载后会以动态头部缩略图覆盖卡片头像。加载与角色选择 QA 通过。

## 6. 部署与版本

- **站点部署**：commit `1576e32db00724c3f3734d8cea542dc7fe4077c9`，Pages build=built；线上清单 `label = v1.8.1`、64 文件 / 181,716,748 B、generatedAt `2026-12-23T08:57:12.887Z`。
- **线上校验**：从公网下载的两个 GLB 字节数与 SHA-256 均和 manifest 一致（菲八 25,655,416 B / `4ca77042…`；糯糯 23,533,840 B / `00c0d32b…`）；线上 `game/README.md` 已包含 v1.8.1 正脸嘴型修复说明。
- **Release**：tag `v1.8.1`，源码包资产名仍为 `DaniaAshenLabyrinth_Game_Source_v1.zip`；包含本轮 QA、贴图源文件与更新后的 README。
- **更新器复验**：更新器代码本轮未改；站点部署后重新生成清单并重跑 `updater_core_qa.mjs`（12 项通过 / 0 failed）与 `updater_page_qa.mjs`（49 项通过 / 0 failed），页面显示清单 64 文件 / 173.30 MB / v1.8.1。详细记录见 [增量更新器 QA](QA_REPORT_IncrementalUpdater_v1.md) 与 `updater_core_qa_log.txt`、`updater_page_qa_log.txt`。

## 7. 已知限制

- 新嘴型是按参考风格绘制的平面 baseColor 图案；旧嘴区域的法线浮雕已平滑，没有为新嘴重做 3D 唇部浮雕。
- 菲八嘴右侧脸颊仍可见一处原有面部/光影折痕，但不属于嘴型或嘴角；未做更大范围的模型表面修改，以免破坏正面其他细节。
- v1.8 已知的 Run 动作下裙摆/发梢拉伸破面仍是既有局限，本轮未改网格、权重或动作。
- 最终 GLB 的字节数因贴图重新压缩/修改而变化，但三角面、顶点、骨骼与动作数量不变。
