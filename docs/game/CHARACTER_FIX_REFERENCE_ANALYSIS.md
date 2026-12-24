# Reference Analysis — 菲八 / 糯糯 侧面与背面修复（2026-12-22）

**Reference:** 用户提供的两张手机截图（菲八：黄发白帽；糯糯：薄荷发红衣），各含正面 / 侧面 / 背面三视图。项目内裁切参考：`tools/dania-tripo/character_refs/{blonde,mint}_ref_{front,side,back,panel}.png`。
**Existing files:** `tools/character-base/chibi_*_final.blend`、`game/assets/models/characters/{blonde,mint,ram}.glb`、`tools/dania-tripo/chibi/*/raw/*_tripo.glb`。
**Target:** 游戏内可操控角色（基础骨骼 23 骨，Idle/Walk/Run），面向浏览器与角色预览。
**Match goal:** 以三视图参考为准，修复侧面/背面贴图与几何，使其接近参考的轮廓、发型层次与色彩分区；正面的既有优点保持；牛马模型按“建模没问题”只更名并接入。

> **执行结果（2026-12-22）：** 糯糯采用纠正的 front/left/back/right 四视图重新生成；菲八保留原模型并做右侧贴图镜像修复 + 长发壳层 head 绑定（未重生成）；牛马仅更名。最终检查、证据与已知限制见 [QA_REPORT_CharacterFix_v1.md](QA_REPORT_CharacterFix_v1.md)。

## 1. Subject Identification
- **Type:** Q 版（2–2.5 头身）可操控角色 / 挂件式发型与服装。
- **Style:** 扁平动漫/赛璐璐，高饱和色块、粗深色描边；游戏内为写实材质贴图由 Tripo 生成，需在深色夜景中可辨认。
- **Forward axis:** 参考与最终游戏坐标约定以角色正面为前；基础骨架在 Blender 中正面 -Y，Tripo 原模型为 +X，再绕 Z 旋转 -90° 对齐。
- **Scale:** 游戏内约 1.8m（基础骨骼高度），Q 版比例。

## 2. Silhouette & Proportions
### 菲八 (yellow hair)
- 大白色宽檐帽，帽冠有紫色锯齿带；帽檐明显宽于头部，侧面帽檐前后伸出。
- 浅黄色直长发，大片后发垂到腰/裙摆，侧发在脸侧向内收；背面是完整发片，不应出现正脸。
- 白色钟形上衣、蓝色领结/领带、深色手套与腰部挂件；白袜上有灰黑色条纹，深色鞋。
- 侧面：头发盖住后脑与背部；衣服/手套的暗部应为材质阴影，不应是黑色破面。
### 糯糯 (red coat, mint hair)
- 极大的薄荷绿波浪长发，长度到裙摆，正面有厚刘海与两侧卷发；背面是层层波浪发片，发尾约在裙摆上方。
- 红色外套（白色领口/胸襟）+ 胸前大红蝴蝶结；袖口白色，裙摆红色 + 中央深色开口；深棕靴。
- 侧面：红色袖子与蝴蝶结侧面可见，脸侧为简洁轮廓，头发在背后形成卷曲发束。
- 背面：只应有薄荷发与下方红裙，不应出现眼睛、嘴或另一张正脸。
### 牛马 (ram police — reference not part of this fix)
- 深蓝公羊头，灰卷角，白色牛鼻/口鼻与脸颊，白警衬衫+红领带，黑裤/腰带；建模按用户确认保留。

## 3. Camera (match first)
- **Angle:** 三视图参考为近似正交的正面、侧面（脸朝侧方）、背面。
- **Lens feel:** 无透视畸变的平面立绘；项目渲染使用正交相机（`ORTHO`）。
- **Subject fill:** 角色占画面高度约 80–90%。
- **Planned setup:** `CAM_Front / CAM_Left / CAM_Back / CAM_Right`，绕基础骨架目标点 (0,0,0.92) 做 0/90/180/270° 正交拍摄，ortho_scale 2.15；另加 3/4 视角用于最终验证。

## 4. Lighting
- **Key light:** 参考为均匀白色动漫平光；项目验证渲染使用暗蓝灰背景+柔和三点光以匹配游戏夜景可读性。
- **Fill:** 高，阴影不过暗，确保侧面黑色破面/塌陷明显可检查。
- **Rim/back:** 弱轮廓光；主要用于检查头发与背面完整性。
- **Planned lights:** 柔和主光 + 轮廓光；中性灰蓝背景。

## 5. Color Palette (approx hex)
| Role | 菲八 | 糯糯 | 牛马 |
| --- | --- | --- | --- |
| Hair main | #F3E3A1 | #B8E3DD | #3F4B63 |
| Hair shadow | #D8C37F | #8EC7C2 | #2C3448 |
| Cloth light | #F2F2F2 | #F4F0EB | #EFEDE6 |
| Cloth accent | #6CA7DB (tie) | #D9353A (coat/bow) | #C93E2F (tie) |
| Cloth shadow | #77777D | #A51F25 | #23262D |
| Hat/band | #FAFAF8 / #3B2A63 | — | — |
| Boots/soles | #27272B | #3A2F2B | #24272D |
| Skin | #FCEBDD | #FBEAE1 | #F0EEE6 (muzzle) |
| Eye | 紫 #A57DC9 / #5B3E83 | 红 #D85A5D / #EFA9A6 | 黑点 |

## 6. Materials
- **Surface types:** 动漫赛璐璐角色；头发、布料、皮肤以哑光/柔和高光为主。
- **Roughness range:** 布料头发低-中高粗糙；眼睛高光材质。
- **Weathering:** 无；不应出现黑色脏块、熔化或材质丢失。
- **Unique shaders:** 无特殊发光；发光/眼睛高光由贴图表现。

## 7. Hero Features (must include)
- [x] 菲八：宽檐帽紫色锯齿带、左右发夹（蓝花/深色饰件）、蓝领带、白上衣、条纹袜、完整后发片。
- [x] 糯糯：薄荷长波浪发、胸前红蝴蝶结、红白外套/白袖口、红裙、深色靴、背面无脸。
- [x] 牛马：羊角、白色口鼻、警服红领带、徽章/肩章。

## 8. Gap vs Current Scene
| Area | Reference | Current (user report / baseline) | Priority |
| --- | --- | --- | --- |
| 菲八 侧面 | 头发连续、服装材质平整 | 贴图如融化、部分塌陷；侧面有黑块 | P0 |
| 菲八 背面 | 完整浅黄后发片，无脸 | 待基线渲染确认（可能同样有融化/塌陷） | P0 |
| 糯糯 正面 | 一张正脸，外套/红蝴蝶结 | 正面可用 | P1 |
| 糯糯 背面 | 只有薄荷长发与红裙 | 出现另一张正脸（错误双面） | P0 |
| 糯糯 侧面 | 正常侧脸+卷发+红袖 | 形状异常、难以描述 | P0 |
| 牛马 | 参考三视图 | 用户确认建模无问题；仅更名和接入 | P2 |

## 9. Active Skills
1. blender-director
2. character-artist / chibi-style
3. uv-workflow + texture-workflow
4. rigging / animation
5. qa-review / visual-match-checklist / export-pipeline

## 10. MCP/CLI Phase Plan
1. 基线：打开 final blends，输出正交 0/90/180/270° 与 3/4 视角（Idle），记录当前破损；同时检查 Tripo raw 和 rigged 状态，区分源模型问题 vs 绑定/权重/朝向问题。
2. 诊断：检查 UV 岛、面朝向/normals、是否有重复脸部三角形、贴图内容在背面的映射、权重是否把后发/帽子拉塌、材质是否有黑色区域。
3. 修复：根据根因选择 (a) 修复 UV/贴图/权重/normals；和/或 (b) 用正确朝向的三视图重新生成原始模型后重走拟合→重定向→权重→导出；优先保留 23 骨 Ashen Base Rig 与 Idle/Walk/Run。
4. 清理：合并重复/游离几何，检查非流形、法线、背面脸部；保留头发/服装层次。
5. 验证：四向+3/4 正交渲染并排参考；角色预览与游戏内旋转检查；更新角色名称。
6. 交付：导出 UL 压缩 GLB、更新注册表与卡片、跑 QA、截图、文档、站点与源码包。
