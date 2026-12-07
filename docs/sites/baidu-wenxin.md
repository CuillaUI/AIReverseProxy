---
author: CuillaUI
homepage: https://cuillaui.github.io/
---
# 文心一言（baidu-wenxin）

## 基本信息

- 站点 ID：`baidu-wenxin`
- 扫描器首次未能识别关键选择器，后经人工探测确认。

## 已验证选择器

- 输入框：`#chat-textarea`
- 发送按钮：`.ci-submit-button`，并补发 Enter
- 用户消息：`.cs-question-bubble`
- 回复容器：`.conversation-flow-answer-container`
- 回复文本：`.chat-search-answer-generate`
- 生成中：`.capsule-loading`
- 新对话：按文本“新对话”定位

## 排障工具

`tools/probe-site.cjs` 最初就是为文心一言增加的，用于：

- 指定浏览器 profile
- 等待真实登录
- 发送校准消息
- dump DOM 中的 inputs / buttons / candidate selectors

## 经验

自动扫描失败时，不要直接手工猜选择器。优先用 `probe-site.cjs` 或 `/selectors/test` 的 expression 能力把真实 DOM 结构列出来，再写配置。
