# QA Report — v1.9.1 希夷半透明幽灵材质修订

日期：2026-12-23 · 项目：《灰幕回廊 · 余烬试炼》 · 版本：v1.9.1  
范围：为希夷（Xiyi）长袍增加可读的半透明幽灵质感；保留面具 / 眼缝 / 光环 / 雾尾对比和原有轮廓；不改变骨架、权重、动画、碰撞、AI 与数值。

## 1. 结论

**通过。** 希夷长袍现在为真实导出的 alpha BLEND 半透明材质，Three.js 运行时透明、双面且带自发光贴图，官方的 glTF Validator 0 errors；动画、AI 与怪物档案回归均通过。

| 检查 | 结果 |
| --- | --- |
| 官方 glTF Validator（xiyi.glb） | **0 errors** / 1 accepted warning / 2 infos；5 drawCalls / 5 materials |
| 动画数值 QA（glb_anim_qa.py） | **ANIM_QA PASS**，4 个动画、51 通道、接缝与根位移全部通过 |
| Three.js GLTFLoader 实测 | **PASS 15/15**；长袍与雾带均为 transparent + depthWrite=false |
| 怪物档案 QA（v19_monster_archive_qa.mjs） | **17/17 PASS**；档案加载材质 5 / 透明材质 2 |
| 怪物 AI QA（v19_monster_ai_qa.mjs） | **42/42 PASS**；新 GLB 下希夷悬浮、驱散、重生与致盲行为不变 |
| 预览渲染 | 已重新渲染静态四视图、四视图拼图与全部动画条 |

## 2. 美术修改

- **长袍 / 兜帽 / 袖 / 幡 / 破布**：`MAT_xiyi_robe` 改为 `alphaMode: "BLEND"`、双面（`doubleSided: true`），使用 `xiyi_robe.png` 的 RGBA alpha。alpha 由可平铺 FBM 噪声生成，范围 0.50–0.69（均值 0.63）；布面出现可透出内层袖片、雾尾与背景的云状斑驳，部分区域更像薄雾而非实体布料。外袍的 roughness 从 0.86 调至 0.82。
- **半透明自发光**：同一张 `xiyi_robe.png` 同时作为 `emissiveTexture`，`emissiveFactor = (0.30, 0.30, 0.30)`；褪色符文与布面纹理会微微自发光，在暗场景中保持可读。
- **暗部对比**：新增不透明 `MAT_xiyi_void`（极暗蓝黑、roughness 0.92），用于 `hood_void` 与左右 `eye_socket`。兜帽内部与眼窝仍保持暗色，半透明布料不会把面具 / 眼缝的对比洗掉。
- **保持不变**：`MAT_xiyi_spirit`（光环 / 发光眼缝 / 胸口灵印 / 鬼手 / 内臂）、`MAT_xiyi_mask`（骨白裂纹面具 / 纸符 / 光环骨节）、`MAT_xiyi_mist`（RGBA 雾带）只沿用原参数；网格拓扑、UV、顶点数、骨架、权重、动画时长均未改动。整体仍为单 skinned mesh：Ximang 4 个 primitive，Xiyi 由 4 增至 5 个 primitive。
- **数据**：9,600 tris / 17 骨 / 8,035 glTF POSITION / 3 张内嵌 PNG（robe 与 mist 为 RGBA）/ 5 材质 / 高 1.85 m。GLB 由 2,428,900 B 变为 **2,571,160 B**。

![希夷半透明幽灵长袍四视图](monster_assets_preview/xiyi_turnaround.png)

![Three.js GLTFLoader 实拍](xiyi_ghost_three_float.png)

## 3. Three.js / 引擎实测

- GLB 中 `MAT_xiyi_robe`: `alphaMode = "BLEND"`、`doubleSided = true`、baseColorTexture RGBA + emissiveTexture；`MAT_xiyi_void` 为不透明。
- Three.js `GLTFLoader` 运行时：`MeshStandardMaterial.transparent = true, opacity = 1, depthWrite = false, map.hasAlpha = true, side = THREE.DoubleSide, emissiveMap = true`；雾带同样 transparent / depthWrite=false。
- 5 个 primitive 均转换为 SkinnedMesh（17 骨），动画 `Float / Drift / Loom / Dispel` 可播放，clip 时长与旧版完全一致。
- 无 console error / warning；截图见 `tools/monster-assets/qa/three/`。
- Three.js QA 测试新增两条检查：`xiyi-robe-alphaMode-BLEND` 与 `xiyi-robe-transparent-mapHasAlpha-emissiveMap`（共 15 项）。

## 4. 验证与复现

```powershell
# 1. 贴图与模型（可复现）
& 'C:\Users\qiqi\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe' tools/monster-assets/texture_gen.py
& 'C:\Users\qiqi\AppData\Local\Temp\blender\portable\blender-4.5.9-windows-x64\blender.exe' -b --factory-startup --python tools/monster-assets/build_xiyi.py

# 2. 模型校验与 Three.js 实测
node tools/qa-tools/validate_glb.mjs game/assets/models/monsters/ximang.glb game/assets/models/monsters/xiyi.glb
& 'C:\Users\qiqi\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe' tools/monster-assets/qa/glb_anim_qa.py
node tools/monster-assets/qa/three_glb_qa.mjs

# 3. 游戏内回归
node tools/qa-tools/v19_monster_archive_qa.mjs
node tools/qa-tools/v19_monster_ai_qa.mjs

# 4. 最终预览
& 'C:\Users\qiqi\AppData\Local\Temp\blender\portable\blender-4.5.9-windows-x64\blender.exe' -b --factory-startup --python tools/monster-assets/render_previews.py -- --monster xiyi --quality final
& 'C:\Users\qiqi\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe' tools/monster-assets/compose_previews.py
```

- 贴图生成可重现：重跑后除 `xiyi_robe.png`（新增 alpha）与 `_contact.png`（预览总览）外，其他 6 张贴图 SHA-256 均未变化。
- 构建 / 渲染日志：`tools/monster-assets/qa/xiyi_build_log.txt`、`tools/monster-assets/qa/xiyi_final_render_log.txt`。
- 测试日志：`docs/game/v19_monster_ai_qa_log.txt`、`docs/game/v19_monster_archive_qa_log.txt`；Three.js 日志在 `tools/monster-assets/qa/three_qa_log.txt` 与 `tools/monster-assets/qa/three/three_qa_report.json`。截图：`docs/game/v19_qa_flashlight_xiyi.png`、`archive_qa_xiyi.png`。

## 5. 说明与可调项

- alpha 由贴图提供（不是 Principled 的常量 Alpha），因为 glTF 导出器在 baseColorTexture 存在时未导出常量 alpha 因子；使用 RGBA baseColorTexture 后，Three.js / Blender / GLB 三端一致。
- 目前透明度为中等强度：偶有较透的布面斑块，适合“幽灵布正在消散”的观感；如希望更实或更虚，只需调整 `texture_gen.py` 的 `alpha = np.clip(0.36 + 0.45 * n1, 0.50, 0.69)`，重新生成贴图并构建即可。自发光可调 `build_xiyi.py` 中 `emission_strength`（当前 0.30）。
- 透明长袍与雾带同为独立 primitive，无逐三角排序；GLTFLoader 使用 depthWrite=false，目前实拍未见严重排序穿帮；若以后增加泛光或透明后处理，可考虑 alphaHash。
- 不透明暗色内衬让兜帽内部保持暗度，因此不会像 uniform-alpha 方案那样出现“玻璃兜帽”。

## 6. 版本与部署

- 站点：<https://qiqi0287.github.io/ashen-labyrinth/>；Pages 部署提交 `b249570ec81427ff5e04285cc9118609e63b156f`，Pages build=**built**；站点文件 82 个 / 188,133,589 B（`docs/game/github_pages_deploy_summary.json`）。
- 线上清单：`/updater/manifest.json` 复核为 **label v1.9.1 / 74 文件 / 188,055,223 B**；线上 `game/assets/models/monsters/xiyi.glb` 为 2,571,160 B，下载内容 SHA-256 与清单一致。
- Release：tag **v1.9.1**（release id 494574505），源码包 `DaniaAshenLabyrinth_Game_Source_v1.zip` 为 **669,002,522 B**（asset id 928000663），SHA-256 `4b3d638f8d1288818e60620076e314ea4f8eb972dd2309899adff85055235012`。
- 开始界面、游戏页、怪物档案页、更新器页均返回 200。
