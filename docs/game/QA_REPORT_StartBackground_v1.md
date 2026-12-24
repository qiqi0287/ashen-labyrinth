# 主界面「追逃」背景 QA 报告

**日期：** 2026-12-24  
**范围：** `game/index.html` 开始界面、`game/start.css`、`game/assets/ui/start-bg.webp`（及 JPEG 兼容版）、生成工具 `tools/start-bg/`。  
**结论：** 主界面背景已用游戏内地图与角色实机资产完成设计并接入；专项 QA **34/34 PASS**，教程回归 **46/46 PASS**。

## 1. 设计内容

背景图由游戏内 **核心庭院 / 核心塔入口** 的实际地图与角色 GLB 生成：

- 前景：达妮娅 v4.1 HQ（`AN_Dania_Run`）与牛马（`AN_Base_Run`）并排朝玩家方向奔跑，牛马位于达妮娅左前方、两人共同占据画面右侧前景；牛马的牛角、白色面部与黑西装来自游戏内真实 `ram.glb`。
- 追兵：示警机器人（RobotExpressive `Running`）在两人身后偏左，希盲（`Run`）从左侧跟进，希夷（`Loom`）在门前悬浮。
- 场景：核心塔正门与南侧通道、游戏内雾 / 夜空调色体系的延续；包含核心塔暖光、火把与藤蔓。
- 画面采用暖色塔门光 + 冷色月光 / 补光、轻度 Bloom 与 2560×1440 分辨率，突出“被追猎、向画外逃离”的瞬间。

生成工具（不进入游戏运行时）：

- `tools/start-bg/render.html` / `render.js`：加载真实 `DaniaMaze_v2.glb`、`DaniaTripo_Game_v4_1_HQ.glb`、`ram.glb`（牛马）、`RobotExpressive.glb`、`ximang.glb`、`xiyi.glb`，复用游戏内 `environment.js`、`nightSky.js`、`coreTower.js`。
- `tools/start-bg/scene.json`：最终镜头、角色站位、动作帧与布光参数。
- `tools/start-bg/capture.mjs`：Edge CDP 截图工具；可复现最终 PNG / 主界面截图。

源图保存在 [start_bg_final.png](start_bg_final.png)（5,764,417 B）；线上运行时使用 [start-bg.webp](../../game/assets/ui/start-bg.webp)（833,424 B）和 [start-bg.jpg](../../game/assets/ui/start-bg.jpg)（1,073,180 B）。

## 2. 主界面接入

- `game/index.html`：在 `#start-screen` 内加入装饰性 `<picture>`，优先加载 WebP，JPEG 作为兼容回退；`aria-hidden=true`，不影响菜单语义。
- `game/start.css`：
  - 背景全屏 cover，桌面 `object-position: 68% 45%`，移动端独立构图位置；
  - 左侧 / 顶部 / 底部渐变遮罩保证菜单标题、七项主菜单和页脚文字可读；
  - `pointer-events:none` 且 z-index 低于菜单，不会拦截点击或键盘焦点；
  - 28 秒极缓慢的呼吸式推拉动画，`prefers-reduced-motion` 下停止；
  - 移除旧的右侧圆环装饰，保留扫描线与右侧细线。
- `game/index.html` 头部增加 WebP 背景 `preload`，辅助首屏加载。

## 3. 自动化验证

专项 QA：`node tools/qa-tools/start_bg_qa.mjs`  
报告：`docs/game/start_bg_qa_report.json`

- 桌面 1920×1080、笔记本 1366×768、移动端 390×844 三个视口各执行 11 项检查；
- 检查包含：背景图片存在并解码、当前来源为 WebP、图片尺寸 2560×1440、背景覆盖视口、cover 裁切、不拦截指针事件、开始按钮可命中、无页面溢出、设置弹窗可打开与关闭；
- 额外检查：无页面异常或控制台 error/warning；
- **总计 34 项全部通过。**
- 截图：
  - [start_bg_qa_desktop_1920x1080.png](start_bg_qa_desktop_1920x1080.png)
  - [start_bg_qa_laptop_1366x768.png](start_bg_qa_laptop_1366x768.png)
  - [start_bg_qa_mobile_390x844.png](start_bg_qa_mobile_390x844.png)
- 教程关回归：`node tools/qa-tools/tutorial_qa.mjs` → **46/46 PASS**，开始菜单 7 项、教程入口与返回等正常。

## 4. 已知说明

- 主界面背景是静态关键视觉 + CSS 缓慢镜头动画，不是实时 3D 场景，因此不会额外加载地图 / 角色模型；游戏运行时截图只用于生成时，图片本身为 `.webp/.jpg`。
- 移动端仍以菜单可读性优先，背景遮罩较深；核心玩法需要键鼠，移动端主要用于展示。
- 本次变更未修改游戏逻辑、碰撞、角色技能或存档数据。
