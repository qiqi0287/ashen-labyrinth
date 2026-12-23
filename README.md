# 灰幕回廊 · 余烬试炼（扩域版）

**⬇ 直接下载完整游戏与源码包（ZIP）：** <https://github.com/qiqi0287/ashen-labyrinth/releases/download/v1.8/DaniaAshenLabyrinth_Game_Source_v1.zip>

**直接在线游玩：** <https://qiqi0287.github.io/ashen-labyrinth/>

**增量更新（不用重下整包）：** <https://qiqi0287.github.io/ashen-labyrinth/updater/> — 已下载过完整游戏或仓库的用户，选择本地游戏根目录后，工具会按线上清单只添加、更新或清理变化的文件。建议用 Edge / Chrome；更新范围是 game/、tools/、vendor/、updater/，只清理 game/、updater/ 中废弃的运行文件，tools/、vendor/ 的额外源码与 README、docs 不会被删除或改动。

**角色预览：** <https://qiqi0287.github.io/ashen-labyrinth/game/characters/>

**怪物档案：** <https://qiqi0287.github.io/ashen-labyrinth/game/monsters/>

Dania v4.1 HQ + Ashen Labyrinth v2 的浏览器 3D 小游戏（课程选题 2）。最新更新（2026-12-23，v1.8）：

- **菲八 / 糯糯四视图二次优化**：推理补齐菲八缺失的 right、糯糯缺失的 left 参考；菲八 H3.5 结果因中央竖缝弃用，改用 H3.1 四视图；糯糯采用 H3.5 四视图。两者保留 23 骨基础骨架与 Idle/Walk/Run，4K 贴图与头像同步更新，已通过 GLB / 浏览器 QA。
- **在线更新器安全修订**：只清理 game/、updater/ 中废弃的运行文件；README/markdown 不参与更新或删除，tools/、vendor/ 中额外源码/第三方文件始终保留；旧版严格镜像 tools 选项取消。最新 v1.7 源码包按新清单复核为 0 新增/0 更新/0 删除。

此前更新：在线增量更新器（开始界面 06 检查更新与独立 /updater/）、移除角色随身点光、4 层射线平面夜云/连续薄雾/云影遮挡月光、宝箱单抽白眼/复活甲各 50%、第三人称镜头修复、菲八/糯糯/牛马首轮修复与命名、3 台示警机器人（视野/巡逻/追击/捕获）、水泡禁锢、复活甲、怪物档案、程序化音频、10 分钟循环夜空、无文字白眼轮廓透视、灰烬/火炬余烬、可进入核心塔、7 个宝箱、3×4 背包、角色预设、Dania v4.1、示例机器人等。

- 公网入口会跳转到 `/game/`；`/updater/manifest.json` 在每次部署时由 `tools/deploy/game_update_manifest.mjs` 自动生成（描述 game/tools/vendor/updater 中每个文件的路径、大小与 SHA-256）；源码包包含游戏源码、运行时资产、最终角色 GLB、本轮及既有 QA 证据与课程 README。
- 2026-12-23 最新 QA：`docs/game/QA_REPORT_CharacterOpt_v1.md`（角色四视图优化、GLB 校验与浏览器 QA）、`docs/game/QA_REPORT_IncrementalUpdater_v1.md`（含安全修订；`updater_core_qa.mjs` 12 项与 `updater_page_qa.mjs` 49 项通过）。
- 角色：菲八 / 糯糯 / 牛马（内部 ID blonde / mint / ram）；2026-12-23 四视图二次优化详见源码包内 `docs/game/QA_REPORT_CharacterOpt_v1.md`，上一轮修复见 `QA_REPORT_CharacterFix_v1.md`。
- 第三方：Three.js（MIT）；RobotExpressive（Tomás Laulhé / Don McCurdy，CC0 1.0，同时临时用作示警机器人模型）；Dania 为课程非商业同人模型；三名新角色由用户提供参考图经 Tripo 生成并在本地适配基础骨骼，仅课程非商业使用；音频为项目内程序化合成。
- 限制：当前为单机，没有其他玩家；“复活甲对准倒地队友尸体仅复活”仅预留数据/接口。当前只有一种临时怪物；怪物不进行 A* 寻路。
