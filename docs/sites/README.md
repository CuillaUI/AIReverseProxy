---
author: CuillaUI
homepage: https://cuillaui.github.io/
---
# 站点适配文档

这里按站点保存“人工排障经验”，不是运行时配置。

## 文件职责

- `config/site-adapters.json`：机器可读的站点适配规则库，扫描器和驱动运行时都会加载。
- `config/site-overrides.json`：用户手工覆盖配置，优先级高于规则库。
- `docs/sites/<站点>.md`：记录该站点的 DOM 特征、失败症状、已验证选择器、特殊输入方式和排查命令。
- `cjs/sites/<站点>.cjs`：扫描器自动生成或人工修正的站点表达式。

## 规则优先级

1. 用户手工覆盖 `site-overrides.json`
2. 机器适配规则 `site-adapters.json`
3. 扫描器生成的默认配置

新增特殊站点时，先把可自动复用的规则写入 `site-adapters.json`，再把排障过程写入本文档。

## 当前有专用文档的站点

- [Kimi](kimi.md)：Lexical 富文本输入、发送按钮 disabled class、回复正文节点。
- [Z.ai / zchat](zchat.md)：用户/助手消息节点与回复正文提取。
- [腾讯 AI Studio](tencent.md)：六个真实模型、首页下拉与聊天页弹窗双切换方式、真实鼠标点击要求。
- [豆包](doubao.md)：旧失败图标残留导致后续请求误判。
- [文心一言](baidu-wenxin.md)：扫描器首次未识别关键节点后人工确认的选择器。

## 排障顺序

1. 先看扫描或接口的 `validation` 字段，不要只看“扫描完成”。
2. 用 `/selectors/test` 的 `expression` 或 `selectors` 能力查看真实 DOM。
3. 优先确认四个节点：输入框、发送按钮、用户消息计数、助手回复正文。
4. 若输入框是 `contenteditable`，优先检查是否需要真实输入通道。
5. 修复后写入 `site-overrides.json`，重启网关并用 `/v1/chat/completions` 实测。

## 经验教训

- 不要把产品名当成模型 ID，例如 `kimi-web` 不是 Kimi 的聊天模型。
- 模型列表里显示的模型，必须来自站点真实配置或页面探测，不能凭感觉补写。
- 网站里有历史消息不等于驱动取到了回复；必须验证 `answer` 选择器。
- 一个站点修好后，同步写回本文档，避免下次重复踩坑。
