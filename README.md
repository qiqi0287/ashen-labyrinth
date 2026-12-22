# 灰幕回廊 · 余烬试炼（扩域版）

**⬇ 直接下载完整游戏与源码包（ZIP）：** <https://github.com/qiqi0287/ashen-labyrinth/releases/download/v1.2-expanded/DaniaAshenLabyrinth_Game_Source_v1.zip>

**直接在线游玩：** <https://qiqi0287.github.io/ashen-labyrinth/>

**增量更新（不用重下整包）：** <https://qiqi0287.github.io/ashen-labyrinth/updater/> — 已下载过完整游戏或仓库的用户，选择本地游戏根目录后，工具会按线上清单只添加、更新或清理变化的文件。建议用 Edge / Chrome；更新范围是 game/、tools/、vendor/、updater/，不会改动 README、docs 与根目录其他文件。

**角色预览：** <https://qiqi0287.github.io/ashen-labyrinth/game/characters/>

**怪物档案：** <https://qiqi0287.github.io/ashen-labyrinth/game/monsters/>

Dania v4.1 HQ + Ashen Labyrinth v2 的浏览器 3D 小游戏（课程选题 2）。最新更新：新增在线增量更新器（/updater/ 与开始界面 06 检查更新）；已下载过完整游戏或仓库副本的用户可选择本地游戏根目录，只新增、更新或清理变化的运行文件，逐文件 SHA-256 校验；默认清理 game/vendor/updater，tools 可严格镜像；需要 Edge/Chrome。此前更新：移除角色随身点光；夜空 4 层射线平面夜云 + 连续薄雾，云影随机遮挡月亮并调制月光直射；宝箱单抽白眼/复活甲各 50%；修复补给舱旁第三人称镜头突然放大；菲八 / 糯糯 / 牛马角色修复与命名、3 台示例机器人怪物（视野/巡逻/追击/捕获）、锁定音效与追击音乐、水泡禁锢、复活甲、怪物档案、程序化音频、10 分钟循环夜空、无文字白眼轮廓透视、灰烬/火炬余烬、可进入核心塔、7 个宝箱、3×4 背包、角色预设、Dania v4.1、示例机器人等。

- 公网入口会跳转到 `/game/`；`/updater/manifest.json` 在每次部署时由 `tools/deploy/game_update_manifest.mjs` 自动生成（描述 game/tools/vendor/updater 中每个文件的路径、大小与 SHA-256）；源码包包含游戏源码、运行时资产、最终角色 GLB、本轮及既有 QA 证据与课程 README。
- 2026-12-22 最新 QA：`docs/game/QA_REPORT_IncrementalUpdater_v1.md`（增量更新器；`updater_core_qa.mjs` 12 项与 `updater_page_qa.mjs` 浏览器全流程，0 failed / ISSUES []）、`docs/game/QA_REPORT_NightCloud_Loot_v1.md`（夜云、月光遮挡、角色灯光移除、50/50 掉率、第三人称镜头修复）。
- 2026-12-22 角色修复：菲八 / 糯糯 / 牛马（内部 ID blonde / mint / ram）。详见源码包内 `docs/game/QA_REPORT_CharacterFix_v1.md`。
- 第三方：Three.js（MIT）；RobotExpressive（Tomás Laulhé / Don McCurdy，CC0 1.0，同时临时用作示警机器人模型）；Dania 为课程非商业同人模型；三名新角色由用户提供参考图经 Tripo 生成并在本地适配基础骨骼，仅课程非商业使用；音频为项目内程序化合成。
- 限制：当前为单机，没有其他玩家；“复活甲对准倒地队友尸体仅复活”仅预留数据/接口。当前只有一种临时怪物；怪物不进行 A* 寻路。
