# 难度选择与困难模式 QA 报告

**日期：** 2026-12-24  
**范围：** 开始界面（`game/index.html`、`start.css`、`start.js`）、主游戏（`game/play/play.js`、`play/index.html`、`play.css`）、教程入口（`game/tutorial/index.html`、`tutorial.js`）与新 QA 脚本 `tools/qa-tools/difficulty_qa.mjs`。

**结论：** 开始游戏后会先出现普通 / 困难选择；普通模式 10:00（600 秒），困难模式 05:00（300 秒）。困难模式保留普通模式的关卡、怪物、宝箱、道具、血月事件与操作，仅缩短倒计时（并让整轮夜空按 5 分钟完整走完同一夜间过程）。专项 QA **13/13 PASS**。

## 1. 入口与交互

- 主界面“开始游戏”按钮不再直接跳转：点击后打开 `#difficulty-modal`，包含“普通模式 10:00”与“困难模式 05:00”两个选择按钮、关闭按钮、Esc 关闭与点击遮罩关闭；选中后跳转到 `./play/?difficulty=normal` 或 `./play/?difficulty=hard`。
- 教程页的“进入正式关卡”按钮改为 `../?choose=1`；开始界面检测到 `choose=1` 时会自动打开同一难度选择弹窗，保证两条入口都能选择难度。
- 开始界面主菜单按钮、设置、开发者说明、更新器入口保持不变；新弹窗使用现有 modal 样式体系，并做窄屏单列布局。

## 2. 游戏内行为

- `game/play/play.js` 在开头读取 `?difficulty=`，允许 `normal` / `hard`，未知或缺失值回退为普通模式。难度只改变：
  - `TIME_LIMIT`：普通 `NIGHT_CYCLE_SECONDS = 600` 秒；困难 `300` 秒；
  - 由此产生的胜负倒计时、时间奖励与整轮空进度（`skyPhase = progress`，困难模式把完整夜空过程压缩到 5 分钟）；
  - HUD 难度标签和计时。
- 其余内容未改：7 个宝箱、3 枚核心、18 扇门、5 只怪物（含 QA 停用规则）、宝箱权重规则 `weight:weighted_pick`、血月事件及其 BOSS/怪物强化、宝箱与核心逻辑等。QA 比对了普通与困难页面的这些计数，数值一致。
- 困难模式的“最后 2 分钟”血月阈值仍按剩余时间计算：总时长 300 秒，剩余 120 秒时（游戏时间第 180 秒）计时触发；集齐三枚核心也可提前触发。
- HUD 在“剩余”旁显示“普通 / 困难”胶囊标签；困难模式会加 `body.difficulty-hard` 类以改变标签配色。`getDifficultyInfo()` 以及 `getStats()` / `getSkyInfo()` 给出当前难度与时长，供 QA 使用。
- 失败/重开沿用原有 overlay；“再试一次”通过 `location.reload()` 刷新当前 URL，因此 `?difficulty=hard` 会保留。普通与困难的胜利/失败文案、其他 UI 未增删。

## 3. 文档与文案

- 开始界面底部提示、开发者说明增加难度说明；训练教程正文和流程文案更新为“普通 10 分钟 / 困难 5 分钟”；游戏暂停“玩法介绍”的夜行条目同步。
- README、课程 README 草案、开题报告、课程自查同步普通 / 困难目标与 QA 说明。
- 训练教程 CTA 与 QA 断言更新为 `../?choose=1`。

## 4. 自动化验证

脚本：`node tools/qa-tools/difficulty_qa.mjs`  
报告：`docs/game/difficulty_qa_report.json`

- **开始界面：** 初始弹窗隐藏；点击开始后出现两个选项，文本与 10:00 / 05:00 正确。
- **困难入口：** 从弹窗选择困难进入 `/game/play/?difficulty=hard`；HUD 显示“困难”和约 05:00，`getDifficultyInfo()` 为 `hard / 300`；7 个宝箱、3 枚核心、18 扇门、5 只怪物；夜空周期 300 秒。
- **教程入口：** `/game/?choose=1` 自动打开难度弹窗，选择普通后进入 `?difficulty=normal`；HUD 显示约 10:00，数据与困难模式的 7 / 3 / 18 / 5 计数一致。
- **困难 5 分钟计时：** QA 入口初始剩余 300 秒；把剩余时间设为 121.5 秒并步进 2 秒后，血月以 `timer` 触发；把剩余时间设为 0.4 秒并等待后进入 `lost`，失败 overlay 显示且剩余时间为 0。
- **默认入口：** `/game/play/?qa` 仍为普通模式 600 秒。
- **总计 13/13 PASS**，无页面异常或 console 报错。
- 联动回归：`game_cdp_qa.mjs` EXIT 0（FINAL_ISSUES []）、`start_bg_qa.mjs` 34/34 PASS、`tutorial_qa.mjs` 46/46 PASS、`bloodmoon_qa.mjs` 23/23 PASS（含月层静态检查）。

截图：[难度选择弹窗](difficulty_qa_modal.png)、[困难模式 HUD](difficulty_qa_hard_hud.png)、[困难模式 5 分钟失败](difficulty_qa_hard_lost.png)。

## 5. 已知说明

- 困难模式目前不改变怪物、道具、关卡或血月内容；后续若增加“困难专属规则”，可在此模式开关上继续扩展。
- 难度通过 URL 参数传递；刷新、重试保留，返回开始界面后重新选择。默认推荐普通模式。
- 线上站点已于 2026-12-24 部署，已包含普通 / 困难入口与最新主界面；GitHub Release 与最新源码包仍为 v1.12.0，最新源码尚未重新打包发布。
