# QA Report — 夜空云雾、角色灯光、宝箱掉率与第三人称镜头 v1

日期：2026-12-22  

> **2026-12-24 后续修订：** 后续版本已将宝箱三选一权重改为 1:1:1（各 1/3），并调整了余烬核心堆叠 / 单枚丢弃与希夷常态感知范围；本文的权重记录为当时历史。最新测试见 [QA_REPORT_BloodMoon_v1.md](QA_REPORT_BloodMoon_v1.md)。

> **v1.9.0 更新：** 宝箱掉率已改为每箱单件的三选一（白眼 / 复活甲 / 手电筒权重 50 / 50 / 25，归一化约 40% / 40% / 20%），本文的 50/50 掉率记录为当时历史。最新结果见 [QA_REPORT_MonstersItems_v1.md](QA_REPORT_MonstersItems_v1.md)。
范围：移除角色随身点光；重构 10 分钟夜空/夜云与随机月光遮挡；宝箱改为每箱只抽 1 件、白眼/复活甲各 50%；修复在补给舱旁旋转第三人称镜头时的突然放大。  
方法：Edge headless + Chrome DevTools Protocol（CDP），本地静态服务器 `http://127.0.0.1:8123/game/play/?qa`，读取游戏调试 API 并截取真实渲染帧。所有最终结果均在下述代码状态上重新执行。  
部署：GitHub Pages 提交 `906da1cc23f9e6958e5cd74e06e6a551db817029`（Pages build=built），站点为 <https://qiqi0287.github.io/ashen-labyrinth/>。

## 结论

**通过（附注与已知限制）。**

- 夜空 QA：4 层云 + 连续薄雾；月光透过率在 57 个扫描点上为 **0.1979–0.9400**，月光直射强度同步在 **0.4298–0.9388** 变化；无 console error/warning，`CHECKS failed=0`，`ISSUES []`。
- 角色灯光：`getLightingInfo().playerLight = null`，角色附近无贴身点光；游戏完整回归 `FINAL_ISSUES []`。
- 宝箱掉率：表数据为 `weighted_pick`，白眼/复活甲活动槽位均为 `chance=50`；7/7 宝箱实际开启成功，每箱恰好 1 件；该次随机样本为白眼 ×6、复活甲 ×1（随机结果非期望值断言）。
- 镜头：修复前在补给舱旁同一位置/角度可复现 `camDistAllowed=1.05m` 的特写；修复后 360° 每 20° 采样均保持 **5.2m**；结构阻挡仍生效（4.33m）。`CHECKS failed=0`，`ISSUES []`。
- 回归：`game_cdp_qa.mjs`、`night_xray_qa.mjs`、`monster_qa.mjs`、`chest_access_cdp_qa.mjs`、`chest_deep_qa.mjs`、`new_characters_qa.mjs` 均通过。

## 1. 夜空 / 云雾与随机月光

### 实现

- 云纹理：`game/assets/sky/night_clouds.png` 更新为 **2048×1024** 双轴可平铺程序化云密度图，由 [generate_sky_assets.py](../../tools/qa-tools/generate_sky_assets.py) 生成。宽尺度低/中频云团 + 细节侵蚀边缘；RGB 保留云内柔和明暗。
- 着色器：`game/play/nightSky.js` 改为 **4 层射线平面云 + 1 层连续薄雾**（提前合成在云层下方）。每层按独立尺度、偏移和风向漂移；使用月亮方向的自阴影采样生成云内遮挡暗部、迎月面银蓝边缘光和近月透光高光。
- 修正空洞：删除旧版月亮周围的强制 `cl *= … moonDist` 清空以及天顶淡出，云层可覆盖屏幕中央与天顶。
- 随机遮月：CPU 使用同一纹理/层参数在月亮方向计算 `moonTransmission`；每帧令 `state.sun.intensity = 0.98 × (0.30 + 0.70 × moonTransmission)`，`getSkyInfo()` 暴露 `cloudLayers / cloudSampling / moonTransmission / moonLightBase / moonLightFloor`。
- 调试：`getSkyInfo()` 还返回云纹理尺寸与月光直射强度，便于自动化。

### 扫描结果

`sky_cloud_qa.mjs` 以 10 秒步长扫描 590→30 秒（57 个点，含实际帧时钟推进）：

| 指标 | 结果 |
| --- | --- |
| 云层数 / 纹理尺寸 | 4 / 2048×1024 |
| 月光透过率 min–max | 0.1979–0.9400 |
| 月光直射强度 min–max | 0.4298–0.9388（基准 0.98） |
| 透光→光强公式最大误差 | 0.000034 |
| 角色随身灯光 | `playerLight: null`，`nearbyPointLights: []` |
| 检查结果 | `CHECKS {"failed":0}`、`ISSUES []` |

高月仰角（`dirY≈0.69–0.70`）截图点的透光率为 0.8484（高）/ 0.6061（中）/ 0.3956（低）；`night_xray_qa.mjs` 三个时刻为：

| 时刻 | moonTransmission | 月光直射强度 | FogExp2 密度 |
| --- | ---: | ---: | ---: |
| 开局 | 0.6835 | 0.7629 | 0.0150 |
| 中途 | 0.4330 | 0.5910 | 0.0248 |
| 末段 | 0.4926 | 0.6319 | 0.0387 |

### 视觉证据

- 修复前/后并排：[sky_cloud_qa_before_after.jpg](sky_cloud_qa_before_after.jpg)（左：旧稀疏云与月亮周围留空；右：新分层云、月侧亮边）；原始修复前截图 [sky_before_01_start.png](sky_before_01_start.png)。
- 高月仰角透光序列：[clear](sky_cloud_qa_02_clear_moon.png) → [partial](sky_cloud_qa_03_partial_moon.png) → [blocked](sky_cloud_qa_04_blocked_moon.png)。
- 天顶覆盖：[sky_cloud_qa_05_zenith_fill.png](sky_cloud_qa_05_zenith_fill.png)。完整日志：[sky_cloud_qa_log.txt](sky_cloud_qa_log.txt)。
- 正常游戏 HUD / 三阶段：[upgrade_sky_01_start.png](upgrade_sky_01_start.png)、[upgrade_sky_02_mid.png](upgrade_sky_02_mid.png)、[upgrade_sky_03_late.png](upgrade_sky_03_late.png)。

## 2. 移除角色随身灯光

- `game/play/play.js` 删除了跟随角色的 `PointLight(0xffd1a3, 18, 22, 1.6)` 创建、逐帧位置更新和 `state.playerLight` 状态；`getLightingInfo().playerLight` 返回 `null`。
- 角色现在由方向月光（随云层遮挡变化）、环境半球光/补光、60 盏固定壁挂火炬（12 盏就近点光池）照明；复活甲触发时的短暂隐匿水泡属于技能反馈，不是随身持续光源。
- 游戏完整回归的 `FINAL_SYSTEMS.lighting.playerLight` 为 `null`，`sky_cloud_qa` 的独立检查与 `night_xray_qa` 日志也均为 `null`。
- 视觉参考：[game_qa_01_start.png](game_qa_01_start.png)（无随身光晕）。夜间无光源处会更暗，这是移除该功能后的预期行为。

## 3. 宝箱掉率 50/50

- `game/data/loot_tables.json`：外层 `rollMode: "weighted_pick"`；白眼槽位 `chance=50`、复活甲槽位 `chance=50`，两者 `min=max=1`；槽位 3–4 预留。每次开箱按权重只抽 **1 件**；旧的 `independent_slots` 模式仍支持但当前不启用。
- `monster_qa.mjs`：读取并断言 `rollMode=weighted_pick`、两个活动槽位各 50%；钟楼院宝箱实际掉落恰好 1 件且弹窗与掉落一致。若抽到白眼，为继续测试复活甲分支，QA 通过 `giveItem('revive_armor', 1)` 补齐。
- `chest_access_cdp_qa.mjs`：7/7 宝箱逐个实际打开；每箱掉落恰为白眼/复活甲之一，检查 `oneOfTwo` 全为 true；该次累计白眼 6、复活甲 1。说明：7 箱样本不用于统计期望验证，50/50 由配置权重与加权抽取逻辑保证。
- `chest_deep_qa.mjs`：战利品数据（2026-12-22 最终运行）记录 `rollMode=weighted_pick`、两个活动槽位各 50；钟楼院宝箱单件掉落、弹窗、无限堆叠（+2000）均通过。
- 说明：`chest_access_cdp_qa.mjs` 的首轮发现高台宝箱从地面定位无法进入交互高度；已将 QA 定位改为平台高度（`fromY=2.2`）后重跑，7/7 全部通过。该问题属于 QA 传送高度，不是宝箱逻辑回归；`game_cdp_qa.mjs` 通过台阶走向高台宝箱同样通过。

## 4. 第三人称镜头突然放大

### 复现与根因

用户给出的第三人称录像显示：在启动落点庭院、靠近粉色顶部补给舱/掉落舱时，旋转视角到某段角度，角色会瞬间占满屏幕。本地复现（`camera_probe`，同一位置和镜头参数）确认：

- 玩家站在补给舱旁（`teleportBlender(6, 6.86)`，世界坐标约 (12, 0, −13.72)），`pitch=0.27`、`camDist=5.2`。
- 修复前 yaw=0°（相机正对补给舱方向）时 `camDistAllowed=1.05`；相邻 yaw 20° 仍为 1.05，到 yaw 60° 才恢复 5.2。
- 原因是 `updateCamera` 调用 `collidesAt` 时把 `state.solids` 中的 **`loot:` 掉落舱/补给点碰撞体**当成镜头障碍。该碰撞体距玩家较近时，镜头收线立即缩到最小距离 1.05m。

### 修复

- `collidesAt(px, pz, radius, footY, options)` 新增 `options.ignoreSmallProps`；镜头调用传入该选项，忽略 `loot:`、`chest:`、`debris:` 等小型道具碰撞体。
- 墙体网格、关闭门、房间/地标建筑、断墙（ruin）碰撞保持不变；角色移动碰撞逻辑不变。
- 新增只读调试 API `getCameraInfo()`（`camDist / camDistCurrent / camDistAllowed / blocked`），便于回归定位。

### 结果

| 场景 | 结果 |
| --- | --- |
| 补给舱南侧（`6, 6.86`）yaw 0°–340°，每 20° | 全部 `allowed=5.2`、`blocked=false`，最小采样 5.2 |
| 补给舱东侧（`6.86, 6`）yaw 0°–340°，每 20° | 全部 `allowed=5.2`、`blocked=false`，最小采样 5.2 |
| 庭院边缘结构阻挡（`5.4, 6.6`） | yaw 280°/300° 仍被结构阻挡，`allowed=4.33/4.77` |
| 最终结果 | `CHECKS failed=0`、`ISSUES []` |

视觉证据：[camera_zoom_qa_before_after.jpg](camera_zoom_qa_before_after.jpg)（左：修复前 1.05m 特写；右：同一位置/角度 5.2m 正常取景）；单帧 [camera_zoom_qa_before.png](camera_zoom_qa_before.png)、[camera_zoom_qa_01_after.png](camera_zoom_qa_01_after.png)。日志：[camera_zoom_qa_log.txt](camera_zoom_qa_log.txt)。

取舍：补给舱等小型道具现在不再触发镜头收线；当它恰好挡在镜头与角色之间时会短暂遮挡角色，而不是把相机拉近。结构墙体仍优先防止穿墙。若后续希望完全消除遮挡，可为被镜头遮挡的小道具增加透明度淡出。

## 5. 回归结果

| 脚本 | 结果 / 日志 |
| --- | --- |
| `sky_cloud_qa.mjs` | `CHECKS failed=0`, `ISSUES []`；[sky_cloud_qa_log.txt](sky_cloud_qa_log.txt) |
| `camera_zoom_qa.mjs` | `CHECKS failed=0`, `ISSUES []`；[camera_zoom_qa_log.txt](camera_zoom_qa_log.txt) |
| `night_xray_qa.mjs` | `ISSUES []`；[night_xray_qa_log.txt](night_xray_qa_log.txt) |
| `game_cdp_qa.mjs` | `FINAL_ISSUES []`；[game_cdp_qa_log.txt](game_cdp_qa_log.txt) |
| `monster_qa.mjs` | `FINAL_ISSUES []`、`PAGE_ISSUES []`；`monster_qa_summary.json` 为 `PASS`；[monster_qa_log.txt](monster_qa_log.txt) |
| `chest_access_cdp_qa.mjs` | 7/7 开启，每箱恰好 1 件，`LOOT_ALL_CHESTS_CHECK.problems=[]`，`ISSUES []`；[chest_access_cdp_qa_log.txt](chest_access_cdp_qa_log.txt) |
| `chest_deep_qa.mjs` | `ISSUES []`；[chest_deep_qa_log.txt](chest_deep_qa_log.txt) |
| `new_characters_qa.mjs` | `ISSUES []`；[new_characters_qa_log.txt](new_characters_qa_log.txt) |

## 6. 已知限制与说明

- 夜空采用风格化的 **4 层射线平面 + 薄雾** 体积感实现，不是逐像素三维体积云/光线步进；其光照是月向自阴影近似与银边/透光项，不等同于物理体积散射。
- 云层/薄雾是程序化纹理与着色器，没有新增 3D 角色或独立云模型；控制台与运行时异常为零，但没有单独的帧耗时基准测试。
- 云影只影响方向月光直射强度；环境半球光与火炬光强保持用于夜景可读性。
- 小道具遮挡取舍见第 4 节。
- 角色灯光移除后，离火把/月光较远的区域更暗——这是按需求移除随身光源后的预期结果。
- 高台宝箱的 `chest_access` 传送高度已在 QA 脚本修正；游戏内通过台阶到达高台并开启宝箱由 `game_cdp_qa.mjs` 覆盖。
