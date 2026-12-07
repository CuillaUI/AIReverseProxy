---
author: CuillaUI
homepage: https://cuillaui.github.io/
---
# AIReverseProxy 新增三个网关桥接模块设计（2026-12-05）

> 本文件是设计规格（spec），记录"把 freellmapi / 9router / OmniRoute 三个独立网关接入 AIReverseProxy 控制台，并统一注册模型到 DSH 与 WorkBuddy"的完整方案。每次改动都带中文说明，便于回滚与交接。

## 1. 背景与目标

- 用户已在 `D:\Programs` 下独立安装三个免费模型转发网关：`freellmapi`（:3001）、`9router`（:20127）、`OmniRoute`（API :20229）。三者必须保持项目独立、源码零改动。
- 用户希望由现有项目 `D:\Programs\AIReverseProxy` 作为统一控制中枢：控制三个网关的启用/停止，并把它们的模型注册到 DSH（DeepSeek Harness）与 WorkBuddy。
- AIReverseProxy 已有多个成熟桥接（`tianyi` / `workbuddy` / `ocferry` 等），都实现了"本机 OpenAI 兼容网关 + 进程管控 + 一键注册到 DSH/WorkBuddy"，本项目是这套模式的自然扩展。

## 2. 已验证的现状证据

- `tianyi/register_models.py`：从 `http://127.0.0.1:{port}/v1/models` 拉目录，按白名单与前缀（如 `TIANYI_`）生成条目，写入 WorkBuddy `~/.workbuddy/models.json` 与 DSH `~/.dsh/profiles/desktop/cordis.patch.yml` 的 `llm-pi-ai` provider；写前镜像备份，只管自己前缀。
- `ocferry/src/dsh-config.js`：用 yaml 文档模型把 provider 合并进已有的 `llm-pi-ai` 条目（绝不追加第二条），`syncDshProvider` 实现内容相同不写、写前备份、原子替换、卸载只摘自己的键。
- 实测 `~/.dsh/profiles/desktop/cordis.patch.yml` 已含 `Magpie` / `Loomy` / `tianyi` / `wb2api` 等 provider，证明这套写入真实生效。
- `electron-ui/main.cjs`：四个桥接统一用 `spawn` 启子进程、`taskkill /PID /T /F` 递归停止、退出时 `shutdownChildren()` 兜底清理；IPC 通道用独立前缀（如 `tianyi:`）。
- 三个网关都暴露标准 `/v1/models` + `/v1/chat/completions`；freellmapi 已验证返回 329 个模型并能真实转发（auto → Nvidia 免费模型，返回 PONG，cost=0）。

## 3. 总体结构（已获用户确认）

在 `D:\Programs\AIReverseProxy\` 下新建三个平级桥接文件夹，与现有四个桥接同级：

```
AIReverseProxy/
├── freellmiproxy/    ← 对接 D:\Programs\freellmapi（API :3001）
│   ├── config.json   ← 网关地址、本地密钥、模型前缀、启动命令、端口
│   ├── register.py   ← 拉 /v1/models → 注册/卸载到 DSH + WorkBuddy
│   ├── catalog.cache.json ← 网关离线时的目录缓存（首次注册后生成）
│   ├── version.json  ← 版本 0.01
│   └── README.md / CHANGELOG.md / HANDOFF.md（中文，步骤完整）
├── 9routerproxy/     ← 对接 D:\Programs\9router（:20127）
└── omnirouteproxy/   ← 对接 D:\Programs\OmniRoute（API :20229）
```

每个模块只存"连接与控制外部网关"的接口配置与注册脚本，不复制网关源码；三个网关项目保持完全独立、源码零改动。

## 4. 进程启停与控制台（已获用户确认）

`electron-ui/main.cjs` 新增三组能力，复用现有桥接模式：

- child 引用：`freellmiproxyChild` / `9routerproxyChild` / `omnirouteproxyChild`
- 启动命令（cwd 指向各自项目目录）：
  - freellmapi：`npm run dev -w server`（只起 API，省前端；如需前端可切 `npm run dev`）→ :3001
  - 9router：`npm run dev` → :20127
  - OmniRoute：`pnpm dev` → :20228 / :20229
- 停止：按 PID `taskkill /PID /T /F` 递归终止
- 状态探测：`GET /v1/models` 判断在线与模型数
- 退出兜底：并入 `shutdownChildren()`
- IPC 通道前缀：`freellmiproxy:*` / `9routerproxy:*` / `omnirouteproxy:*`（避免与其它桥接通道冲突）
- `preload.cjs` 暴露对应 API；`index.html` 加三个标签页，每个含：启动/停止、状态灯、模型数、注册到 DSH/WorkBuddy、卸载。

## 5. 模型注册与隔离约定（已获用户确认）

| 网关 | DSH provider id | 模型前缀 | WorkBuddy | 端口 |
|---|---|---|---|---|
| freellmapi | `freellmiproxy` | `FREellm_` | models.json 独立条目 | :3001 |
| 9router | `9routerproxy` | `R9_` | models.json 独立条目 | :20127 |
| OmniRoute | `omnirouteproxy` | `OMNI_` | models.json 独立条目 | :20229 |

- 全量注册 `/v1/models` 的所有模型（不设白名单，用户自行在宿主选择）。
- 只管理自己前缀的条目，绝不改动用户已有的 `Magpie` / `Loomy` / `tianyi` / `wb2api` / `oc-ferry` 等 provider。
- 写前镜像备份到 `D:\Programs\_backup\`，遵守"同项目最多 5 份、同天最多 3 份、跑 prune_backups.py"铁律。
- 幂等：内容相同不写；DSH 侧合并进已有 `llm-pi-ai` 条目；WorkBuddy 侧按 id 精确替换自己条目。
- 卸载：只摘自己的 provider 键，为空才收掉容器。
- 网关离线时注册脚本回退到 `catalog.cache.json`。

## 6. 错误处理与验证

- 网关未启动：状态探测显示离线，注册按钮禁用并提示先启动网关。
- `/v1/models` 拉不到且无缓存：明确报错，保留现有配置不动。
- DSH 配置不是可解析 YAML：报错并保留原文件。
- 写入过程中文件被改：检测后中止并提示重试。
- 验证清单：① 三网关能各自启停；② 三个标签页状态正确；③ 注册后 DSH `cordis.patch.yml` 出现三个新 provider 且原有的都在；④ WorkBuddy `models.json` 出现带三个前缀的条目；⑤ 卸载后自己的条目消失、别人的不受影响；⑥ freellmapi 经 DSH provider 真实发一次请求成功。

## 7. 版本、备份与文档（用户铁律）

- 每次改动代码/参数：本项目版本 +0.01（当前 `config/version.json` 为 0.62，加完三个模块累加到 0.65），三个新模块各自 version.json 初始 0.01。
- 所有新增/修改代码的每一行都带中文注释。
- 动手前镜像到 `D:\Programs\_backup\`（本次已做：`AIReverseProxy-pre-relaybridges-20261205-0654`）。
- 三个新模块各建 README.md / HANDOFF.md / CHANGELOG.md / version.json，步骤完整记录。
- 项目根 CHANGELOG.md / Handoff.md / README.md 同步追加本次工作。
- 完成后跑 `prune_backups.py` 预览，确认无需清理。

## 8. 范围外（YAGNI）

- 不改三个网关的源码、不整合它们的进程到同一端口。
- 不做鉴权体系、计费、多用户。
- 不做除"启停 + 状态 + 注册/卸载"外的额外运维功能。
