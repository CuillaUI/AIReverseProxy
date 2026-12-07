---
author: CuillaUI
homepage: https://cuillaui.github.io/
---
# localmodels · 本地模型转发模块

把两个**本机**大模型网关统一到一个模块里：一键启停、状态探测、注册到 DeepSeek Harness 与 WorkBuddy、卸载。

## 网关

| 网关 | 端口 | 项目目录 | 启动命令 | 密钥 |
|---|---|---|---|---|
| Strata | 47831 | `D:\Programs\Strata` | `strata-desktop.exe` | 无 |
| Maya | 8080 | `D:\Programs\project-maya` | `START-MAYA.bat` | 无 |

两个网关都是 OpenAI 兼容 API，本机无密钥；模型目录来自各自 `/v1/models`，随加载状态实时变化。

## 注册

- DSH：注册为两个独立 provider（`localmodels-strata` / `localmodels-maya`），模型用原始名（Strata 与 Maya 不识别路由前缀），显示名 `Strata·模型名` / `Maya·模型名` 带来源标签。
- WorkBuddy：注册条目显示名 `Strata·…` / `Maya·…`，id 为原始模型名；归属判据按显示名前缀，卸载只删自己的。
- 对话下拉框：模型 id 加 `STRATA_` / `MAYA_` 前缀（控制台对话路由用），发送时自动剥前缀转发。

## 命令行

```bash
python localmodels/register.py list --target dsh       # 预览
python localmodels/register.py register --target dsh  # 注册到 DSH
python localmodels/register.py register --target workbuddy
python localmodels/register.py uninstall --target dsh
```

## 注意

- Strata 未 Load 模型时 `/v1/models` 返回空数组，注册会跳过并提示（引擎不拿空目录覆盖缓存）。
- WorkBuddy 客户端运行中会周期性占用 `models.json`，写入已带 3 次重试；仍失败时退出客户端再注册。
- 卸载前自动镜像备份（全局 `D:\Programs\_backup` + 模块内 `backups/`）。
