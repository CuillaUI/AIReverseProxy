---
author: CuillaUI
homepage: https://cuillaui.github.io/
---
# tianyi-bridge（天翼 AI token 池桥接模块）

版本：0.07（详见 `version.json`）

把天翼 AI 开放平台（`teleai.com.cn`）的 `sk-` API Key 封装成本机 OpenAI 兼容网关，让 WorkBuddy、DeepSeek Harness、Claude Code 等 Agent 客户端像调用普通模型一样使用活动赠送的 token 额度。

## 设计边界

- 上游是标准 OpenAI 接口：`https://api-maas.teleai.com.cn/v1`，模型 `Xing4.1-Preview`，鉴权为 `Authorization: Bearer sk-...`。
- 天翼没有桌面客户端登录态、密码短信登录或签名协议，本模块只做 **API Key 池**，没有自动续期守护线程。
- 仅监听 `127.0.0.1`，本地密钥用常量时间比较；审计日志只写元数据，绝不记录 Key、请求体或回复内容。
- 注册到宿主时模型 ID 加 `TIANYI_` 前缀；所有入站端点先剥离前缀并按白名单规范大小写，再改写请求体转发上游。
- 已接入 Electron 控制台（v0.02）：顶部「天翼池」标签与底部停靠栏提供图形操作；命令行入口仍完整保留。

## 快速开始

1. 在天翼 AI 开放平台领取并核销 10 亿 Token 资源包，创建 `sk-` 开头的 API Key（控制台路径：星辰 MaaS → API Key 管理 → 创建应用）。
2. 复制 `keys.example.json` 为 `keys.json`，把 Key 填进 `secret` 字段；可填多把，名称自取。`keys.json` 只存本机，已被 `.gitignore` 排除。
3. 启动网关：`start.bat`（或 `python bridge.py`）。默认地址 `http://127.0.0.1:17900`。
4. 注册模型：`python register_models.py register --target workbuddy`，或 `--target dsh` 注册到 DeepSeek Harness。注册后重启宿主或在模型列表刷新，选择 `TIANYI_Xing4.1-Preview`。新版 DSH 若重新生成 `~/.dsh/settings.yaml`，注册脚本会凭 `settings.yaml.imported` 标记强制写入 `~/.dsh/profiles/desktop/cordis.patch.yml`——DSH 实际读取的是后者；注册后需重启 DSH。
5. 诊断：`python doctor.py`；如需真实调用验证（会消耗少量 token）：`python doctor.py --probe`。

图形界面：打开 AIReverseProxy 控制台，切到顶部「天翼池」标签（或底部停靠栏 ◇）。面板提供启动/停止、只读诊断、真实探测（二次确认）、白名单模型与注册/卸载、Key 池增删改与启停、配置编辑、脱敏审计日志四个子页。Key 池由主进程直接读写本机 `keys.json`，**无需启动网关即可增删**；写前自动镜像备份，改完重启网关生效。密钥不会出现在审计日志或渲染层，网关在线时界面只合并请求数/失败数等运行统计。

桥接网关启动后，切到「对话」页，模型下拉框会出现「桥接 · 天翼」分组，选中 `TIANYI_Xing4.1-Preview` 即可直接与天翼模型对话，流式与非流式都支持；Loomy 桥接同理。未启动的桥接不会出现在下拉框里。桥接对话不经主网关浏览器驱动，因此不会写入主网关的会话历史。

宿主填写参数：

- Base URL：`http://127.0.0.1:17900/v1`
- API Key：`config.json` 里的 `local_secret`
- 模型 ID：`TIANYI_Xing4.1-Preview`（网关也接受不带前缀的 `Xing4.1-Preview` 与小写拼写）

默认白名单列出天翼文档公开的 5 个文本模型 ID：`Xing4.1-Preview`、`Xing4.0-29B-A4B`、`Xing4.0-29B-Intent`、`TeleChat3-438B-A24B`、`Xing4.0-29B-A4B-Intent`。天翼 `/v1/models` 只返回当前 API Key **已订阅**的模型；桥接会把未订阅的已知模型也列出来并标注「未订阅」。调用未订阅模型会得到中文提示，不会误判成 Key 失效去换 Key。先在控制台「开通管理」订阅对应模型，再重启网关刷新目录即可使用。第五个别名 `Xing4.0-29B-A4B-Intent` 来自部分官方文档，若你的控制台显示的是别的 ID，请直接改 `config.json` 的 `model_whitelist`。

## 额度与限流说明

- 天翼官方**没有公开的余额查询 API**。控制台「用量统计」有约 15 分钟延迟，准确余额只能以控制台为准。
- 10 亿 Token 是**每账号一份**的资源包，核销后 30 天有效，并非按 Key 每天发放；同一账号下多个 Key 通常共用这份资源包。
- 官方文档未公布每日 token 上限；公开实测资料提到 `Xing4.1-Preview` 约 **100 RPM / 200 万 token 每分钟**的限流，长任务更容易先撞限流而不是用完总量。
- 桥接按上游返回的 `usage` 把**输入 + 输出 token**计入本地统计，按自然日重置，并持久化到 `keys.json`。控制台「天翼池 → Key 池」显示今日已用、累计已用与剩余额度估算；只读接口 `GET /v1/usage` 也可查询。
- 剩余估算 = `package_total_tokens`（单账号总量）× 启用 Key 数 − `usage_baseline_tokens` − 本地桥接累计。当前已按你从控制台抄录的数据设基线：`usage_baseline_tokens = 38188500`（3818.85 万）、`usage_baseline_requests = 263`、`usage_baseline_success_requests = 235`。单账号 10 亿时 1 个启用 Key 初始剩余约 **961,811,500 token**；加到 2 个启用 Key 后总量自动翻倍为 20 亿，剩余随之增加。本地桥接新请求会继续从基线往上加。
- 基线是账号级历史总量，**不会按日分摊**；「今日已用」只显示本地桥接当天统计。若之后用其它工具消耗了额度，请到配置页更新基线，否则估算会偏乐观。若资源包不是 10 亿，改 `package_total_tokens`。

## 本机端点

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/health` | 健康检查，免鉴权，返回熔断与 Key 数量 |
| GET | `/v1/models` | 白名单过滤后的 OpenAI 标准模型目录 |
| POST | `/v1/chat/completions` | OpenAI 对话，支持非流式与 SSE 流式 |
| POST | `/v1/messages` | Anthropic Messages 协议转换（Claude Code 可用） |
| GET | `/v1/keys`、`/v1/admin/keys` | Key 池脱敏快照，不含完整密钥 |
| POST | `/v1/admin/keys/add` | 新增 Key：`{"name":"...","secret":"sk-...","enabled":true}` |
| POST | `/v1/admin/keys/update` | 修改 Key：`{"name":"...","secret":"...","enabled":true}` |
| POST | `/v1/admin/keys/remove` | 删除 Key：`{"name":"..."}` |

除 `/health` 外，所有端点都要求本地密钥：`Authorization: Bearer <local_secret>` 或 `X-Local-Secret`。

## 配置要点（`config.json`）

- `listen_host`：强制 `127.0.0.1`，改成其它值会拒绝启动。
- `listen_port`：默认 `17900`；改端口后需重新注册模型。
- `local_secret`：本地网关密钥，至少 16 位；注册时写入宿主配置。
- `model_whitelist`：默认只有 `Xing4.1-Preview`；大小写以本列表为准，网关会自动规范请求里的拼写。
- `keys_file`：默认 `keys.json`；`strategy` 支持 `round_robin` / `least_used` / `lru`。
- `max_retries`、`cooldown_seconds`、`auto_disable_after`：鉴权失败换 Key、冷却与自动停用阈值。
- `max_consecutive_auth_failures` / `max_consecutive_upstream_errors`：连续失败熔断阈值。

## 回滚

`register_models.py` 只增删带 `TIANYI_` 前缀的模型和 `tianyi` provider，改动前会把 `models.json`、`cordis.patch.yml`、`.credentials.yaml` 镜像备份到 `D:\Programs\_backup\` 和本目录 `backups\`。

```bash
python register_models.py uninstall --target workbuddy
python register_models.py uninstall --target dsh
```

卸载后 DSH 需重启才会重新加载配置；三处配置会逐字节还原到注册前状态。

## 自测

```bash
python test_tianyi.py
node test_local_keys.cjs
```

`test_tianyi.py` 用本地假上游验证 21 项断言：本机鉴权、模型前缀剥离与大小写规范、流式/非流式对话、Anthropic 协议转换、鉴权失败换 Key、Key 池脱敏管理、WorkBuddy/DSH 注册与逐字节还原。全程不访问真实天翼接口，不消耗额度。

`test_local_keys.cjs` 在沙箱中抽取主进程的密钥池函数与 IPC 处理器，验证 9 项断言：网关未启动也能新增、返回值脱敏、明文只落本机文件、重名拒绝、停用、删除、写前镜像备份等；不触碰真实 `keys.json`。
