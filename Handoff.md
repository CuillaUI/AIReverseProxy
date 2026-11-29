# AIReverseProxy 项目交接文档

生成时间：2026-11-27 11:05（GMT+8）
最后更新：2026-11-27 13:23（GMT+8）

## 1. 整体步骤回顾（实际 vs 计划）

### 起始目标
最初只是要求“启动网关时不再弹出 `http://127.0.0.1:5688/control`，后台执行”。后续围绕图形界面、对话页、登录流程、站点扫描和驱动可用性连续迭代，最终扩展成“让项目自身尽可能独立完成站点扫描、校准、验证和站点管理”。

### 实际完成顺序
1. 网关后台化
   - Rust 的 `run` 子命令改为 `Run { no_open }`。
   - GUI 启动网关与切换站点时使用 `run --no-open`。
   - 双击 exe 仍保留原来的引导页/控制台行为。

2. 图形界面沉淀
   - 新增独立“对话”标签页。
   - 对话页改为左右两栏：左侧会话列表，右侧对话内容。
   - 界面锁定为单屏，只有对话记录区内部滚动。
   - 登录按钮简化为“登录”，登录成功后关闭登录浏览器但不再自动跳页。
   - 登录状态按“站点 + 账号”保存，下次登录直接复用并刷新两个模型下拉框；登录成功后自动识别页面账号并回填输入框。
   - Ping 模型与对话模型下拉框统一由 `/v1/models` 刷新，显示模型名称、值为模型 ID。
   - 对话输入改为 Enter 发送、Shift+Enter 换行。
   - 修复 `#chatPanel` 的 ID 选择器覆盖 `.hidden` 导致隐藏失效的问题。
   - 移除网关控制页里的测试对话区，对话内容只在对话页出现。
   - 额度页站点输入改为下拉框，删除重复的“清空内容”按钮。

3. 启动方式
   - 创建桌面启动文件 `C:\Users\zuime\Desktop\AIReverseProxy 控制台.bat`。
   - 修复 bat 因注释写法和编码导致只闪黑框的问题。

4. 站点扫描与站点管理
   - 扫描页新增网络搜索、预设关键词、搜索结果持久化和删除。
   - 扫描成功后可点“添加为当前站点”，自动写配置、重启网关，但不自动跳页。
   - 网关控制页新增“删除此站点”，可删除自定义站点文件。
   - 修复 `baidu-wenxin`、`kimi`、`zchat` 等站点的选择器与输入方式；`grok.online` 因无额度已删除。
   - 按五点改造扫描器：默认校准、DOM 差异学习、模型探测、端到端自验证、诊断信息。
   - 新增 `fillTemplate`、`cdpInput` 与 `/selectors/test` 表达式能力，专门处理富文本编辑器和 DOM 排障。
   - 新增按站点拆分的 `docs/sites/` 适配文档，运行时覆盖仍集中在 `site-overrides.json`。

5. 项目改名
   - 项目统一使用 `AIReverseProxy` 名称，源码、脚本、文档、exe、发布包与窗口标题保持一致。
   - 新目录为 `D:\Programs\AIReverseProxy`，桌面启动文件为 `AIReverseProxy 控制台.bat`。

### 与计划的差异
- 计划最初是局部 UI 调整，实际演变为完整的“扫描—校准—添加—管理—验证”闭环。
- 原以为扫描器生成的配置可以小修即用，实际两个站点都需要登录真实页面、抓取 DOM 才能修好，因此推动了扫描器自校验改造。
- 原计划通过 `.lnk` 创建桌面快捷方式，因 COM 被安全策略拦截，改为 bat 文件。
- 扫描器改造后仍不能承诺 100% 覆盖所有站点，只能覆盖标准聊天站并给出明确失败诊断。

## 2. 使用的资料和工具

### 项目内文件
- `src/flag/mod.rs`：网关启动参数与浏览器打开逻辑。
- `src/api/login.rs`、`src/api/router.rs`：`/login/close` 接口。
- `cjs/lib/driver-core.cjs`、`cjs/deepseek-driver.cjs`：`closeBrowser` RPC。
- `electron-ui/index.html`：全部界面布局、样式与渲染层逻辑。
- `electron-ui/main.cjs`：Electron IPC、网关进程、站点管理、搜索记录管理。
- `electron-ui/preload.cjs`：渲染进程白名单 API。
- `electron-ui/web-search.cjs`：Bing 网络搜索抓取模块。
- `tools/scan-site.cjs`：站点扫描、校准、模型探测、自验证。
- `tools/probe-site.cjs`：临时/诊断用 DOM 探测脚本。
- `cjs/lib/driver-core.cjs`：`fillTemplate`、CDP 输入、账号探测、状态与回复提取运行时。
- `config/site-overrides.json`：各站点运行时覆盖配置的唯一入口。
- `docs/sites/`：按站点拆分的适配与排障文档。
- `dist/data/login-state.json`：按站点和账号保存的登录状态。
- `dist/data/web-search.json`：搜索结果持久化文件。

### 外部资料与工具
- WebSearch：确认 `grok.online` 是第三方独立站，不是 xAI 官方。
- Bing HTML 搜索结果：由 `web-search.cjs` 抓取。
- PowerShell：进程管理、GBK 编码写入 bat、窗口状态检查。
- Node.js：`--check` 语法校验、CDP 探测、驱动脚本运行。
- 截图：用于定位“网关控制页仍显示对话内容”的 CSS 隐藏问题。
- 工作记忆：`D:/Programs/AIReverseProxy/.workbuddy/memory/2026-11-27.md`。

## 3. 遇到的困难

1. **网关启动弹控制页**
   - `AIReverseProxy.exe` 自己调用 `open::that()` 打开 `/control` 与 `/guide`。
   - 解决：新增 `--no-open`，GUI 启动走后台模式。

2. **ID 选择器覆盖隐藏类**
   - `#chatPanel { display:flex }` 优先级高于 `.hidden { display:none }`。
   - 结果：点“网关控制”后对话面板仍然显示。
   - 解决：新增 `#chatPanel.hidden { display:none }`。

3. **桌面 bat 只闪黑框**
   - `set VAR= REM 中文` 把注释写进环境变量，Electron 被当成 Node 运行。
   - UTF-8 中文注释在 cmd 中乱码，甚至被拆成错误命令。
   - LF 换行也导致 cmd 解析异常。
   - 解决：PowerShell `-Encoding Default` 写 GBK、CRLF，并使用 `& REM 中文` 形式。

4. **站点扫描选择器不可靠**
   - `baidu-wenxin`：扫到导航项，发送按钮、生成状态、新对话均缺失。
   - `grok`：扫到首页输入框和错误按钮，消息容器完全不对。
   - 解决：用 `probe-site.cjs` 登录真实页面，抓 DOM 后手写正确配置；随后改造扫描器内置同类能力。

5. **浏览器 profile 不一致**
   - 扫描用 `data/scan-profile`，GUI 登录用 `dist/data/profiles/<site>-default`。
   - 用户在一个 profile 登录，探测脚本却打开另一个 profile，页面仍显示“请登录”。
   - 解决：给 `launch()` 增加 profileDir 参数；探测时指定站点 profile；必要时结束占用 profile 的 Edge 进程。

6. **探测脚本过早关闭**
   - 原 `waitLogin()` 只看“有没有输入框”，未登录就继续并关窗。
   - 解决：`probe-site.cjs` 增加真正的登录态判断，等“请登录/登录按钮”消失。

7. **grok 校准消息没真正发出**
   - 只点击按钮无效，输入框仍留有 `你好`。
   - 解决：校准脚本补充 Enter keydown 事件。

8. **COM 创建快捷方式被拦截**
   - 安全策略禁止 `WScript.Shell` COM。
   - 解决：创建桌面 bat。

## 4. 解决思路与可复用经验

- **UI 隐藏 bug**：碰到 `display:none` 失效，优先检查选择器优先级，尤其是 ID 与 class 混用。
- **bat 文件**：Windows 批处理文件必须注意编码、CRLF 和 `REM` 的位置；中文注释优先用 GBK + `& REM`。
- **Electron IPC 分层**：渲染层只放 UI，主进程负责文件、进程和重启逻辑；站点切换与站点添加共用 `activateSite()`，避免重复。
- **站点驱动修复套路**：
  1. 用站点 profile 打开真实登录页；
  2. 发送一条校准消息；
  3. 抓发送前后的 DOM 差异；
  4. 找输入框、发送按钮、用户气泡、助手气泡、回复正文、生成状态、新对话、模型菜单；
  5. 生成配置后必须用生成表达式验证能取到回复。
- **profile 是关键**：必须先确认浏览器用的是哪个 profile，否则“我登录了”和“脚本看到未登录”会同时成立。
- **扫描器不能只靠 class 名猜**：`mock-user`、`foot-bottom` 这类命名会导致误判，必须用 DOM 差异和时间序列确认。
- **自验证要复用校准回复**：避免再发一条消息消耗额度；只有跳过校准时才补发自测消息。
- **诊断比静默成功重要**：失败时把选择器、回复样本和验证错误写入 `.scan.json`，用户能自行判断是否删除重扫。
- **富文本编辑器要真实输入**：Lexical 这类编辑器直接改 `textContent` 不会更新内部状态，应使用 `execCommand('insertText')` 或 CDP 输入。
- **用户计数不能看侧边栏/外层容器**：必须定位真正的用户消息节点，否则驱动会误判“没发出去”。
- **回复正文优先取助手内容节点**：不要取整个消息容器，容易混入“思考中”、工具栏和反馈按钮。
- **模型名不能臆造**：产品名/权益名不等于模型 ID，模型列表必须来自站点配置或真实页面探测。
- **站点经验按站点归档**：运行时覆盖集中一个 JSON，人工排障经验写 `docs/sites/<站点>.md`。

## 5. 如果重来一次，哪些地方会做得不同

1. 一开始就把扫描器设计成“扫描—校准—验证—写入”闭环，而不是先生成再说。
2. 站点 profile 从扫描阶段就统一到 `dist/data/profiles/<id>-default`，避免两套 profile 带来的混乱。
3. 桌面快捷方式直接用 bat，不尝试 COM `.lnk`，省一次安全策略碰壁。
4. CSS 统一用 class 控制显示隐藏，避免 `#chatPanel { display:flex }` 这种高优先级样式。
5. 登录态检测从一开始就判断可见“请登录/登录按钮”，而不是只看输入框。
6. 模型列表从一开始就设计 `applyModel`，不要先把模型写成 `default`。
7. 每完成一个 UI 改动后立刻做一次“控件引用一致性检查”，减少死引用和重复按钮。
8. 先给扫描器写测试用例或样例页面，再改核心逻辑，降低回归风险。

## 6. 当前状态、卡住的问题与下一步计划

### 当前已完成状态
- 项目名、exe、发布包、窗口标题、文档路径已统一为 `AIReverseProxy`。
- 实际项目目录：`D:\Programs\AIReverseProxy`，桌面启动：`C:\Users\zuime\Desktop\AIReverseProxy 控制台.bat`。
- 网关后台启动：`run --no-open`。
- 对话页：左右两栏、单屏、会话列表持久化、Enter 发送；进入对话页自动收起左侧导航并可用收起/展开键切换；会话摘要写入站点标识并按站点分组折叠显示。
- 登录：成功后关闭登录浏览器但不自动跳页；登录状态按站点和账号保存；账号自动回填。
- Ping 模型与对话模型下拉框由 `/v1/models` 统一刷新，并缓存运行时模型列表。
- 站点管理：当前站点下拉框只自动列出七个固定预设站点与 `validation.ok === true` 的扫描站点；手动添加会写入 `data/manual-sites.json` 并长期保留；未验证扫描可手动添加但会二次确认。删除此站点会停止网关并清理该站点驱动文件、所有 profile、登录状态、历史会话、覆盖配置和适配规则。`deepseek/qwen/doubao/gpt/kimi/zchat/tencent` 为固定预设站点，禁止删除。
- 选择器维护：`site-overrides.json` 覆盖文件、驱动运行时合并、测试选择器按钮、网关 `/selectors/test` 接口（支持选择器和表达式）。
- 会话删除：网关新增 `DELETE /history/{id}`，同时从内存与本地 JSON 删除；GUI 会话条目支持右键菜单“删除此对话记录”，二次确认后删除并刷新列表，当前会话被删时清空右侧内容。已用临时会话实测文件删除与历史页面消失。
- 历史记录页改为前端渲染：`/history` 返回的 HTML 解析成表格，过滤标签符号；`/history/{id}` 返回的 Markdown 渲染成标题、元信息和用户/助手气泡，不再显示原始 Markdown 符号。
- 站点适配规则库：`config/site-adapters.json` 保存按域名/站点 ID 命中的机器规则与通用规则；扫描器在扫描、校准、生成配置三阶段自动套用，驱动运行时也会加载；用户覆盖仍为最高优先级。
- 站点驱动：`baidu-wenxin`、`kimi`、`zchat`、`tencent` 已按真实 DOM 修复；`grok.online` 因额度问题删除。
- 腾讯 AI Studio：模型从左侧导航误识别修正为六个真实模型，模型 ID 取页面“API 调用名”；首页下拉与聊天页弹窗均支持切换，模型控件需 CDP 真实鼠标点击；回复节点改为 `.agent-chat__list__item--ai .hyc-content-md`。重扫与 API 切换均通过。
- 浏览器 profile 整理：配置管理页可分析并清理可再生缓存，保留 Cookies、登录数据、Local Storage、IndexedDB；分析报告写入 `dist/data/profile-cleanup-report.json`。只读分析显示六个 profile 合计约 1503 MB，其中缓存约 1329 MB、需保留约 174 MB。
- 版本与发布：初始版本 `0.01`，当前版本 `0.19`，版本信息在 `config/version.json`，界面底部居中显示；`tools/bump-version.cjs "说明"` 每次递增 `0.01` 并写入 `CHANGELOG.md`。`tools/package-portable.cjs` 生成 `dist/release/AIReverseProxy-v<版本>-portable.zip`，内含 Electron 运行时、控制台、网关、驱动、配置、文档和相对路径启动脚本。界面“打包便携 zip”已通过真实 IPC 跑通，产物在临时目录解压后可启动控制台并访问 `/health` 与 `/v1/models`。网关 `/control` 与 `/guide` 已从四个厂商入口补齐为七个固定预设站点。桌面启动器位于 `tools/desktop-launcher/`，编译并替换为项目 LOGO 后复制到桌面 `AIReverseProxy 控制台.exe`，双击可启动图形控制台。窗口最小化与点击关闭均隐藏到系统托盘，托盘右键“打开”恢复窗口，“退出”终止网关、扫描、浏览器和界面进程。
- 驱动运行时（Node）解析：`src/driver.rs` 的 `resolve_node()` 不再写死 `node`，顺序为 `node\node.exe`（程序目录/上一级/上两级） → `electron\electron.exe` 加 `ELECTRON_RUN_AS_NODE=1` → PATH 的 `node`；可用环境变量 `AIREVERSEPROXY_NODE` 强制指定。`cjs/lib/driver-core.cjs` 拉起浏览器前会剔除 `ELECTRON_RUN_AS_NODE`。便携包因此不需要目标机器安装 Node.js。v0.18 升级到 v0.19 的轻量补丁为 `dist\release\AIReverseProxy-v0.19-hotfix-node.zip`（替换 `dist\AIReverseProxy.exe` 与两份 `lib\driver-core.cjs`）。
- 项目 LOGO：由用户提供 GIF 的第 50 帧生成；使用智能抠图去除白底与地面阴影，仅保留蒲公英角色主体，不添加黄色圆形底或额外阴影；生成透明 PNG、128px PNG 与多尺寸 ICO，保存在 `assets/`；控制台标题栏显示 LOGO，Electron 窗口与任务栏使用 `assets/logo.ico`，便携包同步包含该目录。
- 图标一致性：Electron 设置应用名称、Windows AppUserModelId、BrowserWindow 图标并显式调用 `setIcon`；`tools/set-exe-icon.py` 直接替换 exe 的 RT_ICON/RT_GROUP_ICON 资源，编译与便携打包都会自动替换，确保资源管理器、任务栏分组、最小化图标一致。
- zchat 自动扫描已实测 `validation.ok === true`，证明规则库可让同类站点扫描后直接可用。
- `driver-core.cjs` 支持 `fillTemplate`、CDP 输入、账号探测、发送消息计数确认。
- `docs/sites/` 已建立按站点拆分的适配与排障文档。
- `kimi`、`zchat` 已通过 `/v1/chat/completions` 端到端实测。

### 当前卡住/未完成的问题
- 旧项目目录因当前会话占用，只能在关闭会话后手动删除。
- 新扫描器不能保证覆盖所有站点，特别是富文本编辑器、动态 DOM 和反爬页面。
- `tools/probe-site.cjs` 仍是诊断脚本，尚未整合进图形界面。
- 扫描验证失败时仍可能允许用户添加站点，建议后续加上更明显的阻断或二次确认。
- 极端反爬、必须特殊交互的站点仍可能扫描失败，这是设计边界，不是当前 bug。

### 下一步计划
1. 关闭当前会话后删除旧项目空壳目录，只保留当前 `D:\Programs\AIReverseProxy`。
2. 新站点扫描后先看 `.scan.json` 的 `validation.ok`；失败时按 `docs/sites/README.md` 排查。
3. 继续把新遇到的特殊站点经验写入 `docs/sites/<站点>.md`，运行时覆盖只写入 `site-overrides.json`。
4. 可考虑把 `probe-site.cjs` 的诊断能力做成界面里的“高级诊断”按钮。
5. 可考虑为 `tools/scan-site.cjs` 增加固定样例页面测试，防止扫描器回归。

### 踩过的坑速查
- `set VAR= REM 中文` 会污染环境变量。
- 中文 bat 用 UTF-8 会在 cmd 里乱码。
- 中文 bat 必须是 CRLF。
- `#id` 的 `display` 会压过 `.hidden`。
- 扫描 profile 和登录 profile 不是同一个。
- 有输入框不等于已登录。
- class 名含 `user` 不代表是用户消息容器。
- 校准消息必须确认真的进入对话，不能只看输入框被清空。
- 模型写成 `default` 不代表驱动不支持切模型，必须生成 `applyModel`。
- 生成驱动不等于可用，必须用生成表达式验证能取到回复。
- `kimi-web` 这类产品名不能当成模型 ID。
- 富文本编辑器直接改 `textContent` 不一定触发框架状态更新。
- 用户消息容器误判成侧边栏账号区，会导致“发出但驱动认为没发出”。
- 回复正文取整个消息容器会混入按钮和思考过程，应取正文子节点。
- 目录改名时当前会话可能占用目录，必要时先复制再清理旧目录。

---

## 6. 全面改进轮（v0.24 → v0.27，2026-11-28）

本轮按代码审计建议系统性增强网关、驱动与界面，每步经 `tools/bump-version.cjs` 记录于 CHANGELOG。改动前已备份源码至 `D:\Programs\_backup\AIReverseProxy-full-improve-20261128-195330`（排除 data/dist/target）。

### v0.24 结构化错误
- `src/api/errors.rs` 新增 `classify()`：按错误文本归类 code（login_required/quota_exhausted/network_timeout/selector_stale/driver_unavailable），返回对应 HTTP 状态。
- 新增 `auth_error`(401) / `payload_too_large`(413) / `rate_limited`(429) 构造。全部遵循 OpenAI `{"error":{message,type,code}}`。

### v0.25 网关核心
- **真流式**：`driver-core.cjs` 轮询时 emit `stream-chunk`（当前全文）；`src/driver.rs` 新增 `subscribe_chunks` + `chunks/early_chunks` 表与 dispatch 分支；`chat.rs` 流式任务订阅增量、算前缀 delta、实时转发 SSE。有工具时退回假流式。
- **多站点故障转移**：`Config.FallbackSites`；`chat.rs` `build_candidates` + `select_site`（额度预检）+ 非流式逐站点重试。
- **响应缓存**：`src/cache.rs`（TTL+容量淘汰），`chat.rs` 命中回放/非流式直返，仅缓存纯文本。
- **usage 估算**：`openai.rs` `estimate_tokens`（CJK≈1/字，ASCII≈4字符/token）。
- **reset 历史摘要**：`openai.rs` `build_question(req,reset)` + `summarize_history`（有界 2000 字符）。
- **配置热更新**：`Config` 改由 `AppState.cfg: Arc<RwLock<Config>>` 持有，`cfg()` 快照 + `update_config()`；新增 `POST/GET /config`（`src/api/config.rs`）。`merged()` 白名单合并 + 落盘。
- **鉴权/限流/体积**：`middleware.rs` `guard`（ApiKey 仅护 /v1、每 IP 滑动窗口限流、Content-Length 上限）。
- **指标/队列**：`src/metrics.rs`（原子计数 + Prometheus 导出）、`src/api/metrics.rs`、`src/api/queue.rs`；`AppState.waiting` 排队计数。
- **watchdog**：`DriverManager.watchdog_tick`（进程死亡清理），`flag/mod.rs` 按 `WatchdogSecs`  spawn 巡检。
- 新增配置字段：ApiKey/FallbackSites/MaxBodyBytes/RateLimitPerMin/CacheTtlSecs/CacheMaxEntries/TrueStream/WatchdogSecs。

### v0.26 驱动侧
- **选择器热加载**：`driver-core.cjs` `site/E` 改 `let`，`handlers.reloadOverrides` 重合并；`POST /selectors/reload`。
- **自适应修复**：`REPAIR_SCAN_JS` + `REPAIR_FILL_TEMPLATE`，`handlers.repair` 探测通用输入框写回 `site-overrides.json`；`POST /selectors/repair`。
- **多模态图片**：`openai.rs` `extract_images`；`chat.rs` 透传 `images`；`driver-core.cjs` `injectImages`（data:/http → 临时文件 → CDP `DOM.setFileInputFiles`）。尽力而为，站点须有文件 input。

### v0.27 GUI 与交付
- **GUI 真流式**：`main.cjs` `gateway:stream` 解析 SSE `delta.content` 只推内容文本，对话气泡逐字渲染。
- **运行状态面板**：`index.html` 网关控制页新增状态行（驱动健康/在途/排队/并发上限，5 秒轮询）+ 热加载/修复按钮。
- **便携打包**：`package-portable.cjs` tools 复制排除 `__pycache__/*.pyc`；`.gitignore` 补全。
- **跨平台**：新增 `Makefile.unix`（POSIX sh，build/dist/release/check/clean/run）。

### 文档
- README：第 2 节能力/边界、第 8 节配置表+热更新说明、第 9 节 API 表+新增能力详解、第 15 节安全提示均已更新。
- 新增 `docs/usage.md`：v0.27 完整使用指南。

###  deliberate 取舍（未做/降级，附理由）
- **Electron main.cjs 拆分**：暂缓。纯重构无功能收益，且共享全局（gateway/mainWindow/tray）拆分风险高，可能破坏已跑通的界面；按最小完整改动原则保留单文件。
- **Cookie 额外加密**：无需。真实 Cookie 已由 Chromium 用 OS DPAPI 加密；`login-state.json` 仅存非敏感标记（站点/账号/时间），不含密钥，额外加密属多余。
- **Linux 实机编译验证**：本机为 Windows，无 Linux 工具链；`Makefile.unix` 已就绪，代码含 `cfg!(windows)` 分支，实机验证待 Linux 环境补做。
- **流中故障转移**：真流式不做流中切换（已开始发 SSE 无法干净回退），切换发生在请求前额度预检阶段。

### 验证状态
- `cargo check` 全程通过（仅既有命名警告）。
- `node --check` 通过：driver-core.cjs / site-overrides.cjs / main.cjs / preload.cjs / package-portable.cjs。
- 端到端浏览器实测（真流式渲染/故障转移/图片注入）需在登录态下另行跑通；本轮以编译+语法+逻辑审查为准。
