# 加载界面「场景轮播 + TIPS」QA 报告

**日期：** 2026-12-24  
**范围：** `game/play/index.html`、`game/play/play.css`、`game/play/play.js` 中的加载覆盖层；图片资源 `game/assets/ui/loading-chest.webp`、`loading-chase.webp`（及 JPEG 兼容版）；生成工具 `tools/start-bg/`。  
**结论：** 加载界面已加入开宝箱 / 被怪追两组角色场景轮播，并把进度条下方文字改为 TIPS 轮换；专项 QA **44/44 PASS**，游戏主流程回归通过。

## 1. 新增画面与角色表情

- **开宝箱：** 使用游戏内真实地图资产（南通道西侧石墙与藤蔓）和菲八（Blonde）实机模型；宝箱复用游戏内程序化宝箱模型，以开启状态、金色光束、地面光圈、粒子和内部暖光呈现。菲八保留其开朗的笑脸表情，站在开启的宝箱旁。
- **被怪追：** 使用核心庭院追逃场景、达妮娅 v4.1 HQ、示警机器人与希盲实机模型；达妮娅使用面部骨骼调整（眼骨放大、眼睑与眉骨位移）做出睁大双眼的受惊表情，保留 `AN_Dania_Run` 的奔跑姿态，机器人与希盲在后方追赶。
- 两张图均为 1600×900，使用 Bloom 后期，并沿用游戏内雾、夜空和火光参数，与主界面背景保持同一视觉体系。源图：
  - [loading_art_chest.png](loading_art_chest.png)
  - [loading_art_chase.png](loading_art_chase.png)

生成工具改动（不进入游戏运行时）：

- `tools/start-bg/chest.js`：从游戏内抽出的宝箱模型与材质纹理，供离线场景渲染使用。
- `tools/start-bg/render.js`：增加 Blonde 角色加载、`poseChest` 宝箱机位与开箱状态、面部骨骼 `expression` 偏移。
- `tools/start-bg/chest_scene.json`、`chase_scene.json`：两组最终加载场景。

## 2. 加载界面接入

- **画面：** `#loader` 内新增 16:9 `.loader-gallery`，两张 `<picture>`（WebP 优先、JPEG 回退）以 0.7 秒透明度过渡切换；图片由 CSS `object-fit: cover` 铺满，`aria-hidden=true`，不参与交互。
- **进度：** 进度条保留 `role=progressbar`，右侧新增可见百分比；移除原来的 `#loader-detail` 技术文字，阶段文本改由 `aria-valuetext` 提供给辅助技术。
- **TIPS：** 进度条下方为 `TIPS：` 标签 + 提示文本，共 12 条，分为两组：
  - 与开宝箱画面对应的宝箱 / 道具提示（每箱等概率出 1 件、白眼、复活甲、手电筒、背包 / 快捷栏、余烬核心堆叠与单枚丢弃）；
  - 与被怪追画面对应的怪物应对提示（示警机器人、希盲、希夷、丢核心、声音）以及血月事件提示。
- **轮换：** 每 3.8 秒同时切换画面与对应类别提示；画面顺序为开宝箱 → 被怪追 → 开宝箱，提示依次轮换。`prefers-reduced-motion` 下不自动轮播，首屏仍显示第一张画面与提示。
- **正常加载：** 初始化完成后加载层隐藏并停止轮播计时器；本次新增 `?qa&holdloader=1` 仅用于按住加载层做视觉 QA，正常 URL 不受影响。
- **资源：**

  | 资源 | 尺寸 | 大小 |
  | --- | --- | --- |
  | loading-chest.webp | 1600×900 | 340,614 B |
  | loading-chest.jpg | 1600×900 | 426,430 B |
  | loading-chase.webp | 1600×900 | 319,918 B |
  | loading-chase.jpg | 1600×900 | 403,841 B |

  加载图片在 `game/play/index.html` 头部预加载 WebP。

## 3. 自动化验证

专项 QA：`node tools/qa-tools/loading_screen_qa.mjs`  
报告：`docs/game/loading_screen_qa_report.json`

- 1920×1080、1366×768、390×844 三个视口各检查加载层可见性、两张 WebP 图片解码、唯一激活画面、100% 进度与百分比、TIPS 标签、标题与错误区状态、画面 / 提示配对、卡片适配、无页面溢出、16:9 图廊比例；
- 每个视口等待两次 3.8 秒轮换，验证画面与提示同步切换、类别始终配对；
- 正常模式 `/game/play/?qa` 验证加载层隐藏并进入游戏；
- 控制台 error / warning 与页面异常检查为空；
- **总计 44 项全部通过。**
- 回归：`node tools/qa-tools/game_cdp_qa.mjs` 退出码 0，`FINAL_ISSUES []`；加载层改动未影响正常启动、HUD、门、宝箱、拾取或怪物流程。

截图：

- [loading_screen_qa_desktop_1920x1080.png](loading_screen_qa_desktop_1920x1080.png)
- [loading_screen_qa_laptop_1366x768.png](loading_screen_qa_laptop_1366x768.png)
- [loading_screen_qa_mobile_390x844.png](loading_screen_qa_mobile_390x844.png)
- [loading_screen_qa_normal_game.png](loading_screen_qa_normal_game.png)

## 4. 说明

- 加载图片是静态场景渲染图 + CSS 画面切换，不是实时 3D；为控制加载体积，WebP 为 1600×900，JPEG 作为兼容回退。
- 目前加载界面中不开箱、不触发怪物 AI 或音效，所有玩法逻辑保持不变。
- 本次改动未部署到远端站点；线上仍为 v1.12.0。
