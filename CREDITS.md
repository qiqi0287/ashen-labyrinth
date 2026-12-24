# 第三方素材与许可

本工程运行时完全本地化，不依赖 CDN。当前主线涉及的第三方组件与素材如下。

## Three.js r187

- 用途：WebGL 渲染、glTF 加载、OrbitControls、RoomEnvironment、PMREM 环境贴图、SkeletonHelper、截图等。
- 位置：`vendor/three/`
- 版本：`three@0.187.0`（r187）
- 许可：MIT License
- 上游：<https://github.com/mrdoob/three.js>
- 许可全文：`vendor/three/LICENSE`
- 平台实际使用的官方模块：`examples/jsm/loaders/GLTFLoader.js`、`examples/jsm/controls/OrbitControls.js`、`examples/jsm/environments/RoomEnvironment.js`；其余随 Three.js 分发的加载器/解码器同属 MIT，当前主线未启用。

## 角色：达妮娅（Dania）Tripo 资产

- 生成方式：Tripo AI 3D 生成 API（multiview-to-model，模型版本 `v3.1-20260211`；语义拆件 `v2.0-20260430`）。
- 外观原型：《鸣潮》角色达妮娅；本工程为课程非商业同人二次创作，角色原设计权利归库洛游戏/其权利人，非官方发布或授权。
- 本工程后续处理：Blender 4.5.9 LTS 内拆件、头部/头发链骨权重、Clothes/武器/右手拆分、LOD、绑定、导出与 QA。具体参数与源文件见 `tools/dania-tripo/README.md` 和 `docs/dania-tripo/QA_REPORT_RigLOD_v2.md`。
- 参考素材：外观比对参考由用户提供/指定；本工程未打包官方模型或贴图文件。

## 迷宫《灰幕回廊》与游戏启动界面

- 迷宫布局、程序化贴图、Blender 模型/GLB、渲染与 QA 均为本工程生成（`tools/dania-maze/`）；未使用第三方模型或付费生成服务。
- 游戏启动界面（`game/`）与 Tripo Lab 界面/逻辑为本工程自制。
- 迷宫风格参考《移动迷宫》（The Maze Runner）的巨型迷宫/试炼氛围，不包含其影视/小说素材。

## Dania v4 HQ 精修（网页与角色预览）

- 在 v3 基础上改用 LOD0 级几何，拆分为头发 / 面部五官 / 身体 / 衣服 / 法杖 5 个 SkinnedMesh，材质设为 doubleSided；模型 QA 见 `docs/dania-tripo/QA_REPORT_v4_Refine.md`，说明见 `tools/dania-tripo/README_v4.md`。
- 源模型仍由 Tripo 生成并在 Blender 内修订，非商业同人课程项目使用。

## 角色预览示例机器人：RobotExpressive

- 来源：Three.js 官方示例模型 `examples/models/gltf/RobotExpressive/RobotExpressive.glb`。
- 作者：模型 Tomás Laulhé（Quaternius），修改 Don McCurdy（表情形变、FBX2GLTF 转码、合并材质等）。
- 许可：**CC0 1.0 Universal**（公共领域贡献）。
- 位置：`game/assets/models/RobotExpressive.glb`；说明：`game/assets/models/RobotExpressive-README.md`。
- 用途：角色预览页选择、贴图涂装，可作为游戏内玩家角色；也被用作演示怪物“示警机器人”的模型（3 个实例，无新增武器/技能动作）；没有法杖/技能动作。


## 怪物：希盲 Ximang 与希夷 Xiyi（v1.9.0 / v1.9.1 自制资产）

- 来源：项目内原创，由本地 Blender 4.5.9 的 Python 脚本程序化建模、绑骨、动作与贴图生成，未联网下载模型或调用外部生成服务；源文件与脚本在 `tools/monster-assets/`，最终运行时 GLB 在 `game/assets/models/monsters/ximang.glb` 与 `xiyi.glb`，18 张预览渲染在 `docs/game/monster_assets_preview/`。
- 希盲：15,336 tris / 26 骨 / 4 材质 + 4 张内嵌贴图；双眼完全被绷带环与越顶绷带蒙住，无视觉；动作 Idle / Walk / Run / Attack。希夷：9,600 tris / 17 骨 / 5 材质 + 3 张内嵌贴图（含 2 张 RGBA：透明幽灵长袍与其透明雾带）；近地悬浮；动作 Float / Drift / Loom / Dispel。v1.9.1 将长袍改为带斑驳 alpha 的半透明幽灵布并加入不透明兜帽内衬 `MAT_xiyi_void`，面部对比保留。
- 校验：两文件 glTF Validator 0 errors（各 1 个可接受的 `NODE_SKINNED_MESH_NON_ROOT` warning）；动作循环接缝与根位移 QA、Three.js GLTFLoader/无头 WebGL2 实测见 `tools/monster-assets/qa/` 与 `tools/monster-assets/README.md`。
- 许可：本工程自制，仅用于本项目课程展示与游戏运行；不包含第三方模型/贴图。

## 三名 Q 版新角色（菲八 / 糯糯 / 牛马）

- 来源：按用户提供的角色参考图，由 Tripo 多视图生成（初始脚本 `tools/dania-tripo/tripo_chibi_generate.py`，模型版本 `v3.1-20260211`）并保存在 `tools/dania-tripo/chibi/`。2026-12-22 修复糯糯时，使用纠正后的四视图（front/left/back/right）重新生成（`tripo_mint_v2_generate.py`，新原始模型 `chibi/mint/raw_v2/mint_tripo_v2.glb`）；菲八保留原生成模型。
- 本工程后续处理：Blender 4.5.9 内拟合到 Ashen Base Rig 的 Q 版骨架、重定向 Idle/Walk/Run、对齐朝向、导出与 QA；初始蒙皮权重使用 Tripo 自动绑骨服务（`tripo_chibi_rig.py` / `tripo_chibi_rig_many.py`）后映射回 23 根基础骨骼。修复轮中，重建后的糯糯通过 `transfer_tripo_weights_to_base.py` 的最近邻迁移使用既有绑定权重；菲八的长发壳层改为完整绑定到 head。最终游戏资产在 `game/assets/models/characters/{blonde,mint,ram}.glb`。
- 权利说明：参考图由用户提供；角色设计权利归原权利人。本工程仅作课程非商业展示，不包含官方模型/贴图，也不作商业发布。

## v1.12.0 角色专属技能资产（项目自制）

- **菲八「回旋礼帽」与牛马「蛮牛冲撞」**：基于前述三名 Q 版角色，在 Blender 4.5.9 内用项目脚本新增 `AN_Base_HatThrow`（36 帧 / 30 fps，右手 IK 到帽檐后前掷）与 `AN_Base_Charge`（21 帧 / 30 fps，在 Run 上叠加低头前倾）。脚本与源文件位于 `tools/character-base/`（`build_blonde_hatthrow_anim.py`、`build_ram_charge_anim.py`、`chibi_blonde_hatthrow.blend`、`chibi_ram_charge.blend` 等）；最终游戏 GLB 为 `game/assets/models/characters/blonde.glb`、`ram.glb`。
- **可投掷礼帽 `blonde_hat.glb`**：由项目内 `tools/character-base/build_blonde_hat_model.py` 程序化建模，帽带贴图由 `make_blonde_hat_band_texture.py` 生成，源文件 `tools/character-base/blonde_hat.blend` 与 `tools/character-base/textures/blonde_hat_band.png`。它是按角色头顶礼帽的外形、配色单独建模的同款复刻（并非角色网格的逐顶点复制），不使用外部模型、贴图、音频或付费生成服务。
- 礼帽回旋 / 敌人抛飞、牛马直线冲撞与统一 10 秒冷却的状态机、HUD 与自动化 QA 均为项目自制。相关权利说明沿用三名 Q 版角色章节：仅用于本项目课程非商业展示。

## 运行时程序化环境

- 不规则石材墙贴图（Voronoi 石纹）、藤蔓叶片/茎、火炬火焰/光晕/体积光贴图、宝箱及金纸光效，均由 `game/play/environment.js`、`game/play/play.js` 在浏览器内程序化生成，未引入外部环境模型或付费贴图。
- 灰幕回廊迷宫 v2 的 GLB/布局和 Dania v3 资产生成/验证记录保留在 `tools/`、`docs/`；网页扩域版在运行时对迷宫做 2× XZ / 1.4× Y 缩放，未修改源 GLB。

## 旧版本说明

旧 Character Lab（角色库预览台）及其 `DaniaChibi` / `LumiChibi` 演示资源已按用户指示在 2026-12-20 移入回收站，不再属于当前交付；其中的 `RobotExpressive` 已在本轮按用户要求重新作为角色预览示例机器人引入（CC0）。历史目录 `docs/dania-model`、`docs/dania-game-model`、`tools/chibi-lumi` 等记录的是更早的手工/程序化尝试，其中链接的旧资产已不在当前工程内。

## 怪物系统与程序化音频

- `game/play/monsters.js`（怪物状态机、扇形视野、听觉、幽灵 AI、2 秒视野记忆、32×32 网格 A* 寻路、随机出生、水泡禁锢）、`game/play/bubble.js`（水泡着色与爆发环）、`game/play/audio.js`（Web Audio / HTMLAudio 播放）与 `game/data/monsters.json`（三种怪物的名册、感知与刷新规则）均为本项目自制；`game/play/play.js` 负责手电筒、致盲、物品丢弃与交互噪声。
- 示警机器人使用 RobotExpressive（CC0）模型；希盲 / 希夷为项目自制的本地 Blender 模型（见上）。人物能力/数值为项目设计，不代表任何原作设定。
- `game/assets/audio/` 中 13 个短音效 WAV（锁定、追击循环、水泡施放、水泡困住、复活甲、脚步、开箱、拾取、使用、丢弃、开关门、手电筒）由 `tools/qa-tools/generate_audio_assets.py` 用 Python/NumPy 合成；另有 60 秒循环的全局氛围音乐《灰幕回廊 · 余烬长夜》（`ambient_grey_veil.wav`）由 `tools/qa-tools/generate_ambient_music.py` 用 NumPy 原创合成。除下面单独列出的血月事件 BGM 外，无外部录音、采样或音频素材；可使用 / 再生成。
- **抖音检索说明**：制作前在抖音 / 汽水音乐检索到猫七小闪电《疯宴：扭曲华尔兹》《血色迷雾：禁断仪式》等恐怖悬疑、扭曲华尔兹配乐，风格与氛围相符；但它们带有作者和平台版权，**没有被下载、打包或用于本站**。项目内 《余烬长夜》 是受这种气质启发而原创的旋律与录音。若未来取得具体曲目的授权，可直接替换 `game/assets/audio/ambient_grey_veil.wav`。

## 血月事件参考素材（2026-12-24，用户提供参考视频）

- 用户提供的抖音参考视频：作者 **子观木**，《很难想象仙不尊法令就得全灭 #全球死考 #系统 #仙不尊法令 #震撼 #二创》，视频 ID `7712341800820769728`（短链 <https://v.douyin.com/TBhSLkiuoVQ/>）。
- **天空人脸**：从该视频约 18–19 秒画面裁剪出云雾中巨脸的上半部（额、眼、鼻、两颊和锁链），裁掉水印与城市内容，并做透明留边、渐变 alpha 与边缘羽化，保存为 `game/assets/sky/blood_face.webp`（900×370 RGBA 源文件 `game/assets/sky/blood_face.png`）。最终版只显示上半脸，不再补画嘴和下颌。由 `nightSky.js` 在血月升至最高点后的巨脸渐现阶段使用；运行时不再叠加独立的局部云幕；遮脸与云层变薄使用夜空原有 `night_clouds.png`，巨脸作为云后纹理按显现进度从透明到不透明渐显，并经更强边缘渐隐、柔化、红色调和与一层低不透明度红色前景薄幕融合，不再以矩形贴图叠加。
- **事件 BGM**：从同一视频音轨剪出 0–26.2 秒，保存为 `game/assets/audio/blood_moon_bgm.mp3`，仅在血月事件期间循环播放并替换原 BGM。
- 版权归原作者、演奏者及平台所有；本项目仅在课程非商业展示范围内按用户提供的参考使用，未获得商业授权，不应独立再分发或作商业使用。

## 教程关

- `game/tutorial/` 的页面、样式、交互教学与 3D 攻击演示逻辑为本项目自制；模型使用已在角色/怪物章节列明的项目资源（`RobotExpressive.glb`、自研 `ximang.glb` 与 `xiyi.glb`），数据读取 `game/data/monsters.json`，未新增第三方音频、模型或代码依赖。
