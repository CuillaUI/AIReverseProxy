# 9Router 桥接模块（本地新增文件）

> 本模块是 AIReverseProxy 对接 `D:\Programs\9router` 的接口层，网关项目本身保持独立、源码零改动。每行中文注释，便于回滚与交接。

## 版本

- 本模块版本：**0.01**（新建初始版本）
- 目标网关：9Router（网关项目 git 保持干净可随时 pull）

## 连接配置（config.json）

- 网关目录：`D:\Programs\9router`
- 启动命令：`npm run dev`（本模块注册与探测走端口 20127）
- 本地密钥：9router 鉴权已关（requireApiKey=false），config.json 的 local_secret 仅作占位；经 OmniRoute 转发用的真实 key 存在 provider 连接里（与 OmniRoute 共用同一本机网关密钥，已脱敏），占位 key 会让 /v1/models 目录为空
- 模型前缀：`R9_`；DSH provider id：`9routerproxy`；凭据引用：`R9_GATEWAY_KEY`

## 网关环境

- 运行时 Node v22.23.3 + npm 10.9.9；依赖 561 包（0 漏洞）；`.env` 端口 20128（dev 脚本写死 20127）；DATA_DIR=`./data`；首次登录密码 `change-me-9router-local`，登录后请改密。

## 操作方式

控制台「模型转发」标签 → 9Router 卡片：启动/停止/刷新状态、注册到 DeepSeek / WorkBuddy、卸载。

命令行等价：
```bash
cd /d/Programs/AIReverseProxy
python 9routerproxy/register.py list --target dsh
python 9routerproxy/register.py register --target dsh
python 9routerproxy/register.py register --target workbuddy
python 9routerproxy/register.py uninstall --target dsh
```

## 安全保障

- 注册只管理 `R9_` 前缀条目，绝不改动他人（magpie/loomy/tianyi/wb2api/oc-ferry/FREellm_）
- 写前镜像备份到 `D:\Programs\_backup\`，幂等，DSH 侧合并进已有 `llm-pi-ai` 条目
- 网关离线时回退 `catalog.cache.json`

## 注意事项

- 启动脚本 `dev` 端口写死 20127；原生依赖 better-sqlite3 在 optionalDependencies，装不上时回退 sql.js。

## 注册条目说明

- `use_prefix: false`：注册网关原始模型名（`omni/...`），不带 `R9_` 前缀。注意 9router 对该 provider 的对话返回 SSE 流式响应（标准 OpenAI chunk 流），DSH 测速插件应能处理流式。\n\n## 可用性测试\n\n- **可用性测试**：白名单 `usable-models.json` 与 OmniRoute 同源（omni/ 前缀转换），只导入实测可用的 6 个模型。\n

## 启动快捷按钮

- 控制台「启动」按钮：只启动网关，不自动打开页面。
- 独立的「设置」按钮：点击才打开设置网址 http://localhost:20127（仪表盘）（config 的 dashboard_url）；网关未启动时也可打开并提示先启动。
