---
author: CuillaUI
homepage: https://cuillaui.github.io/
---
# 腾讯 AI Studio（aistudio.tencent.com）

## 基本信息

- 站点 ID：`tencent`
- 地址：`https://aistudio.tencent.com/`
- 关键特征：首页模型下拉与聊天页模型弹窗结构不同；模型控件只响应真实鼠标事件。

## 已验证模型

| 模型 ID | 显示名称 |
|---|---|
| `hy4-flash` | Hy4 flash |
| `hy4` | Hy4 |
| `hy3` | Hy3 |
| `hunyuan-translation-pro-chat` | Hy-MT3-30B-A3B |
| `hunyuan-mt-7b-chat` | Hy-MT3-7B |
| `hunyuan-mt-1.8b-chat` | Hy-MT3-1.8B |

模型 ID 来自页面“模型详情”里的“API 调用名”。

## 已验证选择器

- 输入框：`textarea.t-textarea__inner`
- 发送按钮：`div.hy-chat-input-send-btn`，带 `hy-chat-input-send-btn--disabled` 时不可点
- 用户消息：`.agent-chat__list__item--human`
- 助手消息：`.agent-chat__list__item--ai`
- 回复正文：`.agent-chat__list__item--ai .hyc-content-md`
- 生成中：`.agent-chat__list__content-loading`
- 首页模型控件：`.home4-model-ctrl`
- 首页模型选项：`.home4-model-ctrl__popup .home4-model-ctrl__item`
- 聊天页模型控件：`.model-ctrl-bar__item--selection`
- 聊天页模型选项：`.model-selection-dialog__content-item`
- 聊天页确认按钮：`.model-selection-dialog__btn--confirm`

## 特殊处理

- 模型控件必须用 CDP 真实鼠标点击，`el.click()` 不会打开菜单。
- 驱动运行时提供 `ctx.clickSelector`，`applyModel` 会依次尝试首页和聊天页控件。
- 扫描器的通用模型探测已排除左侧导航，避免把“模型接入 / AI 应用 / API 管理”误当成模型。
- 模型可能引用校准字符串，只要不是单纯回显探针且有实质内容，自验证即通过。

## 验证结果

- 重新扫描：`validation.ok === true`
- `/v1/models` 返回六个真实模型
- `default` 对话返回“默认测试成功”
- 切换到 `hy4` 后对话返回“HY4切换成功”

## 历史故障

原来的模型探测从 `[class*="menu-item"]` 抓取，误把左侧导航当成模型，得到 `New / AI / API`。现已由适配规则提供真实模型列表，并修正通用模型探测过滤逻辑。
