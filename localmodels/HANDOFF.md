---
author: CuillaUI
homepage: https://cuillaui.github.io/
---
# localmodels 交接

## 已完成

- 新增 `localmodels/` 模块：config.json（gateways 数组：Strata 47831 / Maya 8080）、register.py（薄入口）、README、version.json 0.01。
- `relaylib/register_engine.py` 引擎泛化：config 带 `gateways` 数组时逐网关注册/卸载/预览；缓存文件按网关隔离（`catalog.<gw>.cache.json`）；空目录不覆盖缓存；单网关模块行为不变。
- `main.cjs`：`RELAY_MODULES` 加 localmodels；`relayGateways()` 展开多网关；`relayProbe` 全在线才算在线并返回 parts 明细；启停按子进程数组管理；`bridgeTarget` 加 `STRATA_` / `MAYA_` 前缀路由（剥前缀转发）。
- `index.html`：模型转发面板加「本地模型」卡片；对话下拉框加「转发 · 本地模型」分组；桥接提示统计含转发计数。
- 实测：DSH 注册两个 provider（localmodels-strata / localmodels-maya，baseURL 47831 / 8080）；WorkBuddy models.json 46→47 条（Strata·qwen4-35b-a3b-compact、Maya·inkling-2-mini）；两个网关对话实测返回正常。

## 待办 / 注意

- 控制台改动未重新打包便携版，需重新打包后 GUI 生效（命令行注册脚本已可用）。
- Strata 模型随 Load 状态变化：未 Load 时注册会跳过，需先在 Strata 里 Load 模型。
- WorkBuddy 客户端占用 models.json 时注册自动重试 3 次，仍失败需退出客户端。
- Maya 由控制台「启动」时跑 `START-MAYA.bat`（首次会建 .venv、编译引擎，耗时长）；Strata 直接起 `strata-desktop.exe`。
