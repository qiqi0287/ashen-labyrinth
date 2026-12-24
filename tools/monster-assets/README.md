# 怪物模型资产 · 希盲 Ximang / 希夷 Xiyi

《灰幕回廊 · 余烬试炼》的两位原创暗黑奇幻风格怪物。全部内容由本地 **Blender 4.5.9 LTS**（无界面脚本）+ Python(numpy/Pillow) 程序化生成：没有联网下载模型、没有调用付费生成服务、没有使用外部素材。

| 资产 | GLB（交付物） | 源 .blend | 生成脚本 |
|---|---|---|---|
| 希盲 Ximang | `game/assets/models/monsters/ximang.glb` | `tools/monster-assets/ximang.blend` | `build_ximang.py` |
| 希夷 Xiyi | `game/assets/models/monsters/xiyi.glb` | `tools/monster-assets/xiyi.blend` | `build_xiyi.py` |

共享库：`monster_lib.py`（几何基元 / 解析蒙皮 / 骨架 / 动画烘焙 / GLB 导出与后处理）；贴图：`texture_gen.py` → `textures/*.png`；预览：`render_previews.py` + `compose_previews.py`；QA：`qa/`。

---

## 1. 设计概念

### 1.1 希盲 Ximang —— 无眼、以听觉捕猎的缠绷带伏行者

- **轮廓 / 姿态**：2.05 m 的佝偻瘦长人形，脊柱前倾、头前伸、双膝常屈；手臂异常细长，指尖垂到膝下；手指与脚趾都带弯钩骨爪。跑动与攻击时前倾得像掠食动物。
- **唯一硬性要求——眼部完全被绷带蒙住**：模型中**没有制作任何眼球**。头部由 6 条相互叠压的绷带环带覆盖整个眼带（头部中上段，成品模型约 z≈1.84–1.99 m，分别带不同倾角与厚度，是实体叠层几何而非一块平面），外加 4 条交叉越过头顶的弧形绷带、后脑/颈后缠绕带；这些层叠绷带在正面与四分之三视角非常醒目。
- **下半张脸**：露出灰白皮肤的下颌、颧骨与一张裂开的暗色巨口，上排 7 颗、下排 6 颗长短不一的锯齿状獠牙（下颌有独立 `jaw` 骨骼，攻击时张口）。
- **身体**：灰白尸体肤色躯干上叠 6 条斜向/水平缠绕的脏绷带；肩、肘、腕、膝、踝与四肢均被缠带包裹并以绷带作为关节"球窝"，减少人偶关节感；上臂少量裸露灰皮肤，前臂与小腿几乎全缠。
- **衰老与装饰**：背脊 6 根骨刺、颈上骨牙项链、腰带骨符（4 件垂饰 + 骨结）、左手肩部一块破烂暗红披肩（1 条弧形披带 + 5 条破布条）、腰间 7 条破布腰裙。
- **绷带尾**：从后腰垂下 4 条绷带飘带 + 1 条暗红布条，沿 4 节 `tail_01..04` 骨骼摆动（Idle 中缓慢飘动）；后脑另有 3 条细绷带尾由 2 节 `headtail_01/02` 驱动。
- **配色**：骨白/灰褐脏绷带、灰蓝尸体皮肤、干血暗红破布、发黄骨饰——在低照度下靠浅色绷带与骨爪保持轮廓可读。

### 1.2 希夷 Xiyi —— 近地悬浮的古代灵魂体

- **一眼识别为"古代幽灵"**：破烂的深青蓝祭祀长袍 + 深兜帽，兜帽内悬着一张骨白开裂的古老面具（黑眼窝里是青色发光眼缝，额头有发光符文），两侧垂着纸符条；没有机械结构、没有盔甲与武器。
- **残破光环**：肩后一圈**断裂的青色发光环**（两段主弧 + 3 块碎片 + 5 颗骨节），由独立 `halo` 骨骼控制，可在动画中整圈旋转——提供最强的"古老灵体"剪影。
- **层级服饰**：兜帽外壳为带面部开口的开口壳体（双面半透明长袍材质）+ 立体滚边；宽大喇叭袖（袖口卷边、袖口破布）、前胸/背后长幡、肩部 9 条披肩破布、下摆 11 条破布、3 条拖地布尾。长袍贴图带可平铺的大尺度 alpha 斑驳（0.50–0.69），配合同纹理自发光，让布料在暗处像薄雾一样透光；兜帽内衬与眼窝另用不透明暗色 `MAT_xiyi_void` 保住面具的暗部对比。
- **下摆化雾**：长袍下摆以下由 **8 条 alpha BLEND 雾带**（`MAT_xiyi_mist`，RGBA 贴图 + 自发光贴图）螺旋收束到地面，底部铺开成薄雾；雾带在长袍内部被收拢，避免穿出袍面。
- **冷青蓝/骨白配色 + 自发光**：青色发光体（光环、眼缝、胸口灵印与 8 个印钉、鬼手、内臂）使用不含贴图的自发光 PBR 材质 `MAT_xiyi_spirit`；面具使用 `MAT_xiyi_mask`（带轻微自发光的骨白瓷质）；雾带为半透明自发光；长袍为双面 alpha BLEND、带 RGBA 织锦贴图与同纹理自发光的半透明幽灵布。整体是冷色幽灵但保留了暗部对比。
- **尺寸**：静止姿态下雾尾末端触地 z=0，断裂光环顶 z=1.85 m；`Float/Drift/Loom` 中骨盆抬高 0.05–0.10 m 并上下浮动，使整只幽灵离地悬浮。

---

## 2. 材质与贴图

所有贴图由 `texture_gen.py` 用 numpy + Pillow 程序化生成（固定随机种子，可重现），PNG 嵌入 GLB，全部为 2 的幂尺寸（1024/512），UV 映射由生成脚本直接给出（管状/带状/平面），使用 glTF 默认 REPEAT 采样器。材质只使用标准 metallic-roughness PBR（roughnessFactor + 可选 baseColorTexture + emissiveFactor/Texture），**不使用任何 glTF 扩展**（`extensionsUsed = []`）。无 normal / roughness / metallic 贴图。

### 希盲 Ximang（4 材质，4 张内嵌 PNG）

| 材质 | 贴图（尺寸） | roughness | 双面 | 用途 |
|---|---|---|---|---|
| `MAT_ximang_bandage` | `textures/ximang_bandage.png` 1024² | 0.88 | 否 | 所有绷带：缠绕带、头部绷带、绷带尾、掌/指/脚包裹 |
| `MAT_ximang_skin` | `textures/ximang_skin.png` 512² | 0.64 | 否 | 灰蓝尸体皮肤：躯干、上臂、大腿、手、脸颊/下颌 |
| `MAT_ximang_cloth` | `textures/ximang_cloth.png` 512² | 0.93 | 是 | 干血暗红破布：腰裙、肩披、破布尾、口鼻腔、腰带 |
| `MAT_ximang_bone` | `textures/ximang_bone.png` 512² | 0.50 | 否 | 牙齿、爪、背刺、骨饰与项链 |

绷带贴图包含平纹织纹、折痕明暗、灰泥/烟灰污渍与不规则干血斑；每条绷带/缠绕带使用由名称派生的确定性 UV 偏移（`uv_seed`），避免同一污渍在每个环带上重复出现。肤色贴图含青灰瘀斑与细静脉；骨贴图含裂纹与褐色浸染；布料贴图含粗织纹、磨损与污垢。

### 希夷 Xiyi（5 材质，3 张内嵌 PNG，5 个 glTF 纹理引用）

| 材质 | 贴图（尺寸） | roughness | 双面 | alphaMode | 说明 |
|---|---|---|---|---|---|
| `MAT_xiyi_robe` | `textures/xiyi_robe.png` 1024² RGBA | 0.82 | 是 | **BLEND** | 半透明幽灵布：深青蓝古织锦 + 褪色符文带 + 磨损；baseColorTexture 的 alpha 为 0.50–0.69 的大尺度可平铺斑驳，同一纹理作为 emissiveTexture（factor 0.30）；兜帽、长袍、袖、幡、破布 |
| `MAT_xiyi_spirit` | 无（纯因子） | 0.38 | 否 | OPAQUE | 青色自发光：baseColor (0.011, 0.126, 0.166)，emissiveFactor (0.066, 0.608, 0.776) |
| `MAT_xiyi_mask` | `textures/xiyi_mask.png` 512² | 0.42 | 否 | OPAQUE | 骨白瓷质面具/纸符/光环骨节；轻微自发光 emissiveFactor ≈ (0.051, 0.092, 0.105) |
| `MAT_xiyi_void` | 无（纯因子） | 0.92 | 否 | OPAQUE | 极暗蓝黑；兜帽内衬（`hood_void`）与眼窝（`eye_socket_L/R`），防止半透明长袍把面部对比洗掉 |
| `MAT_xiyi_mist` | `textures/xiyi_mist.png` 1024² RGBA | 0.55 | 否 | **BLEND** | 雾尾雾带；baseColorTexture 带 alpha，emissiveTexture 复用同一 RGB，emissiveFactor (0.85, 0.85, 0.85)；Blender 中 `blend_method='BLEND'` |

`xiyi_mist.png` 的 alpha 在雾带宽度方向（u）两端衰减到 0，在长度方向（v）是沿流向拉伸的絮状噪声，因此每条雾带边缘柔和、层叠半透明；glTF 中 `alphaMode: "BLEND"`、`doubleSided: false`（雾带本身是封闭的薄实体，单面渲染即可）。Three.js GLTFLoader 载入后该材质 `transparent=true, depthWrite=false`（已实测，见 §6）。

`xiyi_robe.png` 也已改为 RGBA：alpha 由可平铺 FBM 噪声生成，范围约 0.50–0.69（均值 0.63），透光处可见里层袖片、雾尾与背景；同一 RGB 通过 emissiveTexture（factor 0.30）让符文与布面微弱自发光。glTF 中 `MAT_xiyi_robe` 为 `alphaMode: "BLEND"`、`doubleSided: true`；Three.js 实测 `transparent=true, opacity=1, mapHasAlpha=true, depthWrite=false, emissiveMap=true, side=DoubleSide`。由于 alpha 来自贴图，导出 GLB 后不会丢失。

---

## 3. 骨架、蒙皮与动画

### 3.1 蒙皮方式

两只怪物均为**单个 skinned mesh + 一根 armature**：网格节点 `SM_Ximang` / `SM_Xiyi` 挂在 `ARM_Ximang` / `ARM_Xiyi` 之下，使用 Armature 修改器与顶点组权重；glTF 导出为蒙皮（`skins`，1 个 skin；Ximang 为 4 个 primitive，Xiyi 为 5 个 primitive，每个 primitive 对应一种材质）。**没有使用自动权重**：权重在生成时按部件解析赋予——肢体沿骨链渐变（2 骨混合，关节处约 50/50），躯干按高度在 pelvis→spine→chest→neck→head 间插值，绷带/爪/牙/骨饰/面具等刚性件绑定到单骨；每个顶点最多 4 个影响且已归一化。没有形态键、没有 IK/约束，全部为 FK 骨骼动画，便于直接导出为 glTF 节点动画（动画通道目标是骨骼节点 TRS）。

- **Ximang**：26 根骨骼（`root` 非变形 + 25 根变形骨）：
  `root → pelvis → spine_01 → spine_02 → chest → neck → head → jaw`；`head → headtail_01 → headtail_02`；`pelvis → tail_01 → tail_02 → tail_03 → tail_04`；`chest → L/R_upperarm → L/R_forearm → L/R_hand`；`pelvis → L/R_thigh → L/R_shin → L/R_foot`。
- **Xiyi**：17 根骨骼（`root` 非变形 + 16 根变形骨）：
  `root → pelvis → spine_01 → chest → neck → head`；`chest → halo`（残环可独立旋转）；`pelvis → tail_01 → tail_02 → tail_03 → tail_04`（雾尾）；`chest → L/R_upperarm → L/R_forearm → L/R_hand`。

绑定姿态即游戏默认姿态；面向约定：**Blender 中正面朝 -Y**，glTF 导出为 +Y up 后**面向 Three.js 的 +Z**；原点在 XZ 居中、地面 z=0（`root` 骨骼精确位于世界原点）。游戏用 `atan2(dx,dz)` 朝向时与模型默认正面一致。`.blend` 内另行保存了预览相机/灯光/地面集合 `COL_Preview`，导出时只选骨架与网格，不会进入 GLB。

### 3.2 动画清单（30 fps，原地，动作名即 glTF animation 名）

| 资产 | 动画名 | 时长 | 帧 | 循环 | 内容 |
|---|---|---|---|---|---|
| ximang | **Idle** | 3.000 s | 90+1 | 是 | 呼吸、头微晃、长臂与绷带尾/头带缓慢摆动 |
| ximang | **Walk** | 1.067 s | 32+1 | 是 | 跛行：左腿正常迈步、右腿僵硬拖步，身体侧倾、头部晃动、手臂不对称摆动 |
| ximang | **Run** | 0.667 s | 20+1 | 是 | 极快前倾冲刺循环：躯干大幅前倾、双臂交替前探/后摆、绷带尾向后拉直飘动 |
| ximang | **Attack** | 1.600 s | 48+1 | 否（单次） | 蓄力后仰张口 → 前扑约 10.6 cm 并右爪横扫 → 左爪跟随 → 收势回到起始姿态 |
| xiyi | **Float** | 3.200 s | 96+1 | 是 | 常态悬浮：整体上下浮动、呼吸、手臂/袖口微动、雾尾与光环轻摆 |
| xiyi | **Drift** | 2.667 s | 80+1 | 是 | 漫游漂浮循环：前倾滑行、后曳的手臂与袖摆、尾部拖曳、光环来回转动 |
| xiyi | **Loom** | 1.600 s | 48+1 | 是 | 索敌/逼近姿态循环：前倾、双臂张开抬爪、光环整圈旋转、雾尾摆动 |
| xiyi | **Dispel** | 2.000 s | 60+1 | 否（单次） | 被驱散：后仰抬臂 → 整体上飘约 0.27 m 并张臂 → 光环转半圈后迅速塌缩下沉 → 恢复悬浮起始姿态 |

说明：
- 所有动画的 `root` 骨骼平移/旋转恒为 0（**无水平 root motion**，也无 root 垂直位移）；上下浮动/下蹲/前扑通过 `pelvis` 的局部位移实现，且在每个循环/单次动作结束时回到起点（数值验证：所有动画 pelvis 首尾差 0，root 水平与垂直位移范围 0）。
- `Idle/Walk/Run/Float/Drift/Loom` 首尾关键帧数值完全一致（接缝 0.0000°）；`Attack`、`Dispel` 单次动作首尾姿态也完全一致，方便播放结束后淡回 Idle/Float（Dispel 结束时 `halo` 完成 360° 旋转，姿态与起始等价）。
- 动画为逐帧烘焙（每帧关键帧、线性插值）。Blender 的 glTF 导出器偶尔会在采样时写入手性相反的等价四元数；导出后由 `monster_lib.finalize_glb_animations()` 对 GLB 的动画采样数据做后处理：强制相邻旋转关键帧四元数点积 ≥ 0（避免线性插值翻转），并在首尾差 <0.5° / <1 mm 时把最后一帧吸附到第一帧，保证接缝严格精确。该后处理不改变文件布局与大小。
- 未导出 NLA 条带；`export_animation_mode='ACTIONS'` 把所有 Action 直接导出为同名 glTF 动画。动画名大小写与要求一致。

---

## 4. 规格数据

| 指标 | 希盲 Ximang | 希夷 Xiyi |
|---|---|---|
| GLB 字节数 | **3,268,260 B**（≈3.12 MiB） | **2,571,160 B**（≈2.45 MiB） |
| 三角面数（GLB） | **15,336** | **9,600** |
| 顶点数（Blender 网格） | 7,988 | 5,073 |
| 顶点记录数（glTF 按材质/法线拆分后 POSITION 数） | 14,262 | 8,035 |
| 材质数 / 内嵌贴图数 | 4 / 4（均为 baseColor PNG） | 5 / 3（robe/mask/mist；robe 与 mist 同时用作 emissiveTexture，共 5 个纹理引用；含不透明 `MAT_xiyi_void`） |
| 骨骼数 / 权重顶点组 | 26 / 25 | 17 / 16 |
| glTF 网格节点 / 骨架 | `SM_Ximang` / `ARM_Ximang` | `SM_Xiyi` / `ARM_Xiyi` |
| 包围盒（Blender X/Y/Z，m） | min (-0.4537, -0.4440, 0.0)，max (0.4483, 0.4844, 2.05) | min (-0.5267, -0.3464, 0.0)，max (0.5197, 0.2467, 1.85) |
| 高度 / 宽 / 深（m） | **2.05** / 0.90 / 0.93 | **1.85** / 1.05 / 0.59 |
| 动画 | Idle, Walk, Run, Attack | Float, Drift, Loom, Dispel |
| 网格部件数（生成器统计） | 161 | 95 |
| glTF 扩展依赖 | 无 | 无 |

包围盒在 Three.js（Y-up）中实测：Ximang 本地尺寸 0.9021 × 2.05 × 0.9285 m；Xiyi 1.0463 × 1.85 × 0.5931 m；正面朝 +Z。

---

## 5. 可复现流程（命令）

在项目根目录 `D:\软件工程设计\3D-Game-TermProject` 下执行。Blender 路径为本机便携版 4.5.9；任何 Blender 4.5.x 均可。贴图生成脚本需要 numpy + Pillow（可用 DSH 自带 Python：`C:\Users\qiqi\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe`，或任何装有这两个库的 Python；贴图 PNG 已随仓库保存在 `textures/`，不重新生成也可直接构建）。

```powershell
# 0) （可选）重新生成贴图
& 'C:\Users\qiqi\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe' tools/monster-assets/texture_gen.py

# 1) 生成源 .blend + 导出 GLB（内置最终 bbox 归零、目标高度缩放、动画烘焙与 GLB 动画后处理）
$b = 'C:\Users\qiqi\AppData\Local\Temp\blender\portable\blender-4.5.9-windows-x64\blender.exe'
& $b -b --factory-startup --python tools/monster-assets/build_ximang.py
& $b -b --factory-startup --python tools/monster-assets/build_xiyi.py

# 2) 官方 glTF 校验（项目自带脚本）
node tools/qa-tools/validate_glb.mjs game/assets/models/monsters/ximang.glb game/assets/models/monsters/xiyi.glb

# 3) 动画数值 QA（循环接缝 / 四元数连续性 / 原地与回零）
& 'C:\Users\qiqi\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe' tools/monster-assets/qa/glb_anim_qa.py

# 4) Three.js GLTFLoader 真实加载 + 截图 QA（自带临时静态服务器 + headless Edge CDP）
node tools/monster-assets/qa/three_glb_qa.mjs

# 5) 预览渲染（从导出的 GLB 重新导入渲染，而非从源 blend 直接渲染）
& $b -b --factory-startup --python tools/monster-assets/render_previews.py -- --monster both --quality final
& 'C:\Users\qiqi\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe' tools/monster-assets/compose_previews.py
```

快速迭代：`render_previews.py -- --quality quick`（约 620 px / 20 spp，输出到 `qa/quick/`）。`render_previews.py` 也可用 `--views front,three_quarter`、`--anims Idle,Walk`、`--tile-only`、`--samples N`、`--res N` 裁剪。

导出设置（`monster_lib.export_glb`）：`export_format='GLB', use_selection=True, export_animations=True, export_animation_mode='ACTIONS', export_force_sampling=True, export_anim_slide_to_zero=True, export_optimize_animation_size=False, export_yup=True, export_skins=True, export_materials='EXPORT', export_image_format='AUTO', export_def_bones=False`，不导出相机/灯光、不压缩（无 Draco/meshopt，GLTFLoader 无需额外解码器）、贴图自动嵌入。

产物 / 源文件：
- `tools/monster-assets/ximang.blend`、`xiyi.blend`（Blender 4.5.9 保存，贴图已 pack；含 `COL_Preview` 预览相机/三盏面光/地面；当前动作分别为 Idle / Float；Action 均带 fake user）。
- `tools/monster-assets/textures/`：`ximang_bandage.png`(1024)、`ximang_skin.png`(512)、`ximang_cloth.png`(512)、`ximang_bone.png`(512)、`xiyi_robe.png`(1024 RGBA，alpha 0.50–0.69)、`xiyi_mask.png`(512)、`xiyi_mist.png`(1024 RGBA)、`_contact.png`(贴图总览)。
- `tools/monster-assets/qa/`：构建日志、`*_glb_summary.json`、`validation_both.json`、`anim_qa_report.json`、`three/three_qa_report.json`、`three_qa_log.txt`、`three/*.png`（Three.js 实拍截图）、`anim_tiles/`（动画分镜原始帧）。

---

## 6. 验证结果

### 6.1 glTF 校验（`node tools/qa-tools/validate_glb.mjs`，详见 `qa/validation_both.json`）

| 文件 | errors | warnings | infos | hints | 动画 | drawCalls | 材质 | 蒙皮 |
|---|---|---|---|---|---|---|---|---|
| `ximang.glb` | **0** | 1 | 0 | 0 | 4 | 4 | 4 | 是（26 joints） |
| `xiyi.glb` | **0** | 1 | 2 | 0 | 4 | 5 | 5 | 是（17 joints） |

- 唯一的 warning 两者相同：`NODE_SKINNED_MESH_NON_ROOT`（`/nodes/26` 与 `/nodes/17`）——蒙皮网格节点位于骨架节点之下，这是 glTF 导出器父子层级的已知无害项，也是任务允许的基线（每文件 1 条）。
- xiyi 的 2 条 info：`UNUSED_OBJECT`（`TEXCOORD_0` 位于无贴图的 `MAT_xiyi_spirit` 与 `MAT_xiyi_void` 两个 primitive 上，贴图坐标未使用），不影响加载与渲染。
- 两者 `extensionsUsed = []`（无 KHR 扩展）；无 errors。

### 6.2 动画数值 QA（`qa/glb_anim_qa.py`，详见 `qa/anim_qa_report.json`）—— **PASS**

| 资产 | 动画 | 时长 | 循环接缝旋转差 | 首尾位移差 | 相邻四元数最小点积 | root 水平/垂直位移 | pelvis 水平偏移范围 | pelvis 首尾差 |
|---|---|---|---|---|---|---|---|---|
| ximang | Idle | 3.000 s | 0.0000° | 0 | 0.99997 | 0 / 0 | 0.0086 m | 0 |
| ximang | Walk | 1.067 s | 0.0000° | 0 | 0.99807 | 0 / 0 | 0.0749 m | 0 |
| ximang | Run | 0.667 s | 0.0000° | 0 | 0.98605 | 0 / 0 | 0.0143 m | 0 |
| ximang | Attack | 1.600 s | 0.0000°（回到起始姿态） | 0 | 0.97556 | 0 / 0 | 0.1056 m（前扑后收回） | 0 |
| xiyi | Float | 3.200 s | 0.0000° | 0 | 0.99997 | 0 / 0 | 0.0094 m | 0 |
| xiyi | Drift | 2.667 s | 0.0000° | 0 | 0.99983 | 0 / 0 | 0.0347 m | 0 |
| xiyi | Loom | 1.600 s | 0.0000° | 0 | 0.99786 | 0 / 0 | 0.0000 m | 0 |
| xiyi | Dispel | 2.000 s | 0.0000°（回到起始姿态） | 0 | 0.97543 | 0 / 0 | 0.0419 m | 0 |

所有旋转通道四元数连续（点积 > 0）、单位长度、无缩放通道；root 在所有片段中完全不位移；无水平持续 root motion。

### 6.3 Three.js GLTFLoader 实测（`qa/three_glb_qa.mjs`，详见 `qa/three_qa_log.txt`、`qa/three/three_qa_report.json`）—— **PASS（15/15 检查）**

用项目自带的 `vendor/three`（import map：`three` + `three/addons/`）与 headless Edge（WebGL2，ANGLE/D3D11）实际加载两个 GLB：

- 加载成功、无 console error/warning、无未捕获异常；
- 动画名与时长全部按预期取得：ximang `Attack 1.6 / Idle 3.0 / Run 0.6667 / Walk 1.0667`，xiyi `Dispel 2.0 / Drift 2.6667 / Float 3.2 / Loom 1.6`；每个 clip 都能用 `AnimationMixer` 播放并驱动 5 个蒙皮绘制（5 个材质 primitive 均为 SkinnedMesh）；
- 包围盒高度：2.05 m / 1.85 m；正面朝 +Z；
- 半透明：`MAT_xiyi_mist` 与 `MAT_xiyi_robe` 的 glTF `alphaMode = "BLEND"`，Three.js 运行时两者均 `MeshStandardMaterial.transparent = true, depthWrite = false, map.hasAlpha = true`；robe 另为 `side = DoubleSide, emissiveMap = true`。实拍截图中雾尾与半透明袍面透出背景 / 内层袖片、雾带，没有消失、全黑或排序穿帮到不可见（截图：`qa/three/three_xiyi_float.png` 等）。
- 额外说明：GLB 中的动画是节点动画（骨骼节点的 TRS 通道），不含 morph target；XiYi 的 5 个材质 primitive 在 Three.js 中均为 SkinnedMesh，共享同一骨架。

### 6.4 预览渲染（Blender Cycles CPU，AgX，从导出的 GLB 重新导入后渲染）

目录：`docs/game/monster_assets_preview/`

- 静态四视图（1000×1000 PNG，Idle/Float 第 0 帧姿态，暗色中性背景，三点布光；XiYi 额外有冷色底光突出雾尾）：
  - `ximang_front.png`、`ximang_three_quarter.png`、`ximang_side.png`、`ximang_back.png`
  - `xiyi_front.png`、`xiyi_three_quarter.png`、`xiyi_side.png`、`xiyi_back.png`
  - 眼部绷带在 `ximang_front.png` 与 `ximang_three_quarter.png` 中清晰可见（整片眼带被多条立体绷带叠压覆盖，无任何眼球露出）。
- 四视图拼图（1200×约 1300）：`ximang_turnaround.png`、`xiyi_turnaround.png`
- 动画关键帧 2×2 动作条（1200×约 1300，带标题、循环/单次、时长与时间点标注）：
  - `ximang_anim_idle.png`、`ximang_anim_walk.png`、`ximang_anim_run.png`、`ximang_anim_attack.png`
  - `xiyi_anim_float.png`、`xiyi_anim_drift.png`、`xiyi_anim_loom.png`、`xiyi_anim_dispel.png`

渲染配置见 `render_previews.py`（Cycles CPU、OPENIMAGEDENOISE 降噪、AgX Medium High Contrast、静态 1000 px/64 spp，动画格 600 px/40 spp）。

---

## 7. 已知限制与备注

- **蒙皮**：全部为程序化解析权重的线性混合蒙皮（每顶点最多 2–3 个影响；无自动权重、无 IK、无校正骨/形态键）。在极限姿势（Attack 后仰、Dispel 塌缩）下肩、髋、袖根会有轻微体积收缩，但未出现网格撕裂、权重丢失或部件脱离；预览与 Three.js 测试中未见明显变形或穿模。
- **布料/绷带**：破布条与绷带尾是预先建模的薄实体飘带，随骨骼/链权重摆动，没有布料模拟或碰撞；极端动作下个别飘带可能轻微相交或穿过手臂/袍面（不影响可读性）。
- **半透明**：`MAT_xiyi_robe` 与 `MAT_xiyi_mist` 两个 BLEND 材质（同一蒙皮内按 primitive 混合，无逐三角排序；GLTFLoader 均设为 `depthWrite=false`）。实测正常；若以后加入泛光/透明后处理或要求严格深度排序，可考虑 alphaHash/DITHERED 或拆分透明网格。长袍 alpha 在 0.50–0.69 间，雾带 alpha 低至约 0.18，超暗场景主要依赖自发光可见。
- **材质贴图**：仅 baseColor（及 mist 的 RGBA 用作 alpha/emissive）；没有法线、粗糙度、金属度、AO 贴图或 LOD 网格；全部为程序化风格化贴图而非手绘/烘焙高模细节。
- **结构与校验**：每文件 1 条已接受的 `NODE_SKINNED_MESH_NON_ROOT` warning（蒙皮网格是骨架根节点的子节点；根节点本身无变换）；xiyi 有 2 条 `UNUSED_OBJECT` info（无贴图的 spirit / void primitive 仍带有 TEXCOORD_0）。都是校验器 info/warning 级别，0 errors。
- **朝向/原点**：glTF 导出为 +Y up，模型正面朝 +Z（Blender 中 -Y）；`root` 骨骼在 glTF 中无位移。Ximang 的脚爪与 Xiyi 的雾尾尖在绑定姿态下位于 z=0 地面；动画中 Ximang 的 Run/Attack 会有正常的抬脚/腾空瞬间，Xiyi 在所有动作中都悬浮离地（Float 起点骨盆已抬高 5 cm）。
- **游戏集成提示**：`game/monsters/monsters.js` 与 `game/play/monsters.js` 都用 `MODEL_BASE = game/assets/models/` 解析 `def.model`，因此 `game/data/monsters.json` 中的 `model` 应写 `monsters/ximang.glb` / `monsters/xiyi.glb`（本次交付未改动 game 代码与数据）。动画槽位映射：ximang 为 idle→Idle、patrol→Walk、chase→Run、capture→Attack；xiyi 为 idle→Float、patrol→Drift、chase→Loom、dispel→Dispel（Loom 是循环索敌姿态，Dispel 是一次性消散，首尾回到 Float 起始姿态）。怪物档案页第 4 个按钮是 `data-slot="capture"`，如果希望它对希夷也能触发驱散动作，可在 xiyi 的 `animations` 中补充 `"capture": "Dispel"`（档案逻辑会自动按单次播放并在结束后回到 idle）。两个模型的 `heightM` 已与档案的 2.05 / 1.85 一致，自动缩放系数为 1。
- **制作环境**：Blender 4.5.9 LTS；Three.js 来自项目 `vendor/three`；未使用 Blender MCP、未联网下载资产、未调用任何付费生成接口。生成脚本中除 `build_*.py` 内部固定路径（项目根由 `__file__` 推导）外无硬编码绝对路径。
