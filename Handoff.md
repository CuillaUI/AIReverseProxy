---
version: 1.91.1
display_name: AIReverseProxy 项目
display_name_en: AIReverseProxy Project
description_zh: 网页版大模型 OpenAI 兼容 API 网关，在同一控制台汇聚多个本机/第三方模型来源，支持桥接、注册到 DeepSeek Harness 与 WorkBuddy。通过 CDP 复用浏览器登录态，把 DeepSeek、通义千问、豆包、ChatGPT、腾讯 AI Studio、Kimi、Z.ai 等统一暴露为本地 OpenAI 端点。
description_en: Local OpenAI-compatible API gateway console aggregating multiple local and third-party model sources, supports bridging and registration to DeepSeek Harness and WorkBuddy. Reuses browser login state via CDP to expose DeepSeek, Qwen, Doubao, ChatGPT, Tencent AI Studio, Kimi, Z.ai etc. as a local OpenAI endpoint.
author: CuillaUI
homepage: https://cuillaui.github.io/
---
# AIReverseProxy 项目交接文档

2026-12-06 20:52（北京时间）从 DSH 宿主 settings.yaml.imported 删除 loomy provider（4 个 LOOMYBRIDGE_ 模型：spark-x2.6 / DeepSeek-V4.1-Flash / GLM-5.3-Flash / qwen3.8-flash），并从 .credentials.yaml 清理 LOOMYBRIDGE_GATEWAY_KEY 与 LOOMY_ACCOUNT_* 密钥，彻底清除 loomy 模型列表；版本 0.90→0.91。改动前镜像备份 D:\Programs\_backup\AIReverseProxy-pre-remove-loomy-models-20261206-204707.tar.gz 并跑 prune_backups.py --apply。


2026-12-06 20:47（北京时间）修复 preload.cjs relayStart/relayStop/relayStatus 未传 gwId，点击启动/停止 Maya 时实际作用到了 Strata；现 relayStart/relayStop/relayStatus 按 gwId（strata/maya）独立启停。版本 0.89→0.90。改动前镜像备份 D:\Programs\_backup\AIReverseProxy-pre-preload-gw-fix-20261206-204547.tar.gz 并跑 prune_backups.py --apply。


2026-12-06 20:28（北京时间）本地模型启停改为单网关粒度：relayStart/relayStop/relayStatus 新增 gwId 参数，按 gwId（strata/maya）独立启停，进程按 gwId 索引保存；index.html 的启停按钮拆为「启动/停止 Strata」「启动/停止 Maya」两对，避免两个本地模型网关同时运行撑爆硬件；模型目录与注册保持合并，两个网关模型仍可在选择器里看到并二选一；版本 0.88→0.89。改动前镜像备份 D:\Programs\_backup\AIReverseProxy-pre-localmodels-single-gw-20261206-202608.tar.gz 并跑 prune_backups.py --apply。

- version: 0.91
- display_name: AIReverseProxy 项目
- display_name_en: AIReverseProxy Project
- description_zh: 网页版大模型 OpenAI 兼容 API 网关，在同一控制台汇聚多个本机/第三方模型来源，支持桥接、注册到 DeepSeek Harness 与 WorkBuddy
- description_en: Local OpenAI-compatible API gateway console that aggregates multiple local and third-party model sources, supports bridging and registration to DeepSeek Harness and WorkBuddy


2026-12-06 19:44（北京时间）彻底删除三个模型转发模块（freellmiproxy/FreeLLM、9routerproxy/9Router、omnirouteproxy/OmniRoute）及全部代码文件（含 register.py、config.json、测试脚本、缓存、历史备份）。主进程 electron-ui/main.cjs：删除 relayChildren 引用、stopAllChildren 退出清理循环、bridgeTarget 的 FREellm_/R9_/OMNI_ 路由分支、bridge:models 的三个模块目录循环；IPC relay:* 与 localmodels 公共基础设施（relayAddr/relayConfig/relayProbe/relayFetchModels/relay:start/stop/status/models/openDashboard/conn）保留供本地模型 Strata/Maya 复用。预加载层 preload.cjs：删除三个模块专属 API，保留 relay* 供 localmodels 板块复用。界面 index.html：删除 tabRelay 标签、relayPanel 整块 HTML、三个模块 dock 图标、tabs 数组、会话分组与桥接计数、fillConnInfo 的三个模块映射与 RELAY_MODULES 读取循环；localmodels 本地模型板块完整保留。同步清理 .gitignore、README 桥接矩阵/目录树/五板块表述；版本 0.86→0.87。历史 CHANGELOG/Handoff/memory 日志按原样保留不篡改。改动前镜像备份 D:\Programs\_backup\AIReverseProxy-pre-remove-relay-20261206-194542.tar.gz 并跑 prune_backups.py --apply。


生成时间：2026-11-27 11:05（GMT+8）
最后更新：2026-12-06 20:52（GMT+8）

2026-12-06 08:59（北京时间）彻底删除 Loomy 桥接模块：移除 loomy/ 目录及全部源码/配置/日志/备份，清理 main.cjs 全部 loomy IPC 与子进程管理、preload.cjs 十三个 API、index.html 面板/脚本/导航（保留共享工具函数并内联天翼密钥过滤常量），同步打包脚本、.gitignore、README 及各桥接模块文档；历史日志保留不篡改，版本 0.85→0.86


## 0++++++++. 公开仓库发布：介绍重写 + 凭据脱敏（2026-12-06 07:35）

- 任务：把当前 `D:\Programs\AIReverseProxy` 推送到 `https://github.com/CuillaUI/AIReverseProxy.git`，并重新生成项目介绍详情；权限凭据来自 `D:\Programs\git-update\token.txt`。
- 改动前备份：`D:\Programs\_backup\AIReverseProxy-pre-github-push-20261206-065029.tar.gz`（43 MB，排除 `.git` / `node_modules` / `target`）；随后运行 `python D:\Programs\_backup\prune_backups.py` 与 `--apply`，输出「没有需要删除的备份」。
- 仓库现状：本地分支 `master`，初始远端 HEAD `0c5d32b`，本地领先 1 个提交 `569b648`；远端为公开仓库，许可证 MIT，默认分支 `master`，原描述只覆盖网页网关基础能力，主题 13 个。
- `README.md` 全量重写：从 640 行/39 KB 的堆叠式说明改为 529 行/28.8 KB 的 17 章结构化介绍，新增「它解决什么问题 / 核心亮点 / 桥接矩阵」三张总览表，按真实代码树核对目录结构、17 个配置字段、全部 HTTP 端点、七个控制台板块、九个桥接端口与前缀；修正旧文里「当前版本 0.62」与实际 `config/version.json` 不一致的问题。
- `.gitignore` 补齐：排除 `/backups/`、`**/backups/`、`*.bak`、四个转发/本地模型模块的真实 `config.json`、`**/catalog.cache.json`、`**/catalog.*.cache.json`、`/tianyi/logs/`、`/loomy/logs/`、`/workbuddy/logs/`；`loomy/config.json`、`tianyi/config.json`、`workbuddy/config.json`、`accounts.json`、`keys.json` 沿用原有排除项。
- 新增 6 个脱敏配置模板：`9routerproxy/`、`freellmiproxy/`、`localmodels/`、`omnirouteproxy/`、`loomy/`、`tianyi/` 各自 `config.example.json`；保留真实键结构，敏感值替换为占位符，附 `_说明` 与 `_字段说明`，`python json.load` 全部通过；`workbuddy/config.example.json` 沿用上游模板（api_key 为测试值）。
- 静态密钥清除：`electron-ui/index.html` 连接信息卡片里 8 处硬编码的本机真实密钥（Loomy / 天翼 / WorkBuddy / FreeLLM / 9Router / OmniRoute / Strata / Maya）全部改为空值；新增 `fillConnInfo()`，复用已有 `loomyConn / tianyiConn / wb2apiConn / relayConn` IPC（含 relayConn 扩展网关 id 参数） 在加载时和切换桥接面板时从主进程本机配置动态注入 Base URL 与密钥，公开仓库不再保存真实密钥，界面复制功能保持不变。
- 测试脚本脱敏：`freellmiproxy/test-retry.py`、`test-usable.py` 与 `omnirouteproxy/test-aihorde.py`、`test-other-pools.py`、`test-sample.py`、`test-usable.py` 的硬编码 `KEY` 改为 `GATEWAY_KEY` 环境变量优先、本机 `config.json` 的 `local_secret` 兜底、缺失时留空；`python -m py_compile` 六个脚本通过。
- 文档去本机化：公开文档里的本机用户目录写法统一改为系统用户目录环境变量，历史报错日志与配置说明同步脱敏。
- 校验：`node --check electron-ui/preload.cjs`、`node --check electron-ui/main.cjs`、提取 `index.html` 内联脚本后 `node --check` 全部通过；待推送集合 827 个文件复扫确认 6 个真实密钥与本机用户名路径零残留；`git add -A -n` 中 `.bak` / 真实 `config.json` / `accounts.json` / `keys.json` / `catalog.cache.json` / `data/` / `logs/` / `dist/` 均为 0 命中。
- 版本：主版本 `0.82 → 0.85`（准备阶段 0.83、复审修复 0.84、发布结果回填 0.85）（`config/version.json`）；被改动测试脚本所属模块 `freellmiproxy 0.01 → 0.02`、`omnirouteproxy 0.01 → 0.02`。
- 独立复审：子代理只读复审 7 项，发现 P0 两处（文档回写本机用户名、Strata/Maya 静态密钥未清）与 P1 两处（历史文档密钥前缀片段、天翼模板业务统计值）。已逐项修复：本机用户名与 `sk-` 前缀片段全量脱敏，`relayConn` 增加本地模型双网关注入，四个模块文档改写，`tianyi/config.example.json` 业务统计值归零；复扫 827 个待推送文件确认全部目标字符串零残留，内联脚本与 main/preload 语法复验通过。
- 完成（2026-12-06 07:38）：单一提交 `5b51bcb` 推送 `origin/master`，`git ls-remote` 与本地 HEAD 均为 `5b51bcbf8d7f8c3b07dbb8d412167bbe8d88d5e8`；GitHub 仓库 description 更新为「把网页版大模型与多个本机/第三方模型网关统一包装成 OpenAI 兼容 API 的本地网关；Rust + axum + CDP 驱动 + Electron 控制台，带站点扫描、真流式、故障转移、限流鉴权与七个桥接板块，默认 127.0.0.1:6788。」，homepage 设为 `https://github.com/CuillaUI/AIReverseProxy#readme`，topics 由 13 个扩到 20 个（bridge / local-llm / model-router / multi-provider / openai-compatible / proxy / sse）；远端 `README.md` blob sha 与本地 `git hash-object README.md` 一致（回读 GitHub contents API 对比），`description_matches=true`、`default_branch=master`，回读验证全部通过。topics 端点首次提交 21 个标签被 422 拒绝，收敛到上限 20 个后成功。
## 0+++++++. 本地模型模块 + 转发聚合修复（2026-12-05 19:55）

- 对话下拉框不显示「模型转发」三网关模型：bridge:models 从未查询它们 → main.cjs 按 RELAY_MODULES 逐网关拉目录（relayFetchModels + 白名单过滤），index.html 加转发分组，bridgeTarget 加 FREellm_/R9_/OMNI_ 前缀路由。实测 FreeLLM 13 / 9Router 6 / OmniRoute 6 入下拉框。
- WorkBuddy 池启动后下拉框无模型：网关目录全带 cn: 域前缀被旧过滤跳过 → 剥前缀取裸名去重（实测网关接受裸名），24 个模型入下拉框。
- 9router event loop 卡死（端口在听但 HTTP 无响应）→ 杀掉重启恢复。
- 新增 localmodels/ 模块（config gateways 数组 + register.py + 文档 + version 0.01）：Strata 47831（D:\Programs\Strata strata-desktop.exe）/ Maya 8080（D:\Programs\project-maya START-MAYA.bat）统一管理，注册引擎泛化（逐网关注册/卸载、缓存按网关隔离、空目录不覆盖缓存、WB 写入 3 次重试）。实测 DSH 双 provider（localmodels-strata/maya）+ WB 46→47 条 + 两网关对话实测通过。
- 注意：Strata 未 Load 模型时目录为空会跳过注册；控制台改动未重新打包便携版。

## 0+++++++. 按钮拆分：启动与设置分离（2026-12-05 13:12）

- 「启动」按钮只启动网关（不再自动打开浏览器）；新增独立「设置」按钮，点击才打开对应设置网址（relay:openDashboard IPC）。实测：启动不弹页、点设置弹 Edge 打开 localhost:5173。网关未启动时点设置也可打开（会提示先启动）。

## 0+++++++. 启动快捷按钮（2026-12-05 13:10）

- 三个网关的「启动」按钮现在会启动项目并自动打开对应设置网址（config 的 dashboard_url，main.cjs relay:start 上线后 `cmd /c start` 打开默认浏览器）。实测通过：启动 freellmiproxy → Edge 打开 localhost:5173。

## 0+++++++. freellmiproxy 精筛完成（2026-12-05 10:05）

- freellmiproxy 的 52 个 available=true 模型逐个真实测试+重试：仅 13 个可用，39 个持续不可用已全部过滤（config 的 usable_file 白名单）。DSH/WB 现注册 13 个实测可用模型。
- 当前 DSH：freellmiproxy 13 / 9routerproxy 6 / omnirouteproxy 6；WB：45 条（20 原有 + 25 实测可用）。

## 0++++++. 可用性测试与白名单导入（2026-12-05 09:30）

- 对 OmniRoute/9router 逐模型真实测试：AI Horde 要求 max_tokens>=16；志愿者网络可用性波动，抽样 10 个实测 6 个可用。
- 注册引擎新增 `usable_file` 白名单：只导入实测可用模型（omnirouteproxy/9routerproxy 各 6 个 aihorde 模型），不可用全部过滤。
- 期间 OmniRoute 多次被压测卡死，最终串行小样本完成；启动坑：有 active provider 时启动卡住，需先停用再启动后 API 激活。

## 0+++++. 仅 9 个能测速已修复（2026-12-05 08:45）

- 现象：DSH 测 freeLLM 只有 9 个模型通过、其他报"未配密钥"。
- 根因：注册了 freellmapi 全部 329 个目录模型，其中 277 个属于未配 key 的 provider（`available=false, no_key`）。
- 修复：注册引擎加 `filter_available` 过滤，只注册 `available=true` 的模型（329→52）。
- 期间 OmniRoute/9router 因 AI Horde 长请求卡死多次无响应，均已通过控制台重启恢复；OmniRoute 启动需先停用 provider 连接（否则启动健康检查卡住），启动后经 API 重新激活。

## 0++++. DSH 测速失败已修复（2026-12-05 08:05）

- DSH-model-master 测速三个新 provider 全部失败的原因：注册条目带了路由前缀（`FREellm_`/`R9_`/`OMNI_`），而三个网关是第三方项目、不认识前缀不会剥离，DSH 把带前缀模型名原样发给网关 → "not in catalog / model_not_found / 未配密钥"（OmniRoute 侧则因无效 key 返回 401）。
- 修复：注册引擎 `use_prefix` 开关，三个模块改为**原始模型名**注册（DSH 按 provider 路由，显示名带来源标签）；已在 DSH/WorkBuddy 重新注册并实测三个网关全部连通（PONG）。
- 注意：9router 对 omni provider 的对话返回 SSE 流式响应；OmniRoute 曾因 AI Horde 长请求 event loop 卡死，重启即恢复。

## 0+++. 模型目录已恢复并注册（2026-12-05 07:46）

- 之前"9router/OmniRoute 目录空"的根因：API key 无效使 /v1/models 返回 401，被脚本误判为空列表（非真的没有模型）。
- OmniRoute：dashboard 生成一枚本机网关密钥（已脱敏，见本机 config.json）（`/api/keys`），已写入 `omnirouteproxy/config.json`；目录 462 模型。dashboard 密码 CHANGEME。
- 9router：OmniRoute 兼容连接的 apiKey 换成同一真实 key，触发目录同步后 /v1/models 有 467 个 `omni/` 模型；鉴权已关（requireApiKey=false）。
- 三网关模型已全部注册进 DSH（三个独立 provider）与 WorkBuddy（FREellm_ 329 / R9_ 468 / OMNI_ 462 + 原有 20）。改 DSH/WorkBuddy 后需重启相应宿主或在模型选择器刷新。

## 0++. 网关配置已配通（2026-12-05 07:45）

- 三个网关真实转发全部验证回 PONG。
- 9router：`requireApiKey` 已关（登录密码 change-me-9router-local）；新增 openai-compatible 连接指向 OmniRoute（prefix=omni，baseUrl http://127.0.0.1:20229/v1）。注意 9router 的 /v1/models 不列 omni 模型（OmniRoute 目录 API 返回空），需直接指定 `omni/aihorde/koboldcpp/Apertus-v1.5-8B` 这类模型名。
- OmniRoute：已启用 3 个免密钥 provider（aihorde / cloudflare-playground / duckduckgo-web）并同步目录；dashboard 登录密码 CHANGEME（建议改）；duckduckgo-web 需 OMNIROUTE_BROWSER_POOL=on 才能用，aihorde 可直接用。
- 配置改在运行时数据库（9router data/db/data.sqlite、OmniRoute %APPDATA%\omniroute\storage.sqlite），三网关 git 仍 0 改动可 pull。改前备份在 D:\Programs\_backup\*before-authfix/provider-*。

## 0-. 最新变更（2026-12-05 07:30）：OC 摆渡模块已彻底移除

- 用户明确不再需要 OC 摆渡：`ocferry/` 目录（386 MB）已删除，控制台三文件（main.cjs/preload.cjs/index.html）中的 OC 标签、面板、IPC、脚本、dock 按钮全部清除，README 当前能力描述同步移除；语法检查通过、OC 残留 0。
- 下方的「OC 摆渡整合（0.63→0.64）」章节是历史档案，记录当时做过的事，模块现已不存在，勿再按该章节操作。
- 当前控制台板块：网关控制 / Loomy / 天翼池 / WorkBuddy 池 / 模型转发（三网关）/ 对话，共六项。
- 备份：`D:\Programs\_backup\AIReverseProxy-pre-ocferry-removal-20261205-0729`。

## 0. 最新进展（2026-12-05 07:10）：三个模型转发网关桥接

- 新增「模型转发」标签，统一管理 `D:\Programs` 下三个独立网关：freellmapi（:3001）、9router（:20127）、OmniRoute（API :20229）。
- 三个网关项目源码零改动、git 已清理干净（移走本地文档、恢复 tracked 改动、自动生成文件加本地 exclude），可随时 `git pull` 更新。
- 新增 `freellmiproxy/`、`9routerproxy/`、`omnirouteproxy/` 三个桥接模块（各含 config.json/register.py/version.json/README/HANDOFF/CHANGELOG）与共用引擎 `relaylib/register_engine.py`。
- 控制台改造：`electron-ui/main.cjs` 新增 `relay:*` IPC（启停/状态/注册）、`preload.cjs` 暴露 4 个 relay API、`index.html` 加标签+三卡片面板。
- 注册引擎实测通过：DSH 注册 329 个 freellmapi 模型且原有 magpie/loomy/tianyi/wb2api 全保留；卸载精确还原且幂等；WorkBuddy 同理。
- 设计文档见 `docs/superpowers/specs/2026-12-05-relay-bridges-design.md`；备份 `D:\Programs\_backup\AIReverseProxy-pre-relaybridges-20261205-0654`。
- 注意：控制台改动未重新打包便携版，需重新打包后 GUI 生效；命令行注册脚本已可用。


## 1. 整体步骤回顾（实际 vs 计划）

### 起始目标
最初只是要求“启动网关时不再弹出 `http://127.0.0.1:6788/control`，后台执行”。后续围绕图形界面、对话页、登录流程、站点扫描和驱动可用性连续迭代，最终扩展成“让项目自身尽可能独立完成站点扫描、校准、验证和站点管理”。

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
   - 创建桌面启动文件 `%USERPROFILE%\Desktop\AIReverseProxy 控制台.bat`。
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
- 实际项目目录：`D:\Programs\AIReverseProxy`，桌面启动：`%USERPROFILE%\Desktop\AIReverseProxy 控制台.bat`。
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

### v0.33 loomy-bridge 完整功能合并（2026-12-03）

**目标**：把 `D:\Programs\loomy-bridge` 0.09 的完整功能合并进本项目，并按本项目玻璃拟态设计语言重新设计交互界面。改动前备份 `D:\Programs\_backup\AIReverseProxy_20261203_101233_pre_loomy_merge`，清理脚本实为 `D:\Programs\_backup\prune_backups.py`（工作原则中写的 `prune\_backups.py` 不存在）。

**文件搬移**：18 个核心文件复制到 `loomy/`——bridge.py、account_client/constants/crypto/pool/signer、anthropic_adapter、register_models、doctor、config.json、accounts.example.json、version.json、test_bridge/test_pool/test_register_dsh、start.bat、register.bat、README.md。Python 侧路径均基于 `Path(__file__).parent`，搬移后无需改代码；未搬 gui/（被新面板取代）、_debug/_patch 脚本、缓存与日志。

**主进程接线**（main.cjs）：新增 `LOOMY_DIR/CONFIG/LOGS/PYTHON` 常量与 `loomyChild` 引用；`stopAllChildren` 补充递归终止桥接进程。全部通道用 `loomy:` 前缀避免与既有 `gateway:*` 冲突，并以白名单收敛：`loomy:query` 只读 5 端点（health/models/points/account/admin 列表）、`loomy:admin` 管理 8 端点（points/refresh 与账号增删改/续期/重绑/短信），**刻意不含任何消耗积分的对话端点**；另有 start/stop/status/config:get/config:save/register/logs/probe/doctor。`loomy:config:save` 强制 `listen_host=127.0.0.1` 且密钥不可从界面改；写配置前镜像备份到 `D:\Programs\_backup`。preload 暴露 `window.loomy.*` 十一个方法（两端 11/11 对应）。

**界面重设计**（index.html）：左侧导航第二位与底部 dock 新增「Loomy 桥接」（`tabLoomy`，`tabs` 数组同步插入，`show()` 挂 `lbEnter()`）。面板结构 = 状态卡（状态胶囊、启停、刷新、诊断、真实探测、登录态/健康/地址/限流行）+ 三指标卡（可用积分/每日额度/白名单模型）+ 玻璃分段子标签（模型｜积分｜账号｜配置｜日志）+ 底部结果区。模型页为两列能力标签网格与四个注册按钮；账号页是**原 GUI 没有的新界面**（原仅有 API）：池汇总、七列表格（行内续期/标识/重绑/启停/删除）、新增账号表单、短信两步登录。样式全部复用既有 card/row 设计语言，仅新增 `.lb-*` 系列；文案按前端原则收紧，后果说明放按钮 title 与 confirm 对话框。

**产品决策**：退出控制台只杀桥接子进程，**不自动卸载模型注册**——与原 loomy GUI 的 `cleanupOnExit` 相反。理由：本项目是常驻控制台，注册应持久，反复开关不应触发反复注册；卸载改为面板手动按钮（带范围说明的二次确认）。

**验收中发现并修复的两个真实问题**：
1. 5 秒轮询每次顺带打 3 个计数端点（36 次/分钟）打爆上游 20/分钟限流，界面自己把限流刷没——概览改为 60 秒节流（`lbOverviewOnce`），轮询只打不计数的 `/health`；修复后实测余量 16/20。
2. 进入面板时概览失败会记下节流时间戳，紧接着点「启动」时回填被节流挡住，指标卡停在"—"——`lbEnter` 增加 `forceOverview` 参数，启动按钮走 `lbEnter(true)` 强制回填；同时启动成功后刷新当前子页，消除"网关未运行"空态残留。

**验证**：`node --check`（main/preload/package-portable + 提取的内嵌脚本）与 `py_compile` 全过；三个离线自测在新位置 32/32、18/18、16/16；真实启动网关 `/health` 200、正确密钥下 `/v1/models` 与 `/v1/account` 正常（错误密钥被拒，鉴权有效）；CDP 全链路验收：切面板、点启动按钮后状态胶囊「运行中」、登录态已登录、健康正常、4 张模型卡、概览 16,500/5,000/4、限流 16/20、结果区"网关已启动"。

**环境备忘**：本轮 UIA 鼠标注入对 Electron 窗口全部落空（坐标点击、dock、对照按钮均无反应），最终改用 `--remote-debugging-port=9223` + Node 22 内置 WebSocket 走 CDP `Runtime.evaluate` 完成验收；后续 GUI 自动化验收优先走 CDP。当前模型不支持读图，视觉验收以 OCR 文字结构为准，像素级打磨需换图像模型或多轮人工过目。

**打包与隔离**：`package-portable.cjs` 纳入 `loomy/`（排除 `__pycache__`、logs、backups、accounts.json、catalog.cache.json）；`.gitignore` 新增 `/loomy/config.json`、`/loomy/accounts.json`、`/loomy/catalog.cache.json`、`/loomy/logs/`、`/loomy/backups/`——含 local_secret 与密码的文件绝不入库，新环境需自行准备 config.json（本机文件已就位）。

### v0.34 导航收敛与网关控制重构（2026-12-03）

**需求**：导航只保留「网关控制 / Loomy 桥接 / 对话」，其余七版块全部集成进网关控制，并重新设计其布局。改动前备份 `AIReverseProxy_20261203_112254_pre_nav_merge`（今日第 2 份，prune 预览合规）。

**布局设计**：网关控制变成工作台——顶部玻璃分段子标签一行收纳八个子页（概览｜扫描｜配置｜历史｜日志｜构建｜额度｜选择器），概览子页保留原网关操作核心内容（状态/Ping/登录/站点/运行状态行）。选择理由：三板块导航让高频功能一目了然，低频运维功能按原导航顺序收进子标签，与 Loomy 面板的 `lb-seg` 分段控件同构，用户心智统一；每个子页内容量均衡，避免单页超长滚动。

**实现要点**：
- 结构搬移用一次性 Python 脚本完成（`_nav_restructure.py`，已删）：断言式定位七个 section 起止、转为 `<div class="gw-page" id="gwPage-*">`、移入 `gatewayPanel` 内部，原内容包裹为 `gwPage-gateway` 概览子页；dock 收敛为 3 图标；七个导航按钮整行删除。
- **所有子页元素 id 一个未改**（scanUrl/cfgHost/quotaCheck…），既有 JS 绑定零改动照常工作——这是不改 id 策略的直接收益。
- CSS：`.lb-seg/.lb-page` 规则扩展为与 `.gw-seg/.gw-page` 组合选择器，零重复样式。
- JS：顶层 `tabs` 收敛为 `['gateway','loomy','chat']`；新增 `GW_PAGES` 清单与 `gwShow()`（切子页 + 按需刷新配置/日志/选择器数据）；子标签按钮绑定挂在既有绑定循环之后；删除 `show()` 里已失效的 `selectors` 特判（死代码）。
- 页面加载时的初始化调用（loadSites/loadConfig/loadLogs 等）全部保留，与可见性无关。

**验证**：内嵌脚本 `node --check` 通过；结构统计 section 3 开 3 闭、8 个 gw-page 全在 `gatewayPanel` 内无游离、7 个旧按钮 id 零残留；CDP DOM 验收 20 项全绿（导航 3 项、dock 3、tabs 数组、子页切换 scan/config/selectors→gateway、三大板块互斥切换、原控件存在性、无页面错误）；OCR 视觉验收：导航恰 3 项、子标签 8 项横排、概览子页内容完整。

**环境备忘（续）**：窗口重启后 nativeWindowHandle 会变，OCR/截图前必须重新 list_windows 取句柄。

### v0.40 修复 DSH 注册导致 Harness 启动失败（2026-12-03）

**现象**：在 Loomy 桥接面板点「注册到 DeepSeek」后，DeepSeek Harness 启动即退出；`%APPDATA%\@deepseek-ai\dsh-desktop\logs\crash-*.log` 报 `credentials-local: invalid document ... MULTIPLE_DOCS at line 21, column 1`，`credentials` 插件未激活，连带 11 个插件等待失败。

**根因**：`register_models.py` 用 `yaml.safe_dump(secret).strip()` 把 48 位十六进制本地密钥当独立 YAML 文档序列化，PyYAML 对超长裸标量自动换行并补 `...` 文档结束标记；把这两行插进 `.credentials.yaml` 的 `refs` 后，凭据文件变成两个文档，DSH 凭据插件直接拒绝加载。注册前备份（707 字节、22 行）与注册后文件（24 行）的差异证实新增的就是这两行。

**修复**：① `upsert_credential_ref` 改用 `json.dumps(secret, ensure_ascii=False)`，渲染为单行双引号标量，不再产生文档结束符；② 新增 `validate_credentials_document`，落盘前用 `yaml.safe_load_all` 强制校验单文档 + `refs` 中密钥值一致，不满足即拒绝写入；③ 备份文件名按源文件区分 `models-*` / `settings-*` / `credentials-*`，时间戳精确到微秒，避免同秒多次注册互相覆盖；④ 现场修复 `%USERPROFILE%\.dsh\.credentials.yaml`，删除误插入的 `...` 并把引用统一为单行标量（5 个 refs 全部保留），改动前镜像备份 `D:\Programs\_backup\AIReverseProxy_20261203_1229_pre_credentials_fix`。

**验证**：`test_register_dsh.py` 把测试密钥换成 48 位以复现回归，新增凭据结构断言与多文档拒绝路径断言，22/22 全过；现场凭据 `yaml.safe_load_all` 解析为 1 个文档、5 个引用；直接运行 DeepSeek Harness.exe 连续 25 秒未退出、没有产生新的 crash 日志（旧日志停在 12:22:03）。`dsh --profile desktop --dump-config` 不可用是桌面 profile 由 Electron 独占管理，属预期限制，不影响验证结论。另用 `LOOMYBRIDGE_MODELS_JSON` 指向 `~/.workbuddy/models.json` 临时副本，实测 WorkBuddy 注册 30→34 条、卸载 34→30 条且与原始 JSON 逐条一致；该路径走 `json.dump` + 原子替换，不受 YAML 多文档问题影响。

**独立审查后补修**：备份标签保留历史 `models-json-` 前缀（避免与 README 回滚指引不符）；`yaml.YAMLError` 统一转中文提示；注册与卸载都先做单文档校验，旧版遗留 `...` 会明确提示从备份还原；测试密钥修正为真正的 48 位；根 README 的版本号 0.32 同步为 0.40，loomy/README 的账号池与测试数量描述同步；`bridge.py` 三处运行版本字符串同步为 0.10。

### v0.41 注册到 DeepSeek 适配新版 profile 配置（2026-12-03）

**现象**：DSH 启动成功后，再点「注册到 DeepSeek」报 `未找到 %USERPROFILE%\.dsh\settings.yaml`。

**根因**：新版 DSH 的 Settings 插件会把旧 `settings.yaml` 各 section 导入 profile 条目并把原文件改名 `settings.yaml.imported`（官方包文档明确说明配置改动持久化到 active profile 的 Cordis patch）。注册脚本仍硬编码旧单文件路径，迁移后必然找不到。

**修复**：`dsh_settings_path()` 先查旧 `settings.yaml`，缺失时自动改用 `~/.dsh/profiles/desktop/cordis.patch.yml`。新增 `apply_dsh_patch()`：补丁是条目数组，写入 `llm-pi-ai` 条目的 `config.providers.loomy`（displayName/apiKeyEnv/api/baseURL/models），已有条目则合并、没有则追加并保留原注释，卸载只删自己的 provider；每次写前镜像备份并做结构一致性校验。凭据仍走 `.credentials.yaml` refs，沿用 0.40 的单文档防线。`fetch_catalog()` 在网关未启动时回落 `catalog.cache.json`，避免注册因网关临时关闭而失败。

**验证**：`test_register_dsh.py` 扩展为 29/29（新增补丁写入、幂等、卸载保留他人条目、网关离线回落缓存）；真实路径执行注册成功，`cordis.patch.yml` 从 3 条变 4 条，loomy provider 含 4 个模型且指向 `127.0.0.1:17890/v1`，凭据仍是单文档、5 个 refs。注册前备份 `D:\Programs\_backup\cordis-20261203-125405-635892.bak` 与 `credentials-20261203-125405-657446.bak`。**DSH 需重启后才会加载新补丁**；网关已在本轮验证后关闭，使用前从控制台启动。

### v0.42 关闭与卸载的还原行为核查（2026-12-03）

**核查结论**：关闭控制台**不会**还原模型注册——`stopAllChildren()` 只递归终止网关、扫描、Loomy 桥接子进程，`before-quit` 也不调用注册清理。这是 v0.33 起的有意设计：控制台常驻，注册应持久，避免反复开关产生反复注册；卸载按钮才做配置回滚。

**卸载发现的问题与修复**：新版 DSH 补丁原先卸载只删 `loomy` provider，会在我们新建的 `llm-pi-ai` 条目里留下空壳；重复注册时整份 YAML 重写还会丢掉原文件注释。现在新增 `patch_entry_bounds()` 定位条目块：由本脚本独占的条目在注册时按块替换、卸载时按块整条删除，其余原文与注释逐字节保留；条目里有他人 provider 时仍只删自己的 provider。旧版 `settings.yaml` 与凭据继续按行增删。

**验证**：`test_register_dsh.py` 扩为 33/33，新增四项断言——旧版 `settings.yaml` 卸载还原原文、凭据卸载还原原文、WorkBuddy `models.json` 卸载还原原文、新版补丁卸载整块删除且逐字节还原；另有“已有 llm-pi-ai 条目只删自己 provider”的断言。改动前备份 `D:\Programs\_backup\AIReverseProxy_20261203_1258_pre_uninstall_restore`。

### v0.46 修复注册前缀模型执行任务报 400（2026-12-03）

**现象**：在 DSH 选中注入的 `LOOMYBRIDGE_DeepSeek-V4.1-Flash` 执行任务，网关返回 400：`模型 LOOMYBRIDGE_DeepSeek-V4.1-Flash 不在白名单内，允许的模型：spark-x2.6, ...`。

**根因**：注册脚本为避免与宿主既有模型冲突，把注册 ID 写成 `LOOMYBRIDGE_<上游 ID>`；但网关三条入站路径都直接拿请求里的模型名对 `model_whitelist` 校验并把原请求体转发上游，从未剥离前缀。上一轮只修了注册写入侧，没有修请求侧。

**修复**：新增 `REGISTERED_PREFIX` 常量、`upstream_model()` 与 `normalize_model_field()`；在 `/v1/chat/completions`、`/v1/messages`（Anthropic 转换后）、`/v1/embeddings` 与 `/v1/images/generations`（透传）三处入口统一先还原模型 ID，再校验白名单，并就地改写请求体后转发。对话端点原本直接转发读到的原始字节，改为转发还原后序列化的 `upstream_body`，否则校验通过但上游仍收到带前缀的名字；回包模型回落校验同步使用还原后的 ID。

**验证**：`test_bridge.py` 从 32 项增至 37 项，假上游记录实际收到的模型名；新增断言覆盖前缀模型放行、上游收到剥离后的 `spark-x2.6`、无模型回落标记、透传端点与 Anthropic 端点前缀剥离。全部通过；`test_pool.py` 18/18、`test_register_dsh.py` 33/33 未受影响。改动前备份 `D:\Programs\_backup\AIReverseProxy_20261203_1328_pre_prefix_whitelist`。

**版本说明**：本项目同时有并行会话在改界面（CHANGELOG 0.43–0.45），本轮递增后为 0.46；loomy 子模块 0.13。

### v0.47 新增天翼 AI token 池子模块（2026-12-03）

**需求**：用户看到天翼 AI 开放平台 10 亿 Token 活动，希望像 loomy 一样做 token 池模块给 Agent 调用。确认范围为精简版（不接控制台 UI）+ 多 API Key 池。

**调研结论**：天翼走标准 OpenAI 兼容接口 `https://api-maas.teleai.com.cn/v1/chat/completions`，鉴权是控制台生成的 `sk-` API Key，模型 ID `Xing4.1-Preview`（大小写敏感，约 100 万上下文）；没有 loomy 那种桌面登录态、RSA 密码登录、短信登录、HMAC 账号服务与 traceparent 强制头。活动是每账号一份 10 亿 Token 资源包券（非共享池），核销时需关闭“开通后付费”。因此新模块删掉整套账号服务，改为 API Key 池。

**实现**：新建 `tianyi/`，含 `bridge.py`（本地网关、鉴权、限流熔断、脱敏审计、SSE 透传、Anthropic 转换、模型目录三级回落）、`key_pool.py`（多 Key 调度/冷却/自动停用/脱敏视图）、`register_models.py`（WorkBuddy + DSH 注册卸载，沿用 `TIANYI_` 前缀、单文档凭据校验、逐字节还原）、`doctor.py`、`anthropic_adapter.py`、`config.json`、`keys.example.json`、`start.bat`、`register.bat`、`version.json`、`README.md` 与 `test_tianyi.py`。默认端口 17900（避开 loomy 17890），本地密钥 48 位十六进制。

**关键防坑**：注册 ID 为 `TIANYI_Xing4.1-Preview`，所有入站端点（chat / messages）先剥离前缀，再按白名单做大小写规范（`xing4.1-preview` → `Xing4.1-Preview`），并转发改写后序列化的请求体；回包 `model` 不一致写 `model_mismatch` 审计并通过 `X-Tianyi-Model-Mismatch` 头暴露。这一步是 loomy 0.46 的 400 错误复盘，不能省略。

**验证**：`python tianyi/test_tianyi.py` 用本地假上游（18796/18797）21/21 通过：健康检查免鉴权、错误本地密钥/伪造 Host 拒绝、模型目录过滤与大小写规范、带前缀放行、流式/非流式、Anthropic 转换、鉴权失败换 Key 与自动停用、Key 增删改与脱敏、WorkBuddy/DSH 注册卸载逐字节还原。全部 Python 文件 `py_compile` 通过。改动前镜像备份 `D:\Programs\_backup\AIReverseProxy_20261203_150408_pre_tianyi`，prune 预览与执行均无需清理。

**遗留与约束**：当前环境 WorkBuddy Python 3.13 缺 PyYAML，已 `pip install pyyaml` 补齐（注册脚本依赖）；另一个 Python 3.12 环境本来就有 PyYAML 6.0.3。未实际领取/核销天翼资源包，也未填真实 `keys.json`，真机连通性需用户填 Key 后运行 `doctor.py --probe` 验证。未重新打包便携包（遵守项目规则）。

### v0.48 天翼 token 池接入控制台（2026-12-03）

**需求**：用户追问为何没整合到 AIReverseProxy 控制台交互界面。上一轮按“精简版”选择只做了命令行模块，本轮补上图形界面。

**实现**：顶部导航与底部停靠栏从三板块扩为四板块（网关控制 / Loomy 桥接 / 天翼池 / 对话）。`main.cjs` 新增 `TIANYI_DIR/CONFIG/LOGS/PYTHON` 常量、`tianyiChild` 子进程与退出清理；复制 loomy 的启动互斥 + 20×300ms 健康检查轮询 + 失败日志尾部透出模式，失败提示改为 17900 端口。新增 `tianyiReadConfig/tianyiWriteConfig/tianyiAddr/tianyiCall/tianyiReadLogs/tianyiRunning` 与 11 个 IPC：`start/stop/status/query/admin/config:get/config:save/register/logs/probe/doctor`。双白名单严格隔离：`TIANYI_READ_ROUTES` 只有 `/health,/v1/models,/v1/keys,/v1/admin/keys`，`TIANYI_ADMIN_ROUTES` 只有三个 Key 管理端点，**任何消耗 token 的对话端点都不对渲染层开放**。`config:get` 剔除 `local_secret` 与 `keys_file`，`config:save` 强制回填这两个字段并校验端口与白名单非空；审计日志二次过滤 `secret`/`api_key`。

**界面**：`index.html` 复用 `.lb-seg/.lb-page/.lb-table` 样式（子页选择器限定 `#tianyiPanel .lb-page`，避免误切 Loomy 子页）；面板含状态行、三指标、四个子页与结果输出区。Key 池页必须先启动网关才能增删，因为管理走桥接 HTTP 端点；新增密钥经 IPC 直达网关，表单用密码框且成功后立即清空。真实探测与卸载均有二次确认。

**验证**：`node --check` 通过 main.cjs / preload.cjs / 内联脚本；`tianyi/test_tianyi.py` 21/21 复验通过；结构检查四个 tab、四个 dock 按钮、面板与所有控件 ID 均存在。版本 0.47→0.48、tianyi 0.01→0.02（bridge 运行版本串与 config 版本同步）。改动前备份 `D:\Programs\_backup\AIReverseProxy_20261203_152210_pre_tianyi_ui`，prune 预览与执行均无需清理。未重新打包便携包。

**注意**：当前环境尚无真实 `tianyi/keys.json` 与天翼资源包，界面操作需用户先填 Key；打包脚本已包含 `tianyi/` 且排除 `keys.json`，新增面板随包分发。

### v0.49 修复未启动网关时添加 Key 报 ECONNREFUSED（2026-12-03）

**现象**：用户在「天翼池 → Key 池」点添加，返回 `{"error":"connect ECONNREFUSED 127.0.0.1:17900"}`。

**根因**：v0.48 的 Key 增删改走网关 HTTP 管理端点 `/v1/admin/keys/*`，网关未启动则 17900 无监听；这是设计顺序错误——配置密钥本应先于启动网关。

**修复**：`main.cjs` 新增密钥池本地管理：`tianyiKeysPath()` 固定路径为 `tianyi/keys.json`（不信任配置里的 `keys_file`，防任意路径写入）；`tianyiReadKeys()` 兼容裸数组与 `{keys:[...]}` 格式；`tianyiWriteKeys()` 镜像备份到 `D:\Programs\_backup\tianyi-keys-*.json.bak` 后用临时文件原子替换；`tianyiPublicKey()` 只返回后四位。新增四个 IPC：`tianyi:keys:list|add|update|remove`，含名称/长度校验与重名拒绝，网关不在运行也完全可用。原 `/v1/admin/keys/*` 白名单保留但不被界面依赖。

**界面**：`tyLoadKeys()` 改为先读本地列表，再尝试查网关 `/v1/keys` 合并运行统计（按名称匹配，本地字段覆盖运行时字段避免显示过期状态）；网关离线时显示本地启用数并标注「仅本地」。`tyKeyAct()` / `tyKeyCreate()` 改用本地 IPC，成功后提示「重启网关后生效」，密钥输入密码框并在成功后立即清空。

**验证**：新增 `tianyi/test_local_keys.cjs` 回归测试：从 `main.cjs` 抽取密钥池函数与四个 IPC handler 注入模拟 `fs/path/ipcMain`，9 项断言全过——空池列表、网关未启动也能新增、返回值不含完整密钥、明文只落本机文件、重名拒绝、脱敏列表、停用、删除、已有文件写入前镜像备份。过程中发现毫秒级备份名在同一毫秒互相覆盖，已改为“毫秒时间戳 + 4 位随机后缀”。JS 语法、HTML 控件、Python 21 项自测复验通过。版本 0.48→0.49、tianyi 0.02→0.03。备份 `D:\Programs\_backup\AIReverseProxy_20261203_153735_pre_local_key_fix`。

**注意**：密钥文件改动后已运行的网关不会热加载，需重启网关；这是当前设计，界面已明确提示。未重新打包便携包。

### v0.50 对话板块接入已启用桥接模型（2026-12-03）

**需求**：用户指出 loomy 与天翼桥接已启用时，对话板块的模型列表理应直接可选当前桥接模型，并能直接对话。

**实现**：`main.cjs` 新增 `bridgeTarget()` 按 `LOOMYBRIDGE_` / `TIANYI_` 前缀识别目标，新增三个 IPC：`bridge:models` 先探测两个桥接 `/health`，健康则拉各自 `/v1/models` 并转成带前缀的注册 ID（Loomy 显示名加 `Loomy·`，天翼加 `天翼·`）；`bridge:chat` 走非流式 POST，复用 `bridgePost()` 带本地密钥调用；`bridge:stream` 走 SSE，按行解析 `choices[0].delta.content` 并通过既有 `gateway:stream:chunk` 频道推给界面，避免新增订阅通道。非桥接模型返回 400 提示交回主网关。

**界面**：`setChatModels()` 在主网关模型后追加两个 `optgroup`（桥接 · Loomy / 桥接 · 天翼）；`loadModels()` 即使主网关不可达也继续拉桥接模型，并更新 `chatBridgeHint` 状态文字；`chatSend()` 根据前缀选择 `bridgeChat/bridgeStream` 或原 `request/gatewayStream`。Ping 下拉框仍只包含主网关模型，避免把桥接模型误 Ping 到网页站点。`inferSessionSite()` 把两个前缀归入 loomy / tianyi 分组。

**边界**：桥接模型未启动时不进下拉框；上游 Key 与本地密钥全程只在主进程，渲染层拿不到；桥接对话绕开主网关浏览器驱动，因此不写入主网关 `history`，刷新会话列表不会出现这些对话（已在 tianyi README 说明）。

**验证**：main.cjs / preload.cjs / 内联脚本 `node --check` 全过；HTML 无重复 id、五个对话控件齐全、两个 optgroup 文案与三个桥接 API 调用都在；全部 JS/HTML 非空行含中文注释。另用 vm 抽取 `bridgeTarget()` 断言：`LOOMYBRIDGE_` → 17890、`TIANYI_` → 17900、普通模型返回 null 交回主网关，三项全过。Python 21/21、Node 9/9 复验通过。主版本 0.49→0.50，tianyi 子模块未改仍为 0.03。备份 `D:\Programs\_backup\AIReverseProxy_20261203_154729_pre_bridge_chat`。未重新打包。

### v0.51 天翼模型目录补齐到 5 个（2026-12-03）

**现象**：用户反馈天翼平台有 5 个模型，桥接启动后只看到 1 个。

**根因**：`config.json` 白名单原本只有 `Xing4.1-Preview`；且天翼 `/v1/models` 按 API Key 已订阅范围返回，当前 Key 只订阅了活动模型，所以缓存里也只有 1 条。官方文档（首次调用 API / 快速 API 调用）明确列出 4 个模型：`Xing4.0-29B-A4B`、`Xing4.0-29B-Intent`、`TeleChat3-438B-A24B`、`Xing4.1-Preview`；另在搜索结果里出现 `Xing4.0-29B-A4B-Intent` 别名，本轮按 5 个 ID 补齐并标注待确认。

**修复**：白名单扩到 5 个 ID；`BUILTIN_CATALOG` 补齐每个模型的上下文/输出上限/能力标记（Xing4.1 1M/128K，其余 256K/64K）；`refresh_catalog()` 保留上游已订阅模型在前并标 `subscribed:true`，再把白名单里未订阅的已知模型追加进去、显示名加「（未订阅）」并标 `subscribed:false`；缓存和内置回落同样保留订阅状态。`_serve_models()` 输出 `subscribed` 字段，模型卡显示「已订阅/未订阅」标签，对话下拉框沿用带后缀的显示名。

**重要防坑**：未订阅模型调用会返回天翼业务码 `10011053 NO_AUTH_ACCESS_MODEL` / `10011029 MODEL_NOT_IN_PLAN` / `10011047 PLAN_CONTEXT_REQUIRED`。原 `_classify()` 只看 HTTP 403 就判为 Key 失效，会触发换 Key 与冷却；现独立归类 `model_denied`，返回中文开通指引，不换 Key、不清冷却。

**验证**：`test_tianyi.py` 从 21 项扩至 24 项（新增 5 模型合并、订阅标记、`model_denied` 分类），全部通过。主版本 0.50→0.51、tianyi 0.03→0.04。备份 `D:\Programs\_backup\AIReverseProxy_20261203_155715_pre_tianyi_models`。未重新打包。

**待确认**：第五个 ID `Xing4.0-29B-A4B-Intent` 来自搜索结果里的别名，权威专页写的是 `Xing4.0-29B-Intent`；若用户控制台显示的第 5 个模型是别的 ID，只需改 `config.json` 的 `model_whitelist` 即可。

### v0.52 天翼本地用量统计与额度估算（2026-12-03）

**调研结论**：天翼官方 MaaS 文档没有公开余额查询 API；控制台「用量统计」约 15 分钟延迟。10 亿 Token 是每账号一份、核销后 30 天有效的资源包，不是按 Key 每日发放；官方未公布每日 token 上限，公开实测提到约 100 RPM / 200 万 token 每分钟限流。

**实现**：`key_pool.py` 给 `ApiKey` 增加 `tokens_total/tokens_today/prompt_tokens/completion_tokens/cached_tokens/requests_today/day_stamp`，`report_success()` 改为接收 usage 字典并按输入+输出累加，跨自然日重置；统计写入 `keys.json` 的 `stats` 字段，`load()` 同名 Key 保留旧统计。`bridge.py` 的 `_rotate_stream()` 增加 `usage_box` 参数，流结束后把真实使用 Key 的 usage 上报；新增 `GET /v1/usage` 返回总量/今日/剩余估算与口径说明。`config.json` 新增 `package_total_tokens`，默认 1,000,000,000。

**界面**：`main.cjs` 的 `TIANYI_READ_ROUTES` 加入 `/v1/usage`；`index.html` 的 Key 池页新增三张指标卡（今日已用、累计已用、剩余额度估算）与口径提示，网关在线时由 `tyLoadKeys()` 查询并填充。

**边界**：估算只统计经过本桥接的请求，不含其它工具/应用/账号共用额度消耗；不是官方余额，界面明确标注「本地估算，准确余额以天翼控制台为准」。改 `package_total_tokens` 可适配非 10 亿套餐。

**验证**：`test_tianyi.py` 从 24 项扩至 25 项，新增 `/v1/usage` 返回累计/今日/剩余估算与 `source=local_estimate` 断言，全部通过；Node 9/9、JS 语法、HTML 用量控件齐全、中文注释检查全过。版本 0.51→0.52、tianyi 0.04→0.05。备份 `D:\Programs\_backup\AIReverseProxy_20261203_160537_pre_usage_stats`。未重新打包。

### v0.53 按用户提供数据设置用量基线（2026-12-03）

**用户提供**：天翼控制台显示调用总量 263、成功 235、消耗总 Tokens 3818.85 万（即 38,188,500）、平均 622.55 token/次。要求本地按该数据设置池水。

**实现**：`config.json` 新增 `usage_baseline_tokens = 38188500`、`usage_baseline_requests = 263`、`usage_baseline_success_requests = 235`；`/v1/usage` 返回 `baseline_tokens`、`local_tokens`、`used_total`、`requests`、`success_requests`、`remaining_estimate`，`source` 改为 `baseline_plus_local_estimate`。初始剩余 ≈ 961,811,500 token，本地桥接每次成功请求按 usage 继续累加到基线之上。

**界面**：Key 池页三卡改为「今日已用（本地桥接）」「累计已用（含官方基线）」「剩余额度估算」，新增明细行显示官方基线、调用/成功次数与本地新增 token；配置页新增资源包总量与三个基线字段，主进程保存时校验非负。

**口径**：基线是账号级历史总量，不按日分摊；「今日已用」仅本地桥接当天统计。其它工具/应用消耗不会自动进入本地估算，用户需到配置页更新基线。版本 0.52→0.53、tianyi 0.05→0.06。备份 `D:\Programs\_backup\AIReverseProxy_20261203_161435_pre_usage_baseline`。未重新打包。

### v0.54 修复 DSH 注册写错配置文件（2026-12-03）

**现象**：用户启动天翼网关并点「注册到 DeepSeek」后，DSH 模型选择器看不到 TIANYI_ 模型。

**根因**：`~/.dsh/.credentials.yaml` 里已有 `TIANYI_GATEWAY_KEY`，说明注册脚本执行过；但 `~/.dsh/profiles/desktop/cordis.patch.yml` 只有 loomy 与 magpie provider。检查发现 `~/.dsh/settings.yaml` 在注册后又被 DSH 重新生成（16:22），而 `dsh_settings_path()` 只看该文件是否存在，于是把 tianyi provider 写进了这个 DSH 实际不读取的运行时导出文件。`settings.yaml.imported` 仍存在，说明账号早已迁移到新版 profile 布局。

**修复**：两个注册脚本的 `dsh_settings_path()` 改为：有环境变量覆盖优先；否则若 `settings.yaml.imported` 与 `cordis.patch.yml` 同时存在，强制返回 Cordis 补丁；只有没有导入标记时才使用 legacy `settings.yaml`。修复后实测两个脚本的写入路径都指向 `cordis.patch.yml`。

**现场恢复**：用修复后的 `tianyi/register_models.py register --target dsh` 重新注册；`cordis.patch.yml` 已含 `tianyi` provider、baseURL `http://127.0.0.1:17900/v1` 与 5 个 TIANYI_ 模型，凭据引用未变。用户需重启 DSH 才会出现在模型选择器。

**验证**：`loomy/test_register_dsh.py` 33/33、`tianyi/test_tianyi.py` 26/26、`tianyi/test_local_keys.cjs` 9/9 全过；用 PyYAML 解析 `cordis.patch.yml` 确认 `tianyi` provider 含 5 个模型且 baseURL 为 17900。

**版本**：主版本 0.53→0.54，tianyi 0.06→0.07，loomy 0.13→0.14（bridge.py 运行版本字符串同步）。备份 `D:\Programs\_backup\AIReverseProxy_20261203_162605_pre_dsh_path_fix`（含 DSH 三处配置）。未重新打包。

### v0.55 天翼 Key 池新增「最近使用」列（2026-12-03）

**需求**：用户反馈天翼 Key 池表格无法判断当前使用的是哪把 Key（loomy 桥接会显示当前账号，天翼没有类似展示）。

**改动**：`electron-ui/index.html` 的 Key 池表格在「输出 Token」与「最近错误」之间插入「最近使用」列，由新增的 `tyFmtTime()` 把秒级时间戳格式化为本地可读时间；网关在线时数据来自 `/v1/keys` 快照的 `last_used` 字段，离线时显示破折号。空状态 colspan 从 8 改为 9。

**版本**：主版本 0.54→0.55。备份 `D:\Programs\_backup\AIReverseProxy-20261203-1704`。未重新打包。

### v0.56 loomy 端口改为 19876，避开加速器独占（2026-12-04）

**现象**：用户启动 loomy 网关报 `网关启动失败`，控制台 stderr 末尾为 `PermissionError: [WinError 10013] 以一种访问权限不允许的方式做了一个访问套接字的尝试`，发生在 `bridge.py:1108` 的 `ThreadingHTTPServer((host, port), BridgeHandler)` 的 socket bind 阶段。

**根因**：不是 loomy 代码或配置损坏。netstat 显示 `127.0.0.1:17890`（TCP 与 UDP）被 `mihomo.exe`（PID 12476，14:51:30 启动，属 M78 加速器 / NextinAccelerator）独占绑定；mihomo 使用了独占标志，导致其它进程 bind 时报 10013 而非常见的 10048。系统 `excludedportrange` 不含 17890。loomy 当天 12:45–14:46 每 15 分钟均有 `models_listed` 审计日志，说明加速器启动前网关一直正常；14:55 起三次启动都只写到账号池载入与目录刷新就退出，正好卡在 bind。

**端口选型**：用户指定 19876。先用 netstat 确认未占用、netsh 确认不在 TCP/IPv6 排除范围，再用 Python socket 实际 bind+listen 测试通过。

**改动**：`loomy/config.json` 的 `listen_port` 17890→19876；`electron-ui/main.cjs` 四处（loomyAddr 回落端口、启动失败提示文案、模型前缀路由注释、天翼避让说明）与 `electron-ui/index.html` 监听地址展示同步；`README.md`、`loomy/README.md`、`tianyi/config.json`、`tianyi/README.md` 的说明文字同步。所有新增注释保持中文。

**注册恢复**：因宿主脚本探测时网关进程已被 shell 回收，两次注册均走目录缓存回落（缓存有效），但注册地址取自当前配置，结果正确：WorkBuddy `models.json` 中 4 个 LOOMYBRIDGE_ 模型 URL 为 `http://127.0.0.1:19876/v1/chat/completions`，DSH `cordis.patch.yml` 中 loomy provider 的 baseURL 为 `http://127.0.0.1:19876/v1`，两处均无 17890/17891 残留。DSH 需重启才会加载新补丁。

**验证**：以持久化方式启动网关，`audit-20261204.jsonl` 出现 `service_started` port=19876，`netstat` 确认 LISTENING，`/health` 返回 200，`/v1/models` 返回 4 个白名单模型；`test_bridge.py` 全部通过、`test_pool.py` 18/18、`test_register_dsh.py` 33/33，且测试后真实宿主注册仍完好。

**版本与备份**：主版本 0.55→0.56，loomy 0.14→0.15（bridge.py 内 4 处运行版本字符串同步）；`config/version.json` 的 version 更新为 0.56、`loomy/version.json` 的 updated 字段更新为 2026-12-04。改动前镜像备份 `D:\Programs\_backup/AIReverseProxy-pre-port-change-20261204-1458`（含两处宿主配置），`prune_backups.py` 预览无超限。未重新打包。

### v0.58 控制台单实例锁（2026-12-04）

**需求**：用户反馈可以同时启动多个 AIReverseProxy 控制台程序，要求改为只能启动一个，再次启动时提示当前已经启动。

**实现**：`electron-ui/main.cjs` 在 `app.whenReady()` 之前（第 202 行）插入单实例锁逻辑：
- `app.requestSingleInstanceLock()` 请求锁；第二个实例拿不到时用 `dialog.showErrorBox`（同步 API，可在 ready 前调用）弹原生提示「控制台已在运行，本实例自动退出。若窗口未显示：请到任务栏托盘双击图标恢复」，随后 `app.quit()` 直接退出，不创建任何窗口
- 第一个实例拿到锁后监听 `second-instance` 事件，收到第二个实例启动通知时调用已有的 `showWindow()`，把窗口从托盘恢复并聚焦到前台——用户双击第二次时已有窗口会亮起来，体验连贯
- `dialog` 已在文件顶部解构导入，无需额外 require

**修复高危回归（子代理实证发现）**：第二个实例锁失败退出时，其 `before-quit` → `stopAllChildren()` 的兜底 `taskkill /IM AIReverseProxy.exe` 会按进程名误杀第一个实例正在运行的网关。修复：新增模块级标记 `spawnedAnyChild`（第 38 行），5 个 spawn 点（scanner 342、gateway 377/562、loomy 953、tianyi 1223）置位，兜底 taskkill 改为仅在本实例启动过子进程时执行；正常退出清理路径保持有效。复审 PASS。

**注意**：源码改动需重新打包便携版后才生效（`tools/package-portable.cjs` 会把 `electron-ui/` 复制进包）。根目录的 `AIReverseProxy 控制台.exe` 是旧打包产物。

**版本与备份**：主版本 0.56→0.58。改动前镜像备份 `D:\Programs\_backup\AIReverseProxy-pre-single-instance-20261204-1518`（含 git HEAD 版与改动后版两份 main.cjs）。未重新打包。

### v0.59 天翼已订阅模型上下文长度纠正（2026-12-04）

**现象**：用户反馈天翼模型「长上下文好像不对」——官方文档说 Xing4.1-Preview 支持 1M 上下文，但控制台显示 `110.7K/262.1K`（约 42%），对话中途就被截断。

**根因**：天翼上游 `/v1/models` 返回的模型行**不携带 context_length 字段**，桥接的目录合并逻辑对已订阅模型直接用 `setdefault("context_length", 262144)` 按 256K 补齐；而内置目录 `BUILTIN_CATALOG` 里明明有 `Xing4.1-Preview` 的准确值 1000000，但原逻辑只对**未订阅**模型使用内置值，已订阅模型拿不到纠正。

**修复**：`tianyi/bridge.py` 的目录合并循环改为两段——未订阅模型照旧补录（带「未订阅」后缀）；已订阅模型若拿到缺省 262144 且内置目录有更准确值，则用内置值覆盖。新增 `match` 查找与 `elif` 纠正分支，各行带中文注释。

**验证**：重启天翼网关后实测 `/v1/models`：`Xing4.1-Preview` 显示 1000000（1M），其余三个已订阅模型保持 262144，未订阅别名保持 256K；`test_tianyi.py` 26/26、`test_local_keys.cjs` 9/9 全过。

**版本与备份**：主版本 0.58→0.59，tianyi 0.07→0.08。备份 `D:\Programs\_backup/AIReverseProxy-pre-tianyi-ctxfix-20261204-1535`（tianyi/bridge.py）。未重新打包（控制台从源码目录实时加载，改动即时生效）。

### v0.60 loomy 对话挂死排查与上游超时兜底（2026-12-04）

**现象**：用户反馈 loomy 对话卡死，客户端报 `pi-ai stream idle timeout after 300000ms`，模型选择显示 tianyi/TIANYI_Xing4.1-Preview → loomy/LOOMYBRIDGE_qwen3.8-flash。

**排查过程与结论**（决定性证据链）：
1. loomy 网关管理端点（/health、/v1/models、/v1/admin/accounts）全部正常秒回，账号池健康、会话有效（12 天）——排除本地网关与凭据问题
2. 用裸 http.client（不经过任何代理）精确复刻桥接的带鉴权请求：POST /api/v1/chat/completions 30 秒无响应（TimeoutError on read）
3. 同一 token 打 GET /api/v1/models → HTTP 200 耗时 0.27s——**token 有效，是对话端点本身挂死**
4. 换白名单全部模型（spark-x2.6、qwen3.5-flash、qwen3.8-flash）流式/非流式均挂死——非单模型问题
5. 审计日志最后一次成功对话为 2026-12-03 18:16（DeepSeek-V4.1-Flash），昨天傍晚上游已开始连续 503，今日彻底静默
6. 系统代理 ProxyEnable=0，裸连接不走代理——排除本机代理劫持

**结论**：讯飞 Loomy 上游对话服务故障（昨天 503 抖动 → 今天静默挂起），非本地代码/配置问题，本地无法修复，只能等待上游恢复。

**配套改动**（让故障期的体验从"干等 5 分钟+空响应"变成"60 秒明确报错"）：
- `loomy/config.json`：request_timeout_seconds 300→60（socket 超时按每次读操作计，流式输出中不受影响，只杀静默挂起的连接）
- `loomy/bridge.py`：`_rotate_stream` 首块超时/流中途断连转 504 错误块并记 `chat_upstream_timeout` 审计日志；`_rotate_call` 补 504 回复。此前 TimeoutError 会掀翻处理器线程导致客户端拿空响应且无日志
- 实测：非流式对话 60.2s 返回 `{"error": "上游无响应（TimeoutError），请稍后重试"}`，审计日志记录 504 与耗时

**上游恢复后的自愈**：熔断器在连续 5 次失败后开启，快速返回 503 而非挂起；上游恢复后一次成功即清零熔断。

**版本与备份**：主版本 0.59→0.60，loomy 0.15→0.16。备份 `D://Programs//_backup//AIReverseProxy-pre-loomy-timeout-20261204-1610`。未重新打包。

### v0.61 首块超时与常规超时拆分（2026-12-04，v0.60 精化）

**背景**：v0.60 把 request_timeout_seconds 降到 60s 后，代码 review 发现高危点——socket 超时按每次读操作计，**等待首块的第一次读也受 60s 约束**；而审计日志显示成功流式请求总耗时 133~236s（DeepSeek-V4.1-Flash），reasoning 模型长思考的首 token 延迟可达数十秒，60s 会误杀正常慢响应。

**改动**（`loomy/bridge.py` + `loomy/config.json`）：
- `UpstreamClient` 新增 `first_timeout`（读 `first_chunk_timeout_seconds`，默认 180s）；`_connect(timeout)` 支持独立超时建连
- `stream_chat` 用首块超时建连；SSE 循环里首块（含空行）到达后 `conn.settimeout(self.timeout)` 切换为常规空闲超时——首块给 180s，块间空闲 60s
- config 新增 `first_chunk_timeout_seconds: 180`；`request_timeout_seconds` 描述改为"块间空闲读超时"（修正 v0.60 的不准确表述）
- 三处上游异常捕获补 `ssl.SSLError`（上游 TLS abrupt close 也能转 504，不穿透掀翻处理器线程）

**代价与权衡**：上游故障期对话请求现在等 180s 才返回 504（原来 60s）——这是保护 reasoning 模型慢首块的代价；熔断器 5 次失败后照样开启，行为不变。若上游恢复后仍有首块 >180s 的模型，调高该字段即可。

**验证**：UpstreamClient 双阈值装载实测 60/180；网关重启健康 200、模型目录 4 条；编译通过。

**版本**：主版本 0.60→0.61，loomy 0.16→0.17。备份沿用 `D://Programs//_backup//AIReverseProxy-pre-loomy-timeout-20261204-1610`。未重新打包。

### v0.62 天翼额度估算随 Key 数放大（2026-12-04）

**现象**：用户反馈天翼池已加到两个账号，但「剩余额度估算」数值没有增加。

**根因**：`_serve_usage` 的估算公式 `剩余 = package_total_tokens − 官方基线 − 本地累计`，其中 `package_total_tokens`（10 亿）被当作全局总量。而天翼的资源包是**账号级**的（每账号一份 10 亿），两个账号应为 20 亿——公式没按启用 Key 数放大，所以加 Key 后估算纹丝不动。

**修复**（`tianyi/bridge.py`）：
- `enabled_count = len([k for k in ctx["pool"].keys if k.enabled])` 统计启用 Key 数
- `total = per_account × max(enabled_count, 1)`，其中 `per_account` 读 `package_total_tokens`（改义为单账号总量）
- 响应新增 `package_per_account` 字段；note 说明更新为「资源包按账号计，总量随启用 Key 数放大」
- `tianyi/config.json` 字段描述、`electron-ui/index.html` 配置页标签（「资源包总量 Token」→「单账号资源包总量 Token」）同步

**验证**：实测 `/v1/usage`：单账号 10 亿、估算总量 20 亿（×2 启用 Key）、剩余估算 1929203255；`test_tianyi.py` 26/26、`test_local_keys.cjs` 9/9 全过。旧进程（PID 27004，17:09 启动的旧代码）已终止。

**注意**：`package_total_tokens` 字段语义改为「单账号总量」——若用户改套餐，只需改这一处，估算自动跟随 Key 数。

**版本**：主版本 0.61→0.62，tianyi 0.07→0.08。备份 `D://Programs//_backup//AIReverseProxy-pre-tianyi-quota-20261204-1630`。未重新打包。


---

## WorkBuddy 池整合（2026-12-05，主版本 0.62→0.63）

**目标**：把 `D:\Programs\workbuddy2api-panel`（腾讯 CodeBuddy 多账号 OpenAI 兼容网关，Go 单文件 + 内嵌 Web 面板）整合进 AIReverseProxy 控制台，作为与 Loomy、天翼池并列的第五板块。

**做法**：
- 新建 `workbuddy/` 目录，复制源码（排除 `.git`，28 MB → 8.6 MB）；Go 1.27.4 经 winget 安装后编译出 `workbuddy.exe`（23 MB）
- `config.json` 首版：监听 `127.0.0.1:7864`（避让 6788/19876/17900）、随机 `api_key`、`auth_dir` 指向模块内 `data/auths`（实测确认 `auth_dir` 相对路径基于 workbuddy 目录生效）
- 控制台接入：`main.cjs` 新增 `wb2api:*` IPC 段（启停/状态/查询/配置白名单/注册/日志/诊断，`stopAllChildren` 追加清理）；`preload.cjs` 暴露 10 通道；`index.html` 新增标签按钮、停靠栏 ◈、`wb2apiPanel`（账号/模型/配置/日志四子页）
- 桥接对话路由：`bridgeTarget` 增加 `WB2API_` 前缀并剥前缀转发（宿主注册带前缀、网关只认裸名）；`bridge:models` 与对话下拉框新增「桥接 · WorkBuddy」分组
- 模块自建：`register_models.py`（双宿主注册，`WB2API_` 前缀）、`dsh_apply.py`（Cordis 补丁与旧 settings.yaml 双兼容）、`doctor.py`（只读诊断）、`start.bat` / `register.bat`、`INTEGRATED.md`（接入与上游升级流程）
- `.gitignore` 追加 workbuddy 密钥与运行时数据排除项（`*.exe` 已全局覆盖二进制）

**验证**：网关实测启动 `/healthz` 200（service=workbuddy2api）、`/v1/models` 正常、`/panel/api/overview` 字段确认（total/healthy/cooling/accounts/sticky_sessions）；`node --check` 主进程、preload、内联脚本三处语法全过；`python -c "import yaml"` 确认注册脚本依赖可用。

**版本**：主版本 0.62→0.63，workbuddy 模块 0.01。备份见 `D:\Programs\_backup`（本轮整合首版）。未重新打包。


---

## OC 摆渡整合（2026-12-05，主版本 0.63→0.64）

**目标**：把 `D:\Programs\RuiC-oc-ferry`（OpenCode 免费模型摆渡，Node ESM 服务 + Electron 托盘界面）整合进控制台，作为与 WorkBuddy 池并列的第六板块，流程同 workbuddy。

**做法**：
- 新建 `ocferry/` 目录，复制源码（排除 `.git`），`npm install` 装依赖（105 MB，node_modules 随模块分发）
- 服务 `node src/main.js`：监听 127.0.0.1:41980，数据目录经 `FERRY_DATA_DIR` 固定为模块内 `data/`（运行时、密钥、判定缓存自包含）；首启下载隔离 OpenCode 运行时（实测 52 MB），判定缓存后重启基本秒开
- 控制台接入：`main.cjs` 新增 `ocferry:*` IPC 段（启停 60 秒轮询、状态相位、模型清单），`stopAllChildren` 追加清理；`preload.cjs` 4 通道；`index.html` 新增标签、停靠栏 ◆、面板（状态胶囊/启动阶段/免费模型清单）
- 模块配套：`version.json`（0.01）、`start.bat`；`.gitignore` 追加 `/ocferry/data/` 与 `/ocferry/node_modules/`

**踩坑**：
- MSYS 的 `/d/` 路径 Node 不认（`fs.mkdir` 当相对路径落到 `D:\d\...`）——主进程一律用 `path.join` 生成 Windows 风格路径；实测确认
- 不带 `FERRY_DATA_DIR` 启动会落到 AppData 默认目录并生成另一把密钥，界面鉴权全失败——主进程 spawn 时强制注入该变量
- ferry 的 `/health` 在就绪后要求鉴权（启动阶段不要求），主进程 `ocferryCall` 始终带密钥，无此问题

**验证**：实测启动、`/health`（starting → ready 相位）、`/v1/models`（OC · Flint 40B Free）正常；`node --check` 三处语法与 div 标签配对（297/297）全过。

**版本**：主版本 0.63→0.64，ocferry 模块 0.01。备份见 `D:\Programs\_backup`。未重新打包。

---

## 模块独立版本记录（2026-12-05，文档规范）

四个桥接模块各建 `CHANGELOG.md`：`loomy/`（0.09→0.17 关键节点）、`tianyi/`（0.01→0.08 全量）、`workbuddy/`（整合首版 + 三轮修复）、`ocferry/`（整合首版 + 注册按钮增强）。头部标注模块目录与当前版本（version.json 叠加 0.01）；loomy/tianyi 从主日志提取，注明完整历史仍见主 CHANGELOG。README 目录结构同步。

## 连接信息卡片（2026-12-05，v0.77）

四个桥接板块面板顶部新增「连接信息」卡片，展示 Base URL、API Key 与模型前缀说明，供复制给其他 Agent 项目接入：

- Loomy：`http://127.0.0.1:19876/v1` + `loomy/config.json` 的 `local_secret`，前缀 `LOOMYBRIDGE_`
- 天翼池：`http://127.0.0.1:17900/v1` + `tianyi/config.json` 的 `local_secret`，前缀 `TIANYI_`
- WorkBuddy 池：`http://127.0.0.1:7864/v1` + `workbuddy/config.json` 的 `api_key`，前缀 `WB2API_`
- 模型转发：三个网关各自展示（freellmiproxy :3001 / 9routerproxy :20127 / omnirouteproxy :20229），密钥取自各模块 `config.json` 的 `local_secret`，前缀 `FREellm_` / `R9_` / `OMNI_`

实现：`main.cjs` 新增 `loomy:conn` / `tianyi:conn` / `wb2api:conn` / `relay:conn` 四个 IPC（只读本机配置组装 URL 与密钥），`preload.cjs` 同步暴露，`index.html` 加卡片、复制按钮（Clipboard API + execCommand 兜底）与「复制全部」，四个 enter 函数进入面板时自动刷新。三处语法检查、div 配对（316/316）、元素 ID 与通道三端对齐校验全过。备份 `D:\Programs\_backup\AIReverseProxy-pre-conninfo-20261205-1449`。

## 连接信息卡片修通（2026-12-05，v0.78）

用户实测「输入框空、复制无内容」，两轮修复打通：

1. **v0.77 首版失败根因**：值靠 4 个 IPC（loomy/tianyi/wb2api/relay:conn）动态拉取回填，渲染层拉取链路静默失败（try/catch 吞错）→ 输入框恒空 → 复制空串无效。
2. **v0.78 修法（用户拍板「就填个数值」）**：12 个输入框直接静态写入各网关 Base URL 与本机密钥（已脱敏，见本机各模块 config.json），删掉 fillConn/loadXxxConn 全套动态拉取；15 个复制按钮改**行内 onclick**（copyFrom/copyAll），复制走主进程 `clipboard:write` IPC（不依赖页面用户手势，background 派发也能成）。实测：按钮反馈「已复制」、剪贴板拿到两行完整值。
3. **调试期踩坑**：工具会话环境变量 `ELECTRON_RUN_AS_NODE=1` 污染——electron.exe 被跑成纯 Node，一切 Electron 参数报 `bad option`、进程秒退；启动前 `$env:ELECTRON_RUN_AS_NODE=''` 即可（桌面快捷方式不受影响）。CDP（--remote-debugging-port=9333）诊断期间可用，清变量后才能起。
4. 备份：`D:\Programs\_backup\AIReverseProxy-pre-staticval-20261205-1518`（本轮改前）。天翼网关已恢复运行（health ok / 2 keys）。

## 项目瘦身（2026-12-05，v0.78→0.79，5.5G→146M）

用户要求「不影响现有功能的前提下把 5G 多的项目砍到 200M 以内」。实测起点 5.5G，终点 **146M**，功能复验全过。

### 四层处理

1. **git 垃圾对象（813M→816K）**
   `.git/objects` 的 pack 有 944MB 不可达大 blob（三个 160MB 级 portable zip、便携包暂存副本），而 5 个提交的实际源码只有 1.8MB。`git gc --prune=now` 清完，`git fsck` 通过。

2. **可再生产物（约 2.3G）**
   - `dist/release/` 1.4G：打包暂存目录 + v0.18/v0.19/v0.23 三个 portable zip
   - `target/` 413M、`tools/desktop-launcher/target/`：Rust 构建产物
   - `dist/electron-ui/`：106KB 过期副本（活的是源码 `electron-ui/` 224KB）
   - `backups/`：15 个与本项目无关的 cordis 备份
   - 根目录 `_cdp_switch.js`、`_cdp_acct.js`：一次性调试脚本，零引用
   - `__pycache__/`

3. **浏览器 profile 缓存（2.3G→89M）**
   9 个站点 profile，登录态只占 64MB，其余全是 Edge 组件缓存（`component_crx_cache` 645M、`ProvenanceData` 506M、`Crashpad` 111M、`BrowserMetrics` 96M、`Edge Entity Extraction` 142M、`Edge Wallet` 73M…）和网页缓存（`Default/Cache`+`Code Cache`）。按黑名单精确删除 1084 项，**9 个 profile 的登录态逐一核验完好**（Cookies / Login Data / Local Storage / Session Storage / IndexedDB / Local State 全在）。

4. **根治缓存再生（关键）**
   实测启动一次网关 `dist` 就涨 **68M**——Edge 每次运行重新写缓存，删了还会长，不根治必然反弹超 200M。两处修复：
   - `cjs/lib/driver-core.cjs` 与 `cjs/deepseek-driver.cjs` 启动参数加 `--disk-cache-dir=%TEMP%\AIReverseProxy-cache\<site>` + `--disk-cache-size=10MB` + `--media-cache-size=10MB`，磁盘缓存挪出项目
   - 两处驱动启动前清掉 `BrowserMetrics-spare.pma`、`Crashpad`、`ShaderCache`、`GrShaderCache`、`GPUPersistentCache` 等可再生遥测文件（**只删缓存类，绝不碰登录态**）

   复测：启动网关跑一轮 `dist` 只 +4M（运行期瞬时占用，下次启动前清除），temp 侧 6.9M。

### 功能复验（全过）

- `AIReverseProxy.exe --help / init / clean` 正常
- `/health` → `{"ok":true}`；`/status` → 驱动 running、site=tencent
- `/v1/models` → 拉到 tencent 模型列表；`/config` `/queue` `/history` 均正常
- 18 个 cjs 驱动 `node --check` 全过
- Electron 控制台正常启动

### 踩坑

- 工具会话环境带 `ELECTRON_RUN_AS_NODE=1`，直跑 electron.exe 会报 `Cannot find module 'electron'` 或 `bad option: --disable-gpu`。启动器源码里已 `env_remove` 掉该变量，**用户双击 `AIReverseProxy 控制台.exe` 不受影响**，这是工具环境的限制不是项目问题。
- Read 工具显示的 `data\\profiles\\` 是转义显示，文件里实际是单反斜杠，直接拿显示值当 old_string 会匹配失败。

### 启动方式与 dist 的关系（用户问）

`AIReverseProxy 控制台.exe` → 找 `D:\Programs\AIReverseProxy\electron-ui` → 找 `D:\Programs\electron\electron.exe`（项目外）→ 启动 `main.cjs`，其中 `DIST = ROOT/dist`，所以 **dist 必须留**：`AIReverseProxy.exe`（网关）、`config.json`、`config\site-overrides.json`、`data\profiles\`（登录态）、`data\history` 等。`dist\release\` 与 `dist\electron-ui\` 是产物/副本，可删。

## 备份路径全局纠错（2026-12-05，v0.79→0.80）

### 背景

用户多次指出：自动备份根目录是 `D:\Programs\_backup`（Programs 后**一个反斜杠 + 下划线**再接 backup），而项目里长期写成 `D:\Programs_backup`——下划线跑到了 Programs 后面，等于多出一个与项目无关的同级目录。工具每次按错误写法创建备份，都会真的建出 `D:\Programs_backup` 并把镜像丢进去，正确目录里反而缺文件。

### 已改位置

| 位置 | 原写法 | 处数 |
| --- | --- | --- |
| `electron-ui/main.cjs` | 三处 `backupRoot` 缺省值与三处错误提示文案里的错误写法（Programs 后缺下划线） | 6 |
| `loomy/register_models.py` | `BACKUP_DIR` 缺省值 + 2 处凭据还原提示 | 3 |
| `tianyi/register_models.py` | 同上 | 3 |
| `workbuddy/register_models.py` | `BACKUP_DIR` 缺省值 + `backup_root` | 2 |
| `workbuddy/dsh_apply.py` | `BACKUP_DIR` 缺省值 | 1 |
| `loomy/README.md` | 文档中的备份目录说明 | 4 |
| `tianyi/README.md` | 文档中的备份目录说明 | 1 |
| `workbuddy/INTEGRATED.md` | 文档中的备份目录说明 | 1 |

改后全部为 `D:\Programs\_backup`（Python 源码里写成 `r"D:\Programs\_backup"`，提示文案里写成 `D://Programs//_backup` 以避免 `\_` 非法转义告警）。

### 目录收拾

- 误建目录 `D:\Programs_backup` 里已有的两份备份 `AIReverseProxy-pre-conninfo-20261205-1449`、`AIReverseProxy-pre-staticval-20261205-1518` 已整体 `mv` 回 `D:\Programs\_backup`，两份都完整（前者 437K 含 CHANGELOG.md / electron-ui / version.json，后者含 electron-ui）。
- 迁移完成后误建目录为空，已 `rmdir` 删除。

### 验证

- `python -m py_compile` 四个脚本：通过，且用 `-W error::SyntaxWarning` 复验无 `\_` 非法转义
- `node --check electron-ui/main.cjs`：通过
- 运行时读取：`workbuddy/register_models.py` 的 `BACKUP_DIR` 打印 `D:\Programs\_backup`（loomy/tianyi/dsh_apply 因缺 `pyyaml` 无法导入，只做了源码级 grep 校验）
- 全项目 grep `Programs_backup`：0 命中
- `prune_backups.py` 预览：AIReverseProxy 3 份、TzFilm 2 份，无超限

### 教训（写进全局记忆）

路径里的下划线位置是极易出错的点。今后写 `D:\Programs\_backup` 时，"Programs" 与 "_backup" 之间必须是 **反斜杠 + 下划线**；把这条写进了 `~/.workbuddy/user-*/MEMORY.md`，每次建备份前先自检。用 Python 批量改写时也别用 sed（反斜杠会被 shell 吃掉），直接写脚本用 `str.replace` / `re.subn` 更可靠。

---

## v0.81 · 2026-12-05 · 修复 DSH 启动崩溃 + 本地模型独立成板块

### 1. DSH 启动崩溃（根因修复）

**现象**：DSH 启动即崩溃，日志 `crash-2026-12-05T12-23-42-889Z-host.log` 报：

```
DesktopHostFatalError: dsh: startup failed: 1 required plugin did not activate
  credentials  →  @deepseek-ai/dsh-credentials-local
  Error: credentials-local: the value for "MAYA_GATEWAY_KEY" in %USERPROFILE%/.dsh/.credentials.yaml is empty; remove the key instead
      at parseRefs (.../dsh-credentials-local/lib/index.js:200:33)
```

**根因链**：
1. `localmodels/config.json` 里 strata / maya 两个网关的 `local_secret` 都是空字符串 `""`；
2. `relaylib/register_engine.py` 的 `apply_dsh()` 无条件把 `local_secret` 写进 `.credentials.yaml` 的 `refs`；
3. DSH 的 `parseRefs()` 有硬校验：`refs` 的值必须是非空字符串，否则抛错 → `credentials` 插件激活失败 → 17 个依赖它的插件全部阻塞 → 宿主致命退出。

**修复三处**：
- `~/.dsh/.credentials.yaml`：`MAYA_GATEWAY_KEY` / `STRATA_GATEWAY_KEY` 由空串改为固定占位密钥；
- `localmodels/config.json`：两个网关的 `local_secret` 填上占位密钥（并清掉之前误写造成的重复键）；
- `relaylib/register_engine.py`：
  - `apply_dsh()` 增加分支：`local_secret` 为空时**移除**该引用行，而不是写入空值；
  - `dsh_provider_dict()` 增加判断：只有密钥非空时才输出 `apiKeyEnv`。

**为什么必须留占位密钥而不是彻底删掉 `apiKeyEnv`**：
DSH 走 pi-ai 的 OpenAI 兼容实现，`getClientApiKey()` 在既没有 apiKey、又没有 `authorization` 头时直接 `throw new Error("No API key for provider: ...")`。两个本地网关本身不校验密钥（`curl` 带不带 Bearer 都返回 200），但宿主侧链路要求必须有一个非空值，所以各用一个固定占位串。

**验证**：
- 直接调用 DSH 自己的 `parseCredentialsDocument()` 解析真实文件：成功，`refs` 13 条全部为非空字符串，`ignoredKeys` 为 0 —— 原先抛错的那一行已不再触发；
- `curl` 带占位密钥打 Maya `/v1/chat/completions`：正常返回补全内容；
- 修复后 DSH 启动不再产生新的 crash 日志（本沙箱环境无法拉起 DSH 图形进程，故以解析模块 + 日志增量双重验证）。

### 2. 本地模型独立成顶级导航板块

**改动前**：Strata / Maya 只是「模型转发」面板里的第 4 张卡片，混在 FreeLLM / 9Router / OmniRoute 之间。

**改动后**：新增顶级导航「本地模型」（`#localPanel`），布局对齐 Loomy / 天翼池：

- **顶部总控卡**：网关服务状态胶囊（全部在线 / 部分在线 / 离线）+「启动全部 / 停止全部 / 刷新状态 / 打开设置」，下方一行网关明细（`Strata:47831 在线 · 模型 N  ·  Maya:8080 离线`）；
- **三列指标卡**：在线网关（`1 / 2`）、模型总数、已注册到宿主；
- **三个子页**（分段胶囊）：
  - 模型：刷新目录 / 注册到 WorkBuddy / 注册到 DeepSeek / 卸载桥接模型，模型以卡片网格展示（ID、显示名、「网关 · 已注册/未注册」）；
  - 连接：Strata 与 Maya 各自的 Base URL + 占位密钥，逐项复制；
  - 配置：`localmodels/config.json` 的只读视图，每个网关一个独立区块，字段（监听地址 / 模型前缀 / 本地密钥脱敏 / 配置键名 / 启动命令）各占一行。
- 停靠栏新增 `▦` 图标，`tabs` 数组插入 `'local'`（位于 `wb2api` 与 `relay` 之间），切换时调用 `lcEnter()`。
- 「模型转发」面板同步瘦身：移除本地模型卡片与 Strata/Maya 连接信息行，只留三个网关。

### 3. 新增两个 IPC 通道

| 通道 | 作用 | 说明 |
|---|---|---|
| `relay:models` | 按网关分组返回模型目录，带 `registered` 标记 | 返回的 `id` 按 `use_prefix` 决定是否拼前缀，与注册脚本保持同一口径；`registered` 通过解析 `cordis.patch.yml` 里 `llm-pi-ai` 条目的 `models[].id` 判定，不做字符串包含匹配（避免说明文字误判） |
| `local:config` | 返回 `localmodels` 脱敏配置视图 | 只回传首尾各 4 位的脱敏密钥，绝不回传密钥本体 |

preload 对应新增 `relayModels` / `localConfig`。

### 4. 注册链路实测

| 宿主 | 结果 |
|---|---|
| DSH | 两个 provider 各写入 1 条模型：`localmodels-strata` → `qwen4-35b-a3b-compact`（ctx 131072 / max 32768，baseURL 47831）；`localmodels-maya` → `inkling-2-mini`（ctx 65536 / max 32768，baseURL 8080）；`apiKeyEnv` 分别指向 `STRATA_GATEWAY_KEY` / `MAYA_GATEWAY_KEY` |
| WorkBuddy | `models.json` 共 47 条，其中本模块 2 条：`Strata·qwen4-35b-a3b-compact`、`Maya·inkling-2-mini`，`apiKey` 与 `url` 正确 |

### 5. 验证记录

- `node --check`：`main.cjs`、`preload.cjs` 通过；页面脚本（提取后）通过
- CDP 实测（`--remote-debugging-port=9333`）：导航含 8 个按钮且 `#localPanel` 存在；本地模型面板显示「部分在线 / 1 / 2 / 模型 1 / 已注册」；模型卡片 `inkling-2-mini · Maya · 已注册`；配置页 2 个区块 10 行字段；转发面板 3 个状态灯正常；**全程无运行时异常**
- 界面截图存档：`D:/Programs/_backup/_ui_final_local.png`、`_ui_cfg2.png`、`_ui_conn.png`、`_ui_relay.png`
- 备份：`D:/Programs/_backup/AIReverseProxy-pre-localtab-20261205-2031`、`credentials-20261205-202728.bak`、`cordis-pre-mayafix-20261205-202728.bak`，及注册脚本自动生成的历次 cordis / config / models-json 镜像备份

### 6. 教训

- 宿主配置里「空值」和「缺键」语义完全不同：DSH 宁可缺键也不能有空值。任何写 `refs` 的脚本都必须先判空。
- 空密钥不等于无鉴权：网关不校验，不代表宿主侧协议栈能接受无密钥，排查时要分清这两层。
- 界面显示的模型 ID 必须与注册脚本的 `use_prefix` 逻辑同源，否则用户看到的和宿主里存的会不一致。


---

## v0.82 · 2026-12-05 · Strata 状态三态化（端口冲突保持错开使用）

### 背景

用户追问 Strata 为什么不工作。查清 Strata 的实际架构后发现：**47831 与 8080 是两套东西**。

| 角色 | 端口 | 说明 |
|---|---|---|
| Strata 桌面外壳（`strata-desktop.exe`） | **47831** | 就是用户给的 base url。`host/server/index.mjs` 自己实现 `/v1/models`、`/v1/chat/completions`，转发给已加载的模型实例 |
| 模型引擎（`strata-q4-lite.exe`） | **8080**（来自模型运行配置） | 实际跑推理的进程 |

### 关键代码事实（`host/server/index.mjs:2872`）

```js
async function routeInference(req, res, path, method, via) {
  if (native.state().instances.length) {          // ← 有实例才走原生分支
    if (path === '/v1/models' && method === 'GET')
      return json(res, 200, { object: 'list', data: nativeModelEntries(...) });
```

即：**外壳起来但没加载模型时，`/v1/models` 返回空数组**，不是异常。这正是「47831 通了但没模型」的原因。

### 端口冲突（经用户确认：保留现状，两个错开使用）

Strata 两个模型运行配置（`%USERPROFILE%/AppData/Local/Strata/install/strata-*.json`）里 `"port": 8080`，与 Maya 的 8080 重叠。当前 8080 由 Maya 占用（`--engine maya --config maya-inkling-2-mini.json`）。**两者不能同时跑**，用户选择错开使用，不改端口。

### 为什么没有自动加载

逐一试过全部程序化入口，均不可行：

- `POST /api/models/<id>/load` → 409「Strata runs models only on its own engine」，该端点只服务 Strata 自带 GGUF 模型库
- `POST /api/runtime/load` → 409，`models.REAL === true` 时平台明确拒绝
- 读 `native-control.mjs:1429` 的对外导出对象：只有 `plan` / `save` / `unload` / `settings` 等，**没有 load**

加载必须由 GUI 的「Apply settings and load」触发。结论已如实告知用户。

### 本次改动

1. `electron-ui/main.cjs` · `relayProbeOne()` / `relayProbe()`：新增 `loaded` 字段，区分「HTTP 可达」与「真的加载了模型」；`parts[]` 透传 `loaded`。
2. `electron-ui/index.html` · 新增 `lcGwState()`：三态描述 `离线` / `服务在跑 · 未加载模型` / `在线 · 模型 N`。
3. `lcStatus()`：状态胶囊改为 `全部就绪` / `部分就绪` / `未加载模型` / `离线`；「在线网关」指标按服务可达计，「模型总数」按实际模型数计（不再把未加载的网关算 0 个模型却计入在线）。
4. `lcLoadModels()`：空目录时的提示改为分开指引 —— Maya 去 project-maya 启动，Strata 去它自己窗口的 Models 页点「Apply settings and load」。

### 验证

- `node --check` main.cjs 与页面脚本：通过
- CDP 实测：胶囊「部分就绪」（黄）、明细 `Strata:47831 服务在跑 · 未加载模型  ·  Maya:8080 在线 · 模型 1`、在线网关 `2 / 2`、模型总数 `1`、已注册 `1`，**零运行时异常**
- 截图：`D:/Programs/_backup/_ui_tristate.png`

### 使用提示（写进 README/日志供后续参考）

Strata 要用时：打开 `strata-desktop.exe` → 在其窗口 Models 页选中模型 → 点「Apply settings and load」→ 等引擎在 8080 起来（此时需先停 Maya）→ 回到控制台「本地模型」点刷新，`/v1/models` 就会有内容，注册与对话随即可用。
