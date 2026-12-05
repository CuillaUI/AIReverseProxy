# 变更记录（本地文件）

## 2026-12-05 07:46：修复目录为空——生成真实 API key（/api/keys，本机网关密钥（已脱敏））替换占位 key，config.json 已更新，/v1/models 恢复 462 模型；模型已注册到 DSH/WorkBuddy

## 2026-12-05 07:10（北京时间）版本 0.01

- 新建 OmniRoute 桥接模块：config.json（端口 20229 / 前缀 OMNI_ / provider omnirouteproxy）、register.py（调用通用引擎）、version.json、文档三件套
- 与 freellmiproxy 共用通用注册引擎，仅配置不同；网关项目保持独立、git 干净可 pull
