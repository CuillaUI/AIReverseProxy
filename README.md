# AIReverseProxy

把网页版大模型包装成本地 **OpenAI 兼容 API** 的网关。

不需要官方 API Key：项目通过 CDP 复用你在浏览器里的登录态，把 DeepSeek、通义千问、豆包、ChatGPT，以及扫描生成的第三方聊天站，统一暴露成 `http://127.0.0.1:6788/v1/chat/completions`。

> 适合个人实验、本地工具接入和没有 API Key 的场景。网页 DOM 改版会导致驱动失效，这是该方案的固有代价。

---

## 1. 整体架构

```
OpenAI 客户端（opencode / curl / 本项目的 GUI）
        │  HTTP + OpenAI 协议
        ▼
AIReverseProxy.exe（Rust + axum）      默认 127.0.0.1:6788
        │  stdin/stdout，行 JSON-RPC
        ▼
cjs/<site>-driver.cjs（Node，无第三方依赖）
        │  CDP over WebSocket
        ▼
Edge / Chrome ──DOM──▶ 各个网页版聊天站
```

核心组件：

| 组件 | 位置 | 职责 |
|---|---|---|
| Rust 网关 | `src/` | HTTP API、进程管理、配置、历史、额度、站点管理 |
| Node 驱动 | `cjs/` | 控制浏览器、填消息、取回复、切模型 |
| 站点配置 | `cjs/sites/*.cjs` | 每个站点的 DOM 选择器与操作表达式 |
| 站点覆盖 | `config/site-overrides.json` | 用户手工维护的选择器，优先级高于自动扫描 |
| 图形界面 | `electron-ui/` | 网关控制、对话、扫描、搜索、配置、历史、日志、额度 |
| 扫描器 | `tools/scan-site.cjs` | 打开站点、校准、学习选择器、探测模型、自验证 |

---

## 2. 能力与边界

支持：

- `GET /v1/models`
- `POST /v1/chat/completions`，包含非流式和 SSE 流式
- **真流式**：网页生成增量实时推送 SSE（无工具时），GUI 逐字渲染；有工具时退回假流式以保证 TYC 块完整
- `tools` 参数：转成提示词让网页版输出 `tool_call`，再解析成 OpenAI `tool_calls`
- **多站点故障转移**：`FallbackSites` 配置备用链，额度耗尽/驱动不可用时自动切换
- **响应缓存**：相同请求短时间复用（`CacheTtlSecs`），减少浏览器操作
- **usage 近似估算**：按 CJK/ASCII 启发式给出 token 近似值（非精确）
- **多模态图片输入**：`image_url` 部分经 CDP 文件通道注入页面附件（尽力而为，站点相关）
- 多站点驱动、多浏览器 profile
- 会话历史列表、查看与下载；`reset` 新对话时自动补历史摘要
- 额度探测与自动续接
- 站点扫描、网络搜索、一键添加/删除站点
- **选择器热加载**（`POST /selectors/reload`）与**自适应修复**（`POST /selectors/repair`）
- **配置热更新**（`POST /config`）、**API Key 鉴权**、**每 IP 限流**、**请求体上限**
- **运行指标**（`GET /metrics`，Prometheus）、**队列状态**（`GET /queue`）、**驱动 watchdog**
- 图形界面对话与运行状态面板，不依赖外部客户端

限制：

- 依赖网页 DOM，站点改版可能导致驱动失效（可用自适应修复缓解）
- 默认 `MaxConcurrent = 1`，网页端适合串行
- 有工具调用时流式退回“假流式”：等网页回答完成后再按字符切片发 SSE
- `usage` 为启发式近似值，网页版拿不到精确 token 统计
- 默认只把当前请求发给网页版，历史由网页端保留（`reset` 时补摘要）
- 真流式不做流中故障转移（切换发生在请求开始前的额度预检阶段）
- 多模态图片注入依赖站点存在 `input[type=file]` 附件通道，非所有站点支持
- 默认只监听 `127.0.0.1`；设 `ApiKey` 可保护 `/v1`，但不要直接暴露到公网

---

## 3. 环境要求

- Windows（开发与测试环境）；macOS/Linux 理论支持但未验证
- Node.js 18+：仅源码运行/二次开发需要；便携包自带 Electron，会自动用它内置的 Node，不必另装
- Chrome 或 Edge，可自动探测，也可在配置里指定 `ChromePath`
- Rust 工具链，仅在自行编译时需要
- Electron 仅用于图形界面，随项目本地提供

---

## 4. 快速开始

### 方式一：图形界面

Windows 桌面已创建启动文件：

```text
%USERPROFILE%\Desktop\AIReverseProxy 控制台.bat
```

双击即可打开控制台。

项目内也可直接运行：

```bat
electron-ui\start-ui.bat
```

打开后常用流程：

1. 选择站点，点 **登录**：登录会同时启动网关（退出软件时网关自动停止）
2. 在弹出的浏览器中用手机验证码或微信扫码登录（登录状态会自动保存在本机 profile）
3. 登录成功后停留在当前页面，不会自动跳转，登录状态会被保存供下次复用
4. 下次点 **登录** 时若无已保存状态，会等待你在弹出窗口中登录；若已有状态，会直接刷新模型
5. 手动点 **对话** 标签后输入消息，Enter 发送，Shift+Enter 换行

### 方式二：命令行

```powershell
AIReverseProxy.exe run
AIReverseProxy.exe run --no-open
```

`run --no-open` 不自动打开 `/control` 和 `/guide`，供图形界面后台启动使用。无子命令等价于 `run`，双击 exe 仍会打开引导页。

首次登录：

```powershell
curl.exe "http://127.0.0.1:6788/login?site=deepseek&profile=default&wait=300"
```

验证：

```powershell
curl.exe http://127.0.0.1:6788/v1/models
curl.exe http://127.0.0.1:6788/status
```

---

## 5. 目录结构

以 `AIReverseProxy.exe` 所在目录为根目录，与启动时的工作目录无关：

```text
<exe 目录>\
  AIReverseProxy.exe
  cjs\                         驱动脚本与站点配置
    sites\<site>.cjs           自动/手工维护的站点配置
    sites\<site>.scan.json     扫描原始数据与诊断结果
    <site>-driver.cjs          驱动入口
    lib\driver-core.cjs        驱动运行时
    lib\site-overrides.cjs     覆盖配置合并逻辑
  config.json                  主配置
  config\site-overrides.json   用户手工覆盖配置，优先级最高
  config\site-adapters.json    机器可读的站点适配规则库
  data\                        登录 profile、历史、搜索记录
  logs\                        按日期滚动的日志
```

源码目录额外包含：

```text
src\                          Rust 网关
electron-ui\                  Electron 图形界面
tools\scan-site.cjs           站点扫描器
tools\probe-site.cjs          DOM 探测诊断工具
docs\sites\                   各站点适配与排障文档
Handoff.md                    项目交接文档
```

---

## 6. 图形界面功能

| 标签页 | 功能 |
|---|---|
| 网关控制 | 状态、模型、Ping、登录、切换/删除站点；登录时自动启动网关、退出软件自动停止网关；登录状态按站点和账号保存 |
| 对话 | 左右两栏聊天；进入对话页自动收起左侧导航，可用“收起/展开”键切换；会话列表按站点分组并可折叠，右键会话可删除；支持模型选择、流式开关、Enter 发送 |
| 选择器维护 | 手工覆盖站点选择器、模型列表，测试选择器匹配情况 |
| 站点扫描 | 网络搜索、预设关键词、扫描站点、校准并自验证、添加为当前站点 |
| 配置管理 | 编辑配置、初始化、清理运行数据；分析并清理浏览器 profile 缓存 |
| 历史记录 | 前端表格列出会话，聊天气泡查看会话，下载会话 |
| 日志查看 | 查看按日期滚动的日志 |
| 编译打包 | 从界面触发编译同步与便携 release 打包，生成含界面、网关、驱动和运行时的 zip |
| 额度续接 | 检测额度、压缩历史并切换站点、自动监控 |

### 站点扫描

扫描器已经内置完整闭环：

1. 默认发送一条校准消息
2. 保存发送前的 DOM 快照
3. 发送后通过新增文本块学习用户消息、回复正文等选择器
4. 探测模型菜单并生成真实模型列表与 `applyModel`
5. 用生成的表达式做端到端自验证
6. 把选择器、回复样本和验证结果写入 `.scan.json`

扫描成功后点 **添加为当前站点**，会自动写配置并重启网关，不会自动切换页面。当前站点下拉框只自动列出内置站点和自验证通过的扫描站点；未通过验证的站点不会自动出现，只能在扫描页手动点 **添加为当前站点**。手动添加过的站点会记录在 `data\manual-sites.json`，即使后来验证失败也会保留，删除站点时会同步移除。

扫描失败或站点不可用，可在网关控制页点 **删除此站点**；删除时会先停止网关，再清理该站点的驱动文件、所有浏览器 profile、登录状态、历史会话、覆盖配置和适配规则。固定预设站点 `deepseek / qwen / doubao / gpt / kimi / zchat / tencent` 不允许删除。

### 网络搜索

扫描页提供：

- 预设关键词：AI 聊天、国内大模型、通义千问、豆包、文心一言、DeepSeek
- 搜索结果自动保存到 `data\web-search.json`
- 已保存网址使用紧凑弹出列表，宽度受限且可滚动，每条同时显示标题和完整网址，选中后回填网址和站点标识
- 支持删除单条记录和清空记录

### 选择器维护

用于修复 DOM 改版或自动扫描不准的站点：

1. 站点下拉框选择目标站点
2. 填写输入框、发送按钮、用户消息、助手消息、回复正文等选择器
3. 可选填写模型列表，每行 `模型id|显示名称`
4. 点 **保存覆盖**，写入 `config\site-overrides.json` 和 `dist\config\site-overrides.json`
5. 登录该站点（登录会自动启动网关）后，点 **测试选择器** 查看每个选择器的匹配数量与可见数量
6. 重启网关或重新切换站点，让驱动加载新覆盖

覆盖优先级高于自动生成配置，重新扫描不会覆盖用户手工维护的选择器。

扫描页可填写**复用已登录账号**，直接使用 `data\profiles\<site>-<account>\` 中的登录态，不必每次用扫描专用 profile 重新登录。命令行对应参数为 `--profile <account>`。

### 站点适配规则库

已验证的站点规则不再只写在文档里，而是保存在机器可读的 `config\site-adapters.json`：

- 精确规则：按站点 ID 或域名命中，例如 `kimi`、`zchat`、`doubao`、`baidu-wenxin`
- 通用规则：识别 `contenteditable` 富文本输入、常见用户/助手消息节点
- 规则内容：修正后的输入框、发送按钮、消息计数、回复正文、生成中判断、真实输入模板

扫描器会在扫描阶段和校准阶段两次应用规则，生成配置时把规则表达式写入站点文件；驱动运行时也会加载规则，但用户手工覆盖配置 `site-overrides.json` 的优先级更高。

新增站点遇到特殊问题时，优先更新 `site-adapters.json`，再在 `docs/sites/<站点>.md` 记录原因和验证方式。

### 站点适配文档

自动扫描只能覆盖标准聊天站。遇到 DOM 改版、富文本编辑器、误判消息节点等特殊情况时，按站点查看 `docs/sites/`：

- [总索引](docs/sites/README.md)
- [Kimi](docs/sites/kimi.md)：Lexical 输入、真实输入通道、回复正文节点
- [Z.ai / zchat](docs/sites/zchat.md)：用户/助手消息节点与回复提取
- [腾讯 AI Studio](docs/sites/tencent.md)：六个真实模型、首页下拉与聊天页弹窗切换
- [豆包](docs/sites/doubao.md)：旧失败图标残留
- [文心一言](docs/sites/baidu-wenxin.md)：扫描未识别时的 DOM 探测结果

约定：运行时覆盖只写在 `config/site-overrides.json`，人工排障经验写在 `docs/sites/<站点>.md`。不要在 driver-core 里为单个站点堆特判分支。

---

## 7. 命令行

```text
AIReverseProxy.exe [COMMAND]
```

| 命令 | 说明 |
|---|---|
| `run`（默认） | 启动 HTTP 网关 |
| `run --no-open` | 启动网关但不打开控制台/引导页 |
| `init` | 在 exe 同目录生成默认 `config.json` |
| `init --force` | 覆盖已有配置 |
| `clean --dry-run` | 只打印将删除的目录 |
| `clean` | 删除 `data\` |
| `clean --logs` | 同时删除 `data\` 和 `logs\` |

配置位置固定为 `<exe 目录>\config.json`，不读环境变量，也不从其它目录查找。

---

## 8. 配置

| 字段 | 默认值 | 说明 |
|---|---|---|
| `Host` | `127.0.0.1:6788` | 监听地址 |
| `LogLeastLevel` | `""` | 日志级别，空为 info |
| `Site` | `deepseek` | 当前站点标识 |
| `Headless` | `true` | 请求用无头浏览器，登录始终有头 |
| `TimeoutSecs` | `240` | 等待网页回答的秒数 |
| `LoginWaitSecs` | `300` | `/login` 等待人工登录秒数 |
| `MaxConcurrent` | `1` | 同时占用浏览器的请求数 |
| `ChromePath` | `null` | 浏览器路径，空则自动探测 |
| `Proxy` | `""` | 浏览器代理 |
| `IgnoreTools` | `false` | 为 true 时忽略 `tools` |
| `SpeedControl` | `null` | 保留字段 |
| `ApiKey` | `""` | 非空时 `/v1` 请求须带 `Authorization: Bearer <key>` |
| `FallbackSites` | `[]` | 故障转移备用站点链，如 `["qwen","doubao"]` |
| `MaxBodyBytes` | `1048576` | 请求体上限字节，超过返回 413 |
| `RateLimitPerMin` | `0` | 每 IP 每分钟请求上限，0 关闭 |
| `CacheTtlSecs` | `0` | 响应缓存存活秒数，0 关闭 |
| `CacheMaxEntries` | `128` | 响应缓存最大条目数 |
| `TrueStream` | `true` | 真流式开关（无工具时增量推送） |
| `WatchdogSecs` | `0` | 驱动健康巡检间隔秒数，0 关闭 |

**热更新**：`TimeoutSecs / ApiKey / FallbackSites / MaxBodyBytes / RateLimitPerMin / CacheTtlSecs / CacheMaxEntries / TrueStream / IgnoreTools / WatchdogSecs` 可通过 `POST /config` 即时生效；`Host / MaxConcurrent / ChromePath / Proxy / Site` 影响进程绑定或驱动 spawn，需重启网关生效。

换站点：

```json
{ "Site": "qwen" }
```

驱动固定为 `cjs\<Site>-driver.cjs`，修改后重启生效。

**没有任何环境变量配置项。** 系统 `PATH` 等只用于找到 node 与浏览器可执行文件，不是 AIReverseProxy 的配置项。

---

## 9. HTTP API

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/health` | 健康检查 |
| GET | `/status` | 驱动、浏览器、登录态、模型信息 |
| GET | `/clients` | 接入方统计 |
| GET | `/queue` | 队列与并发状态（在途/排队/上限/空闲槽位） |
| GET | `/metrics` | Prometheus 运行指标 |
| GET | `/config` | 查看当前配置（ApiKey 脱敏） |
| POST | `/config` | 运行时热更新配置（部分字段需重启） |
| GET | `/control` | 浏览器控制台 |
| GET | `/guide` | 浏览器引导页 |
| GET | `/login` | 打开有头浏览器等待人工登录 |
| POST | `/login/close` | 关闭登录浏览器但不退出驱动 |
| POST | `/selectors/test` | 测试站点选择器匹配情况 |
| POST | `/selectors/reload` | 热加载 site-overrides.json，无需重启 |
| POST | `/selectors/repair` | 自适应修复输入框选择器并写回覆盖 |
| POST | `/ping` | 检查模型是否可用 |
| POST | `/quota` | 额度探测 |
| GET | `/v1/models` | OpenAI 模型列表（支持 `?site=`） |
| POST | `/v1/chat/completions` | OpenAI 对话补全（支持 `site`/`reset` 扩展字段） |
| GET | `/history` | 会话列表 |
| GET | `/history/{id}` | 查看会话 |
| GET | `/history/{id}/download` | 下载会话 |

### 对话示例

```powershell
curl.exe -s http://127.0.0.1:6788/v1/chat/completions `
  -H "Content-Type: application/json" `
  -d "{\"model\":\"deepseek-chat\",\"messages\":[{\"role\":\"user\",\"content\":\"只回答两个字：你好\"}]}"
```

`stream: true` 时返回标准 SSE，响应头带 `x-request-id`。

### `/login` 参数

- `site`：站点标识，默认当前站点
- `profile`：浏览器 profile，默认 `default`
- `wait`：等待秒数，默认 `LoginWaitSecs`
- `driver`：自定义驱动脚本路径

```powershell
curl.exe "http://127.0.0.1:6788/login?site=qwen&profile=default&wait=300"
```

### 删除会话

在对话页左侧会话列表中右键某条会话，选择 **删除此对话记录** 并确认后，网关内存和历史 JSON 文件都会删除，历史页面与本地列表不再显示该会话。

### 浏览器 profile 整理

配置管理页提供：

- **分析 profile**：按站点列出总大小、可清理缓存大小、需要保留的数据大小，并写入 `data\profile-cleanup-report.json`
- **清理缓存**：删除明确列出的可再生缓存目录，不删除 Cookies、登录数据、Local Storage 和 IndexedDB

可清理目录包括 Edge 组件缓存、模型缓存、崩溃报告、浏览器指标，以及 `Default\Cache`、`Default\Code Cache`、`Default\GPUCache` 等。浏览器 profile 是可写数据库，不能在站点之间直接硬链接共享同一份文件；可安全复用的部分只做缓存清理，登录态继续按 `<site>-<account>` 独立保存。

### `/selectors/test`

```powershell
curl.exe -sS -X POST http://127.0.0.1:6788/selectors/test `
  -H "Content-Type: application/json" `
  -d "{\"site\":\"zchat\",\"selectors\":{\"input\":\"#chat-input\",\"send\":\"#send-message-button\"}}"
```

返回每个选择器的 `count`、`visible`，以及最后一个匹配元素的 `html` 片段。

也可以直接执行只读表达式，用来查看真实 DOM 结构：

```powershell
curl.exe -sS -X POST http://127.0.0.1:6788/selectors/test `
  -H "Content-Type: application/json" `
  -d "{\"site\":\"zchat\",\"expression\":\"document.body.innerText.slice(-500)\"}"
```

需要先登录对应站点（登录会自动启动网关）。详细排障步骤见 `docs/sites/README.md`。

### 多站点故障转移

配置备用站点链后，主站点额度耗尽或驱动不可用时自动切换：

```json
{ "Site": "deepseek", "FallbackSites": ["qwen", "doubao"] }
```

- 非流式：依次尝试候选站点，任一成功即返回，全失败返回最后一个结构化错误。
- 流式：请求开始前对候选站点做额度预检（`/quota`），选第一个健康站点；不做流中切换。
- 每次实际发生切换计入 `/metrics` 的 `aireverseproxy_failovers`。

### 响应缓存

```json
{ "CacheTtlSecs": 60, "CacheMaxEntries": 128 }
```

相同 `(站点+模型+问题+工具文本)` 在 TTL 内重复请求直接命中缓存，不再操作浏览器。仅缓存纯文本成功回复（工具调用不缓存）。命中计入 `aireverseproxy_cache_hits`。`CacheTtlSecs=0` 关闭。

### 鉴权与限流

```json
{ "ApiKey": "sk-local-xxx", "RateLimitPerMin": 60, "MaxBodyBytes": 1048576 }
```

- `ApiKey` 非空时，`/v1/*` 请求须带 `Authorization: Bearer sk-local-xxx`，否则 401。控制台/登录等本地管理接口保持开放。
- `RateLimitPerMin` 按 IP 滑动窗口限流，超限 429；`0` 关闭。
- `MaxBodyBytes` 限制请求体，超限 413。

### 真流式

`TrueStream=true`（默认）且请求无 `tools` 时，驱动在网页生成过程中按增量推送 `stream-chunk`，网关实时转发 SSE，GUI 逐字渲染。有 `tools` 时为保证 TYC 工具块完整，退回假流式（等完整回复再切片）。

### 多模态图片输入

请求 `messages[].content` 数组中的 `image_url` 部分（`data:` base64 或 http 链接）会被提取，经 CDP `DOM.setFileInputFiles` 注入页面 `input[type=file]` 附件通道，再发送文本。属尽力而为：站点须存在文件附件 input，否则图片被跳过（日志可见）。

### 指标与队列

- `GET /metrics`：Prometheus 文本，含请求总数/成功/失败、缓存命中、故障转移、估算 token、真流式数、平均延迟、缓存条目、在途/排队/并发上限。
- `GET /queue`：JSON，含 `active`/`waiting`/`max_concurrent`/`available_permits`。GUI 网关控制页每 5 秒自动刷新。

### 选择器热加载与自适应修复

- `POST /selectors/reload`（body `{"site":"..."}`）：重新读取 `site-overrides.json` 并合并，无需重启浏览器。
- `POST /selectors/repair`（body `{"site":"..."}`）：探测通用输入框，把通用填值模板写回覆盖配置并热加载。需已登录并打开聊天页。GUI 提供对应按钮。

### 配置热更新

```powershell
curl.exe -sS -X POST http://127.0.0.1:6788/config -H "Content-Type: application/json" -d "{\"TimeoutSecs\":180,\"CacheTtlSecs\":60}"
```

即时生效字段见第 8 节；`Host/MaxConcurrent/ChromePath/Proxy/Site` 需重启。`GET /config` 查看当前配置（ApiKey 脱敏）。

### 结构化错误

所有错误遵循 OpenAI 标准 `{"error":{"message","type","code"}}`，`code` 按文本自动归类：`login_required`(401) / `quota_exhausted`(429) / `network_timeout`(504) / `selector_stale`(502) / `driver_unavailable`(502) / `invalid_api_key`(401) / `rate_limited`(429) / `payload_too_large`(413) / `web_driver`(502 兜底)。

---

## 10. 数据目录

| 路径 | 内容 |
|---|---|
| `assets\logo.png` | 项目 LOGO，512×512 透明背景 |
| `assets\logo-128.png` | 小尺寸 LOGO |
| `assets\logo.ico` | Windows 窗口与任务栏图标 |
| `data\profiles\<site>-<profile>\` | Cookie、localStorage、缓存 |
| `data\history\<id>.json` | 会话历史 |
| `data\web-search.json` | 网络搜索记录 |
| `data\calibration.json` | 校准数据 |
| `logs\YYYY-MM-DD.log` | 日志 |
| `config\site-overrides.json` | 选择器覆盖配置 |

`clean` 默认删除整个 `data\`；`--logs` 才删 `logs\`。执行前先停掉网关和浏览器，避免文件占用。

---

## 11. 编译与发布

```powershell
cargo build --release
copy target\release\AIReverseProxy.exe dist\
xcopy /E /I /Y cjs dist\cjs
```

或使用 Makefile：

```bat
make dist
make release
```

`release` 和界面里的 **编译打包** 会生成便携 zip：

```text
dist\release\AIReverseProxy-v0.16-portable.zip
```

压缩包内包含：

- `AIReverseProxy.exe` 与默认配置
- `electron-ui\`：控制台界面源码
- `electron\`：Electron 运行时，不依赖电脑上的 Node 或 Electron 安装；网关跑站点驱动时优先找 `node\node.exe`，找不到就用这里的 `electron.exe`（`ELECTRON_RUN_AS_NODE` 纯 Node 模式），最后才回落到系统 PATH 里的 `node`
- `cjs\`、`dist\cjs\`：站点驱动与适配规则
- `tools\`、`docs\`：扫描工具与站点文档
- `start-console.bat`：相对路径启动控制台
- `start-gateway.bat`：相对路径启动网关
- `README.md`、`LICENSE`、`CHANGELOG.md`、`Handoff.md`

解压到任意目录后，双击 `start-console.bat` 即可使用。所有启动脚本使用 `%~dp0` 相对路径，不依赖原项目位置。

版本号位于控制台最下方正中间，其左侧显示 GitHub 仓库链接。当前版本为 `0.32`；每次修改代码后运行 `node tools/bump-version.cjs "修改说明"`，版本号自动加 `0.01`，并写入 `CHANGELOG.md`。

---

## 12. 版权

本项目版权归 **CuillaUI** 所有，采用 **MIT License** 发布。

- 完整许可文本：`LICENSE`
- 项目版权声明：`NOTICE.md`
- 版权声明：`Copyright (c) 2026 CuillaUI`
- 便携包中同时保留 Electron 自带的 `LICENSE` 与 `LICENSES.chromium.html`

---

## 13. 接入 opencode

```jsonc
{
  "provider": {
    "aireverseproxy": {
      "name": "AIReverseProxy (本地网页网关)",
      "npm": "@ai-sdk/openai-compatible",
      "options": {
        "baseURL": "http://127.0.0.1:6788/v1",
        "apiKey": "sk-local-placeholder"
      },
      "models": {
        "deepseek-chat": { "name": "DeepSeek 快速", "tool_call": true },
        "deepseek-reasoner": { "name": "DeepSeek 专家", "tool_call": true }
      }
    }
  }
}
```

---

## 14. 常见问题

| 现象 | 处理 |
|---|---|
| `502 ... not logged in` | 打开 `/login` 重新登录（点控制台「重新登录」可强制重扫）；登录态与机器绑定，不能随便携包迁移 |
| 端口被占用 | 改 `Host`，或关闭占用端口的进程 |
| 找不到浏览器 | 配置 `ChromePath` |
| 网站地区受限 | 配置 `Proxy` 后重新登录 |
| 驱动脚本不存在 | 确认 `cjs\<Site>-driver.cjs` 与 exe 同目录 |
| 回复为空 | 看 `/status` 和 `logs\`，或检查站点选择器 |
| 扫描后不能用 | 看 `.scan.json` 的 `validation`，手工补覆盖或删除重扫 |
| GUI 不显示 | 运行 `electron-ui\start-ui.bat` 或桌面启动文件 |

### 停止

```powershell
Get-Process AIReverseProxy -ErrorAction SilentlyContinue | Stop-Process -Force
```

---

## 15. 安全提示

- 默认只监听 `127.0.0.1`，不要改成 `0.0.0.0` 暴露到公网
- 需要给 `/v1` 加保护时设 `ApiKey`，客户端带 `Authorization: Bearer <key>`；可配合 `RateLimitPerMin` 与 `MaxBodyBytes`
- 真实登录 Cookie 由 Chromium 用操作系统密钥（Windows DPAPI）加密存于浏览器 profile；`data/login-state.json` 仅存站点/账号/时间等非敏感标记，不含 Cookie 或令牌
- 第三方站点不等于官方站点，例如 `grok.online` 不是 xAI 官方
- 修改 `site-overrides.json` 中的选择器仅影响本项目的自动化行为，不修改目标网站
- 网页端自动化可能违反部分网站条款，请自行评估使用风险
