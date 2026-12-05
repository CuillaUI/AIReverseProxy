# Loomy 桥接 更新日志
模块目录：`loomy/` · 当前版本：**0.17**（version.json，改动叠加 0.01）

## 版本记录
- 2026-12-04：验证 19876 网关 `service_started` 审计日志、健康 200、模型目录返回 4 个白名单模型；`test_bridge.py`、`test_pool.py`（18/18）、`test_register_dsh.py`（33/33）全过。主版本 0.55→0.56、loomy 0.14→0.15（bridge.py 运行版本字符串同步）。备份 `D:\Programs\_backup\AIReverseProxy-pre-port-change-20261204-1458`。未重新打包
- 2026-12-03：已用修复后的脚本重新执行天翼 DSH 注册，`cordis.patch.yml` 现含 `tianyi` provider（baseURL 127.0.0.1:17900）与 5 个 TIANYI_ 模型，凭据引用 `TIANYI_GATEWAY_KEY` 保持不变；需重启 DSH 才会出现在模型选择器。主版本 0.53→0.54、tianyi 0.06→0.07、loomy 0.13→0.14（运行版本字符串同步）
- 2026-12-03：桥接复用 loomy 架构但砍掉桌面登录态体系：本地密钥常量时间校验 + Host/Origin 校验、限流熔断、脱敏审计、SSE 透传、模型目录三级回落（上游→缓存→内置）；所有入站端点先剥离 `TIANYI_` 前缀并按白名单规范模型大小写，避免 loomy 0.46 的前缀 400 问题
- > 2026-12-03 11:12（北京时间）完成 loomy-bridge 0.09 全量功能合并与 Loomy 桥接面板重设计，版本 0.32 → 0.33
- 2026-12-04：版本——主版本 0.59→0.60，loomy 0.15→0.16（bridge.py 内 4 处运行版本字符串同步）。备份 `D://Programs//_backup//AIReverseProxy-pre-loomy-timeout-20261204-1610`。未重新打包
- 2026-12-04：版本——主版本 0.60→0.61，loomy 0.16→0.17（bridge.py 内 4 处运行版本字符串同步）。备份沿用 `D://Programs//_backup//AIReverseProxy-pre-loomy-timeout-20261204-1610`。未重新打包


> 注：完整逐条历史见主项目 `CHANGELOG.md`；本文件只保留与本模块直接相关的版本节点，便于单独交接与回滚。

