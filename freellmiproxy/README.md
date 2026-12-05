# FreeLLMAPI 桥接模块（本地新增文件）

> 本模块是 AIReverseProxy 对接 `D:\Programs\freellmapi` 的接口层，网关项目本身保持独立、源码零改动。每行中文注释，便于回滚与交接。

## 版本

- 本模块版本：**0.01**（新建初始版本）
- 目标网关：freellmapi（上游 git HEAD `65443a8`，2026-12-04），网关项目 git 保持干净可随时 pull

## 连接配置（config.json）

- 网关目录：`D:\Programs\freellmapi`
- 启动命令：`npm run dev`（concurrently 同时起 API 3001 与前端 5173；只起 server 的话仪表盘会空白）
- 本地密钥：freellmapi 仪表盘「统一 API 密钥」页生成的 key
- 模型前缀：`FREellm_`；DSH provider id：`freellmiproxy`；凭据引用：`FREELLM_GATEWAY_KEY`

## 网关环境（从旧 LOCAL-SETUP.md 整合）

- 运行时 Node v22.23.3 + npm 10.9.9；依赖 802 包；数据库 `server/data/freeapi.db` 已迁移（25 模型种子）
- 仪表盘：`http://localhost:5173`，账号 `admin@localhost.local` / `FreeLLM@Local2026!`
- 已在仪表盘一键启用 7 个免密钥 provider；`/v1/models` 有 329 个模型
- 真实转发已验证：`model=auto` → Nvidia 免费模型，返回 PONG，cost=0

## 操作方式

控制台「模型转发」标签 → FreeLLMAPI 卡片：
- 启动/停止/刷新状态
- 注册到 DeepSeek / 注册到 WorkBuddy / 卸载桥接模型

命令行等价：
```bash
cd /d/Programs/AIReverseProxy
python freellmiproxy/register.py list --target dsh        # 预览
python freellmiproxy/register.py register --target dsh    # 注册到 DSH
python freellmiproxy/register.py register --target workbuddy
python freellmiproxy/register.py uninstall --target dsh   # 卸载
```

## 安全保障

- 注册只管理 `FREellm_` 前缀条目，绝不改动他人（magpie/loomy/tianyi/wb2api/oc-ferry）
- 写前镜像备份到 `D:\Programs\_backup\`，幂等，DSH 侧合并进已有 `llm-pi-ai` 条目
- 网关离线时回退 `catalog.cache.json`

## 注册条目说明

- `use_prefix: false`：DSH/WorkBuddy 注册的是网关原始模型名（如 `auto`、`claude-opus-4-5`），不带 `FREellm_` 前缀——三个网关是第三方项目、不认识前缀不会剥离，带前缀会导致 DSH 测速 "not in catalog"。DSH 按 provider（freellmiproxy）路由，显示名 `FreeLLM·模型名` 已带来源标签。

## 可用性过滤

- 注册引擎已过滤 `available=false` 的模型（freellmapi 目录 329 个中仅 52 个 `available=true`，其余 277 个是 `no_key` 状态）——只注册真正可用的，避免 DSH 测速报"未配密钥"。

## 精筛记录

- 已注册的模型也做了真实可用性测试（`test-usable.py` + 失败重试 `test-retry.py`）：52 个 available=true 模型中实测仅 13 个可用，39 个持续不可用（429 限流/404 无 worker/502 上游），已全部过滤。`usable-models.json` 白名单只含实测可用模型，注册引擎按白名单导入。

## 启动快捷按钮

- 控制台「启动」按钮：只启动网关，不自动打开页面。
- 独立的「设置」按钮：点击才打开设置网址 http://localhost:5173（仪表盘）（config 的 dashboard_url）；网关未启动时也可打开并提示先启动。
