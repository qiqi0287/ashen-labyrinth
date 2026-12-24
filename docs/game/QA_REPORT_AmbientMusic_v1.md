# QA Report — v1.10.0 全局氛围音乐《灰幕回廊 · 余烬长夜》

日期：2026-12-23 · 项目：《灰幕回廊 · 余烬试炼》 · 版本：v1.10.0  
范围：为开始界面、游戏本体、角色预览与怪物档案加入统一的 60 秒循环氛围音乐；追猎音乐自动压低氛围音乐；M 键静音 / 恢复；播放位置跨页延续；不改动既有玩法与数值。

## 1. 结论

**通过。** 原创暗黑氛围曲已接入全站四个页面，Web Audio 循环、首次手势启动、跨页续播、M 键静音及追猎自动压低全部通过自动化验证；新音频无版权第三方素材。

| 检查 | 结果 |
| --- | --- |
| `ambient_music_qa.mjs` | **19/19 PASS**；ISSUES [] |
| 开局面板 | 音乐延迟到第一次用户手势后启动，之前不会自动出声 |
| 页面覆盖 | 开始界面 / 角色预览 / 怪物档案 / 游戏本体均加载同一音乐并恢复之前位置 |
| 追猎联动 | `GameAudio.setChaseMusic(true)` → 氛围音量 0.36→0.11；关闭追猎 → 0.36 |
| 音频生成 | 60.000 s / 32 kHz / 立体声 / 16-bit；peak 0.7481，RMS 0.1461；循环接缝校验通过 |
| 输出文件 | `ambient_grey_veil.wav`，7,680,044 B，SHA-256 `449c563a161e3bc887b5f78781af4510638fe2335d3ae76798fb1ed33b01814b` |

## 2. 找歌与版权说明（抖音）

我先按“去抖音找”做了检索。搜索结果里气质合适、可直接在**抖音 / 汽水音乐**试听的热门恐怖悬疑配乐包括：

- 猫七小闪电《疯宴：扭曲华尔兹（恐怖诡异惊悚灵异配乐）》(Instrumental)：<https://www.douyin.com/qishui/song/7511395135096277002>
- 猫七小闪电《血色迷雾：禁断仪式（恐怖诡异惊悚灵异配乐）》（伴奏）：<https://www.douyin.com/qishui/song/7511687772946106402>

这两首带有明确作者与平台版权信息，不能在未获授权的情况下直接下载并打包进站点。因此我**没有使用它们的录音、采样或旋律**，而是以“抖音上恐怖悬疑 / 扭曲华尔兹配乐”的暗黑、飘忽、诡谲气质为参考，为游戏原创了一首同名新曲 **《灰幕回廊 · 余烬长夜》（Grey Veil - Ember Nocturne）**。如果你之后拿到某首抖音曲目的明确授权 / 下载文件，可以直接替换 `game/assets/audio/ambient_grey_veil.wav` 并更新本报告。

## 3. 曲目与实现

- **原创合成**：`tools/qa-tools/generate_ambient_music.py` 使用 NumPy 生成，无采样、无第三方录音、无版权素材。60 秒无缝循环，32 kHz 立体声 16-bit。
- **调性 / 结构**：D 小调、持续 D 低音；四个 15 秒段落依次为 **Dm(add9) → B♭maj7/D → Gm7/D → A(add4)/D**，最后一小节回落到下一圈的 Dm。
- **配器层**：并联振荡器大垫音、低音 drone（D1/D2/A2/D3）、3/4 慢速玻璃八音盒旋律（52 个音符，60 BPM）、低沉远钟（每段一次）、低频风声、高频气声、四次反向呼吸式 swell；全体旋律声部进入 3.8 秒的 FFT 卷积大厅混响。
- **无缝性**：所有事件通过循环起点回绕写入，噪声用循环 FFT 生成，混响用循环卷积；报告见 `tools/qa-tools/ambient_music_report.json`。
- **播放架构**：`game/ambient.js` 在所有四个页面作为 classic script 加载，使用 Web Audio 的 `AudioBufferSourceNode(loop=true)`；第一次 `pointerdown` / `keydown` 时 `AudioContext.resume()` 并开始播放（符合浏览器自动播放策略）。播放位置每 1.5 秒及 `pagehide` 时存入 `sessionStorage`，下一个页面从该位置继续。
- **全局静音**：`M` 键切换静音 / 开启，状态保存在 `localStorage`（`ashen.ambient.muted`）；开始界面开发者说明与游戏暂停菜单的“操作”页均已列出。
- **追猎联动**：`game/play/audio.js` 的 `setChaseMusic()` 调用 `window.AshenAmbient.setDuck(active)`；追猎音乐响起时氛围音量从 0.36 降到 0.11，停止后恢复。音效仍走原有 `GameAudio` Web Audio 引擎。
- **边界**：页面切换本身仍是一次文档导航，浏览器要求新页面再次手势后才能解除 AudioContext 的挂起；跨页时保留的是播放位置，不是在导航过程中连续不断的一条 audio stream。当前没有单独的音量滑杆（只有 M 静音 / 恢复）。

## 4. 自动化验证

```powershell
# 生成 / 重建音乐（需要 numpy；先生成已有 13 个音效时可运行 generate_audio_assets.py）
& 'C:\Users\qiqi\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe' tools/qa-tools/generate_ambient_music.py

# 19 项全站氛围音乐 QA（自带 Edge / CDP，需要本地 8123 服务）
node tools/qa-tools/ambient_music_qa.mjs
```

- `ambient_music_qa.mjs` 实测结果：**19 项检查全部通过，0 失败，ISSUES []**。覆盖：
  - 开始页在鼠标手势之前 AudioContext 为 suspended、音乐不自动播放；第一次点击后 started=true、contextState=running、音量淡入到 0.36；
  - 播放 1.5 秒后 offset 前进；M 静音目标音量为 0、localStorage 持久化，再按 M 恢复 0.36；
  - 导航到角色预览、怪物档案、游戏本体后，音乐管理器重新加载音频并从 `sessionStorage` 的偏移继续；
  - 在游戏页通过 `GameAudio.setChaseMusic(true/false)` 触发追猎：氛围音乐 ducked=true / targetGain=0.11，停止后 ducked=false / targetGain=0.36；
  - 所有页面无未捕获异常、无 console error/warning。
- 证据：
  - `docs/game/ambient_music_qa_log.txt`（完整检查输出）
  - `docs/game/ambient_music_qa_report.json`（机器可读结果）
  - `tools/qa-tools/ambient_music_report.json`（曲目指标：层 RMS / 峰值 / 接缝）
- 相关回归：接入氛围音乐后重新运行 `game_cdp_qa.mjs`（本地 8123，`?qa`），进程以 exit code 0 结束，末尾结果 **FINAL_ISSUES []**；全站音乐 QA 同时报告开始 / 角色 / 档案 / 游戏页均无未捕获异常或 console warning。历史完整网页回归日志见 `docs/game/game_cdp_qa_log.txt`（v1.9 基线）。

## 5. 版本与部署

## 6. 部署记录

- v1.10.0 已部署到 GitHub Pages：提交 `785419992200c0b3383d2d54e604ad2a6cbf6a27`，Pages build=built（2026-12-23T13:18:56.164Z）。
- 线上清单：**76 文件 / 195,744,338 B**，label `v1.10.0`；站点共 **84 文件 / 195,825,446 B**。
- 线上核对：`/updater/manifest.json` label/fileCount/totalBytes 一致；`game/ambient.js` 已包含 `window.AshenAmbient` 与版本标记；`game/assets/audio/ambient_grey_veil.wav` HTTP 200，7,680,044 B。
- 增量更新器回归：`updater_core_qa.mjs` **12/12**、`updater_page_qa.mjs` **49/49**，均为 0 failed。
- Release tag `v1.10.0` 已发布（release id 494620508），源码包 `DaniaAshenLabyrinth_Game_Source_v1.zip` 为 676,295,966 B（asset id 928159490，SHA-256 `fb466baa0a96525eaa4684114a700be657392429affc141d70aa69fa7fcf250f`）。

## 7. 后续页面

- v1.11.0 新增的 `game/tutorial/` 教程关同样加载 `game/ambient.js`。`tutorial_qa.mjs` 中验证了教程页首次真实鼠标手势后 `AshenAmbient` 进入 `running`；原有四页的 19 项音乐专项回归（`ambient_music_qa.mjs`）继续通过。
