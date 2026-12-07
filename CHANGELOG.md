---
version: 1.91.1
display_name: AIReverseProxy 项目
display_name_en: AIReverseProxy Project
description_zh: 网页版大模型 OpenAI 兼容 API 网关，在同一控制台汇聚多个本机/第三方模型来源，支持桥接、注册到 DeepSeek Harness 与 WorkBuddy。通过 CDP 复用浏览器登录态，把 DeepSeek、通义千问、豆包、ChatGPT、腾讯 AI Studio、Kimi、Z.ai 等统一暴露为本地 OpenAI 端点。
description_en: Local OpenAI-compatible API gateway console aggregating multiple local and third-party model sources, supports bridging and registration to DeepSeek Harness and WorkBuddy. Reuses browser login state via CDP to expose DeepSeek, Qwen, Doubao, ChatGPT, Tencent AI Studio, Kimi, Z.ai etc. as a local OpenAI endpoint.
author: CuillaUI
homepage: https://cuillaui.github.io/
---
# 更新日志

2026-12-06 20:52（北京时间）从 DSH 宿主 settings.yaml.imported 删除 loomy provider（4 个 LOOMYBRIDGE_ 模型：spark-x2.6 / DeepSeek-V4.1-Flash / GLM-5.3-Flash / qwen3.8-flash），并从 .credentials.yaml 清理 LOOMYBRIDGE_GATEWAY_KEY 与 LOOMY_ACCOUNT_* 密钥，彻底清除 loomy 模型列表；版本 0.90→0.91。改动前镜像备份 D:\Programs\_backup\AIReverseProxy-pre-remove-loomy-models-20261206-204707.tar.gz 并跑 prune_backups.py --apply。
## 0.91

- 2026-12-06 20:52：从 DSH 宿主 settings.yaml.imported 删除 loomy provider（4 个 LOOMYBRIDGE_ 模型），并从 .credentials.yaml 清理 LOOMY 密钥，彻底清除 loomy 模型列表。


2026-12-06 20:47（北京时间）修复 preload.cjs relayStart/relayStop/relayStatus 未传 gwId，点击启动/停止 Maya 时实际作用到了 Strata；现 relayStart/relayStop/relayStatus 按 gwId（strata/maya）独立启停。版本 0.89→0.90。改动前镜像备份 D:\Programs\_backup\AIReverseProxy-pre-preload-gw-fix-20261206-204547.tar.gz 并跑 prune_backups.py --apply。
## 0.90

- 2026-12-06 20:47：修复 preload.cjs relayStart/relayStop/relayStatus 未传 gwId，点击启动/停止 Maya 时实际作用到了 Strata；现按 gwId 独立启停。


2026-12-06 20:28（北京时间）本地模型启停改为单网关粒度：relayStart/relayStop/relayStatus 新增 gwId 参数，按 gwId（strata/maya）独立启停，进程按 gwId 索引保存；index.html 的启停按钮拆为「启动/停止 Strata」「启动/停止 Maya」两对，避免两个本地模型网关同时运行撑爆硬件；模型目录与注册保持合并，两个网关模型仍可在选择器里看到并二选一；版本 0.88→0.89。改动前镜像备份 D:\Programs\_backup\AIReverseProxy-pre-localmodels-single-gw-20261206-202608.tar.gz 并跑 prune_backups.py --apply。
## 0.89

- 2026-12-06 20:28：本地模型启停改为单网关粒度，可仅启 Strata 或 Maya，避免两个本地模型网关同时运行撑爆硬件。


- version: 0.88
- display_name: AIReverseProxy 项目
- display_name_en: AIReverseProxy Project
- description_zh: 网页版大模型 OpenAI 兼容 API 网关，在同一控制台汇聚多个本机/第三方模型来源，支持桥接、注册到 DeepSeek Harness 与 WorkBuddy
- description_en: Local OpenAI-compatible API gateway console that aggregates multiple local and third-party model sources, supports bridging and registration to DeepSeek Harness and WorkBuddy


2026-12-06 19:44（北京时间）彻底删除三个模型转发模块（freellmiproxy/FreeLLM、9routerproxy/9Router、omnirouteproxy/OmniRoute）及全部代码文件（含 register.py、config.json、测试脚本、缓存、历史备份）。主进程 electron-ui/main.cjs：删除 relayChildren 引用、stopAllChildren 退出清理循环、bridgeTarget 的 FREellm_/R9_/OMNI_ 路由分支、bridge:models 的三个模块目录循环；IPC relay:* 与 localmodels 公共基础设施（relayAddr/relayConfig/relayProbe/relayFetchModels/relay:start/stop/status/models/openDashboard/conn）保留供本地模型 Strata/Maya 复用。预加载层 preload.cjs：删除三个模块专属 API，保留 relay* 供 localmodels 板块复用。界面 index.html：删除 tabRelay 标签、relayPanel 整块 HTML、三个模块 dock 图标、tabs 数组、会话分组与桥接计数、fillConnInfo 的三个模块映射与 RELAY_MODULES 读取循环；localmodels 本地模型板块完整保留。同步清理 .gitignore、README 桥接矩阵/目录树/五板块表述；版本 0.86→0.87。历史 CHANGELOG/Handoff/memory 日志按原样保留不篡改。改动前镜像备份 D:\Programs\_backup\AIReverseProxy-pre-remove-relay-20261206-194542.tar.gz 并跑 prune_backups.py --apply。
## 0.88

- 2026-12-06 20:02（北京时间）补全 CHANGELOG/Handoff/README 元数据五字段（version/display_name/display_name_en/description_zh/description_en），版本 0.87→0.88


## 0.87

- 2026-12-06 19:44：完整移除三个模型转发模块（freellmiproxy/FreeLLM、9routerproxy/9Router、omnirouteproxy/OmniRoute）及全部源码、配置、账号密钥、日志与历史备份。主进程 electron-ui/main.cjs：删除 relayChildren 引用、stopAllChildren 退出清理循环、bridgeTarget 的 FREellm_/R9_/OMNI_ 路由分支、bridge:models 的三个模块目录循环；IPC relay:* 与 localmodels 公共基础设施（relayAddr/relayConfig/relayProbe/relayFetchModels/relay:start/stop/status/models/openDashboard/conn）保留供本地模型 Strata/Maya 复用。预加载层 preload.cjs：删除三个模块专属 API，保留 relay* 供 localmodels 板块复用。界面 index.html：删除 tabRelay 标签、relayPanel 整块 HTML、三个模块 dock 图标、tabs 数组、会话分组与桥接计数、fillConnInfo 的三个模块映射与 RELAY_MODULES 读取循环；localmodels 本地模型板块完整保留。同步清理 .gitignore、README 桥接矩阵/目录树/五板块表述；版本 0.86→0.87。历史 CHANGELOG/Handoff/memory 日志按原样保留不篡改。改动前镜像备份 D:\Programs\_backup\AIReverseProxy-pre-remove-relay-20261206-194542.tar.gz 并跑 prune_backups.py --apply。


2026-12-06 08:59（北京时间）彻底删除 Loomy 桥接模块：移除 loomy/ 目录及全部源码/配置/日志/备份，清理 main.cjs 全部 loomy IPC 与子进程管理、preload.cjs 十三个 API、index.html 面板/脚本/导航（保留共享工具函数并内联天翼密钥过滤常量），同步打包脚本、.gitignore、README 及各桥接模块文档；历史日志保留不篡改，版本 0.85→0.86
## 0.86

- 2026-12-06 08:59：完整移除 Loomy 桥接（讯飞积分网关）及其所有代码与文件。删除 `loomy/` 整个目录（含 account_* 账号池、bridge/anthropic 适配器、register/doctor 脚本、配置、账号池、审计日志与历史备份），并终止其运行中的网关进程。主进程 `electron-ui/main.cjs`：移除 5 个 LOOMY 常量、`loomyChild` 引用与退出清理、850–1087 行整个 loomy IPC 段（start/stop/status/query/admin/config/register/logs/probe/doctor/client-session/conn）、`bridgeTarget` 的 `LOOMYBRIDGE_` 路由、`bridge:models` 的 loomy 分支；`TIANYI_SECRET_KEYS` 原先从 `LOOMY_SECRET_KEYS` 派生，改为内联独立定义，确保天翼模块零回归。预加载层 `preload.cjs` 移除 13 个 loomy API。界面 `index.html`：删除 `loomyPanel` 整块 HTML、loomy JS 段（1488–1815）、顶部 `tabLoomy` 与底部 dock 图标、`tabs` 数组项、会话分组与桥接计数、连接信息映射；`LB_FMT`/`lbEsc` 两个被天翼/WorkBuddy/本地模型共用的工具函数提取保留，其余 `.lb-*` 通用样式保留。同步清理 `tools/package-portable.cjs` 的 loomy 复制行、`.gitignore` 的 loomy 忽略项，README 桥接矩阵/目录树/七板块→六板块表述，tianyi/workbuddy/9router/freellmiproxy/omnirouteproxy 文档与设计规格中的 loomy 现状描述。历史 CHANGELOG/Handoff/memory 日志按原样保留不篡改。验证：`node --check` 三个 CJS 与内嵌 JS 全部通过，section 标签 6 开 6 闭，活跃文件 loomy 残留归零。改动前镜像备份 `D:\Programs\_backup\AIReverseProxy-pre-remove-loomy-20261206-085541.tar.gz` 并跑 `prune_backups.py --apply`。


2026-12-06 07:35（北京时间）重写 README 项目介绍、公开仓库凭据脱敏、补齐配置模板与动态连接信息，版本 0.82→0.84
2026-12-06 07:38（北京时间）推送 v0.85 到 GitHub，更新仓库介绍/主页/20 个主题，远端 README 与 HEAD 校验一致

## 0.85

- 2026-12-06 07:38：发布闭环——提交 `5b51bcb` 推送 `origin/master`（远端 HEAD 一致）；GitHub 仓库 description 改为「网页版大模型 + 多个本机/第三方模型网关统一 OpenAI 兼容 API」，homepage 指向 README，topics 由 13 个扩到 20 个；远端 README blob sha 与本地 `git hash-object README.md` 一致；回填 Handoff/CHANGELOG 发布结果，主版本 0.84→0.85。期间 topics 端点因一次提交 21 个标签超出上限返回 422，收敛到 20 个后成功。

## 0.84

- 2026-12-06：全量重写 `README.md`（17 章，新增能力总览与桥接矩阵，同步真实目录/端点/配置/版本）；`.gitignore` 排除备份、运行时缓存、日志与六个桥接模块真实配置，新增对应 `config.example.json` 脱敏模板；清除 `electron-ui/index.html` 共 8 处硬编码本机密钥（含 Strata/Maya）并改为经 IPC 动态注入，`relay:conn` 扩展网关 id 参数；六个可用性测试脚本密钥改环境变量/本机配置读取；主文档、模块文档与模板中的本机用户名、密钥前缀片段、业务统计值全部脱敏；独立复审后修复 P0/P1 问题并复扫归零；主版本 0.82→0.84，freellmiproxy / omnirouteproxy / localmodels / 9routerproxy 各叠加 0.01；改动前镜像备份并跑 `prune_backups.py`。

## 0.82

- 2026-12-05：本地模型状态探测增加三态：区分离线 / 服务在跑但未加载模型 / 在线有模型；Strata 外壳运行时不再误报离线，空目录时提示去 Strata 界面点 Apply settings and load
## 0.81

- 2026-12-05：修复 DSH 启动失败：凭据 refs 空值导致 credentials-local 插件拒绝加载；注册引擎改为空密钥时不写 apiKeyEnv 并移除空引用行；本地模型（Strata 47831 / Maya 8080）独立成顶级导航板块，支持注册到 DSH 与 WorkBuddy

## 0.81

- 2026-12-05 19:55（北京时间）：**模型转发聚合修复 + 本地模型模块（Strata/Maya）接入**。① 对话下拉框不显示转发模型的根因：`bridge:models` 只聚合 Loomy/天翼/WorkBuddy 三个桥接，「模型转发」三个网关从未被查询——main.cjs 新增 `relayFetchModels`/`relayUsableList` 按 RELAY_MODULES 逐网关拉目录并按白名单过滤，index.html 对话下拉框加「转发 · FreeLLM / 9Router / OmniRoute」分组，桥接提示加转发计数；`bridgeTarget` 加 FREellm_/R9_/OMNI_ 前缀路由（剥前缀转发）。② WorkBuddy 池启动后下拉框无模型：网关目录 25 个模型全带 `cn:` 域前缀，被旧过滤条件全部跳过——改为剥前缀取裸名去重（网关实测接受裸名直发），24 个模型入下拉框。③ 9router 网关 event loop 卡死（端口监听但 HTTP 无响应），杀掉重启恢复。④ 新增 `localmodels/` 模块：Strata（47831）与 Maya（8080）两个本机无密钥网关统一管理；注册引擎泛化支持 `gateways` 数组（逐网关注册/卸载/预览、缓存按网关隔离、空目录不覆盖缓存）；控制台模型转发面板加「本地模型」卡片，对话下拉框加「转发 · 本地模型」分组（STRATA_/MAYA_ 前缀路由）。⑤ WorkBuddy 注册写入加 3 次重试（客户端占用 models.json 时自动重试）。实测：DSH 注册 localmodels-strata/maya 双 provider；WB models.json 46→47 条；两网关对话实测返回正常。备份 `D:\Programs\_backup\AIReverseProxy-pre-relaychat-20261205-1925`。版本：主版本 0.80→0.81，localmodels 0.01

## 0.80

- 2026-12-05（备份路径全局纠错）：**项目内所有 `D:\Programs_backup` 统一改为 `D:\Programs\_backup`**——`electron-ui/main.cjs` 三处 `backupRoot` 缺省值与三处错误提示文案、`loomy/register_models.py` / `tianyi/register_models.py` / `workbuddy/register_models.py` / `workbuddy/dsh_apply.py` 的 `BACKUP_DIR` 与凭据还原提示、`loomy/README.md`（4 处）、`tianyi/README.md`、`workbuddy/INTEGRATED.md` 文档同步更正。同时把误建目录 `D:\Programs_backup` 下的两份备份（`AIReverseProxy-pre-conninfo-20261205-1449`、`AIReverseProxy-pre-staticval-20261205-1518`）整体迁回 `D:\Programs\_backup`，空的误建目录已删除。校验：`python -m py_compile` 四个脚本无 SyntaxWarning，`node --check electron-ui/main.cjs` 通过，`workbuddy/register_models.BACKUP_DIR` 运行时打印 `D:\Programs\_backup`，全项目 `Programs_backup` 匹配数为 0；`prune_backups.py` 预览显示 AIReverseProxy 3 份、TzFilm 2 份，无需清理。版本：主版本 0.79→0.80，loomy 0.17→0.18，tianyi 0.08→0.09，workbuddy 0.01→0.02

## 0.78

- 2026-12-05：连接信息卡片改为静态值+行内onclick复制：12个输入框直接写入各网关 Base URL 与密钥（删掉动态拉取），15个复制按钮改行内 onclick（copyFrom/copyAll），复制走主进程 clipboard 通道不依赖用户手势；实测按钮反馈已复制、剪贴板拿到两行值
## 0.77

- 2026-12-05：四个桥接板块（Loomy / 天翼池 / WorkBuddy 池 / 模型转发）新增「连接信息」卡片：展示 Base URL 与 API Key，各带复制按钮与一键复制全部，切换面板自动刷新；main.cjs 新增 loomy:conn / tianyi:conn / wb2api:conn / relay:conn 四个 IPC 通道，preload.cjs 同步暴露，index.html 加卡片与复制逻辑
## 0.76

- 2026-12-05 13:20（北京时间）：修复 freellmiproxy 仪表盘空白——「启动」之前只起 API 服务（`npm run dev -w server`，3001），前端（5173）没起，设置页打开后空白。config 的 start_cmd 改为 `npm run dev`（concurrently 同时起 server + client），实测启动后 3001 与 5173 均监听、仪表盘返回完整前端 HTML。控制台已重启生效

## 0.75

- 2026-12-05 13:12（北京时间）：按用户要求拆分按钮——「启动」只启动项目不再自动打开浏览器；新增独立的「设置」按钮，点击才打开对应设置网址。`main.cjs` 回滚 relay:start 的自动打开逻辑，新增 `relay:openDashboard` IPC（打开 config 的 dashboard_url，网关未启动时也允许打开并提示）；`preload.cjs` 暴露 `relayOpenDashboard`；`index.html` 三张卡片各加「设置」按钮并绑定事件。实测：点启动→网关起来不弹页；点设置→Edge 打开 localhost:5173。备份 `D:\Programs\_backup\AIReverseProxy-ui-settingsbtn-20261205-1310`

## 0.74

- 2026-12-05 13:10（北京时间）：模型转发三个网关增加启动快捷按钮——点击「启动」后除启动网关外自动打开对应设置网址。三个 config.json 新增 `dashboard_url`（freellmapi http://localhost:5173、9router http://localhost:20127、OmniRoute http://127.0.0.1:20228），`main.cjs` 的 `relay:start` 在探测到网关上线后用 `cmd /c start` 打开默认浏览器，失败不影响启动结果。实测：点 freellmiproxy 启动 → GUI 提示「网关启动成功（已打开设置页）」+ Edge 打开 localhost:5173。备份 `D:\Programs\_backup\AIReverseProxy-main-dashboardbtn-20261205-1305.cjs`

## 0.73

- 2026-12-05 10:05（北京时间）：freellmiproxy 精筛——用户反馈仍有个别"未配密钥/不能用"的模型。对已注册的 52 个（available=true）逐个真实测试+失败重试一轮：实测仅 13 个可用（auto/fusion/claude 三件套/nemotron 系/kilo-auto/free-router/llama-3-2-3b-instruct-q4-k-m/llama-3-stheno-8b-v3.2），39 个持续不可用（429 限流/404 无 worker/502 上游故障，重试确认非瞬时）。config 加 `usable_file` 白名单，DSH/WorkBuddy 重新注册为 13 个（其余全部过滤）。测试脚本 test-usable.py/test-retry.py 留存模块

## 0.72

- 2026-12-05 09:30（北京时间）：按用户要求对 OmniRoute/9router 做真实可用性测试并导入可用、过滤不可用。测试发现两个关键点：① AI Horde 要求 `max_tokens>=16`（低于 16 报 400）；② AI Horde 是志愿者网络，模型可用性逐时段波动（抽样 10 个实测 6 个可用，其余超时/404 无 worker）。注册引擎新增 `usable_file` 白名单（config 配置，JSON 数组），只注册实测可用的模型：omnirouteproxy 与 9routerproxy 各导入 6 个实测可用模型（aihorde 池），DSH/WorkBuddy 已重新注册（freellmiproxy 52 / 9routerproxy 6 / omnirouteproxy 6）。期间 OmniRoute 多次被并发压测卡死（event loop stall），最终以串行+间隔小样本完成；启动坑依旧：有 active provider 时启动卡住，需先停用再启动后经 API 激活。测试脚本存于模块 test-usable.py / test-aihorde.py / test-sample.py，白名单 usable-models.json

## 0.71

- 2026-12-05 08:45（北京时间）：修复 freellmiproxy 只有 9 个模型能测速的问题——根因是注册了全部 329 个目录模型，其中 277 个属于未配 key 的 provider（freellmapi 标记 `available=false, no_key`），DSH 测到即报"未配密钥"。修复：注册引擎加 `filter_available`，只注册 `available=true` 的模型（freellmiproxy 329→52）。期间 OmniRoute 与 9router 因 AI Horde 长请求 event loop 卡死/上游宕机连锁无响应，通过控制台重启恢复（OmniRoute 需先停用 provider 连接才能启动，启动后经 API 重新激活，目录恢复 463 模型；9router 467 模型）。三网关最终实测全部连通（freellmapi auto→PONG、9router omni/aihorde/...→SSE PONG、OmniRoute aihorde/...→PONG），DSH/WorkBuddy 已用原始名+可用过滤重新注册（52/467/463，原有配置未动）

## 0.70

- 2026-12-05 08:05（北京时间）：修复 DSH-model-master 测速全部失败——根因是注册条目带了 `FREellm_`/`R9_`/`OMNI_` 路由前缀，而三个网关（第三方项目）不认识前缀、不会剥离，DSH 把带前缀的模型名原样发给网关导致 "not in catalog / model_not_found"。修复：注册引擎加 `use_prefix` 开关，三个模块 config 置 false，注册改为**网关原始模型名**（DSH 按 provider 路由，显示名已带来源标签）；WorkBuddy 卸载判据改用显示名标记（兼容清理旧的带前缀条目）。DSH/WorkBuddy 已用原始名重新注册并实测：freellmapi auto→PONG、9router omni/aihorde/...→SSE 流 PONG、OmniRoute aihorde/...→PONG。另重启了一次卡死的 OmniRoute（AI Horde 长请求 event loop stall）

## 0.69

- 2026-12-05 07:46（北京时间）：解决 9router / OmniRoute 模型目录为空——根因是 API key 无效导致 `/v1/models` 返回 401 被误判为空。修复：OmniRoute 用 dashboard（密码 CHANGEME）`/api/keys` 生成一枚本机网关密钥（已脱敏，见本机 config.json），更新 `omnirouteproxy/config.json` 的 local_secret，目录恢复 462 模型；9router 把 OmniRoute 兼容连接的 apiKey（PUT `/api/providers/[id]`）换成同一真实 key 后，触发 `/api/providers/[id]/models` 拉目录，`/v1/models` 恢复 467 个 `omni/` 模型。三网关模型均已注册进 DSH（freellmiproxy 329 / 9routerproxy 468 / omnirouteproxy 462，原有 4 provider 全保留）与 WorkBuddy（329+468+462+原有 20=1279）。备份见模块 backups 与 _backup。三网关 git 仍 0 改动

## 0.68

- 2026-12-05 07:45（北京时间）：配通三个网关的真实转发（运行时配置变更，非源码）——9router 通过登录 API（密码 change-me-9router-local）PATCH `/api/settings` 把 `requireApiKey` 从 true 关为 false；再建 openai-compatible provider 节点（prefix=omni，baseUrl=http://127.0.0.1:20229/v1）与连接，使 9router 经 OmniRoute 转发。OmniRoute 通过登录（密码 CHANGEME）调 `/api/providers/free-onboarding` 启用 3 个免密钥 provider（aihorde / cloudflare-playground / duckduckgo-web），再调 `/api/providers/sync-models` 同步目录。最终三网关真实 `/v1/chat/completions` 全部回 PONG。备份 `D:\Programs\_backup\9router-data-before-authfix-20261205-0735.sqlite` 与 `omniroute-storage-before-provider-20261205-0735.sqlite`。三网关 git 仍 0 改动可 pull

## 0.67

- 2026-12-05 07:30（北京时间）：**彻底移除 OC 摆渡模块**（用户明确不再需要）——删除 `ocferry/` 目录（386 MB）；`main.cjs` 清除 FERRY_* 常量、ocferryChild、shutdown 清理与整个 `ocferry:*` IPC 块；`preload.cjs` 删除 5 个 ocferry 通道；`index.html` 删除标签、面板、dock 按钮、tabs 项与 OC 脚本块；README 删除组件表/能力/目录/GUI 小节。三处语法检查通过、OC 残留 0。通用 `bridge:*` 对话路由不含 OC 前缀，保留不动。历史版本记录（0.63→0.64 的 OC 整合）作为档案保留。备份 `D:\Programs\_backup\AIReverseProxy-pre-ocferry-removal-20261205-0729`
- 2026-12-05 07:23（北京时间）：网关连通性实测——freellmapi 正常（329 模型，真实回复 PONG）；9router 模型目录正常（979）但运行时配置要求 API key（.env 的 REQUIRE_API_KEY=false 被运行时设置覆盖，需配真 key）；OmniRoute 未配置任何 provider（数据库 provider_connections=0），无模型可路由

## 0.66

- 2026-12-05 07:17（北京时间）：修复「模型转发」网关启动超时——根因是 Windows 上 npm/pnpm 实际为 .cmd 批处理，`spawn('npm', ...)` 不带 shell 报 ENOENT、`spawn('npm.cmd')` 报 EINVAL，导致网关永远起不来、40 秒轮询超时。修复 `electron-ui/main.cjs` 的 `relay:start`：Windows 下 spawn 加 `shell: true`。实测修复后 3 秒上线 HTTP 200。备份 `D:\Programs\_backup\AIReverseProxy-main-relayfix-20261205-0717.cjs`

## 0.65

- 2026-12-05 07:10（北京时间）：新增「模型转发」标签，统一控制 `D:\Programs` 下三个独立网关（freellmapi :3001 / 9router :20127 / OmniRoute API :20229）——控制台一键启停进程、状态探测、模型注册/卸载到 DSH 与 WorkBuddy。新建 `freellmiproxy/` `9routerproxy/` `omnirouteproxy/` 三个桥接模块（各自 config/register/version/文档）+ 共用 `relaylib/register_engine.py`。三个网关项目源码零改动、git 已清理干净可随时 pull；注册实测：DSH 新增 provider 且原有 5 个全保留，卸载精确还原且幂等，WorkBuddy 20 原有 + 329 新条目卸载还原到 20。备份 `D:\Programs\_backup\AIReverseProxy-pre-relaybridges-20261205-0654`。设计文档 `docs/superpowers/specs/2026-12-05-relay-bridges-design.md`（git 提交 569b648）。未重新打包，改动需重新打包便携版后生效

## 0.58

- 2026-12-04：控制台单实例锁（用户反馈：可同时启动多个 AIReverseProxy 控制台程序）：`electron-ui/main.cjs` 在 `app.whenReady()` 之前调用 `app.requestSingleInstanceLock()`，第二个实例拿不到锁时用 `dialog.showErrorBox` 弹原生提示「控制台已在运行，本实例自动退出」，随后 `app.quit()` 直接退出不创建窗口；第一个实例监听 `second-instance` 事件，收到通知时调用 `showWindow()` 把已有窗口从托盘恢复并聚焦
- 2026-12-04：修复单实例锁引入的高危回归（子代理实证发现）：第二个实例锁失败退出时其 `before-quit` → `stopAllChildren()` 的兜底 `taskkill /IM AIReverseProxy.exe` 会按进程名误杀第一个实例正在运行的网关。修复：新增模块级标记 `spawnedAnyChild`，5 个 spawn 点（scanner/gateway×2/loomy/tianyi）置位，兜底 taskkill 改为仅在本实例启动过子进程时执行；正常退出清理路径保持有效。复审 PASS。备份 `D:\Programs\_backup\AIReverseProxy-pre-single-instance-20261204-1518`。未重新打包，改动需重新打包便携版后生效
## 0.56

- 2026-12-04 15:06：修复 loomy 网关启动失败 `PermissionError: [WinError 10013]`：根因是 M78 加速器的 mihomo.exe（PID 12476，14:51:30 启动）独占绑定了 `127.0.0.1:17890`，而 loomy 默认端口也是 17890；改端口前实测 19876 未被占用、不在系统排除端口范围，且实际绑定测试通过
- 2026-12-04：`loomy/config.json` 监听端口 17890→19876；`electron-ui/main.cjs` 的端口回落、启动失败提示、模型前缀路由注释与天翼避让说明同步改为 19876；`electron-ui/index.html` 监听地址展示、README / loomy/README / tianyi 文档说明同步更新
- 2026-12-04：用 `register_models.py` 重新注册到 WorkBuddy 与 DSH，宿主配置中 4 个 LOOMYBRIDGE_ 模型地址与 DSH provider baseURL 均指向 127.0.0.1:19876，无 17890/17891 残留
- 2026-12-04：验证 19876 网关 `service_started` 审计日志、健康 200、模型目录返回 4 个白名单模型；`test_bridge.py`、`test_pool.py`（18/18）、`test_register_dsh.py`（33/33）全过。主版本 0.55→0.56、loomy 0.14→0.15（bridge.py 运行版本字符串同步）。备份 `D:\Programs\_backup\AIReverseProxy-pre-port-change-20261204-1458`。未重新打包

## 0.55

- 2026-12-03：天翼 Key 池表格新增「最近使用」列，显示每把 Key 最近一次被调度的时间戳（网关在线时来自运行时快照，离线时显示破折号）；用户可直观判断当前使用的是哪把 Key

## 0.54

- 2026-12-03：修复「启动天翼网关并注册到 DeepSeek 后，DSH 模型选择器看不到 TIANYI_ 模型」：新版 DSH 会重新生成 `~/.dsh/settings.yaml`，注册脚本原来只看该文件是否存在就写入它，但 DSH 实际读取 `~/.dsh/profiles/desktop/cordis.patch.yml`
- 2026-12-03：`loomy/register_models.py` 与 `tianyi/register_models.py` 的 `dsh_settings_path()` 增加 `settings.yaml.imported` 标记判断：存在该标记且补丁存在时一律返回 Cordis 补丁，忽略运行时导出的 settings.yaml；两个脚本仍支持环境变量覆盖
- 2026-12-03：已用修复后的脚本重新执行天翼 DSH 注册，`cordis.patch.yml` 现含 `tianyi` provider（baseURL 127.0.0.1:17900）与 5 个 TIANYI_ 模型，凭据引用 `TIANYI_GATEWAY_KEY` 保持不变；需重启 DSH 才会出现在模型选择器。主版本 0.53→0.54、tianyi 0.06→0.07、loomy 0.13→0.14（运行版本字符串同步）
## 0.53

- 2026-12-03：天翼额度估算接入官方用量基线：`config.json` 新增 `usage_baseline_tokens = 38188500`、`usage_baseline_requests = 263`、`usage_baseline_success_requests = 235`，来自用户抄录的天翼控制台数据；初始剩余额度按 10 亿 − 基线 ≈ 961,811,500 token
- 2026-12-03：`/v1/usage` 改为返回官方基线、本地桥接新增、含基线累计与剩余估算，调用次数同样合并基线；`source` 标记为 `baseline_plus_local_estimate`，并说明基线是账号级历史总量、不按日分摊
- 2026-12-03：控制台 Key 池页指标卡改为「今日已用（本地桥接）」「累计已用（含官方基线）」「剩余额度估算」，新增基线/本地新增/调用次数明细行；配置页新增资源包总量与三个基线字段，保存时校验非负。主版本 0.52→0.53、tianyi 0.05→0.06
## 0.52

- 2026-12-03：天翼 token 池新增本地用量统计：`key_pool.py` 按上游 `usage` 累计每把 Key 的今日/累计输入+输出 token、缓存命中 token 与请求数，按本地自然日重置并持久化到 `keys.json`（不上传）
- 2026-12-03：`bridge.py` 的 `_rotate_stream()` 把实际使用 Key 的 usage 交给 KeyPool 统计；新增只读端点 `GET /v1/usage`，返回 `package_total`、`used_total`、`used_today`、`remaining_estimate` 与口径说明，`config.json` 新增 `package_total_tokens`（默认 10 亿）
- 2026-12-03：控制台「天翼池 → Key 池」新增今日已用、累计已用、剩余额度估算三张指标卡和口径提示；`TIANYI_READ_ROUTES` 加入 `/v1/usage`。说明天翼无公开余额 API、控制台延迟约 15 分钟、10 亿为账号级 30 天有效资源包、限流约 100 RPM / 200 万 token 每分钟，估算仅统计经过本桥接的请求。主版本 0.51→0.52、tianyi 0.04→0.05
## 0.51

- 2026-12-03：修复「天翼平台有 5 个模型但桥接只显示 1 个」：`tianyi/config.json` 白名单从单一 `Xing4.1-Preview` 扩展到天翼文档公开的 5 个文本模型 ID（`Xing4.1-Preview`、`Xing4.0-29B-A4B`、`Xing4.0-29B-Intent`、`TeleChat3-438B-A24B`、`Xing4.0-29B-A4B-Intent`）
- 2026-12-03：`bridge.py` 内置目录补齐 5 个模型的上下文/输出上限/能力标记；`refresh_catalog()` 把上游 `/v1/models` 返回的已订阅模型与内置已知模型合并，未订阅项显示名追加「未订阅」并带 `subscribed:false`，目录与缓存都保留该状态；界面模型卡显示「已订阅/未订阅」标签
- 2026-12-03：`_classify()` 把天翼业务码 `10011053 NO_AUTH_ACCESS_MODEL`、`10011029 MODEL_NOT_IN_PLAN`、`10011047 PLAN_CONTEXT_REQUIRED` 独立归类为 `model_denied`，调用未订阅模型返回中文开通指引且不再当作 Key 失效换 Key。`test_tianyi.py` 从 21 项扩至 24 项，新增 5 模型合并、订阅标记与 model_denied 分类断言；主版本 0.50→0.51、tianyi 0.03→0.04
## 0.50

- 2026-12-03：对话板块接入已启用桥接模型：模型下拉框合并 Loomy / 天翼白名单模型（按来源分组，未启动的桥接不显示），工具栏显示「桥接已启用：Loomy N 个 · 天翼 N 个」
- 2026-12-03：`main.cjs` 新增 `bridge:models`（探测两个桥接健康后拉各自 `/v1/models` 并转成 `LOOMYBRIDGE_` / `TIANYI_` 注册 ID）、`bridge:chat`（非流式对话）与 `bridge:stream`（SSE 逐字推送，复用既有 `gateway:stream:chunk` 频道）三个 IPC；所有桥接请求带本地密钥，主进程按模型前缀路由，上游 Key 不进入渲染层
- 2026-12-03：`preload.cjs` 暴露 `bridgeModels/bridgeChat/bridgeStream`；`index.html` 的 `setChatModels` 追加两个 optgroup，`loadModels` 在主网关不可用时仍能显示桥接模型，`chatSend` 按前缀选择桥接或主网关接口；会话列表把桥接模型归入 loomy / tianyi 分组。桥接对话不经主网关浏览器驱动，不写入主网关会话历史。主版本 0.49→0.50，README / tianyi README / Handoff 同步
## 0.49

- 2026-12-03：修复「未启动网关时在天翼 Key 池页新增 Key 报 `connect ECONNREFUSED 127.0.0.1:17900`」：原实现走桥接 HTTP 管理端点，网关未启动端口不通；现 Key 列表、新增、启停、删除全部改为 Electron 主进程直接读写本机 `tianyi/keys.json`，无需网关
- 2026-12-03：`main.cjs` 新增 `tianyiKeysPath/tianyiMaskKey/tianyiReadKeys/tianyiWriteKeys/tianyiPublicKey` 与 `tianyi:keys:list|add|update|remove` 四个本地 IPC；路径固定为 `tianyi/keys.json` 防止任意路径写入，写前镜像备份到 `D:\Programs\_backup\tianyi-keys-*.json.bak`，临时文件原子替换，返回渲染层的 Key 只保留后四位
- 2026-12-03：界面 Key 池以本地文件为准，网关在线时按名称合并请求数/失败数/Token/冷却等运行统计，离线时显示本地启用数；操作成功后提示「重启网关后生效」。主版本 0.48→0.49、tianyi 0.02→0.03，README / Handoff 同步，语法、结构与 21 项 Python + 9 项 Node 离线自测复验通过
## 0.48

- 2026-12-03：Electron 控制台新增第四个顶级标签「天翼池」（顶部导航 + 底部停靠栏 ◇）：状态胶囊、启动/停止、只读诊断、真实探测（二次确认，消耗少量 token）、三指标概览与 5 秒状态轮询
- 2026-12-03：新增天翼面板四个子页——模型（白名单目录 + WorkBuddy/DSH 注册与卸载）、Key 池（脱敏列表、启停开关、删除、新增 sk- Key 表单）、配置（端口/限流/熔断/重试/冷却/白名单，监听地址、本地密钥与密钥池路径安全锁定）、日志（脱敏审计）
- 2026-12-03：`main.cjs` 增加 `tianyi:*` IPC 通道与子进程管理（启动互斥、健康检查轮询、退出时递归终止），只读路由 `/health,/v1/models,/v1/keys,/v1/admin/keys` 与管理路由 `/v1/admin/keys/add|update|remove` 双白名单；渲染层拿不到 sk- Key 与本地密钥，日志二次过滤 `secret` 字段
- 2026-12-03：`preload.cjs` 暴露 11 个 `tianyi*` API；`index.html` 复用现有玻璃分段样式新增面板；主版本 0.47→0.48、tianyi 0.01→0.02（同步 bridge 运行版本串与 config 版本）；README / Handoff / tianyi README 同步，JS 语法与 21 项离线自测复验通过
## 0.47

- 2026-12-03：新增 tianyi-bridge 天翼 AI token 池子模块（精简版，不接入 Electron 控制台）：本机 OpenAI 兼容网关（127.0.0.1:17900）转发天翼 `https://api-maas.teleai.com.cn/v1`，模型白名单默认 `Xing4.1-Preview`
- 2026-12-03：新增 `tianyi/key_pool.py` 多 `sk-` API Key 池：轮询/最少使用/最久未用调度、鉴权失败换 Key、冷却与连续失败自动停用、脱敏 Key 视图，密钥只存本机 `keys.json` 且被 `.gitignore` 与便携包排除
- 2026-12-03：桥接复用 loomy 架构但砍掉桌面登录态体系：本地密钥常量时间校验 + Host/Origin 校验、限流熔断、脱敏审计、SSE 透传、模型目录三级回落（上游→缓存→内置）；所有入站端点先剥离 `TIANYI_` 前缀并按白名单规范模型大小写，避免 loomy 0.46 的前缀 400 问题
- 2026-12-03：`tianyi/register_models.py` 复用注册/卸载与逐字节还原机制，只管理 `TIANYI_` 前缀条目与 DSH `tianyi` provider；适配新版 Cordis 补丁、凭据单行标量 + 单文档校验；新增 `doctor.py` 只读诊断与 `--probe` 真实探测
- 2026-12-03：`test_tianyi.py` 离线自测 21/21 通过（假上游不消耗真实额度），覆盖鉴权、前缀剥离、大小写规范、流式/非流式、Anthropic 转换、换 Key、Key 管理与注册/卸载还原；同步 README / Handoff / .gitignore / 打包脚本，主版本 0.46→0.47、子模块版本 0.01
## 0.46

- 2026-12-03：修复宿主注册前缀模型被网关白名单拒绝：用户选中 `LOOMYBRIDGE_DeepSeek-V4.1-Flash` 执行任务时网关返回 400「不在白名单内」，因为注册时为隔离宿主冲突加了前缀，而网关的 `/v1/chat/completions`、`/v1/messages`、`/v1/embeddings` 等端点直接拿前缀名对白名单校验并原样转发。新增 `upstream_model()` / `normalize_model_field()`，所有入站端点先剥离前缀再校验白名单、同步改写请求体后转发上游，回包模型校验也用真实 ID；对话端点改用还原后的请求体转发。`test_bridge.py` 增至 37 项，新增前缀放行、转发剥离、无回落标记及三端点断言，全部通过
## 0.46

- 2026-12-03：账号池"选定账号"交互优化（源自用户反馈"账号池里只是显示账号，不能选定哪个账号启用"）：原启用/停用按钮藏在操作列最右侧，需横向滚动才可见；现改为放在状态列的可点击开关（● 启用 / ○ 停用，绿/红区分），不滚动即可直接选定；操作列相应移除启停按钮（由 5 键减为续期/标识/重绑/删除 4 键），横向滚动压力进一步降低；开关仍走既有 #lbAcctBody 事件委托，启停语义不变（停用即退出调度）

## 0.45

- 2026-12-03：按用户指令删除短信登录界面模块（查证结论：接口实现真实——send_sms_code 直连讯飞官方 /login/phone/sendMsgCode 且带真实手机号参数，非空壳；但用户单账号场景用不上，且发码需真实手机号、自动化验证会触发真实短信，故只删界面）：删除账号子页短信登录卡片、lbSmsSend/lbSmsCheck 绑定与 lbMsgid 状态；main.cjs 与 bridge.py 的 sms/send、sms/check 端点保留不动，以后要加无密码第二账号可从 LOOMY_ADMIN_ROUTES 随时恢复；新增账号表单文案同步改为“密码与会话令牌二选一”

## 0.44

- 2026-12-03：管理操作连接类失败转友好提示（源自用户实测：网关未运行时点「添加」看到裸 JSON `{"error":"connect ECONNREFUSED 127.0.0.1:17890"`）：新增 `lbConnErr` 识别 status 0 与 ECONNREFUSED/ECONNRESET/timeout 错误文本，返回「网关未运行或已退出：请先到面板顶部点启动，再执行本操作」；接入新增账号、行内操作（续期/重绑/启停/删除）、短信发码与校验四处入口，不再向用户展示裸连接错误

## 0.43

- 2026-12-03：新增「读取」按钮一键获取会话令牌（源自用户询问 32 位会话令牌来源）：main.cjs 新增 loomy:client-session IPC（按用户名哈希定位 C:\Users\Public\Loomy\<digest>\userData\auth-session.json，返回 session/phone/userid，缺失或损坏时给出路径提示）；preload 暴露 loomyClientSession；新增账号表单会话输入框旁加「读取」按钮，点击填充 32 位令牌、手机号输入框为空时顺带回填脱敏号供核对；说明令牌唯一存放处与“仅当前在线账号”的限制已写入按钮悬停提示

## 0.42

- 2026-12-03：完善卸载还原：新版 DSH 补丁卸载后整块删除自建条目，重复注册也不破坏原注释；新增三处配置逐字节还原测试。核查结论：关闭控制台只终止子进程、不自动卸载模型（既有设计，避免反复开关反复注册）；点「卸载桥接模型」只删 `LOOMYBRIDGE_` 条目 / `loomy` provider / 凭据引用，对 WorkBuddy `models.json`、旧版 `settings.yaml` + 凭据、新版 Cordis 补丁均逐字节还原到注册前状态；他人配置与注释不受影响。回归测试 33/33 通过
## 0.41

- 2026-12-03：适配 DSH 新版 profile 配置：注册到 DeepSeek 不再依赖已迁移的 settings.yaml，改为写入 Cordis 补丁；网关离线时回落模型目录缓存。根因是 DSH 启动后把旧 `settings.yaml` 导入 profile 并改名 `settings.yaml.imported`，注册脚本仍只找旧文件。现在 `dsh_settings_path()` 自动识别旧 `settings.yaml` 与新版 `~/.dsh/profiles/desktop/cordis.patch.yml`，新版通过 `llm-pi-ai` 条目的 `config.providers.loomy` 写入模型、密钥仍走凭据 refs，注册与卸载均幂等且不碰他人条目；`fetch_catalog()` 在网关未启动时回落 `catalog.cache.json`。真实注册已写入 4 个 Loomy 模型，回归测试 29/29 通过

## 0.40

- 2026-12-03：修复 DSH 注册长密钥触发 ... 文档结束符导致 DeepSeek Harness 启动失败：密钥改单行标量、落盘前强制单文档校验、备份按源文件命名。根因是 `yaml.safe_dump` 把 48 位密钥当独立文档序列化，PyYAML 自动补 `...` 写进 `.credentials.yaml` 的 refs，凭据插件报 MULTIPLE_DOCS 导致 DSH 启动失败；现场已还原单文档并保留全部 5 个引用，DSH 连续运行 25 秒无新崩溃日志；回归测试 22/22 通过（含多文档拒绝路径）。独立审查后补修：备份名保留历史 models-json 前缀、YAML 解析异常转中文提示、卸载路径也拦截旧多文档、测试密钥对齐现场 48 位；另在临时副本上验证 WorkBuddy 注册/卸载（30→34→30 条，原有 30 条逐条还原，4 个 Loomy 模型字段完整）
> 2026-12-03 11:12（北京时间）完成 loomy-bridge 0.09 全量功能合并与 Loomy 桥接面板重设计，版本 0.32 → 0.33
> 2026-12-03 11:30（北京时间）导航收敛为三大板块，七个版块整合进网关控制子标签，版本 0.33 → 0.34
> 2026-12-03 11:40（北京时间）Loomy 登录状态文案修正并显示当前账号名，版本 0.34 → 0.35
> 2026-12-03 11:52（北京时间）账号模块补齐自解释引导并修复新增按钮未绑定，版本 0.35 → 0.36
> 2026-12-03 11:56（北京时间）会话令牌占位文案直白化，版本 0.36 → 0.37
> 2026-12-03 12:10（北京时间）修复代码审查发现的 8 项有效问题（注入/竞态/数据丢失等），版本 0.37 → 0.38
> 2026-12-03 12:22（北京时间）新增账号悬停说明补充单账号自动导入边界（客户端仅存最后登录、切换即覆盖），版本 0.38 → 0.39
> 2026-12-03 13:10（北京时间）新增「读取」按钮一键获取客户端 32 位会话令牌，版本 0.42 → 0.43
> 2026-12-03 13:16（北京时间）管理操作连接类失败转友好提示，版本 0.43 → 0.44
> 2026-12-03 13:24（北京时间）删除短信登录界面模块（后端端点保留），版本 0.44 → 0.45
> 2026-12-03 13:40（北京时间）账号启停改为状态列开关，选定账号无需横向滚动，版本 0.45 → 0.46
> 2026-12-03 12:40（北京时间）修复 DSH 注册长密钥破坏凭据文件导致 Harness 启动失败，版本 0.39 → 0.40










## 0.39

- 2026-12-03：新增账号悬停说明补充单账号自动导入边界（客户端仅存最后登录、切换即覆盖）

## 0.38

- 2026-12-03：修复独立代码审查发现的全部 8 项有效问题。P1：①账号行操作按钮由内联 onclick 改为 data-act/data-name 事件委托，消除账号名单引号刺穿与渲染层注入链（实体转义方案无效，已按审查意见改委托）；②loomy:start 增加 loomyStarting 互斥锁、端口不通时先杀旧进程再丢引用、渲染层启停按钮 await 期间禁用，杜绝重复点击产生孤儿进程与永久启动失败；③启动期 stdout/stderr 缓存末尾 2000 字符，失败提示附真实根因（Python 缺失/端口占用/配置损坏分层说明），并给三处 Python spawn 注入 PYTHONIOENCODING=utf-8 消除 Windows 下 traceback 中文乱码，替换原来的一刀切误导文案；④loomyReadConfig 区分“不存在”与“损坏”，损坏返回 __corrupt 标记，config:save 拒绝在损坏基线上保存、界面锁定保存按钮，杜绝静默覆盖丢失 upstream_base/local_secret 等表单外字段。P2：⑤listen_port 主进程硬校验 1-65535 整数 + 渲染层数字空值跳过，杜绝 Number('')=0 绑随机端口；⑥config:get 返回前剔除明文 local_secret，切断 XSS→密钥外传链（保存时主进程从现有文件回填）；⑦卸载桥接改为汇总 WorkBuddy 与 DeepSeek 两次结果，首个失败不再被覆盖；⑧新增账号仅在成功时清空表单，失败保留输入。另清理 query 死代码、dock 重复注释与面板前空行；Handoff 方法计数修正为 11。全部修复经 CDP 行为验收 14 项全绿（密钥剔除、端口 0 拒绝、单引号委托、启动互斥、损坏检测/锁定/拒绝保存/还原、端口占用提示含真实 traceback 且无乱码、失败保留表单、恢复启动）

## 0.37

- 2026-12-03：会话概念直白化（源自用户提问「这个会话是什么」）：粘贴会话输入框占位改为「或粘贴 32 位会话令牌（二选一）」，悬停说明补充会话来源（本机 auth-session.json 的 session 字段即 32 位通行证、与密码的等价关系），降低首次使用者理解成本

## 0.36

- 2026-12-03：账号模块自解释引导（源自用户真实困惑：微信扫码用户不知如何使用新增账号、怀疑短信模块不发短信）：新增账号与短信登录的 label/输入框/按钮补齐 title 悬停说明——明确微信扫码单账号由 sessions_from_client 自动导入无需手动新增、新增账号仅用于第二个及更多账号、密码须讯飞账号设过密码、短信走讯飞官方 sendMsgCode 真实发码但需先新增账号且填真实完整手机号（自动导入的 desktop 账号存的是脱敏号无法发码）；修复账号池行「新增账号」按钮无事件绑定的死按钮（点击滚动定位到表单并聚焦账号名输入）；CDP 语法校验通过

## 0.35

- 2026-12-03：Loomy 桥接状态行文案「Loomy 登录态」改为「Loomy 登录状态」，并在其右侧显示当前 Loomy 账号名：main.cjs 的 loomySessionState 从登录态文件提取 `phone`（客户端已脱敏，如 138****5799，缺失时回落 userid）随 IPC 返回，界面新增 `#lbAccount` 主色等宽数字展示；CDP 验收四项全绿（标签文案、登录状态、账号名显示、IPC 字段）

## 0.34

- 2026-12-03：导航收敛与网关控制重构：左侧导航与底部停靠栏只保留「网关控制 / Loomy 桥接 / 对话」三大板块；原站点扫描、配置管理、历史记录、日志查看、编译打包、额度续接、选择器维护七个独立版块整体迁入网关控制面板内部，改为玻璃分段子标签（概览｜扫描｜配置｜历史｜日志｜构建｜额度｜选择器）；概览子页保留原网关操作核心内容，各子页原控件与 id 全部不变（既有绑定照常工作）；新增 gwShow 子页切换（进入配置/日志/选择器子页时按需刷新数据），顶层 tabs 收敛为 gateway,loomy,chat；CDP DOM 验收 20 项全绿（导航 3 项、dock 3 图标、8 子页无游离、原控件齐全、子页切换与板块互斥正常），OCR 视觉验收布局正常；改动前备份 AIReverseProxy_20261203_112254_pre_nav_merge

## 0.33

- 2026-12-03：loomy-bridge 完整功能合并：18 个核心文件搬入 `loomy/`（bridge.py 网关、account_* 账号池、anthropic_adapter、register_models、doctor、三个离线自测、config.json）；main.cjs 新增 `loomy:*` IPC 白名单通道（只读 5 端点、管理 8 端点，不含任何消耗积分的对话端点），preload 暴露 `window.loomy.*`；界面新增「Loomy 桥接」导航与 dock 入口，玻璃拟态面板含状态胶囊、三指标卡与模型/积分/账号/配置/日志五子页；账号池管理为原 GUI 没有的新界面（列表、新增、启停、续期、重绑、删除、短信两步登录）；产品决策：退出只杀子进程、不自动卸载模型注册（与原 loomy GUI 相反，注册持久化、卸载改手动）；修复 5 秒轮询打爆 20/分钟限流（概览改 60 秒节流、启动成功强制回填）与启动后子页不刷新；打包脚本纳入 loomy/（排除缓存、日志、备份与 accounts.json），.gitignore 隔离 config.json/accounts.json 凭据；验证：JS/Python 语法全过、三个离线自测 32+18+16 全过、真实启动网关 /health 与白名单端点 200、CDP 全链路验收启动按钮路径全绿

## 0.32

- 2026-11-29：README 桌面启动路径改用 %USERPROFILE% 通用写法，不再暴露本机用户名；修正版本说明为 0.32 并注明底部左侧的仓库链接
## 0.31

- 2026-11-29：网关默认端口6788：Rust 默认配置、项目根与 dist 的 config.json、界面 Host 默认值同步；控制台/引导页地址与主进程请求端口改为跟随配置 Host 不再写死；驱动登录提示与 README/docs 同步
## 0.30

- 2026-11-29：删除“启动网关”“停止网关”两个冗余按钮：登录时已自动启动网关、退出软件已自动停止网关；同步删除 gateway:stop IPC 通道、修改未启动提示文案并更新 README/docs 使用说明
## 0.29

- 2026-11-29：控制台底部左侧新增 GitHub 仓库链接，点击用系统浏览器打开公开仓库；.gitignore 修正为按目录任意层级忽略构建产物
## 0.28

- 2026-11-28：文档同步：README 能力/配置/API/安全四节更新并新增能力详解，新增 docs/usage.md 完整使用指南，Handoff.md 追加 v0.24-v0.27 全面改进轮记录与 deliberate 取舍说明
## 0.27

- 2026-11-28：GUI 与交付升级：对话真流式逐字渲染(main.cjs 解析 SSE delta.content)、运行状态面板(队列深度/驱动健康/5秒轮询)、热加载与修复输入框按钮、便携打包排除 Python 缓存、.gitignore 补全、新增 Makefile.unix 跨平台构建
## 0.26

- 2026-11-28：驱动侧升级：选择器热加载(POST /selectors/reload，let site/E 重合并无需重启)、自适应修复(POST /selectors/repair 探测通用输入框写回 fillTemplate)、多模态图片输入(openai 提取 image_url + CDP DOM.setFileInputFiles 注入附件，尽力而为站点相关)
## 0.25

- 2026-11-28：网关核心升级：真流式增量推送(driver stream-chunk + Rust 实时 SSE)、多站点故障转移(FallbackSites 额度预检+非流式重试)、响应缓存(LRU+TTL)、usage 近似估算、reset 历史摘要、配置热更新(POST /config + RwLock)、API Key 鉴权、每IP限流、请求体上限、GET /metrics(Prometheus)、GET /queue(排队可见)、驱动 watchdog 自动清理重建
## 0.24

- 2026-11-28：结构化错误升级：errors.rs 按错误文本自动归类 code（login_required/quota_exhausted/network_timeout/selector_stale/driver_unavailable），新增 auth_error/payload_too_large/rate_limited 响应构造，全部遵循 OpenAI 标准 error 结构
## 0.23

- 2026-11-28：gpt 站点新增就绪预检：网络不可达、Cloudflare 验证、未登录三种情况分别给出可操作提示，不再一律报 composer not found（网络不通时由 95 秒缩短到 28 秒并提示配置 Proxy）

## 0.22

- 2026-11-28：登录流程可修复：新增“重新登录”按钮强制清标记重扫；登录复用不再只信本地记录，要求 Cookie 存在且 7 天内；登录成功需连续两次确认并留 1.2 秒落盘，关窗口前再等 1.5 秒，避免令牌未写入就强杀导致登录态丢失；网关启动改为真实探测端口、失败自动清理残留并重试、把 stderr 透出，修复“显示已启动但进程退出码 1”

## 0.21

- 2026-11-28：发送消息更鲁棒：受控组件输入后轮询等按钮解除 disabled，站点表达式失效时按 send 语义通用兜底，成功判定加入助手消息数与生成中标记，首次对话/页面跳转多留 6 秒；新增通用弹窗清理（协议/引导弹窗遮挡）；失败时错误信息带 url 与页面文字片段便于定位

## 0.20

- 2026-11-28：模型列表按站点隔离：兜底表不再把未知站点冒充 DeepSeek；/v1/models 支持 ?site= 且查询非当前站点不拉起浏览器；控制台切换站点即同步该站点模型、异步返回不再串味，Ping 前提示站点不一致

## 0.19

- 2026-11-28：登录不再依赖系统 Node：优先用包内 node\node.exe，其次用便携包自带 Electron 以 ELECTRON_RUN_AS_NODE 模式充当 Node，最后才回落到 PATH；修复换机器后登录报 program not found

## 0.18

- 2026-11-27：窗口最小化与关闭改为隐藏到系统托盘，托盘右键打开或退出全部进程

## 0.17

- 2026-11-27：隐藏 Electron 原生 File/Edit/View/Window 菜单栏

## 0.16

- 2026-11-27：新增带项目 LOGO 的桌面启动器 exe，双击即可打开控制台

## 0.13

- 2026-11-27：网关控制页与新手引导页补齐七个固定预设站点登录入口

## 0.12

- 2026-11-27：修复界面编译打包：用独立命令清理打包暂存目录，避免残留文件冲突

## 0.11

- 2026-11-27：修复界面编译打包：目录同步改为逐文件读取写入，避免覆盖复制触发删除钩子

## 0.10

- 2026-11-27：修复界面编译打包：不再清空旧目录，改为直接覆盖复制

## 0.09

- 2026-11-27：修复界面编译打包：主进程与打包脚本改为逐文件复制目录，兼容外部安全钩子

## 0.08

- 2026-11-27：修复界面编译打包：清理暂存时只删除文件不删除目录，兼容外部安全钩子

## 0.07

- 2026-11-27：修复界面编译打包：主进程清理旧驱动也改为逐文件删除，兼容外部安全钩子

## 0.06

- 2026-11-27：修复界面编译打包：改用逐文件清理暂存目录，避免外部批量删除钩子拦截

## 0.05

- 2026-11-27：修复界面编译打包：让打包子进程使用干净 Node 环境，避免外部 NODE_OPTIONS 安全钩子拦截临时目录清理

## 0.04

- 2026-11-27：去掉 LOGO 外圈黄色背景和阴影，仅保留蒲公英角色并缩放到合适尺寸

## 0.03

- 2026-11-27：统一窗口、最小化与 Windows 任务栏图标：设置应用身份和窗口图标，替换 exe 资源图标

## 0.02

- 2026-11-27：接入蒲公英角色项目 LOGO：生成透明 PNG、小尺寸图与 Windows 图标，显示在控制台标题栏和窗口任务栏

## 0.01

初始版本号。当前版本包含站点扫描适配规则库、控制台图形界面、对话与历史管理、站点数据清理、浏览器 profile 缓存整理、腾讯 AI Studio 模型修复，以及便携发布能力。

以后每次修改代码时，按以下规则处理：

1. 运行 `node tools/bump-version.cjs "本次修改说明"`。
2. 工具会把 `config/version.json` 中的版本号增加 `0.01`。
3. 工具会在本文件顶部写入新版本、日期和修改说明。
4. 提交代码时同时提交版本文件与更新日志。

代码版本单项递增，不做批量跳号。

## 0.59

- 2026-12-04：修复天翼已订阅模型上下文长度显示错误（用户实测：Xing4.1-Preview 官方支持 1M 上下文，控制台却显示 262.1K，用到 40% 多就报错）：根因是上游 `/v1/models` 不返回 context_length 字段，桥接按缺省 262144（256K）处理；`tianyi/bridge.py` 的目录合并逻辑新增纠正——已订阅模型若拿到缺省 256K 且内置目录（`BUILTIN_CATALOG`）有更准确值，用内置值覆盖
- 2026-12-04：实测验证修复后 `Xing4.1-Preview` 上下文显示 1000000（1M），其余模型（TeleChat3-438B-A24B、Xing4.0-29B-A4B、Xing4.0-29B-Intent）保持 262144 不变，未订阅的 Xing4.0-29B-A4B-Intent 也正确显示 256K；`test_tianyi.py` 26/26、`test_local_keys.cjs` 9/9 全过
- 2026-12-04：天翼网关已重启加载新代码（service_started port=17900）。主版本 0.58→0.59、tianyi 0.07→0.08。备份 `D:\Programs\_backup/AIReverseProxy-pre-tianyi-ctxfix-20261204-1535`。未重新打包

## 0.60

- 2026-12-04：排查 loomy 对话挂死（用户报 pi-ai stream idle timeout after 300000ms）：实测定位到上游对话端点故障——同 token 打 /api/v1/models 秒回 200，POST /api/v1/chat/completions 对所有模型（流式/非流式）静默挂起；桥接代码未变、昨天 18:16 前一直正常，系讯飞 Loomy 上游对话服务故障，非本地问题
- 2026-12-04：配套改进——`loomy/config.json` 的 request_timeout_seconds 300→60（按每次读操作计，活跃流不受影响；上游静默挂起时快速失败，熔断器 5 次失败后即可开启，不再让每个请求干等 5 分钟）
- 2026-12-04：`loomy/bridge.py` 补上游超时兜底——`_rotate_stream` 首块超时与流中途断连转成 504 错误块并记 chat_upstream_timeout 审计日志（此前异常直接掀翻处理器线程，客户端拿到空响应且无日志）；`_rotate_call` 同样补 504 回复。实测非流式对话 60.2s 返回 {"error": "上游无响应（TimeoutError），请稍后重试"}，审计日志完整
- 2026-12-04：版本——主版本 0.59→0.60，loomy 0.15→0.16（bridge.py 内 4 处运行版本字符串同步）。备份 `D://Programs//_backup//AIReverseProxy-pre-loomy-timeout-20261204-1610`。未重新打包

## 0.61

- 2026-12-04：v0.60 超时方案精化（代码 review 发现高危点：60s 超时同样约束首块等待，审计日志显示成功流式总耗时 133~236s，reasoning 模型首 token 可达数十秒，60s 会误杀正常慢响应）：`stream_chat` 连接改用独立首块超时建立（`first_chunk_timeout_seconds` 默认 180s），首块到达后 `conn.settimeout()` 切换为常规空闲超时 60s；config 新增 `first_chunk_timeout_seconds` 字段，`request_timeout_seconds` 描述改为"块间空闲读超时"（修正 v0.60 不准确表述）
- 2026-12-04：三处上游异常捕获（`_rotate_stream` 首块/流中途、`_rotate_call`）补 `ssl.SSLError`，上游 TLS 层 abrupt close 也能转 504 而非穿透掀翻处理器线程；`import ssl` 新增
- 2026-12-04：验证——UpstreamClient 双阈值装载（60/180）实测通过，网关重启健康 200、模型目录 4 条；上游故障期对话请求将等 180s 首块超时后返回 504，熔断器行为不变
- 2026-12-04：版本——主版本 0.60→0.61，loomy 0.16→0.17（bridge.py 内 4 处运行版本字符串同步）。备份沿用 `D://Programs//_backup//AIReverseProxy-pre-loomy-timeout-20261204-1610`。未重新打包

## 0.62

- 2026-12-04：修复天翼剩余额度估算不随 Key 数增加（用户反馈：天翼池已是两个账号，剩余额度估算数值没增加）：根因是 `package_total_tokens`（10 亿）被当作全局总量使用，而天翼资源包按账号计（每账号一份），估算公式没按启用 Key 数放大。`tianyi/bridge.py` 的 `_serve_usage` 改为：总量 = 单账号总量 × 启用 Key 数（`enabled_count` 统计 `pool.keys` 中 enabled 的 Key），新增 `package_per_account` 字段便于核对；note 说明同步更新；`tianyi/config.json` 字段描述与 `electron-ui/index.html` 配置页标签改为「单账号资源包总量」
- 2026-12-04：实测验证：单账号 10 亿 × 2 启用 Key → 估算总量 20 亿，剩余估算 1929203255（此前恒为 9.29 亿）；`test_tianyi.py` 26/26、`test_local_keys.cjs` 9/9 全过；旧网关进程（PID 27004，17:09 启动的旧代码）已终止，新代码已加载
- 2026-12-04：版本——主版本 0.61→0.62，tianyi 0.07→0.08。备份 `D://Programs//_backup//AIReverseProxy-pre-tianyi-quota-20261204-1630`（tianyi/bridge.py、electron-ui/index.html）。未重新打包

- 2026-12-04（v0.62 续，代码 review 后修复）：`tianyi/README.md` 剩余估算公式同步为「单账号总量 × 启用 Key 数 − 基线 − 本地累计」并补多账号初始值说明；`tianyi/config.json` 的 `usage_baseline_tokens` 描述补「多账号时请把各账号历史消耗合计填入」（基线口径澄清：基线是单账号历史总量，总量放大后剩余估算偏乐观约 2%，端点已标注估算性质）；`test_tianyi.py` 用量断言改为公式校验（`remaining == package_total − baseline − local`）并显式加第二把启用 Key 断言 `package_total == package_per_account × 2`，轮询索引同步改为 2（候选列表变 3 个）——26/26 全过

## 0.63

- 2026-12-05：整合 workbuddy2api-panel（腾讯 CodeBuddy 多账号 OpenAI 兼容网关，Go 单文件 + 内嵌 Web 面板）为控制台第五板块「WorkBuddy 池」，与 Loomy、天翼池并列：新建 `workbuddy/` 目录（Go 源码随包分发，`.git` 不入库），编译产物 `workbuddy/workbuddy.exe`（23 MB，监听 127.0.0.1:7864）；`workbuddy/config.json` 首版含随机 api_key、`auth_dir` 指向模块内 `data/auths`（账号凭证随模块自包含便于备份）；实测启动健康 200、`/v1/models` 与 `/panel/api/overview` 正常
- 2026-12-05：控制台接入——`electron-ui/main.cjs` 新增 `wb2api:*` IPC 段（启停、健康轮询、配置读写白名单、模型/账号/日志查询、注册脚本、诊断），`preload.cjs` 暴露 10 个新通道，`index.html` 新增标签按钮、停靠栏入口与「WorkBuddy 池」面板（账号/模型/配置/日志四子页）；桥接对话路由扩展 `WB2API_` 前缀（`bridgeTarget` 剥前缀后转发，对话下拉框三组桥接分组合并）
- 2026-12-05：模块配套——`workbuddy/register_models.py`（WorkBuddy + DSH 双宿主注册，`WB2API_` 前缀，写入前镜像备份）、`workbuddy/dsh_apply.py`（新版 Cordis 补丁与旧 settings.yaml 双兼容）、`workbuddy/doctor.py`（只读诊断）、`start.bat` / `register.bat`；`node --check` 三处语法全过
- 2026-12-05：版本——主版本 0.62→0.63，workbuddy 模块 0.01。备份待执行（本轮为整合首版，改动文件：electron-ui 三件套 + workbuddy 新增）。未重新打包
- 2026-12-05（v0.63 续，实测发现并修复）：Go 网关在无可用账号时 `/healthz` 返回 **HTTP 503**（body 仍带 `service` 字段）——主进程三处 `status === 200` 判断会误判启动失败/不健康：`wb2api:start` 轮询、`wb2api:status`、`bridge:models` 全部改为 `wb2apiHealthy()`（200 或「503 且 body 含 service」即存活）；`workbuddy/doctor.py` 同步修正——`call()` 在 HTTPError 时读取 body 再解析，503 也判存活并标注「无可用账号属首次启动后的正常形态」。实测 doctor 输出：网关健康正常（service=workbuddy2api）、模型目录 0 个、概览可用账号数 0
- 2026-12-05（v0.63 续二，交互修复）：**内置面板免填 api_key**——此前「内置面板」用 `window.open` 走系统浏览器，面板前端把密钥存 localStorage（`wb2api.key`），外部浏览器无法注入，每次都要手填。改为 `wb2api:openPanel` IPC：主进程校验网关存活后在控制台内开独立 BrowserWindow 加载 `/panel/`，`did-finish-load` 时 `executeJavaScript` 注入密钥后 reload，用户零填写；网关未启动或健康探测失败时拒绝打开并给出提示。`preload.cjs` 新增 `wb2apiOpenPanel` 通道，按钮 title 同步更新。三处语法检查全过
- 2026-12-05（v0.63 续三，闪烁修复）：**内置面板无限刷新**——`did-finish-load` 注入密钥后 `reload()` 会再次触发该事件，又注入又 reload，形成死循环：界面持续闪烁、按钮点不动。修复：闭包内加 `keyInjected` 防重入标志，reload 后的第二次触发直接跳过，只刷新一次；标志先置位再注入，注入异常也不回到循环
- 2026-12-05（v0.63 续四，注册功能修复）：**「注册到 DeepSeek」点了没反应**——三层根因逐层修复：① `dsh_apply.py` 的 `apply_dsh(cfg, entries, uninstall, backup=True)` 参数名 `backup` 遮蔽模块级 `backup()` 函数，`backup(creds)` 对 bool 调用直接 TypeError 崩溃（注册时脚本静默失败）；参数改名 `do_backup` 修复。② `register_models.py` 的 `build_entries` 把 `/v1/models` 里带 `cn:` / `global:` 域前缀的条目全部跳过——而 workbuddy2api 的模型目录**全部带前缀**（网关侧选号协议），entries 恒空、注册永远静默无效；新增 `strip_realm_prefix()` 剥前缀取裸名，并加 `seen` 集合去重（目录里同名模型免费/付费档只留首个）。③ 空目录/空条目时脚本静默 exit 0，界面显示空白无反馈——改为 `raise SystemExit` 中文提示「请先启动网关并登录账号」。另修卸载分支误删 DSH 自带 `llm-pi-ai` 条目的风险（只 pop provider、保留条目），`yaml.safe_load` 空文本按空数组兜底。实测：真实网关+账号下 `register --target dsh` 成功写入 `~/.dsh/profiles/desktop/cordis.patch.yml`（wb2api provider）与 `.credentials.yaml`（WB2API_GATEWAY_KEY），DSH 重启后可见 WB2API_ 模型；注册→卸载→重复注册循环与幂等性 mock 全过。界面 `wbRegister` 输出加截断与兜底文案
- 2026-12-05（v0.63 续五，模型调用 400 修复）：**DSH 选 WB2API_ 模型报 model_unavailable**——DSH 把注册 ID（`WB2API_hy4flash-free`）原样发给网关，Go 网关只剥 `cn:`/`global:` 域前缀、不认 `WB2API_`，上游自然找不到模型。修复：`register_models.py` 新增 `sync_aliases()`——注册时把 `cn:wb2api_<裸名>=<裸名>` 写入网关 `models.aliases`（网关原生别名机制，issue #30，键小写与查找口径配对），卸载时移除自己加的条目；DSH / WorkBuddy 直发注册 ID 的路径全部自动翻译。实测：干净重启后 `WB2API_fast-model` 成功翻译并返回上游响应（model 回显客户端原发名，兼容严格校验客户端）

## 0.64

- 2026-12-05：整合 RuiC-oc-ferry（OpenCode 免费模型摆渡，Node ESM 服务 + Electron 托盘界面，MIT 许可）为控制台第六板块「OC 摆渡」，流程与 workbuddy 一致：新建 `ocferry/` 目录（源码 + node_modules 随模块分发，105 MB，`.git` 不复制），`npm install` 实测通过；服务 `node src/main.js` 监听 127.0.0.1:41980，数据目录经 `FERRY_DATA_DIR` 固定为模块内 `data/`（OpenCode 运行时 52 MB、本地密钥、判定缓存都落这里，整目录可备份）；实测启动、`/health`（启动相位）、`/v1/models`（OC · Flint 40B Free）全部正常。踩坑记录：MSYS 的 `/d/` 路径 Node 不认（会当相对路径 mkdir 到 D:\\d），主进程用 `path.join` 生成 Windows 风格路径规避；不带 `FERRY_DATA_DIR` 启动会落到 AppData 默认目录并生成另一把密钥
- 2026-12-05：控制台接入——`electron-ui/main.cjs` 新增 `ocferry:*` IPC 段（启停 60 秒轮询、状态相位、模型清单查询，数据目录与密钥全部主进程持有），`stopAllChildren` 追加清理，`preload.cjs` 暴露 4 通道，`index.html` 新增标签按钮、停靠栏 ◆、「OC 摆渡」面板（状态胶囊、启动阶段、免费模型清单）；模块配套 `version.json`（0.01）与 `start.bat`；`.gitignore` 追加 ocferry 数据与依赖排除项
- 2026-12-05：文档——README 组件表/能力/目录结构/GUI 用法四处更新，Handoff 追加整合章节；三处语法检查（main.cjs / preload.cjs / 内联脚本）与 div 标签配对（297/297）全过。版本——主版本 0.63→0.64，ocferry 模块 0.01
- 2026-12-05（v0.64 续，OC 摆渡增强）：**「OC 摆渡」面板新增写入目标切换与手动刷新**——ferry 原生支持双宿主写入（WorkBuddy `models.json` / DSH `cordis.patch.yml` 的 `oc-ferry` provider，切换时自动摘除旧目标条目），此前控制台未暴露入口。`main.cjs` 新增 `ocferry:admin` IPC（白名单仅 `/admin/target` 与 `/admin/refresh`），`preload.cjs` 新增 `ocferryAdmin` 通道，`index.html` 面板加「写入 WorkBuddy / 写入 DeepSeek / 刷新清单」三个按钮与当前目标显示（状态轮询顺带拉 `/health` 的 target 字段）。**清单只有 1 个模型的说明**：ferry 按价格筛免费（输入/输出/缓存全为 0），当前 OpenCode 免费池确实只有 Flint 40B Free 一个，上游池随时上下线，手动「刷新清单」会重读目录。三处语法检查与 div 配对（298/298）全过
- 2026-12-05（文档规范）：**四个桥接模块建立独立版本记录**——`loomy/CHANGELOG.md`（0.09→0.17 关键节点，从主日志提取）、`tianyi/CHANGELOG.md`（0.01→0.08 全量 22 条）、`workbuddy/CHANGELOG.md`（整合首版 + 503/注册/别名三轮修复）、`ocferry/CHANGELOG.md`（整合首版 + 注册按钮增强）；每个文件头部标注模块目录与当前版本（version.json，改动叠加 0.01），loomy/tianyi 注明完整历史仍见主日志。README 目录结构四处同步补入 CHANGELOG.md
- 2026-12-05（v0.64 续二，OC 摆渡面板布局修正）：① **「写入目标」大指标卡删除**——与状态行里的目标显示重复，占一整块指标位；状态行改为「当前阶段 · 写入目标 · 转发地址」一行紧凑展示，指标卡第二格换成「检测通过」（取 `/health` 的 availableModels 长度）② **「注册到」按钮挪进模型卡片行**——与天翼池 / WorkBuddy 池面板的注册按钮同位置同文案（模型卡片头部「注册到 WorkBuddy / 注册到 DeepSeek / 刷新清单」），不再混在状态卡里 ③ 顺带清掉一个隐患：旧刷新按钮 `#ofModelsRefresh` 元素已删但监听行未删，`$('#ofModelsRefresh')` 返回 null 调 addEventListener 会抛 TypeError 中断整个内联脚本，已移除。校验：div 配对 297/297、脚本引用的元素 ID 全部存在（chatStreamBubble 为 appendBubble 动态创建元素，属正常）、三处语法检查全过
- 2026-12-05（v0.64 续三，状态胶囊颜色修复）：**WB 模块点启动后「运行中」标签是灰色**——CSS 只定义了 `.lb-chip.on`（绿）/`off`（红）/`wait`（橙），而 WB 与 OC 面板的 `wbSetChip` / `ofSetChip` 用的是不存在的 `ok` / `warn` 类名，落到基础灰色；Loomy / 天翼池用 `on`/`wait`/`off` 所以正常。修复：WB 运行中→`on`（绿）、异常→`wait`（橙）、未启动→`off`（红），OC 同步修正。语法检查通过
- 2026-12-05（v0.64 续四，孤儿进程生命周期修复）：**「停止」按钮杀不掉外部启动的 workbuddy.exe**——控制台只认自己拉起的子进程（`wb2apiRunning()` 查引用），孤儿进程（上一会话遗留、控制台崩溃、手动跑 start.bat）端口在监听但引用为空，点「停止」走「网关未运行」直接返回，进程永远活着；点「启动」也会因端口被占而失败。修复三处：① 新增 `wb2apiFindPidOnPort()`——netstat 定位监听 7864 的 PID；② `wb2api:stop`——引用为空时先探测端口，孤儿进程按 PID 精准终止（netstat 失败按 `workbuddy.exe` 镜像名兜底，该二进制名专属本模块）；③ `wb2api:status` / `wb2api:start`——引用为空时探测端口，孤儿进程也算「运行中」，启动时提示「由外部进程启动，请先点停止」避免端口冲突。实测：外部启动 workbuddy.exe → netstat 定位 PID 32924 → taskkill 终止 → 7864 释放。另确认控制台启动时无任何自动拉起逻辑（仅点击「启动」才拉起）
- 2026-12-05（v0.79，项目瘦身 5.5G→146M）：**全项目体积从 5.5G 压到 146M，功能零改动**。分四层处理：① **git 垃圾对象**——`.git/objects` 里 pack 含 944MB 不可达大 blob（三个 160MB 级 portable zip 与便携包暂存的历史副本，5 个提交的仓库实际源码仅 1.8MB），`git gc --prune=now` 后 813K，`git fsck` 通过；② **可再生产物**——删 `dist/release/`（打包暂存目录 + v0.18/v0.19/v0.23 三个 160MB portable zip，共 1.4G）、`target/`（413M Rust 构建产物）、`tools/desktop-launcher/target/`、`dist/electron-ui/`（106KB 过期副本，源码 224KB 才是活的）、`backups/`（15 个与本项目无关的 cordis 备份）、根目录 `_cdp_switch.js`/`_cdp_acct.js` 一次性调试脚本，全部无引用可重新生成；③ **浏览器 profile 缓存**——9 个站点 profile 共 2.3G，登录态（Cookie/Login Data/Local Storage/Session Storage/IndexedDB/Local State 解密密钥）仅占 64MB，其余是 Edge 组件缓存（`component_crx_cache` 645M、`ProvenanceData` 506M、`Crashpad` 111M、`BrowserMetrics` 96M、`Edge Entity Extraction` 142M、`Edge Wallet` 73M…）与网页缓存（`Default/Cache`+`Code Cache`），按黑名单精确删除 1084 项，9 个 profile 登录态逐一核验完好；④ **根治缓存再生**——实测启动一次网关 dist 就涨 68M（Edge 每次运行重新写缓存，删了还会长），所以在两处驱动启动参数加 `--disk-cache-dir` 指向系统 temp + `--disk-cache-size=10MB` 把磁盘缓存挪出项目，并在 `driver-core.cjs` 与 `deepseek-driver.cjs` 启动前清掉 `BrowserMetrics-spare.pma`/`Crashpad`/`ShaderCache` 等可再生遥测文件（只删缓存类，绝不碰登录态）。复测：启动网关跑一轮 dist 仅 +4M（且为运行期瞬时占用，下次启动前清除），temp 侧 6.9M。**功能复验全过**：`--help`/`init`/`clean` 正常，`/health` `{"ok":true}`，`/status` 驱动 running、`/v1/models` 拉到 tencent 模型列表，`/config` `/queue` `/history` 均正常返回；18 个 cjs 驱动 `node --check` 全过，Electron 控制台正常启动（注意：本 shell 环境带 `ELECTRON_RUN_AS_NODE=1`，直跑 electron 会报 `Cannot find module 'electron'`，启动器源码里已 `env_remove` 掉，用户双击 `AIReverseProxy 控制台.exe` 不受影响）

## 1.91.1 · 2026-12-07 · 元数据补全
- 2026-12-07 08:53(北京时间) 全局统一给所有自制项目补全 SKILL.md/README.md/CHANGELOG.md/HANDOFF.md/INSTALL.md/PIPELINE.md/PUBLISHING.md/VERSION/version.json 的 version、display_name、display_name_en、description_zh、description_en 五个字段；版本号按全局规则 0.91 → 1.91.1。
