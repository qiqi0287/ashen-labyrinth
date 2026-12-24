# QA Report — v1.12.0 角色专属技能（菲八礼帽 / 牛马蛮牛冲撞 / 统一 10 秒冷却）

日期：2026-12-23 · 项目：《灰幕回廊 · 余烬试炼》 · 版本：v1.12.0  
范围：菲八的礼帽武器与「回旋礼帽」、牛马的「蛮牛冲撞」、达妮娅 / 菲八 / 牛马统一 10 秒技能冷却；包含 Blender 专用动作、独立礼帽模型、HUD 与教程文案更新。示例机器人 / 糯糯仍没有专属技能。

## 1. 结论

**通过。** 三角色技能均通过真实 <kbd>F</kbd> 键与浏览器内物理 / 状态验证。

| 检查 | 结果 |
| --- | --- |
| `character_skills_qa.mjs` | **50 / 50 PASS**，0 失败，ISSUES [] |
| `tutorial_qa.mjs` | **46 / 46 PASS**（含新增 F 技能与冷却文案检查），ISSUES [] |
| 达妮娅 | 水泡由 F 触发；冷却 10 秒；冷却中再次按 F 被拒绝并提示剩余秒数；冷却到期后恢复 |
| 菲八 HUD | 武器栏「礼帽 / 投掷礼帽 · 右手」、礼帽图标、「F 回旋礼帽」；技能冷却文本 10 秒 |
| 菲八摘帽 | 礼帽在摘帽瞬间出现；出现位置与头顶礼帽位置在 0.08 m 内重合；原角色网格与头顶礼帽保持可见 |
| 菲八飞行 | 礼帽离手后播放 outbound / return；命中机器人后目标被抛飞到 `hat.farPoint`；之后礼帽返回并隐藏 |
| 牛马 HUD / 速度 | 专属技能栏「F 蛮牛冲撞」；`speed = 10 m/s = 2 × runSpeed`，实际步进速度 `lastStepSpeed = 10` |
| 牛马顶飞 | 命中后 `lastChargeHit.distance = 3.4 m`，敌人进入 launched 状态并落在击飞终点 |
| 冷却 | 三个角色 `cooldownSeconds = 10`；HUD 显示倒计时 / 进度条，使用后 `remaining ≈ 10`，到期恢复「就绪」 |
| 控制台 | 0 errors / 0 warnings（`ISSUES []`） |

## 2. 已实现

- **礼帽武器（菲八 / 内部 ID `blonde`）**：在 `PLAYABLE_CHARACTERS.blonde` 中启用 `weapon: true`、`weaponKind: 'hat'`，HUD 显示礼帽图标与「礼帽 / 投掷礼帽 · 右手」。新增 F 技能「回旋礼帽」（`skill.id = 'hat'`）。
  - **动画**：`AN_Base_HatThrow` 由 Blender 4.5.9 的 `tools/character-base/build_blonde_hatthrow_anim.py` 烘焙。右手 IK 依次到头顶外侧帽檐（抓取）、向前外掷（释放）、收回；总 36 帧 / 30 fps，浏览器剪辑时长 1.1667 s。
  - **独立礼帽模型**：`game/assets/models/characters/blonde_hat.glb`（1,121,384 B；x 1.36 m × 深 1.2 m × 高 0.307 m；深紫帽冠 / 银白帽檐 / 菱格帽带；4 材质、双面）。由 `make_blonde_hat_band_texture.py`（程序化帽带贴图）与 `build_blonde_hat_model.py`（程序化几何 + 打包贴图）生成，源文件 `tools/character-base/blonde_hat.blend`、`tools/character-base/textures/blonde_hat_band.png`。它是按头顶礼帽的轮廓、配色与帽带风格**单独建模**的同款道具，不是从角色网格上切下的同一份几何（见限制）。
  - **使用流程**：`useCharacterSkill()` → `beginSkillCast()` 启动 10 秒冷却并播放 `AN_Base_HatThrow`；在动作 0.267 s 时 `updateHatSkill()` 把礼帽显示在头顶并记录与 `R_hand` 的相对变换，随后跟随右手；0.433 s 时脱手进入 `hatProjectile`，沿镜头前向按 `HAT_RANGE_M = 7 m` 查找最远落点（按 `collidesAt` 截断），到达后返回右手。礼帽始终使用独立模型；角色头顶礼帽不做隐藏。
  - **击退**：出 / 回程中调用 `monsterSystem.launchMonsterAt(... target: farPoint)`，命中敌人抛飞到礼帽最远点，带 0.6 s 眩晕；`findHittableMonsterAt` 支持多目标并用 `exclude` 防止同一投掷重复命中。
- **牛马「蛮牛冲撞」（内部 ID `ram`）**：HUD 隐藏武器行，显示「专属技能 / F 蛮牛冲撞」。
  - **动画**：`ram.glb` 新增 `AN_Base_Charge`（21 帧 / 30 fps，浏览器 0.6667 s）；在 Run 循环上叠加脊柱 / 胸 / 颈 / 头累计约 38° 的前倾低头；由 `build_ram_charge_anim.py` 生成。
  - **移动**：`castCharge()` 固定根朝向、速度 `RUN_SPEED × 2 = 10 m/s`、持续约 0.647 s；`updateChargeMovement()` 每步使用 `tryMove` 与地面高度更新，撞墙或持续时间结束时停止；攻击期间屏蔽普通移动。`lastStepSpeed` 实测 10 m/s。
  - **顶飞**：每步调用 `launchMonsterAt(... direction, distance: 3.4, stunSeconds: 0.55)`；命中时弹出「冲撞命中：…被顶飞」。
- **统一冷却**：`SKILL_COOLDOWN_SECONDS = 10`。达妮娅原有的 F 水泡也接入 `beginSkillCast()`，三个技能角色统一 10 秒冷却。HUD 显示倒计时与冷却条；冷却中再次按 F 以 toast 显示剩余秒数。示例机器人与糯糯没有专属技能，HUD 默认隐藏武器/技能面板。
- **教程 / 开发者说明**：`game/tutorial/tutorial.js` 的流程、操作与 F 键帽说明已改为三角色技能与统一冷却；`game/index.html` 的操作、玩法介绍、开发者说明与已知限制同步；`game/play/index.html` 的暂停操作页更新 F 说明。
- **怪物系统**：`launchMonsterAt` / `findHittableMonsterAt` 与 `launched / stunned` 状态、`lastKnockback`；被击飞的敌人按弧线飞行、落地眩晕后恢复原 AI；对已禁锢 / 已抛飞的敌人不重复操作。

## 3. 自动化验证

```powershell
# 专项（自行启动 Edge / CDP，端口 9369；需要本地 8123 服务）
node tools/qa-tools/character_skills_qa.mjs

# 教程关（教程 F 文案与统一冷却追加检查）
node tools/qa-tools/tutorial_qa.mjs
```

- `character_skills_qa.mjs` **50 项检查全部通过**：三角色加载与 HUD、图标与技能行、真实按 F、徽标 / 冷却条 / 剩余秒数、摘帽触发时机、摘帽位置与头顶对齐、头顶礼帽持续可见、离手飞行、命中后 enemy launched、击飞到 farPoint、落地回位、礼帽返回隐藏、冷却中二次 F 拒绝、到期恢复。脚本同时把 `getSkillInfo()`、`getMonsterInfo()` 和 DOM 文本写入结果。
- 教程关 `tutorial_qa.mjs` **46 项通过**：在 v1.11.0 原 45 项上追加「controls 文案描述三角色技能与 10 秒冷却」检查，并把 F 键帽点击后的说明断言扩展到「回旋礼帽」。
- 日志与机读结果：`docs/game/character_skills_qa_log.txt`、`docs/game/character_skills_qa_report.json`；教程见 `docs/game/tutorial_qa_log.txt`、`tutorial_qa_report.json`。

## 4. 截图与动画

- [菲八摘帽（暂停在摘帽窗口，侧视）](skills_qa_01_blonde_hat_grab.png)
- [菲八掷出礼帽并命中机器人（暂停在飞行窗口）](skills_qa_02_blonde_hat_flight.png)
- [牛马低头冲撞（暂停在冲撞中段）](skills_qa_03_ram_charge.png)
- [牛马命中并顶飞机器人](skills_qa_04_ram_hit.png)
- 动画源：`tools/character-base/build_blonde_hatthrow_anim.py`、`build_ram_charge_anim.py`；独立礼帽：`build_blonde_hat_model.py`、`blonde_hat.blend`、`textures/blonde_hat_band.png`。
- 导出剪辑在浏览器中确认：`AN_Base_HatThrow`（1.1667 s）、`AN_Base_Charge`（0.6667 s）；礼帽 / 冲撞命中后的 `lastHatHit` / `lastChargeHit`、`launched` 与最终位置均与目标一致。

## 5. 回归

- **`game_cdp_qa.mjs`**：退出 0，`FINAL_ISSUES []`；达妮娅 F 触发水泡、门 / 核心 / 撤离 / 背包 / 视角 / 宝箱与旧系统均正常。
- **`monster_qa.mjs`**：**PASS**（exit 0；`monster_qa_summary.json` 的 `checks=PASS`、`problems=[]`）。为消除 Debug 快进时锁定提示 HUD 的节流抖动，`advanceSimulation()` 结束时现在会强制刷新怪物锁定 HUD 与技能 HUD；正常实时循环不变。怪物捕获 / 视觉 / 水泡 / 复活甲检查均通过。
- **`characters_cdp_qa.mjs`**：退出 0，`ISSUES []`；Dania / 机器人的角色预览、预设持久化、开始菜单、设置与进入游戏正常；机器人隐藏无技能武器栏，Dania 显示带技能行的武器栏。
- **`tutorial_qa.mjs`**：46/46，`ISSUES []`。
- **`ambient_music_qa.mjs`**：19/19，`ISSUES []`。
- **`controls_cdp_qa.mjs`**：退出 0，`ISSUES []`。
- **`updater_core_qa.mjs`**：12/12；**`updater_page_qa.mjs`**：PASS / 0 failed（真实清单 80 文件 / 197,060,629 B，label v1.12.0；80 个清单文件与本机 staging 一致）。
- 以上为 2026-12-23 v1.12.0 前置发布的最终回归结果；浏览器 QA 的控制台 issues 均为空。

## 6. 限制与说明

- 仅有达妮娅、菲八、牛马拥有专属技能；示例机器人与糯糯没有专属技能，因此也没有可显示的技能冷却。若「所有角色都是 10 秒」也包括这两个角色，需要另外给它们设计技能。
- 投掷礼帽是按头顶礼帽外形与配色**单独建模**的同款复刻；视觉相近但并非原网格的逐顶点复制。
- 技能冷却仅保存在当前对局 / 页面会话内；刷新页面、重开一局后技能恢复就绪。
- 礼帽命中判定为水平圆柱近似（`HAT_HIT_RADIUS` 约 0.48 m），最远点受墙体 / 碰撞与 7 m 上限约束；被墙截断时最远点为最后可通行位置。
- 未新增角色专属语音或礼帽 / 冲撞专用音效；复用现有攻击 / 脚步与命中提示音 / toast。
- 冲撞是带碰撞的直线移动，不做爬楼寻路；低头姿态由烘焙在 Run 上的前倾旋转构成。
- 未在多人联机、手柄 / 触屏或第一人称专属视角下做专项回归。

## 7. 部署与版本

- 版本：**v1.12.0**；新增 / 更新文件包括 `game/play/play.js`、`game/play/monsters.js`、`game/play/index.html`、`game/play/play.css`、`game/tutorial/tutorial.js`、`game/index.html`、`game/assets/models/characters/{blonde,ram,blonde_hat}.glb`、`tools/qa-tools/character_skills_qa.mjs` 与本报告。
- **GitHub Pages（v1.12.0）**：提交 `39081bbb646c6792231487517d19a1c23cdbe98d`，Pages build=built；站点 88 文件 / 197,153,059 B，线上清单 80 文件 / 197,060,629 B / label v1.12.0。
- **Release v1.12.0**：tag `v1.12.0`（release id 494824240）；源码包 `DaniaAshenLabyrinth_Game_Source_v1.zip` 为 **157,946,728 B**（asset id 929196091，SHA-256 `c9b72336258cc99000ab2771638dfb4e163ef9bc03a20d68b4fd695f70b4e6f8`），是适配上传体积的精简包（保留源码、运行时、QA 日志/报告与课程文档；2026-12-24 已用精简 README 重新打包）。
