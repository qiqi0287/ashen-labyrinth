# 灰幕回廊 · 余烬试炼（扩域版）

**⬇ 直接下载完整游戏与源码包（ZIP）：** <https://github.com/qiqi0287/ashen-labyrinth/releases/download/v1.2-expanded/DaniaAshenLabyrinth_Game_Source_v1.zip>

**直接在线游玩：** <https://qiqi0287.github.io/ashen-labyrinth/>

**角色预览：** <https://qiqi0287.github.io/ashen-labyrinth/game/characters/>

**怪物档案：** <https://qiqi0287.github.io/ashen-labyrinth/game/monsters/>

Dania v4.1 HQ + Ashen Labyrinth v2 的浏览器 3D 小游戏（课程选题 2）。最新更新：移除角色随身点光；夜空重构为 4 层射线平面夜云 + 连续薄雾，云层更浓密、月侧有银蓝边缘光，云影会随机遮挡月亮并调制月光直射强度；宝箱改为每箱只抽 1 件、白眼/复活甲各 50%；修复在补给舱旁旋转第三人称镜头时突然放大。此前更新：菲八 / 糯糯 / 牛马角色修复与命名、3 台以示例机器人为模型的示警机器人、朝向扇形视野、巡逻/追击/捕获状态机、锁定音效与追击音乐、达妮娅水泡禁锢 2 秒、宝箱被动复活甲、怪物档案 3D 预览页、程序化音频、10 分钟循环夜空、无文字白眼轮廓透视、世界空间灰烬与火炬余烬、可进入的多层核心塔、奔跑切换、7 个地城宝箱、3×4 背包、角色涂装预设、Dania v4.1、示例机器人等。

- 公网入口会跳转到 `/game/`；源码包包含游戏源码、运行时资产、最终角色 GLB、本轮及既有 QA 证据与课程 README。
- 2026-12-22 最新 QA：`docs/game/QA_REPORT_NightCloud_Loot_v1.md`（夜云、月光遮挡、角色灯光移除、50/50 掉率、第三人称镜头修复）。
- 2026-12-22 角色修复：菲八 / 糯糯 / 牛马（内部 ID blonde / mint / ram）。详见源码包内 `docs/game/QA_REPORT_CharacterFix_v1.md`。
- 第三方：Three.js（MIT）；RobotExpressive（Tomás Laulhé / Don McCurdy，CC0 1.0，同时临时用作示警机器人模型）；Dania 为课程非商业同人模型；三名新角色由用户提供参考图经 Tripo 生成并在本地适配基础骨骼，仅课程非商业使用；音频为项目内程序化合成。
- 限制：当前为单机，没有其他玩家；“复活甲对准倒地队友尸体仅复活”仅预留数据/接口。当前只有一种临时怪物；怪物不进行 A* 寻路。
