---
author: CuillaUI
homepage: https://cuillaui.github.io/
---
# 天翼 token 池桥接 更新日志
模块目录：`tianyi/` · 当前版本：**0.08**（version.json，改动叠加 0.01）

## 版本记录
- 2026-12-04：`loomy/config.json` 监听端口 17890→19876；`electron-ui/main.cjs` 的端口回落、启动失败提示、模型前缀路由注释与天翼避让说明同步改为 19876；`electron-ui/index.html` 监听地址展示、README / loomy/README / tianyi 文档说明同步更新
- 2026-12-03：天翼 Key 池表格新增「最近使用」列，显示每把 Key 最近一次被调度的时间戳（网关在线时来自运行时快照，离线时显示破折号）；用户可直观判断当前使用的是哪把 Key
- 2026-12-03：修复「启动天翼网关并注册到 DeepSeek 后，DSH 模型选择器看不到 TIANYI_ 模型」：新版 DSH 会重新生成 `~/.dsh/settings.yaml`，注册脚本原来只看该文件是否存在就写入它，但 DSH 实际读取 `~/.dsh/profiles/desktop/cordis.patch.yml`
- 2026-12-03：已用修复后的脚本重新执行天翼 DSH 注册，`cordis.patch.yml` 现含 `tianyi` provider（baseURL 127.0.0.1:17900）与 5 个 TIANYI_ 模型，凭据引用 `TIANYI_GATEWAY_KEY` 保持不变；需重启 DSH 才会出现在模型选择器。主版本 0.53→0.54、tianyi 0.06→0.07
- 2026-12-03：天翼额度估算接入官方用量基线：`config.json` 新增 `usage_baseline_tokens = 38188500`、`usage_baseline_requests = 263`、`usage_baseline_success_requests = 235`，来自用户抄录的天翼控制台数据；初始剩余额度按 10 亿 − 基线 ≈ 961,811,500 token
- 2026-12-03：控制台 Key 池页指标卡改为「今日已用（本地桥接）」「累计已用（含官方基线）」「剩余额度估算」，新增基线/本地新增/调用次数明细行；配置页新增资源包总量与三个基线字段，保存时校验非负。主版本 0.52→0.53、tianyi 0.05→0.06
- 2026-12-03：天翼 token 池新增本地用量统计：`key_pool.py` 按上游 `usage` 累计每把 Key 的今日/累计输入+输出 token、缓存命中 token 与请求数，按本地自然日重置并持久化到 `keys.json`（不上传）
- 2026-12-03：控制台「天翼池 → Key 池」新增今日已用、累计已用、剩余额度估算三张指标卡和口径提示；`TIANYI_READ_ROUTES` 加入 `/v1/usage`。说明天翼无公开余额 API、控制台延迟约 15 分钟、10 亿为账号级 30 天有效资源包、限流约 100 RPM / 200 万 token 每分钟，估算仅统计经过本桥接的请求。主版本 0.51→0.52、tianyi 0.04→0.05
- 2026-12-03：修复「天翼平台有 5 个模型但桥接只显示 1 个」：`tianyi/config.json` 白名单从单一 `Xing4.1-Preview` 扩展到天翼文档公开的 5 个文本模型 ID（`Xing4.1-Preview`、`Xing4.0-29B-A4B`、`Xing4.0-29B-Intent`、`TeleChat3-438B-A24B`、`Xing4.0-29B-A4B-Intent`）
- 2026-12-03：`_classify()` 把天翼业务码 `10011053 NO_AUTH_ACCESS_MODEL`、`10011029 MODEL_NOT_IN_PLAN`、`10011047 PLAN_CONTEXT_REQUIRED` 独立归类为 `model_denied`，调用未订阅模型返回中文开通指引且不再当作 Key 失效换 Key。`test_tianyi.py` 从 21 项扩至 24 项，新增 5 模型合并、订阅标记与 model_denied 分类断言；主版本 0.50→0.51、tianyi 0.03→0.04
- 2026-12-03：对话板块接入已启用桥接模型：模型下拉框合并 Loomy / 天翼白名单模型（按来源分组，未启动的桥接不显示），工具栏显示「桥接已启用：Loomy N 个 · 天翼 N 个」
- 2026-12-03：修复「未启动网关时在天翼 Key 池页新增 Key 报 `connect ECONNREFUSED 127.0.0.1:17900`」：原实现走桥接 HTTP 管理端点，网关未启动端口不通；现 Key 列表、新增、启停、删除全部改为 Electron 主进程直接读写本机 `tianyi/keys.json`，无需网关
- 2026-12-03：界面 Key 池以本地文件为准，网关在线时按名称合并请求数/失败数/Token/冷却等运行统计，离线时显示本地启用数；操作成功后提示「重启网关后生效」。主版本 0.48→0.49、tianyi 0.02→0.03，README / Handoff 同步，语法、结构与 21 项 Python + 9 项 Node 离线自测复验通过
- 2026-12-03：Electron 控制台新增第四个顶级标签「天翼池」（顶部导航 + 底部停靠栏 ◇）：状态胶囊、启动/停止、只读诊断、真实探测（二次确认，消耗少量 token）、三指标概览与 5 秒状态轮询
- 2026-12-03：新增天翼面板四个子页——模型（白名单目录 + WorkBuddy/DSH 注册与卸载）、Key 池（脱敏列表、启停开关、删除、新增 sk- Key 表单）、配置（端口/限流/熔断/重试/冷却/白名单，监听地址、本地密钥与密钥池路径安全锁定）、日志（脱敏审计）
- 2026-12-03：`preload.cjs` 暴露 11 个 `tianyi*` API；`index.html` 复用现有玻璃分段样式新增面板；主版本 0.47→0.48、tianyi 0.01→0.02（同步 bridge 运行版本串与 config 版本）；README / Handoff / tianyi README 同步，JS 语法与 21 项离线自测复验通过
- 2026-12-03：新增 tianyi-bridge 天翼 AI token 池子模块（精简版，不接入 Electron 控制台）：本机 OpenAI 兼容网关（127.0.0.1:17900）转发天翼 `https://api-maas.teleai.com.cn/v1`，模型白名单默认 `Xing4.1-Preview`
- 2026-12-04：修复天翼已订阅模型上下文长度显示错误（用户实测：Xing4.1-Preview 官方支持 1M 上下文，控制台却显示 262.1K，用到 40% 多就报错）：根因是上游 `/v1/models` 不返回 context_length 字段，桥接按缺省 262144（256K）处理；`tianyi/bridge.py` 的目录合并逻辑新增纠正——已订阅模型若拿到缺省 256K 且内置目录（`BUILTIN_CATALOG`）有更准确值，用内置值覆盖
- 2026-12-04：天翼网关已重启加载新代码（service_started port=17900）。主版本 0.58→0.59、tianyi 0.07→0.08。备份 `D:/Programs/_backup/AIReverseProxy-pre-tianyi-ctxfix-20261204-1535`。未重新打包
- 2026-12-04：修复天翼剩余额度估算不随 Key 数增加（用户反馈：天翼池已是两个账号，剩余额度估算数值没增加）：根因是 `package_total_tokens`（10 亿）被当作全局总量使用，而天翼资源包按账号计（每账号一份），估算公式没按启用 Key 数放大。`tianyi/bridge.py` 的 `_serve_usage` 改为：总量 = 单账号总量 × 启用 Key 数（`enabled_count` 统计 `pool.keys` 中 enabled 的 Key），新增 `package_per_account` 字段便于核对；note 说明同步更新；`tianyi/config.json` 字段描述与 `electron-ui/index.html` 配置页标签改为「单账号资源包总量」
- 2026-12-04：版本——主版本 0.61→0.62，tianyi 0.07→0.08。备份 `D://Programs//_backup//AIReverseProxy-pre-tianyi-quota-20261204-1630`（tianyi/bridge.py、electron-ui/index.html）。未重新打包
- 2026-12-05：整合 workbuddy2api-panel（腾讯 CodeBuddy 多账号 OpenAI 兼容网关，Go 单文件 + 内嵌 Web 面板）为控制台第五板块「WorkBuddy 池」，与 Loomy、天翼池并列：新建 `workbuddy/` 目录（Go 源码随包分发，`.git` 不入库），编译产物 `workbuddy/workbuddy.exe`（23 MB，监听 127.0.0.1:7864）；`workbuddy/config.json` 首版含随机 api_key、`auth_dir` 指向模块内 `data/auths`（账号凭证随模块自包含便于备份）；实测启动健康 200、`/v1/models` 与 `/panel/api/overview` 正常


> 注：完整逐条历史见主项目 `CHANGELOG.md`；本文件只保留与本模块直接相关的版本节点，便于单独交接与回滚。

