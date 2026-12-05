# 变更记录（本地文件）

## 2026-12-05 07:17（北京时间）版本 0.01（修复记录）

- 修复控制台启动超时：Windows 下 spawn npm 需 shell:true（main.cjs 的 relay:start），否则 ENOENT/EINVAL；实测修复后 3 秒上线

## 2026-12-05 07:10（北京时间）版本 0.01

- 新建 FreeLLMAPI 桥接模块：config.json（端口 3001 / 前缀 FREellm_ / provider freellmiproxy）、register.py（调用通用引擎）、version.json
- 整合原网关项目内的 LOCAL-SETUP/HANDOFF 文档内容；网关项目 git 已清理干净，不再存放本地文档
- 注册引擎实测通过：DSH 注册 329 模型且原有 provider 全保留，卸载精确还原且幂等；WorkBuddy 注册 349 条（20 原有 + 329 新）卸载还原到 20
