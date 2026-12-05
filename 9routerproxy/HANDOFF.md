# 9Router 桥接模块交接说明

## 一句话现状

AIReverseProxy 通过本模块控制独立网关 `D:\Programs\9router`（端口 20127），可一键启停并把模型以 `R9_` 前缀注册到 DSH/WorkBuddy。

## 已完成

1. 网关项目已安装配置，git 干净可 pull；本模块 config/register/version/文档齐全
2. 通用注册引擎 `relaylib/register_engine.py` 已实现（与 freellmiproxy 共用同一套，仅配置不同）
3. 控制台新增「模型转发」标签，9Router 卡片已接入

## 下次接手要做的事

- 控制台 →「模型转发」→ 9Router 卡片：先点「启动」等待状态灯变绿，再注册模型
- 注册后重启 DSH / 刷新 WorkBuddy 模型列表即可看到 `R9_` 前缀模型
- 模型目录缓存在 `catalog.cache.json`，首次注册成功后生成

## 关键文件

- `config.json`：连接参数（含密钥，勿外传）
- `catalog.cache.json`：网关离线时的模型目录缓存
- `backups/`：注册脚本写前的本地备份

## 注意事项

- 启动脚本 `dev` 端口写死 20127；原生依赖 better-sqlite3 在 optionalDependencies，装不上时回退 sql.js。
