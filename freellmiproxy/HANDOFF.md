# FreeLLMAPI 桥接模块交接说明

## 一句话现状

AIReverseProxy 通过本模块控制独立网关 `D:\Programs\freellmapi`（:3001），可一键启停并把 329 个模型以 `FREellm_` 前缀注册到 DSH/WorkBuddy。注册引擎已实测：注册后原有 5 个 provider 全部保留，卸载精确还原、幂等。

## 已完成

1. 网关项目三件套（依赖、迁移、`.env`、仪表盘账号、7 个免密钥 provider）已配置，git 干净可 pull
2. 本模块 config.json / register.py / version.json / 文档齐全
3. 通用注册引擎 `relaylib/register_engine.py` 已实现并验证
4. 控制台新增「模型转发」标签，三卡片统一控制

## 下次接手要做的事

- 打开 AIReverseProxy 控制台 →「模型转发」→ FreeLLMAPI 卡片操作
- 网关离线时点「启动」；注册前确认网关在线（状态灯绿色）
- 注册后重启 DSH / 刷新 WorkBuddy 模型列表即可看到 `FREellm_` 前缀模型

## 本地登录凭据（仅本机使用，勿外传）

- 仪表盘地址：`http://localhost:5173`（控制台「设置」按钮打开）
- 登录邮箱：`admin@localhost.local`
- 登录密码：`FreeLLM@Local2026!`

## 关键文件

- `config.json`：连接参数（含密钥，勿外传）
- `catalog.cache.json`：网关离线时的模型目录缓存
- `backups/`：注册脚本写前的本地备份
- 全局备份：`D:\Programs\_backup\`

## 回滚

- 卸载模型：控制台卸载按钮或 `register.py uninstall`
- 完全移除模块：删除 `freellmiproxy/` 目录；DSH/WorkBuddy 需先卸载以清除 `FREellm_` 条目
