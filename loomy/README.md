# loomy-bridge 受控版本地网关

把本机已登录的 Loomy（讯飞）积分额度，封装成一个只有本机能访问的 OpenAI 兼容接口，再一键注册进 WorkBuddy 或 DeepSeek Harness 的模型选择器。选中 Loomy 开头的模型照常对话，扣 Loomy 的分，宿主积分一分不动。

当前版本：**0.13**（见 `version.json`）

## 一、它是什么，不是什么

**是**：一个只读复用本机 Loomy 桌面端登录态的本地代理。Loomy 自己的积分网关本来就是 OpenAI 兼容接口（`https://loomyad.xunfei.cn/api/v1`），本网关只负责补上必需的请求头、过滤模型、转发流式响应、记脱敏日志。

**不是**：不是破解、不是代登录、不是多账号池、不是对外服务。不保存你的 Loomy 密码，不复制会话令牌到新文件，不把服务暴露到局域网，不做任何绕过风控的事情。

## 二、受控设计（相对同类开源项目的收紧点）

| 约束 | 本实现 |
|------|--------|
| 登录态 | 只读 `auth-session.json`，10 秒 TTL 重读，跟随客户端续期，不写回不复制 |
| 登录方式 | 完全不代登录，必须由你在 Loomy 桌面端先登录 |
| 监听范围 | 强制 `127.0.0.1`，配置里改成 `0.0.0.0` 会拒绝启动 |
| 身份校验 | 本地随机密钥，常量时间比较；同时校验 Host 与 Origin 防跨站调用 |
| 账号 | 本机多账号池与换号轮询（0.09+），不对外提供代理 |
| 模型 | 白名单制，默认只放 6 个对话模型，生图模型默认关闭，`auto` 路由行排除 |
| 回包校验 | 上游对不认识的模型名会静默回落到默认模型且返回 200，本网关检测回包 `model` 字段并写入告警日志，同时在响应头 `X-Loomy-Model-Mismatch` 暴露结果 |
| 限流 | 滑动窗口，默认每分钟 20 次，防止脚本狂刷 |
| 熔断 | 可用积分低于 500、连续鉴权失败 3 次、连续上游 5xx 5 次，自动拒绝转发 |
| 审计 | JSONL 日志只记时间、模型、状态码、耗时、回落标记；绝不记 token、消息正文、回复内容 |
| 配置保护 | 注册模型前强制镜像备份目标配置（WorkBuddy `models.json` 或 DSH `settings.yaml` + `.credentials.yaml`）到 `D:\Programs\_backup\` 和项目 `backups\`；只增删带 `LOOMYBRIDGE_` 前缀的条目，不碰你已有的配置 |

## 三、目录结构

```
D:\Programs\loomy-bridge\
├── config.json            受控配置（白名单、限流、熔断阈值、密钥）
├── version.json           版本号
├── bridge.py              核心网关：回环服务 + 上游转发 + 熔断限流 + 脱敏日志
├── register_models.py     注册/卸载/预览模型（--target workbuddy|dsh），改动前镜像备份
├── doctor.py              只读诊断（默认不消耗积分）
├── start.bat              一键启动网关（前台运行，Ctrl+C 停止）
├── register.bat           一键注册模型
├── gui.bat                一键启动图形控制台
├── gui\                   Electron 图形界面（主进程/preload/界面/样式/自测）
├── test_bridge.py         桥接链路离线自测（37 项）
├── test_register_dsh.py   DSH 注册离线自测（33 项）
├── README.md              本文件
├── handoff.md             交接说明
├── changelog.md           变更记录
├── logs\                  脱敏审计日志（按天）
├── backups\               目标配置项目内备份
└── __pycache__\           Python 字节码缓存
```

## 四、图形界面（推荐）

双击项目根目录的 **`gui.bat`** 即可打开 Electron 图形控制台（用本机 `D:\Programs\electron\electron.exe`，无需额外安装）。黑框会在启动后自动关闭，只留下图形界面。界面包含五个标签页：

| 标签页 | 功能 |
|--------|------|
| 概览 | 一键启动/停止网关、登录态与健康状态、积分与模型数量、运行日志 |
| 模型 | 查看白名单模型、一键注册到 WorkBuddy、一键注册到 DeepSeek Harness、一键卸载桥接模型 |
| 积分 | 只读积分面板与最近流水，可手动刷新 |
| 配置 | 编辑端口、限流、熔断阈值、白名单等；监听地址与密钥强制锁定 |
| 日志 | 查看脱敏审计日志（已二次过滤敏感字段） |

界面每 5 秒自动刷新网关状态。`gui.bat` 会清除从 WorkBuddy 继承的 `ELECTRON_RUN_AS_NODE`，否则 Electron 会退化成普通 Node 导致启动失败。

命令行方式仍然可用（见下文），两种方式操作的是同一份配置与网关。

## 五、使用步骤（命令行）

### 1. 前置条件

- 已安装并登录 Loomy 桌面客户端（登录态在 `C:\Users\Public\Loomy\f6632d9e0071\userData\auth-session.json`）
- Python 3.9+（本机为 3.13.14）
- WorkBuddy 已生成 `%USERPROFILE%\.workbuddy\models.json`

### 2. 启动网关

双击 `start.bat`，看到 `loomy-bridge 0.06 已启动` 即成功。保持窗口开着。

### 3. 诊断（不消耗积分）

```bash
python doctor.py
```

检查登录态、网关、模型目录、积分余额。如需验证真实链路，加 `--probe`（会消耗少量积分）。

### 4. 注册模型

双击 `register.bat`，或手动：

```bash
python register_models.py list                        # 预览将要注册的模型
python register_models.py register                    # 注册到 WorkBuddy（自动镜像备份）
python register_models.py register --target dsh       # 注册到 DeepSeek Harness
python register_models.py uninstall                   # 从 WorkBuddy 卸载
python register_models.py uninstall --target dsh      # 从 DeepSeek Harness 卸载
```

注册到 WorkBuddy 后重启 WorkBuddy，或在模型下拉框刷新，选择 `Loomy·` 开头的模型。注册到 DeepSeek Harness 后重启 Harness，在模型选择器刷新并选择 Loomy 开头的模型。DSH 旧版用 `~/.dsh/settings.yaml`，新版改由桌面 profile 的 `cordis.patch.yml` 持久化配置，脚本自动识别两者；网关离线时回落到上次成功的模型目录缓存。凭据引用按单行双引号标量写入，落盘前校验 `~/.dsh/.credentials.yaml` 只含一个 YAML 文档；若旧版本写入过 `...` 导致 DSH 报 `MULTIPLE_DOCS`，先从 `D:\Programs\_backup\` 的 `credentials-*.bak` 还原再重新注册。

### 5. 日常使用

选中 Loomy 模型后照常对话即可。网关必须保持运行。网关会自动剥离宿主侧的 `LOOMYBRIDGE_` 前缀，用真实模型 ID 校验白名单并转发上游。关闭网关窗口后，WorkBuddy 里这些模型会连接失败，但不会消耗 WorkBuddy 积分。

## 六、接口一览（均需 `Authorization: Bearer <local_secret>`）

| 端点 | 用途 | 是否消耗积分 |
|------|------|--------------|
| `GET /health` | 健康检查，无需鉴权 | 否 |
| `GET /v1/models` | 白名单模型目录 | 否 |
| `GET /v1/points` | 只读积分面板 | 否 |
| `GET /v1/account` | 单账号状态：登录态、余额、熔断、限流余量 | 否 |
| `POST /v1/points/refresh` | 刷新余额缓存 | 否 |
| `POST /v1/chat/completions` | OpenAI 对话补全（流式/非流式） | 是，扣 Loomy 分 |
| `POST /v1/messages` | Anthropic Messages 协议（Claude Code 等，流式/非流式、工具调用） | 是，扣 Loomy 分 |
| `POST /v1/embeddings` | 向量嵌入（原样透传） | 是，扣 Loomy 分 |
| `POST /v1/images/generations` | 生图（默认关闭，需 `allow_image_models: true` 且模型在白名单） | 是，扣 Loomy 分 |

**Claude Code 接入**：`ANTHROPIC_BASE_URL=http://127.0.0.1:19876`、`ANTHROPIC_API_KEY=<local_secret>`，模型名填白名单里的 ID（如 `spark-x2.6`）。

**用量审计**：每次对话（含 Anthropic 协议）都会把 `prompt_tokens / completion_tokens / reasoning_tokens / points_consumed / 耗时 / 模型回落标记` 写入脱敏日志，可在 GUI 日志页查看。

## 六·补、与 loomy2api 的功能取舍
本机 `D:\\Programs\\loomy2api` 是社区逆向网关，功能更全。本项目在 0.04 对标补齐了**协议与运维能力**，并在 0.09 移植了 loomy2api 的账号池能力：多账号池与换号重试、密码/短信代登录与自动续期、设备标识重绑。以下为两者的功能对照：

| 能力 | loomy2api | 本网关（0.09） |
|------|-----------|----------------|
| 多账号池 / 换号重试 | 支持 | 支持（`accounts.json`，策略 balance/round_robin/lru，401/403 自动换号并冷却） |
| 密码 / 短信登录、自动续期 | 支持 | 支持（密码 RSA 加密登录、短信先发码后校验、到期前 3 天自动重登） |
| 设备标识重绑 | 支持 | 支持（管理端点 `/v1/admin/accounts/identity` 可重绑 devid 并强制重新登录） |
| 监听 0.0.0.0 / 公网暴露 | 可选 | 强制禁止（只绑 127.0.0.1，配置写错会拒绝启动） |
| 网页面板账号管理 | 支持 | Electron GUI 替代 + `/v1/admin/accounts/*` 管理端点 |

已补齐：Anthropic `/v1/messages`、`/v1/embeddings`、`/v1/images/generations`（默认关）、`/v1/account`、完整 usage 扣分审计、账号池与自动续期。

已补齐：Anthropic `/v1/messages`、`/v1/embeddings`、`/v1/images/generations`（默认关）、`/v1/account`、完整 usage 扣分审计。

## 七、风险与免责

- 这是社区逆向协议思路的受控实现，Loomy 官方未提供该接口。上游规则可能变化，模型 ID 与请求头需随版本更新。
- 账号风控由 Loomy 决定。本实现只做最小必要调用、不做池化、不暴露公网，但仍不能保证绝对不触发风控。
- 积分是推广期补贴，随时可能收紧。
- 请只在自己的账号上使用，不要分享密钥或对外提供服务。
- 与 WorkBuddy、DeepSeek Harness、科大讯飞均无官方关联。

## 八、回滚

1. 模型配置：`python register_models.py uninstall` 与 `python register_models.py uninstall --target dsh`，或从 `D:\Programs\_backup\` 下的 `models-json-<时间戳>.bak` / `settings-*` / `cordis-*` / `credentials-*` 备份手动还原。
2. 网关停运：关闭 `start.bat` 窗口即可，不影响 WorkBuddy 与 DeepSeek Harness 原有配置。
3. 代码回滚：按 `changelog.md` 对应版本记录，或还原 `D:\Programs\_backup\loomy-bridge-*` 镜像。
4. 关闭控制台只终止网关等子进程，不自动卸载模型；点「卸载桥接模型」才会把三处配置逐字节还原到注册前状态。
