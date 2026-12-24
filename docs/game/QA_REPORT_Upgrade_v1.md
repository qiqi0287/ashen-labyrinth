> 注：本报告记录 2026-12-22 的夜景/核心塔/新角色升级；随后加入的怪物系统、水泡与复活甲、怪物档案与程序化音频见 [QA_REPORT_MonsterSystem_v1.md](QA_REPORT_MonsterSystem_v1.md)。
>
> **角色修复更新：** 菲八（原金发礼帽）、糯糯（原薄荷发少女）、牛马（原羊角警员）已在后续修复；最终角色资产、命名与 QA 见 [QA_REPORT_CharacterFix_v1.md](QA_REPORT_CharacterFix_v1.md)。本报告中的角色 GLB 大小与 `new_characters_qa_log.txt` 为修复前记录。

> **夜空/云雾/掉率更新：** 2026-12-22 夜云与掉率更新已重构夜空（4 层射线平面云 + 连续薄雾、随机月光遮挡）、移除角色随身点光、把宝箱改为每箱只抽 1 件（白眼/复活甲各 50%）。本文第 1 节的旧两层云、恒定月光 0.98 与旧角色灯光为历史记录，以 [QA_REPORT_NightCloud_Loot_v1.md](QA_REPORT_NightCloud_Loot_v1.md) 为准。

# 《灰幕回廊 · 余烬试炼》2026-12-22 升级 QA

测试入口：本地静态服务器 `http://127.0.0.1:8123/game/play/?qa`、开始页 `/game/`、角色预览 `/game/characters/`。  
测试方式：Edge headless + Chrome DevTools Protocol；由 `tools/qa-tools/` 的脚本驱动真实 DOM / 键盘事件，并读取游戏内调试 API。

本轮部署：GitHub Pages 提交 `4f4f10b`（页面 build 状态 built）；已验证公网 `/game/play/coreTower.js`、`/game/play/nightSky.js`、`/game/assets/models/characters/mint.glb`、`/game/assets/sky/night_clouds.png` 与角色预览卡片均可访问，详见 `github_pages_deploy_log.txt`、`github_pages_deploy_summary.json`。  
本轮新增脚本：`night_xray_qa.mjs`、`tower_qa.mjs`、`new_characters_qa.mjs`、`sprint_mode_qa.mjs`；`game_cdp_qa.mjs`、`map_visual_qa.mjs` 已同步核心位置。

## 总体结论：Ship with notes（通过，附已知限制）

- 最新完整回归 `game_cdp_qa.mjs`：**FINAL_ISSUES []**，胜利、失败、重开、宝箱、背包、白眼、第一人称、高台等旧流程继续通过。
- 新增专项 QA：夜空/轮廓白眼 `ISSUES []`、核心塔 `ISSUES []`、新角色 `ISSUES []`、奔跑设置 `ISSUES []`。
- 测试期间没有 console error / warning 到页面错误级别的记录。
- 只完成了**核心庭院的核心塔**这一处可进入建筑；其余四座地标保持陈列地标（见文末）。

## 1. 夜空、月光与 10 分钟循环

证据：`night_xray_qa_log.txt`、`upgrade_sky_01_start.png`、`upgrade_sky_02_mid.png`、`upgrade_sky_03_late.png`。

| 时刻 | 剩余时间(s) | 循环相位 | 月亮方向(x,y,z) | 月光强度 | FogExp2 密度 |
| --- | ---: | ---: | --- | ---: | ---: |
| 开局 | 599.05 | 0.0016 | (0.491, 0.658, -0.571) | 0.98 | 0.01500 |
| 中途 | 299.29 | 0.5012 | (-0.563, 0.499, 0.659) | 0.98 | 0.02484 |
| 末段 | 24.28 | 0.9595 | (0.335, 0.630, -0.701) | 0.98 | 0.03864 |

- `NIGHT_CYCLE_SECONDS=600`，`TIME_LIMIT` 直接取自该值；HUD 显示 10 分钟并每帧按剩余时间计算白天/黄昏/深夜阶段。
- 天空球程序化生成星点/绿色偏蓝夜空渐变/两层视差云/带纹理月亮；`game/assets/sky/night_clouds.png`、`night_moon.png` 为真实加载的贴图（`cloudTexture:true, moonTexture:true`）。
- 月光是场景的方向光，后段云、星、月亮仍在变化，强度保持 0.98；视野收缩只由 FogExp2 密度承担，火炬光强不随倒计时衰减。
- 生成脚本：`tools/qa-tools/generate_sky_assets.py`；夜空实现：`game/play/nightSky.js`。

## 2. 白眼：无文字轮廓透视

证据：`game_cdp_qa_log.txt`、`night_xray_qa_log.txt`、`upgrade_xray_01_outline.png`。当前完整回归中：

- `style: "outline"`、`labels: false`，不再有任何名称 Sprite；
- 3 个核心晶体、14 组普通/军械门、4 座撤离门、5 座地标与 4 处院落设施合计 **30 个目标 / 182 个轮廓网格**；
- 轮廓材质全部 `depthTest=false`、`renderOrder=1050/1051`，可穿墙看到真实几何绕线；
- 30 秒后 HUD 状态消失，`getXrayState().active=false`；
- 游戏完整回归中 Xray 激活/过期均通过，核心塔的新几何也进入关键建筑轮廓组。

## 3. 灰烬粒子与火炬沿光向余烬

证据：`game_cdp_qa_log.txt`、`upgrade_torch_embers_01.png`、`upgrade_torch_embers_crop.png`。

- `createAshParticles()`：6400 个 Points 固定在 **世界空间**；顶点位置由 `position` 与固定噪声种子计算，`updateAsh()` 更新 `uTime` 时不再把整个粒子场移动到玩家附近，因此转动视角不会带动粒子。`gl_PointSize` 受距离和噪声控制。
- 60 个壁挂火炬各 12 个余烬，共 **720 个**；使用一个 `InstancedMesh`（屏幕对齐 billboard、加色混合、深度写入关闭），由 `updateTorchEmbers()` 沿每个火炬的 `lightDirection` 推进、按生命周期缩放，并用 `pulse = 0.62 + 0.38*sin(...)` 周期改变大小；`torchEmberCount=720`。
- QA 读取的采样：世界位置与光向来自真实火炬锚点；切换为实例化余烬后，截图可见火焰下方的橙色光点。
- 说明：本轮的余烬实现替换了上一版未能稳定显示的 GPU Points 自定义着色器版本；灰烬继续沿用 GPU Points。

## 4. 奔跑表现

- `HeroMotionLayer` 包住角色可视节点，按 Run 动作相位叠加前倾（0.155 rad）、前后冲势、上下起伏与侧倾，具体在 `updateHeroMotion(dt)` 中；一/三人称切换与动作混合器不受影响。
- 新角色的基础动作已重新定向到 Q 版骨架（`retarget_base_actions_to_chibi.py`）：Idle 参考帧对齐到 fitted rest、Walk/Run 保留源动作相对 Idle 的世界旋转差；最终 QA 中 3 个角色的 clip 均为 `AN_Base_Idle`（3s）/ `AN_Base_Walk`（1s）/ `AN_Base_Run`（0.667s）。
- 检查图：`tools/character-base/renders/new_character_proof/*fin_new_run_*.png`、`newchar_game_mint_run.png`。
- 注意：这是视觉表现层的改善，不改变根运动/位移物理；没有做动作捕捉级的手脚 IK 接触修正。满分观感建议在完整播放时再人工验收。

## 5. 可进入的多层核心塔

证据：`tower_qa_log.txt`、`tower_qa_01..08_*.png`。

| 检查 | 结果 |
| --- | --- |
| 位置 / 尺寸 | 核心庭院中心（96, -96）；外墙半宽 9.6m、墙高 15m；运行时隐藏旧 CoreSpire 的 7 个网格并移除旧地标碰撞体 |
| 入口 | 东侧正门（z=0）与南侧正门（z=+half）；旧南侧封石在门外，可绕行；测试从东侧外面真实按 W 走入 |
| 楼层/楼梯 | 中层 4.2m、顶层 8.4m；西阶 y 0→4.2m、东阶 y 4.2→8.4m，逐段行走采样成功 |
| 高度碰撞 | `groundHeightAt(px,pz,fromY)` 增加 `coreTowerHeightAt()` 层间选面；旧 Muster Yard 高台/楼梯仍正常 |
| 核心位置 | 第二枚核心 `baseY=8.4`，位于顶层祭台；顶层自动拾取成功（走到 1.3m 内）；在顶层 2.75m 外点击拾取也成功 |
| 从低层拾取 | 自动拾取检查需要高度差 <1.2m；低层无法拿到顶层核心 |
| 行走/碰撞 | 新增 13 个塔体碰撞体；塔内地面、中层与顶层都能站立；测试走楼梯、走到北墙、离开东门均正常 |
| Xray/拾取 | 新塔网格进入关键建筑轮廓组；墙/地板成为 `pickables`，不可穿墙点击 |
| 灯光/材质 | 3 盏内室点光、程序化石墙/地板/楼梯、金色饰带、壁灯/入口火盆、窗与金色徽记 |

- 进入路线：核心庭院东侧正门（推荐）或绕到南门外；底层西侧楼梯上到中层，再走东侧楼梯到顶层。第二条楼梯的开口朝向与第一条相反。
- 测试中还确认东门进入后实际移动、到顶后走到墙边被正常阻挡；塔内相机/楼梯转向无崩溃。高度函数对超过 0.5m 的落差会阻止移动，因此不会出现从顶层楼板直接跨到庭院的情况（这是逻辑约束，未单独做跌落性能测试）。

## 6. 奔跑方式设置

证据：`sprint_mode_qa_log.txt`、`sprint_qa_01_pause_toggle.png`。

| 模式 | 操作 | movement 采样 |
| --- | --- | --- |
| hold | 按住 W | moving=true, running=false, speed=2.6 |
| hold | 再按住 Shift | moving=true, running=true, speed=5.0 |
| hold | 松开 Shift，W 仍按住 | running=false, speed=2.6 |
| toggle | 在暂停“操作”页将下拉改成“按 Shift 切换”并保存 | settings.sprintMode=toggle，localStorage 同步 |
| toggle | 按住 W，点按 Shift 一次 | running=true, sprintToggled=true, speed=5.0，松开 Shift 后仍奔跑 |
| toggle | 再点按 Shift | running=false, sprintToggled=false, speed=2.6（W 仍按住） |

设置入口：开始界面设置与暂停菜单“操作”页。切换模式时重置 toggle 状态并显示 toast。开始页设置结构亦由 `game/start.js` 读写。

## 7. 三名参考图新角色

证据：`new_characters_qa_log.txt`、`newchar_preview_{blonde,mint,ram}.png`、`newchar_game_{mint,blonde,ram}.png`、`tools/character-base/renders/new_character_proof/*fin_new_*.png`。

| 角色 | id | 预览加载 | 游戏加载 | 动画 clip | 身高 | GLB |
| --- | --- | --- | --- | --- | ---: | --- |
| 菲八 | blonde | 通过 | 通过 | Idle/Walk/Run | 1.8m | 25,457,036 B |
| 糯糯 | mint | 通过 | 通过 | Idle/Walk/Run | 1.8m | 26,348,876 B |
| 牛马 | ram | 通过 | 通过 | Idle/Walk/Run | 1.8m | 24,663,988 B |

- 角色卡片列表为 `dania, robot, blonde, mint, ram`；三张新卡片在预览页按需加载，静态头像先显示，加载后替换成实时缩略图。
- 选中流程通过真实预览 API 确认：`selected=mint` 后进入游戏，`getCharacter().id=mint`，三个动作 clip 正常。
- 三张 GLB 的 Blender/glTF 回读：1 mesh / 23 joints / 3 actions / 1 material / 3×4K 贴图；场景根为 `ARM_AshenBase`。
- 角色比对：预览页`newchar_preview_*`及 Blender 三视角/动作检查图使用同一最终模型；还原参考图的帽檐/紫色饰带/金发、薄荷发/红色大衣与大蝴蝶结、牛马制服/红领带/羊角等特征。
- 管线与限制见 `tools/character-base/README.md`：三名角色套用通用基础骨骼与基础动作；蒙皮权重来自 Tripo 自动绑骨后映射；旧自动加权试验不用于最终模型。新角色没有法杖/StaffAttack 动作，HUD 仍显示默认武器框。

## 8. 世界全图

证据：`docs/game/world_overview_map.png`、`map_generation_log.txt`。

- 生成器更新：从 `SHARD_DEFS` 读取第二枚核心的 `pos_m/baseY`（核心塔顶）；核心塔高亮扩为实际运行时的 19.2m 见方；面板和读图路线写明"核心塔 · 可进入（2 层 + 顶层）"。
- 重新生成 3200×2510 全图，含 3 个核心、7 个宝箱、18 组门、21 段封墙、5 座关键建筑与 4 处院落设施；第二枚核心图标移到核心庭院中央，不再在南侧大道。

## 9. 回归与已知限制

- `game_cdp_qa.mjs` 完整回归包含：门碰撞/E 开门、核心塔顶自动+点击拾取、塔顶第二核心、第三核心、撤离与胜利、四页暂停、7 个宝箱、60 火炬、背包、白眼激活/过期、第一人称 360°、高台宝箱、失败/重开、新角色可见性与游戏选择等；结果 **FINAL_ISSUES []**。
- 既有角色预览/预设/进入游戏回归 `characters_cdp_qa.mjs` 已在本轮重新运行：**ISSUES []**；新卡片未破坏 Dania/机器人的选择、涂装、保存、预设重载和进入游戏流程。
- 其他历史专项 QA（`controls_headed_cdp_qa.mjs`、`chest_access_cdp_qa.mjs` 等）仍保存在工具目录中；它们的旧报告反映上一轮状态，本轮新增功能的验收以上述日志与本报告为准。
- `maze_expanded_nav_check.mjs`、`map_content_access_audit.mjs` 的旧离线网格模型没有三维高度/楼梯，不能表示核心塔顶层；核心塔由 `tower_qa.mjs` 的实机走楼梯验证覆盖。
- 除核心塔外，其余四座地标仍不可进入；新角色无独立武器/技能；夜景与雾只影响氛围/可见度，不改变碰撞判定。
- 自动奔跑/镜头和鼠标锁定测试见历史 `controls_headed` 日志；本 QA 轮均为 headless `?qa` 指针锁定旁路。真实鼠标锁定已在此前轮通过，但仍建议在桌面浏览器里人工确认一次手感。

## 10. 本轮涉及的主要文件

- `game/play/play.js`、`game/play/nightSky.js`、`game/play/environment.js`、`game/play/coreTower.js`、`game/play/index.html`
- `game/index.html`、`game/start.js`、`game/characters/{index.html,characters.js,presetStore.js}`
- `game/assets/sky/*`、`game/assets/models/characters/*`、`game/assets/characters/*_avatar.png`
- `tools/qa-tools/{night_xray_qa,tower_qa,new_characters_qa,sprint_mode_qa,game_cdp_qa,map_visual_qa}.mjs`、`generate_world_overview_map.py`、`generate_sky_assets.py`
- `tools/character-base/*`（最终 blend、管线脚本与 README）
- `docs/game/world_overview_map.png` 与本报告引用的截图/日志
