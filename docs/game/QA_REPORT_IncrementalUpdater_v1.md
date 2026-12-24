# 增量更新器 QA 报告（Incremental Updater v1，含安全修订）

日期：2026-12-22；安全修订与 v1.8 部署：2026-12-23  
功能：已下载完整游戏或仓库副本的用户不必重新下载整包；选择本地游戏根目录后，工具读取线上清单、逐文件比较，只新增/更新必要运行文件，并在安全范围内清理废弃的 game/updater 文件。  
相关代码：`updater/`、`tools/deploy/game_update_manifest.mjs`、`tools/deploy/github_pages_deploy.mjs`、`game/index.html`、`game/start.css`

## 1. 结论

- **功能可用**：浏览器端完整流程通过（OPFS 文件夹句柄走生产 File System Access API 代码；原生文件夹选择弹窗仍需手动授权）。真实线上清单与合成清单两类测试均通过。
- **自动 QA**：核心/清单 **12 项通过**（0 failed）；浏览器端 **49 项通过**（0 failed，全部阶段 `ISSUES []`）。
- **安全修订（2026-12-23）**：修复用户反馈的“最新源码包被提示删除大量文件、只更新两个 README”误报——清单不再管理任何 `*.md`，默认清理范围收窄为 `game/`、`updater/`，`tools/`、`vendor/` 的额外文件始终保留，旧版“严格镜像 tools”清理取消。
- **v1.12.0 线上部署（角色专属技能）**：提交 `39081bbb646c6792231487517d19a1c23cdbe98d`，Pages build=built；线上清单 **80 文件 / 197,060,629 B**，`label = v1.12.0`，`generatedAt = 2026-12-23T15:35:08.324Z`；staging 上重跑核心 QA **12 项 / 0 failed**、页面 QA **0 failed**（真实 80 文件清单）；站点总文件 88 个 / 197,153,059 B。线上 `/updater/manifest.json` 已核对为 label v1.12.0、80 文件、197,060,629 B。
- **v1.11.0 线上部署（教程关）**：提交 `a2b2bce2b36039bd2cf71ecb543b150658a14f49`，Pages build=built；线上清单 **79 文件 / 195,839,195 B**，`label = v1.11.0`，`generatedAt = 2026-12-23T14:00:31.275Z`；staging 上重跑核心 QA **12 项 / 0 failed**、页面 QA **49 项 / 0 failed**；线上 `/updater/manifest.json` 核对为 label v1.11.0、79 文件、195,839,195 B。站点总文件 87 个 / 195,925,939 B。
- **v1.10.0 线上部署（全局氛围音乐）**：提交 `785419992200c0b3383d2d54e604ad2a6cbf6a27`，Pages build=built；线上清单 **76 文件 / 195,744,338 B**，`label = v1.10.0`，`generatedAt = 2026-12-23T13:11:07.457Z`；staging 上重跑核心 QA **12 项 / 0 failed**、页面 QA **49 项 / 0 failed**；线上 `/updater/manifest.json` 核对为 label v1.10.0、76 文件、195,744,338 B。站点总文件 84 个 / 195,825,446 B。
- **v1.9.1 线上部署（希夷透明材质修订）**：提交 `b249570ec81427ff5e04285cc9118609e63b156f`，Pages build=built；线上清单 **74 文件 / 188,055,223 B (179.34 MB)**，`label = v1.9.1`，`generatedAt = 2026-12-23T12:39:37.237Z`。staging 上重跑核心 QA **12 项 / 0 failed**、页面 QA **49 项 / 0 failed**；部署后线上 manifest label / xiyi.glb 大小与 SHA-256 已复核。
- **v1.9.0 线上部署（怪物 / 手电筒更新后复验）**：提交 `ee37ea15b675a87677a236e04e40eeba32a9f091`，Pages build=built；线上清单 **74 文件 / 187,912,963 B (179.21 MB)**，`label = v1.9.0`，`generatedAt = 2026-12-23T11:32:40.733Z`。部署前对 staging 清单重跑核心 QA **12 项 / 0 failed**、页面 QA **49 项 / 0 failed**；部署后线上 label / 文件数已用无缓存请求复核。
- **v1.8.1 线上部署（嘴型修复后复验）**：提交 `1576e32db00724c3f3734d8cea542dc7fe4077c9`，Pages build=built；线上清单 **64 文件 / 181,716,748 B (173.30 MB)**，`label = v1.8.1`，`generatedAt = 2026-12-23T08:57:12.887Z`。该次部署后重跑核心 QA **12 项 / 0 failed**、页面 QA **49 项 / 0 failed**；本地 8124 页面显示 64 文件 / 173.30 MB / v1.8.1。
- **v1.8 线上部署**：提交 `092ca77c4cde8d1103ba8e0f976a018791b0a0b7`，Pages build=built；线上清单 **64 文件 / 183,185,940 B (174.70 MB)**，`label = v1.8`，`generatedAt = 2026-12-23T07:22:16.917Z`；清单不含 README/markdown，删除范围与忽略规则如第 3 节。
- **UI 回归**：开始界面第 07 项“检查更新”在默认窗口与 1366×768 视口完整显示；开发者说明“增量更新”段落可打开。

> 自动化用 Origin Private File System（OPFS）目录句柄替代系统文件夹选择弹窗；除原生弹窗和权限确认外，扫描、哈希、下载、写入、删除与重新扫描走生产代码。原生弹窗需要用户手势，不在自动测试覆盖内。

## 2. 入口与更新流程

- 在线更新器：<https://qiqi0287.github.io/ashen-labyrinth/updater/>（v1.12.0 已上线；提交 `39081bbb`）。
- 开始界面第 07 项“检查更新”在新标签页打开 `/updater/`。旧下载包没有该入口时，直接访问在线地址。
- 本地已有 `updater/` 时（例如源码包或旧仓库副本），从 localhost 打开会读取官方站点的 `/updater/manifest.json`；GitHub Pages 返回 `Access-Control-Allow-Origin: *`。可用 `?base=` 指定测试源。
- 用户流程：
  1. 点击“选择本地游戏文件夹”，选择包含 `game/`、`tools/`、`vendor/` 的根目录（若外层只有一个游戏子目录会自动进入）。
  2. 工具递归扫描受管目录，按大小与 SHA-256 与最新清单比较。
  3. 列出新增/更新/删除/未变计数及逐文件名单；默认**只清理 `game/`、`updater/`** 中废弃的运行文件。`tools/`、`vendor/` 的额外文件与 README/docs/QA 文件不会被删除或更新。
  4. 点击“开始更新”，逐个下载并核对字节数与 SHA-256，校验成功才写入；全部写入完成后才删除废弃文件。下载失败不会执行删除。
  5. 完成后提示刷新页面；可点击“重新扫描”再次确认。

## 3. 实现说明

### 3.1 文件与清单

- 页面：`updater/index.html`、`updater/updater.css`、`updater/updater.js`。
- 核心逻辑：`updater/core.js` 负责清单校验、路径安全、忽略规则、差异分类与删除范围；`updater/fs.js` 负责目录遍历、SHA-256、文件写入/删除与源根识别。
- 清单生成：`tools/deploy/game_update_manifest.mjs` 在部署时扫描 `game/`、`tools/`、`vendor/`、`updater/` 并写出 `updater/manifest.json`。`github_pages_deploy.mjs` 会先同步 `updater/` 源码，再生成清单并随站点上传。部署时通过 `GAME_UPDATE_LABEL` 写入标签（v1.8）。
- 线上清单（v1.8）：**64 个文件 / 183,185,940 B（约 174.70 MB）**，`generatedAt = 2026-12-23T07:22:16.917Z`，`label = v1.8`；`updater/manifest.json` 自身与 README/markdown 不在清单内，`updater/` 的运行文件在清单内。
- 清单字段：`schema: 1`、`generatedAt`、`managed`、`deleteScopes`、`strictDeleteScopes`、`ignore`、`files[{path,size,sha256}]`。
  - `managed` = `game/`、`tools/`、`vendor/`、`updater/`。
  - `deleteScopes` = `game/`、`updater/`；`strictDeleteScopes` = `[]`（保留字段以兼容旧页面）。
  - 忽略：`*.md`、`*.log`、`*.tmp`、`*.bak`、`*.pyc`、`node_modules`、`__pycache__`、`Thumbs.db`、`desktop.ini`、`updater/manifest.json`，以及任意以 `.` 开头的路径段。
  - README/markdown 不参与更新和删除；这修复了旧清单把本地较新 README 判为“待更新”的误报。

### 3.2 安全与边界

- 只接受清单声明目录内的相对路径；拒绝 `..`、绝对路径、盘符、重复路径、非法文件大小与非 64 位 SHA-256。
- 下载内容按清单中的大小与 SHA-256 校验后才写入；清单不能诱导写到受管目录之外。
- 差异列表和状态文本用 `textContent` 渲染，不把远端/本地路径拼进 HTML。
- 本地文件不上传；只从站点下载清单与差异文件。页面完成/异常后不保存目录句柄；下次需重新选择并授权。
- 文件系统写入只发生在用户选中的根目录句柄下；更新器不会修改根目录 README、docs、QA 文件或其他根目录文件。
- 删除只发生在 `deleteScopes` 覆盖的 `game/`、`updater/` 中，且只针对本地存在、清单中已不存在、未被忽略的文件；`tools/`、`vendor/` 额外文件永不删除。

### 3.3 浏览器与 UI

- 需要支持 File System Access API 的 Chromium 浏览器（Microsoft Edge / Google Chrome）以及 HTTPS 或 localhost 安全上下文；必须联网。
- 不支持时页面显示明确提示并禁用选择按钮；Firefox / Safari 无法使用。
- 检查阶段显示清单文件数、总体积、生成时间与来源；扫描后显示四项计数、逐文件列表、下载字节数、操作选项与更新进度。
- 可见选项现在只有“清理已废弃文件：只删除 `game/`、`updater/` 中不存在于最新版的旧文件”；“严格镜像 tools”可见选项已移除。HTML 保留一个隐藏的旧 `option-strict` input，仅为缓存了旧 updater.js 的客户端兼容；新逻辑完全忽略它，旧逻辑在 strict 范围为空的清单下也不会执行删除。
- 开始菜单第 07 项是普通链接（`target="_blank"`）；开发者说明补写范围、限制和独立入口。

## 4. 验证记录

### 4.1 核心与清单测试（Node）

命令：`node tools/qa-tools/updater_core_qa.mjs`  
日志：[updater_core_qa_log.txt](updater_core_qa_log.txt)  
结果：**12 项通过，0 failed**。

覆盖：

- 清单 schema、基本结构与字段校验；路径穿越、重复路径、非法哈希、范围外清理目录被拒绝。
- 新增/更新（大小不同、或大小相同但 SHA-256 不同）/未变分类。
- 默认清理范围仅 `game/`、`updater/`；关闭清理；保留 `tools/`、`vendor/` 额外文件、README、`*.md`、日志、隐藏文件、依赖缓存；同名 README 本地内容与线上不同也不会出现在计划中。
- 合成站点根目录下生成的清单只包含受管目录中未被忽略的文件；生成后逐项校验路径、大小和 SHA-256；清单不包含自身与任何 markdown。

### 4.2 浏览器端 QA（Edge CDP + OPFS）

命令：`node tools/qa-tools/updater_page_qa.mjs`  
日志：[updater_page_qa_log.txt](updater_page_qa_log.txt)  
结果：**49 项通过，0 failed / ISSUES []**。

staging 真实清单载入：

- `/updater/` 显示 **64 个文件、174.70 MB、标签 v1.8**；清单来源、文件数、范围与标题正确；选择按钮可用，文件夹 API 可用；开始界面入口存在。
- 自检截图：[updater_page_qa_01_real_manifest.png](updater_page_qa_01_real_manifest.png)。

合成清单全流程（6 个清单文件）：

- 默认计划 **2 新增 / 2 更新 / 1 删除 / 2 未变（`2,2,1,2`）**。删除范围之外的 `vendor/obsolete.css` 不在删除计划中。
- 页面展示的清理选项文本为“清理已废弃文件：只删除 `game/`、`updater/` 中不存在于最新版的旧文件。”；没有“严格镜像”选项标签。
- 点击“开始更新”后提示“更新完成：写入 4 个文件（40 B），删除 1 个旧文件”；`update-status` 为 success，开始按钮禁用。
- 更新后读回本地文件，验证：
  - 新增：`game/new-file.js`、`updater/theme.css`；
  - 更新：`game/engine.js`、`vendor/lib.js`（大小相同、内容哈希不同的两项也正确更新）；
  - 删除：`game/obsolete.js`；
  - **保留**：`vendor/obsolete.css`、`game/debug.log`、`tools/extra-source.mjs`、`updater/manifest.json`、`README.md`、`game/README.md`；
  - 未变：`game/story.txt`、`tools/tool.bin`。
- 测试下载服务只收到清单与 4 个变化文件请求；未变文件、旧文件没有被拉取。
- 重新扫描后为 **0 新增 / 0 更新 / 0 删除 / 6 未变**；由于 vendor extra 被保留，不会再次报告需要清理。页面无严格模式开关。
- 差异面板截图：[updater_page_qa_02_plan.png](updater_page_qa_02_plan.png)；同步后截图：[updater_page_qa_03_after_sync.png](updater_page_qa_03_after_sync.png)。
- 根目录识别：外层单子目录（`game-root/game/play/play.js`）自动下钻成功；无标记目录返回包含 `game/play/play.js` 的中文指引。

开始菜单与文档：

- 菜单共 6 项，新增 A 链接指向 `/updater/`、`target="_blank"`，标签为“检查更新”。
- 默认窗口与 1366×768 视口下全部菜单项都完整位于视口内；截图：[updater_page_qa_04_start_menu.png](updater_page_qa_04_start_menu.png)。
- 点击“开发者说明”可打开含新“增量更新”段落的弹层，新文案描述安全清理范围；所有阶段控制台 errors/warnings 为 0。

### 4.3 用户误报复现与 hotfix

- 用户反馈：最新源码包执行“更新检测”时提示删除“一堆”文件、只更新两个 README。
- 复现（hotfix 前）：
  - 最新 v1.7 源码包 staging 对旧清单：2 项更新（`game/README.md`、`tools/character-base/README.md`）+ 默认 1 项删除（`vendor/three/LICENSE`）；勾选严格 tools 时还会删除约 190 个 tools 文件。
  - 完整本地项目目录：默认清理把约 507 个 `vendor/three/` 额外文件（完整 Three.js 源码）列为删除。
- 根因：旧清单包含 `*.md`；默认删除范围包含 `vendor/`；`strictDeleteScopes` 包含 `tools/`。因此“完整源码包/开发工作区”里的 README、vendor 源码与 tools 工具被当成旧运行文件。
- 线上 hotfix（2026-12-22，提交 `9bc9bb4e`）：清单不再包含 markdown；`deleteScopes = ['game/','updater/']`；`strictDeleteScopes = []`。最新 v1.7 源码包 staging 重新比对为 **0 新增 / 0 更新 / 0 删除 / 64 一致**。
- 本地 v1.8 代码/UI：`updater/core.js` 默认 ignore 加 `*.md`；`updater/updater.js`、`updater/index.html` 移除 strict 可见选项并更新文案；`game/index.html` 开发者说明同步。v1.8 站点（提交 `092ca77c`）已带上新 UI，线上页面不再显示“严格镜像”。
- 记录：[updater_hotfix_qa_log.txt](updater_hotfix_qa_log.txt)。

### 4.4 部署后在线验证

- v1.8 站点提交 `092ca77c4cde8d1103ba8e0f976a018791b0a0b7`，Pages build=built；部署日志 `docs/game/github_pages_deploy_log.txt`。
- 线上 `/updater/manifest.json`：64 文件 / 183,185,940 B / `label=v1.8` / `generatedAt=2026-12-23T07:22:16.917Z`；`deleteScopes=['game/','updater/']`、`strictDeleteScopes=[]`、`ignore` 含 `*.md`，`files` 中无 markdown。
- 线上清单包含新角色：`blonde.glb = 26,269,580 B`、`mint.glb = 24,344,268 B`、`blonde_avatar.png = 167,091 B`（与本地优化资产一致）。
- 线上 `/updater/index.html` 已不含“严格镜像”文字，包含安全清理文案；`/updater/`、`/updater/manifest.json`、`/game/`、`/game/characters/` 均返回 200。
- 在线验证记录：[updater_live_qa_log.txt](updater_live_qa_log.txt)（线上清单/页面/入口 HTTP 检查；本地 staging 浏览器 QA 见 4.2）。

## 5. 未自动覆盖 / 已知限制

- **原生文件夹选择弹窗与系统权限确认**需要用户手势，无法在无头 Edge 中自动完成。QA 验证了浏览器支持检测、按钮状态以及 `showDirectoryPicker` 能力存在，但实际弹窗调用与权限确认没有自动执行；扫描/差异/写入/删除用 OPFS 句柄走生产代码。
- 目录选择后页面不持久化文件夹句柄；刷新页面或下次打开需重新选择并授权。
- 只支持 Chromium 系（Edge/Chrome）；Firefox/Safari 无此接口。必须联网。
- 默认清理只作用于 `game/`、`updater/`；`tools/`、`vendor/` 的额外文件永不删除（旧版本遗留的运行文件可能留在这些目录，但无害）。该保守策略是为避免破坏源码包/开发工作区，不能用于强制清空这两个目录。
- 旧版本下载包没有第 07 项，需要从在线入口进入；首次更新后 `updater/` 在清单内会一并同步。若旧包选择“严格镜像”也无效果，因为清单的 strict 范围为空。
- 迁移到 v1.8 时，旧 v1.7 源码包会看到新版本的真实差异（包括两个角色 GLB/头像和更新器文件），这是新版本更新，不是误报；应用完成后重新扫描应为 0 变化。v1.8 源码包则设计为 0 变化。
- 单次更新中途失败不会回滚已写入的文件；页面提示重新扫描后重试，校验失败的下载不会写入，下载阶段未结束时不会执行删除。
- 没有手工逐文件勾选；只提供“清理已废弃文件”一个开关。

## 6. 维护说明

- 每次修改 `game/`、`tools/`、`vendor/`、`updater/` 后，先刷新 `dist/dania-web` 的 staging 站点文件，再运行 `github_pages_deploy.mjs`；部署脚本会复制 `updater/` 源码并生成清单。不要手工编辑 `updater/manifest.json`。为清单写版本标签时设置 `GAME_UPDATE_LABEL`（如 `v1.8`）。
- 本机复现：`node tools/qa-tools/updater_core_qa.mjs`、`node tools/qa-tools/updater_page_qa.mjs`。浏览器 QA 自行占用端口 8124/8125，并写入 `docs/game/updater_page_qa_log.txt`；**不要把它的 stdout 重定向到同一个日志文件**，否则会因文件被占用而 EBUSY（脚本自己会写日志，直接运行即可）。
- 清单生成与更新器只管理运行目录；若以后要纳入 docs/QA 工具，必须重新设计清单/范围，不能直接扩大 `managed`。markdown 默认被忽略，是有意的安全边界。
- 发布源码包：`node tools/deploy/build_source_stage.mjs`，会包含本报告、`updater/` 源码、最终游戏资产、QA 证据与课程 README；源码包内的 `game/` 与站点清单使用同一批文件。发布前请从源码包 staging 复核一次“0 新增/0 更新/0 删除”。

## 7. 部署与 Release

- v1.8 站点：提交 `092ca77c4cde8d1103ba8e0f976a018791b0a0b7`，Pages build=built，站点文件数 72；日志 `docs/game/github_pages_deploy_log.txt`。
- **Release v1.8**：tag `v1.8`（release id 494185253），名称“灰幕回廊 · 余烬试炼 — 四视图优化 + 更新器安全版（完整游戏与源码包 v1.8）”；资产 `DaniaAshenLabyrinth_Game_Source_v1.zip` 为 **484,445,933 B**（资产 id 926515267，SHA-256 `7cb49170636e3c0635edacb6fbeb98fcdde5e7aa827b41b992f99873f03d067e`），已确认是 GitHub `latest` release；发布记录在 `docs/game/github_release_upload_log.txt`。
  - 上一版仍保留在 tag `v1.2-expanded`（名称为“增量更新器版 v1.7”），不再作为最新版。
- 旧版受管路径仍由同一 GitHub Pages 站点提供；公开清单入口为 `/updater/manifest.json`。
