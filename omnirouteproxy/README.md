# OmniRoute 桥接模块（本地新增文件）

> 本模块是 AIReverseProxy 对接 `D:\Programs\OmniRoute` 的接口层，网关项目本身保持独立、源码零改动。每行中文注释，便于回滚与交接。

## 版本

- 本模块版本：**0.01**（新建初始版本）
- 目标网关：OmniRoute（网关项目 git 保持干净可随时 pull）

## 连接配置（config.json）

- 网关目录：`D:\Programs\OmniRoute`
- 启动命令：`pnpm dev`（本模块注册与探测走端口 20229）
- 本地密钥：dashboard（密码 CHANGEME）用 `/api/keys` 生成的本机网关密钥（已脱敏，见本机 config.json），已写入 config.json 的 local_secret；占位 key 会导致 /v1/models 返回 401 被误判为空目录
- 模型前缀：`OMNI_`；DSH provider id：`omnirouteproxy`；凭据引用：`OMNI_GATEWAY_KEY`

## 网关环境

- 运行时 Node v22.23.3 + pnpm 12.11.2；聚合 375 provider / 1400+ 模型；`.env` 仪表盘 20228、API 桥接 20229、LiveWS 20232；首次登录密码 CHANGEME（占位符，登录后立即改）。

## 操作方式

控制台「模型转发」标签 → OmniRoute 卡片：启动/停止/刷新状态、注册到 DeepSeek / WorkBuddy、卸载。

命令行等价：
```bash
cd /d/Programs/AIReverseProxy
python omnirouteproxy/register.py list --target dsh
python omnirouteproxy/register.py register --target dsh
python omnirouteproxy/register.py register --target workbuddy
python omnirouteproxy/register.py uninstall --target dsh
```

## 安全保障

- 注册只管理 `OMNI_` 前缀条目，绝不改动他人（magpie/loomy/tianyi/wb2api/oc-ferry/FREellm_）
- 写前镜像备份到 `D:\Programs\_backup\`，幂等，DSH 侧合并进已有 `llm-pi-ai` 条目
- 网关离线时回退 `catalog.cache.json`

## 注意事项

- 注册走 API 桥接端口 20229；`pnpm install` 报的 ERR_PNPM_IGNORED_BUILDS 是项目 .npmrc 的 ignore-scripts=true 安全策略，核心运行时齐全不影响启动；若把 /v1 暴露局域网须先把 REQUIRE_API_KEY 设为 true。

## 注册条目说明

- `use_prefix: false`：注册网关原始模型名（`auto/glm`、`aihorde/...`），不带 `OMNI_` 前缀。\n\n## 可用性测试\n\n- **可用性测试**：`test-sample.py` 串行抽测 aihorde 池（AI Horde 志愿者网络，可用性波动），实测可用清单在 `usable-models.json`，注册引擎按白名单只导入可用模型。AI Horde 要求 max_tokens>=16。
- **注意**：OmniRoute 启动时若有 active provider 会卡住（健康检查挂起），需先停用 provider 连接再启动、起来后经 dashboard API 重新激活。\n

## 启动快捷按钮

- 控制台「启动」按钮：只启动网关，不自动打开页面。
- 独立的「设置」按钮：点击才打开设置网址 http://127.0.0.1:20228（仪表盘，API 在 20229）（config 的 dashboard_url）；网关未启动时也可打开并提示先启动。
