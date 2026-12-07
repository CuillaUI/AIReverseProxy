---
version: 1.91.1
display_name: AIReverseProxy 项目
display_name_en: AIReverseProxy Project
description_zh: 网页版大模型 OpenAI 兼容 API 网关，在同一控制台汇聚多个本机/第三方模型来源，支持桥接、注册到 DeepSeek Harness 与 WorkBuddy。通过 CDP 复用浏览器登录态，把 DeepSeek、通义千问、豆包、ChatGPT、腾讯 AI Studio、Kimi、Z.ai 等统一暴露为本地 OpenAI 端点。
description_en: Local OpenAI-compatible API gateway console aggregating multiple local and third-party model sources, supports bridging and registration to DeepSeek Harness and WorkBuddy. Reuses browser login state via CDP to expose DeepSeek, Qwen, Doubao, ChatGPT, Tencent AI Studio, Kimi, Z.ai etc. as a local OpenAI endpoint.
author: CuillaUI
homepage: https://cuillaui.github.io/
---
# AIReverseProxy

- version: 0.88
- display_name: AIReverseProxy 项目
- display_name_en: AIReverseProxy Project
- description_zh: 网页版大模型 OpenAI 兼容 API 网关，在同一控制台汇聚多个本机/第三方模型来源，支持桥接、注册到 DeepSeek Harness 与 WorkBuddy
- description_en: Local OpenAI-compatible API gateway console that aggregates multiple local and third-party model sources, supports bridging and registration to DeepSeek Harness and WorkBuddy


把网页版大模型包装成本地 **OpenAI 兼容 API** 的网关，并在同一个控制台里汇聚多个本机模型来源。

不需要官方 API Key：网关通过 CDP 复用你在浏览器里的登录态，把 DeepSeek、通义千问、豆包、ChatGPT、腾讯 AI Studio、Kimi、Z.ai 以及扫描生成的第三方聊天站，统一暴露成 `http://127.0.0.1:6788/v1/chat/completions`。

**当前版本 `0.91`** · Rust + axum · Node CDP 驱动 · Electron 控制台 · MIT · [CuillaUI/AIReverseProxy](https://github.com/CuillaUI/AIReverseProxy)

> 网页 DOM 改版会导致驱动失效，这是复用登录态方案的固有代价；项目提供选择器热加载、自适应修复与站点扫描来把维护成本压到最低。

---

## 1. 它解决什么问题

| 场景 | 本项目做法 |
|---|---|
| 有网页版账号，没有官方 API Key | 复用浏览器登录态，直接给本地工具一个 OpenAI 端点 |
| 多个 Agent 客户端（opencode / WorkBuddy / DeepSeek Harness / Claude Code）要接不同来源 | 统一 `/v1/models` + `/v1/chat/completions`，模型名前缀路由 |
| 手上有若干额度池、Key 池、本地模型网关 | 五个桥接板块一键启停、诊断、注册到宿主，外部网关源码零改动 |
| 站点改版、选择器失效 | 扫描器自动学习 DOM，规则库 + 手工覆盖 + 自适应修复三层兜底 |
| 只想在本机用，不想暴露服务 | 默认只监听 `127.0.0.1`，可选 `ApiKey`、每 IP 限流、请求体上限 |

---

## 2. 核心亮点

- **OpenAI 协议完整度**：`GET /v1/models`、`POST /v1/chat/completions`（非流式 + SSE 流式）、`tools` 转 `tool_calls`、`usage` 近似估算、`image_url` 多模态注入
- **真流式**：无工具时网页生成增量实时推 SSE，控制台逐字渲染；有工具时退回假流式以保证工具块完整
- **多站点故障转移**：`FallbackSites` 备用链，额度耗尽或驱动不可用时自动切换
- **五板块控制台**：网关控制 / 天翼池 / WorkBuddy 池 / 本地模型 / 对话，底部玻璃停靠栏与液态选中指示器
- **桥接即插即用**：`relaylib/register_engine.py` 从各网关 `/v1/models` 拉目录，按前缀幂等注册到 DeepSeek Harness 与 WorkBuddy，写前自动镜像备份、卸载只删自己前缀
- **可观测**：`/metrics`（Prometheus）、`/queue`（在途/排队/并发）、`/status`、`/health`、按日滚动日志、脱敏审计
- **热更新**：`POST /config` 即时生效超时/鉴权/限流/缓存/流式等字段；`POST /selectors/reload` 无需重启浏览器
- **零第三方依赖的驱动层**：`cjs/` 只用 Node 内置模块 + CDP WebSocket，便携包自带 Electron 运行时，不必另装 Node

---

## 3. 整体架构

```text
OpenAI 客户端（opencode / curl / 本项目的控制台）
        │  HTTP + OpenAI 协议
        ▼
AIReverseProxy.exe（Rust + axum）        默认 127.0.0.1:6788
        │  stdin/stdout，行 JSON-RPC
        ▼
cjs/<site>-driver.cjs（Node，无第三方依赖）
        │  CDP over WebSocket
        ▼
Edge / Chrome ──DOM──▶ 各个网页版聊天站

控制台主进程（Electron）──IPC──▶ 五个桥接板块
        │  各自本机端口 + 模型前缀
        ▼
天翼 / WorkBuddy / Strata / Maya
        │  relaylib 注册引擎
        ▼
DeepSeek Harness · WorkBuddy 的模型选择器
```

| 组件 | 位置 | 职责 |
|---|---|---|
| Rust 网关 | `src/` | HTTP API、进程管理、配置、历史、额度、缓存、限流、指标、站点管理 |
| Node 驱动 | `cjs/` | 控制浏览器、填消息、取回复、切模型、注入附件 |
| 站点配置 | `cjs/sites/*.cjs` | 每个站点的 DOM 选择器与操作表达式 |
| 扫描产物 | `cjs/sites/*.scan.json` | 扫描原始数据、模型清单与自验证结果 |
| 规则库 | `config/site-adapters.json` | 机器可读的精确规则 + 通用富文本规则 |
| 手工覆盖 | `config/site-overrides.json` | 用户维护的选择器，优先级最高 |
| 图形界面 | `electron-ui/` | 网关控制、五个桥接板块、对话、扫描、搜索、配置、历史、日志、额度 |
| 扫描器 | `tools/scan-site.cjs` | 打开站点、校准、学习选择器、探测模型、端到端自验证 |
| DOM 诊断 | `tools/probe-site.cjs` | 只读表达式探测真实 DOM 结构 |
| 通用注册引擎 | `relaylib/register_engine.py` | 多网关目录拉取、白名单过滤、幂等合并、写前镜像备份 |
| 打包与版本 | `tools/` | 便携 zip、版本递增、EXE 图标、桌面启动器 |

---

## 4. 桥接矩阵

所有桥接都只监听本机回环，外部网关项目保持独立、git 干净可随时拉取更新。

| 板块 | 模块目录 | 监听端口 | 模型前缀 | 说明 |
|---|---|---|---|---|
| 天翼池 | `tianyi/` | 17900 | `TIANYI_` | 天翼 AI 开放平台 `sk-` Key 池：轮询/最少使用/最久未用调度、失败换 Key 与冷却、自动停用 |
| WorkBuddy 池 | `workbuddy/` | 7864 | `WB2API_` | 腾讯 CodeBuddy 多账号网关（Go 单文件）：OAuth 登录、账号轮转、429/402/404 分级冷却、会话粘性、内置运维面板、定时签到 |
| 本地模型 | `localmodels/` | 47831 / 8080 | `STRATA_` / `MAYA_` | 统一管理 Strata 与 Maya 两个本机无密钥网关；三态状态：`离线` / `服务在跑·未加载模型` / `在线·模型 N` |

**连接信息**：每个桥接板块顶部都有「连接信息」卡片，展示 Base URL、API Key 与模型前缀，支持逐项复制与一键复制全部。密钥在运行时由主进程从本机 `config.json` 读取，公开仓库不含任何真实密钥。

**配置模板**：各模块提供 `config.example.json` 脱敏模板；复制为 `config.json` 后按本机环境填写即可。真实 `config.json`、账号池、Key 池、日志、缓存目录与备份快照全部由 `.gitignore` 排除。

---

## 5. 能力与边界

支持：

- `GET /v1/models`、`POST /v1/chat/completions`，非流式与 SSE 流式
- `tools` 参数转提示词让网页输出 `tool_call`，再解析成 OpenAI `tool_calls`
- 多站点故障转移、响应缓存、`usage` 启发式估算、多模态图片输入
- 多站点驱动、多浏览器 profile、会话历史列表/查看/下载、`reset` 时自动补历史摘要
- 额度探测与自动续接、站点扫描、网络搜索、一键添加/删除站点
- 选择器热加载（`POST /selectors/reload`）与自适应修复（`POST /selectors/repair`）
- 配置热更新（`POST /config`）、`ApiKey` 鉴权、每 IP 限流、请求体上限
- 运行指标（`GET /metrics`）、队列状态（`GET /queue`）、驱动 watchdog
- 控制台对话模型下拉框自动合并主网关与全部已启用桥接模型，按前缀路由到对应本机网关
- Anthropic 兼容转换（`anthropic_adapter.py`）与只读诊断脚本（`doctor.py`）

限制：

- 依赖网页 DOM，站点改版可能导致驱动失效（扫描/规则库/自适应修复可缓解）
- 默认 `MaxConcurrent = 1`，网页端适合串行
- 有工具调用时流式退回假流式
- `usage` 为启发式近似值，网页版拿不到精确 token 统计
- 默认只把当前请求发给网页版，历史由网页端保留
- 真流式不做流中故障转移，切换发生在请求开始前的额度预检阶段
- 多模态图片注入依赖站点存在 `input[type=file]` 附件通道
- Strata 外壳端口 47831 与模型引擎 8080 分离，引擎与 Maya 的 8080 重叠，两者需错开使用

---

## 6. 环境要求

- Windows（开发与测试环境）；macOS / Linux 理论支持但未验证
- Chrome 或 Edge，可自动探测，也可在配置里指定 `ChromePath`
- Node.js 18+：仅源码运行/二次开发需要；便携包自带 Electron，会自动用它内置的 Node
- Rust 工具链：仅自行编译网关时需要
- Python 3.9+ 与 PyYAML：仅天翼 / 注册引擎等桥接模块需要
- Go 工具链：仅重新编译 WorkBuddy 池网关时需要

---

## 7. 快速开始

### 方式一：图形界面

```bat
electron-ui\start-ui.bat
```

桌面启动文件为 `%USERPROFILE%\Desktop\AIReverseProxy 控制台.bat`，双击即可打开控制台。

打开后：

1. 选择站点，点 **登录**：登录会同时启动网关（退出软件时网关自动停止）
2. 在弹出的浏览器中用手机验证码或微信扫码登录，登录状态自动保存在本机 profile
3. 登录成功后停留在当前页面，不会自动跳转
4. 下次点 **登录** 时若已有保存状态，会直接刷新模型
5. 手动点 **对话** 标签后输入消息，Enter 发送，Shift+Enter 换行

### 方式二：命令行

```powershell
AIReverseProxy.exe run
AIReverseProxy.exe run --no-open
```

`run --no-open` 不自动打开 `/control` 和 `/guide`，供图形界面后台启动使用。无子命令等价于 `run`，双击 exe 仍会打开引导页。

首次登录与验证：

```powershell
curl.exe "http://127.0.0.1:6788/login?site=deepseek&profile=default&wait=300"
curl.exe http://127.0.0.1:6788/v1/models
curl.exe http://127.0.0.1:6788/status
```

### 接入任意 OpenAI 客户端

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

桥接模型同理：把 `baseURL` 换成对应板块「连接信息」卡片里的地址，`apiKey` 换成卡片里的密钥，模型 ID 带对应前缀。

---

## 8. 目录结构

以 `AIReverseProxy.exe` 所在目录为根目录，与启动时的工作目录无关：

```text
<exe 目录>\
  AIReverseProxy.exe
  config.json                  主配置（本机生成，不入库）
  config\
    site-overrides.json        用户手工覆盖，优先级最高
    site-adapters.json         机器可读的站点适配规则库
    version.json               主版本号
  cjs\
    <site>-driver.cjs          驱动入口
    lib\driver-core.cjs        驱动运行时
    lib\site-adapters.cjs      规则合并逻辑
    lib\site-overrides.cjs     覆盖配置合并逻辑
    sites\<site>.cjs           站点配置
    sites\<site>.scan.json     扫描原始数据与诊断
  electron-ui\                 控制台：index.html / main.cjs / preload.cjs
  assets\                      LOGO 与图标
  tianyi\ workbuddy\          两个额度/账号池桥接
  localmodels\                 本地模型双网关
  relaylib\                    通用注册/卸载引擎
  data\                        登录 profile、历史、搜索记录（不入库）
  logs\                        按日期滚动的日志（不入库）
  docs\                        站点适配文档、使用说明、设计规格
  tools\                       扫描器、打包、版本递增、桌面启动器
```

源码仓库额外包含 `src/`（Rust 网关）、`Cargo.toml`、`Cargo.lock`、`Makefile`、`Makefile.unix`、`README.md`、`Handoff.md`、`CHANGELOG.md`、`LICENSE`、`NOTICE.md`。

各桥接模块自成一套小项目：提供 `config.example.json`（脱敏模板）、`register.py`、`version.json`、`README.md` 与版本记录，以及各自的网关实现、诊断脚本与测试脚本；转发类模块另有 `HANDOFF.md` 交接件。`workbuddy/` 额外随包分发 Go 源码（`cmd/`、`internal/`）与 `config.example.json`，便于审查与重编译。

---

## 9. 图形界面功能

左侧导航与底部停靠栏共五个板块：**网关控制**、**天翼池**、**WorkBuddy 池**、**本地模型**、**对话**。

| 板块 | 功能 |
|---|---|
| 网关控制 | 工作台内以分段子标签收纳八个子页：概览（状态、模型、Ping、登录、切换/删除站点）、扫描（网络搜索、扫描站点、添加为当前站点）、配置（编辑配置、初始化、清理运行数据、profile 缓存整理、本机接入方）、历史、日志、构建（编译同步与便携打包）、额度（检测、压缩续接、自动监控）、选择器（手工覆盖并测试） |
| 天翼池 | 一键启停、只读诊断与真实探测、白名单模型注册、多 `sk-` Key 池增删改与启停、配置、脱敏审计日志 |
| WorkBuddy 池 | 一键启停、内置运维面板（OAuth 登录、账号池、签到、积分）、账号状态、诊断、配置、运行日志 |
| 本地模型 | Strata / Maya 双网关三态探测、模型目录、连接信息、注册/卸载 |

| 对话 | 左右两栏聊天，会话列表按站点分组并可折叠，右键删除；模型下拉框按「桥接 · xxx」「本地模型」分组，支持流式开关 |

危险或不可逆操作（卸载桥接模型、删除站点、清理运行数据）在界面上保留明确的后果提示与二次确认。

### 站点扫描

1. 默认发送一条校准消息
2. 保存发送前的 DOM 快照
3. 发送后通过新增文本块学习用户消息、回复正文等选择器
4. 探测模型菜单并生成真实模型列表与 `applyModel`
5. 用生成的表达式做端到端自验证
6. 把选择器、回复样本和验证结果写入 `.scan.json`

扫描成功后点 **添加为当前站点**，会自动写配置并重启网关。当前站点下拉框只自动列出内置站点和自验证通过的扫描站点；手动添加过的站点记录在 `data/manual-sites.json`，即使后来验证失败也会保留。固定预设站点 `deepseek / qwen / doubao / gpt / kimi / zchat / tencent` 不允许删除。

扫描页可填写**复用已登录账号**，直接使用 `data/profiles/<site>-<account>/` 中的登录态；命令行对应 `--profile <account>`。

### 网络搜索

扫描页提供预设关键词（AI 聊天、国内大模型、通义千问、豆包、文心一言、DeepSeek）、结果保存到 `data/web-search.json`、紧凑可滚动的已保存网址列表、删除单条与清空记录。

### 选择器维护

1. 选择目标站点
2. 填写输入框、发送按钮、用户消息、助手消息、回复正文等选择器
3. 可选填写模型列表，每行 `模型id|显示名称`
4. 点 **保存覆盖**，写入 `config/site-overrides.json` 与 `dist/config/site-overrides.json`
5. 登录后点 **测试选择器** 查看每个选择器的匹配数量与可见数量
6. 重启网关或重新切换站点让驱动加载新覆盖

覆盖优先级高于自动生成配置，重新扫描不会覆盖手工维护的选择器。

### 站点适配规则库与文档

`config/site-adapters.json` 保存已验证规则：按站点 ID 或域名命中的精确规则（`kimi`、`zchat`、`doubao`、`baidu-wenxin`），以及识别 `contenteditable` 富文本输入、常见用户/助手消息节点的通用规则。扫描器在扫描阶段和校准阶段两次应用规则，驱动运行时也会加载；手工覆盖优先级更高。

遇到 DOM 改版、富文本编辑器、误判消息节点时按站点查看 `docs/sites/`：[总索引](docs/sites/README.md)、[Kimi](docs/sites/kimi.md)、[Z.ai / zchat](docs/sites/zchat.md)、[腾讯 AI Studio](docs/sites/tencent.md)、[豆包](docs/sites/doubao.md)、[文心一言](docs/sites/baidu-wenxin.md)。

约定：运行时覆盖只写 `config/site-overrides.json`，人工排障经验写 `docs/sites/<站点>.md`，不在 driver-core 里为单个站点堆特判分支。

---

## 10. 命令行

| 命令 | 说明 |
|---|---|
| `run`（默认） | 启动 HTTP 网关 |
| `run --no-open` | 启动网关但不打开控制台/引导页 |
| `init` | 在 exe 同目录生成默认 `config.json` |
| `init --force` | 覆盖已有配置 |
| `clean --dry-run` | 只打印将删除的目录 |
| `clean` | 删除 `data/` |
| `clean --logs` | 同时删除 `data/` 和 `logs/` |

配置位置固定为 `<exe 目录>/config.json`，不读环境变量，也不从其它目录查找。系统 `PATH` 只用于找到 node 与浏览器可执行文件，不是本项目的配置项。

---

## 11. 配置

| 字段 | 默认值 | 说明 |
|---|---|---|
| `Host` | `127.0.0.1:6788` | 监听地址 |
| `LogLeastLevel` | `""` | 日志级别，空为 info |
| `Site` | `deepseek` | 当前站点标识，空值回落 deepseek |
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

驱动固定为 `cjs/<Site>-driver.cjs`，换站点后重启生效：

```json
{ "Site": "qwen" }
```

---

## 12. HTTP API

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/health` | 健康检查 |
| GET | `/status` | 驱动、浏览器、登录态、模型信息 |
| GET | `/clients` | 接入方统计 |
| GET | `/queue` | 队列与并发状态（在途/排队/上限/空闲槽位） |
| GET | `/metrics` | Prometheus 运行指标 |
| GET / POST | `/config` | 查看当前配置（ApiKey 脱敏）/ 运行时热更新 |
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

| 参数 | 说明 |
|---|---|
| `site` | 站点标识，默认当前站点 |
| `profile` | 浏览器 profile，默认 `default` |
| `wait` | 等待秒数，默认 `LoginWaitSecs` |
| `driver` | 自定义驱动脚本路径 |

### 多站点故障转移

```json
{ "Site": "deepseek", "FallbackSites": ["qwen", "doubao"] }
```

非流式依次尝试候选站点，任一成功即返回；流式在请求开始前对候选站点做额度预检，选第一个健康站点，不做流中切换。每次实际切换计入 `aireverseproxy_failovers`。

### 响应缓存

```json
{ "CacheTtlSecs": 60, "CacheMaxEntries": 128 }
```

相同 `(站点+模型+问题+工具文本)` 在 TTL 内重复请求直接命中缓存，不再操作浏览器。仅缓存纯文本成功回复，命中计入 `aireverseproxy_cache_hits`。

### 鉴权与限流

```json
{ "ApiKey": "sk-local-xxx", "RateLimitPerMin": 60, "MaxBodyBytes": 1048576 }
```

`ApiKey` 非空时 `/v1/*` 须带 `Authorization: Bearer sk-local-xxx`，否则 401；控制台/登录等本地管理接口保持开放。限流按 IP 滑动窗口，超限 429；请求体超限 413。

### 真流式与多模态

`TrueStream=true`（默认）且请求无 `tools` 时，驱动在网页生成过程中按增量推送 `stream-chunk`，网关实时转发 SSE，控制台逐字渲染。有 `tools` 时为保证工具块完整，退回假流式。

`messages[].content` 数组中的 `image_url` 部分（`data:` base64 或 http 链接）经 CDP `DOM.setFileInputFiles` 注入页面 `input[type=file]` 附件通道，再发送文本；站点无附件 input 时图片被跳过（日志可见）。

### 指标与队列

- `GET /metrics`：请求总数/成功/失败、缓存命中、故障转移、估算 token、真流式数、平均延迟、缓存条目、在途/排队/并发上限
- `GET /queue`：`active` / `waiting` / `max_concurrent` / `available_permits`，控制台每 5 秒自动刷新

### 选择器与配置热更新

```powershell
curl.exe -sS -X POST http://127.0.0.1:6788/selectors/reload -H "Content-Type: application/json" -d "{\"site\":\"zchat\"}"
curl.exe -sS -X POST http://127.0.0.1:6788/selectors/test -H "Content-Type: application/json" -d "{\"site\":\"zchat\",\"selectors\":{\"input\":\"#chat-input\",\"send\":\"#send-message-button\"}}"
curl.exe -sS -X POST http://127.0.0.1:6788/config -H "Content-Type: application/json" -d "{\"TimeoutSecs\":180,\"CacheTtlSecs\":60}"
```

`/selectors/test` 返回每个选择器的 `count`、`visible` 与最后一个匹配元素的 `html` 片段；也可传 `expression` 执行只读表达式查看真实 DOM。`/selectors/repair` 探测通用输入框，把通用填值模板写回覆盖配置并热加载。

### 结构化错误

所有错误遵循 OpenAI 标准 `{"error":{"message","type","code"}}`，`code` 按文本自动归类：`login_required`(401) / `quota_exhausted`(429) / `network_timeout`(504) / `selector_stale`(502) / `driver_unavailable`(502) / `invalid_api_key`(401) / `rate_limited`(429) / `payload_too_large`(413) / `web_driver`(502 兜底)。

---

## 13. 数据目录

| 路径 | 内容 |
|---|---|
| `assets/logo.png` | 项目 LOGO，512×512 透明背景 |
| `assets/logo-128.png` | 小尺寸 LOGO |
| `assets/logo.ico` | Windows 窗口与任务栏图标 |
| `data/profiles/<site>-<profile>/` | Cookie、localStorage 等登录态（只留登录态，磁盘缓存外置到系统临时区） |
| `data/history/<id>.json` | 会话历史 |
| `data/web-search.json` | 网络搜索记录 |
| `data/calibration.json` | 校准数据 |
| `logs/YYYY-MM-DD.log` | 日志 |
| `config/site-overrides.json` | 选择器覆盖配置 |

`clean` 默认删除整个 `data/`；`--logs` 才删 `logs/`。执行前先停掉网关和浏览器，避免文件占用。

**体积约定（200 MB 上限）**：profile 里只保留登录态（Cookie、Login Data、Local Storage、Session Storage、IndexedDB、`Local State` 解密密钥），磁盘缓存经 `--disk-cache-dir` 落到 `%TEMP%\AIReverseProxy-cache\`，Edge 遥测文件由驱动在启动前自动清除。手工清理时按黑名单删缓存即可，不要删上述登录态文件。`dist/release/`、`target/` 均为可再生产物，随时可删。

配置管理页提供 **分析 profile**（按站点列出总大小、可清理缓存大小、需保留数据大小，并写报告）与 **清理缓存**（只删明确列出的可再生缓存目录，不删 Cookies、登录数据、Local Storage 和 IndexedDB）。

---

## 14. 编译与发布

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

`release` 和界面里的 **编译打包** 会生成 `dist/release/AIReverseProxy-v<版本>-portable.zip`：

- `AIReverseProxy.exe` 与默认配置
- `electron-ui/`：控制台界面源码
- `electron/`：Electron 运行时，不依赖电脑上的 Node 或 Electron 安装；网关跑站点驱动时优先找 `node/node.exe`，找不到就用 `electron.exe`（`ELECTRON_RUN_AS_NODE` 纯 Node 模式），最后回落到系统 PATH 里的 `node`
- `cjs/`、`dist/cjs/`：站点驱动与适配规则
- `tools/`、`docs/`：扫描工具与站点文档
- `start-console.bat`、`start-gateway.bat`：相对路径启动脚本
- `README.md`、`LICENSE`、`CHANGELOG.md`、`Handoff.md`

解压到任意目录后双击 `start-console.bat` 即可使用，所有启动脚本使用 `%~dp0` 相对路径。便携包中同时保留 Electron 自带的 `LICENSE` 与 `LICENSES.chromium.html`。

版本号位于控制台最下方正中间，其左侧显示 GitHub 仓库链接。版本信息在 `config/version.json`；每次修改代码后运行 `node tools/bump-version.cjs "修改说明"`，版本号自动加 `0.01` 并写入 `CHANGELOG.md`。

---

## 15. 常见问题

| 现象 | 处理 |
|---|---|
| `502 ... not logged in` | 打开 `/login` 重新登录（控制台「重新登录」可强制重扫）；登录态与机器绑定，不能随便携包迁移 |
| 端口被占用 | 改 `Host`，或关闭占用端口的进程 |
| 找不到浏览器 | 配置 `ChromePath` |
| 网站地区受限 | 配置 `Proxy` 后重新登录 |
| 驱动脚本不存在 | 确认 `cjs/<Site>-driver.cjs` 与 exe 同目录 |
| 回复为空 | 看 `/status` 和 `logs/`，或检查站点选择器 |
| 扫描后不能用 | 看 `.scan.json` 的 `validation`，手工补覆盖或删除重扫 |
| GUI 不显示 | 运行 `electron-ui/start-ui.bat` 或桌面启动文件 |
| Strata 目录为空 | 打开 `strata-desktop.exe` → Models 页选中模型 → 点「Apply settings and load」→ 引擎在 8080 起来（需先停 Maya）→ 回控制台点刷新 |
| 桥接模型不出现在下拉框 | 确认对应网关已启动且 `/v1/models` 非空；控制台重新进入该板块刷新连接信息 |
| 天翼模型提示「未订阅」 | 先在天翼控制台「开通管理」订阅后再用 |

停止网关：

```powershell
Get-Process AIReverseProxy -ErrorAction SilentlyContinue | Stop-Process -Force
```

---

## 16. 本机边界

- 默认只监听 `127.0.0.1`，不要改成 `0.0.0.0` 暴露到公网
- 需要给 `/v1` 加保护时设 `ApiKey`，客户端带 `Authorization: Bearer <key>`；可配合 `RateLimitPerMin` 与 `MaxBodyBytes`
- 真实登录 Cookie 由 Chromium 用操作系统密钥（Windows DPAPI）加密存于浏览器 profile；`data/login-state.json` 仅存站点/账号/时间等非敏感标记，不含 Cookie 或令牌
- 桥接模块的本机密钥、账号池、Key 池、审计日志与备份快照全部排除在版本控制之外；仓库只提供 `config.example.json` 脱敏模板
- 第三方站点不等于官方站点，例如 `grok.online` 不是 xAI 官方
- 修改 `site-overrides.json` 中的选择器仅影响本项目的自动化行为，不修改目标网站

---

## 17. 版权

本项目版权归 **CuillaUI** 所有，采用 **MIT License** 发布。

- 完整许可文本：`LICENSE`
- 项目版权声明：`NOTICE.md`
- 版权声明：`Copyright (c) 2026 CuillaUI`
- `workbuddy/` 整合自 [misakano7545/workbuddy2api-panel](https://github.com/misakano7545/workbuddy2api-panel)（上游 `Sliverkiss/workbuddy2api`，MIT 许可），保留其 `LICENSE` 与 Go 源码

完整开发交接见 `Handoff.md`，版本历史见 `CHANGELOG.md`。
