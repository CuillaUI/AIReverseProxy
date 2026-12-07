---
author: CuillaUI
homepage: https://cuillaui.github.io/
---
# Kimi（kimi.com）

## 基本信息

- 站点 ID：`kimi`
- 地址：`https://www.kimi.com/`
- 关键特征：输入框是 Lexical 富文本编辑器，不是普通 textarea/input。

## 已验证选择器与表达式

- 输入框：`div.chat-input-editor`
- 发送按钮：`div[class*="send-button-container"]`
- 用户消息：`.segment-user`
- 助手消息：`.segment-assistant`
- 回复正文：最后一条 `.segment-assistant .markdown` 的 `innerText`
- 生成中判断：固定 `false`，避免旧扫描器残留的 loading 节点误判

## 特殊处理

Kimi 的输入框不能直接改 `textContent`，否则 Lexical 内部状态不会更新，发送按钮会一直处于 disabled。

运行时使用 `site-overrides.json` 的 `fillTemplate`：

```text
document.execCommand('selectAll')
document.execCommand('insertText', false, __TEXT__)
```

## 历史故障

- `failed to send message`：扫描器把发送按钮写成 `div.send-button-container.disabled`，输入后 class 变化导致点不到。
- 用户计数误用 `div.user-area`，实际那是侧边栏账号区，导致驱动误判消息没发出。
- 回复提取到欢迎页文本，导致自验证假通过。
- `kimi-web` 曾被误当成模型名；它不是官方聊天模型 ID，已撤销。

## 验证方式

```bash
curl -sS http://127.0.0.1:6788/login?site=kimi&profile=default&wait=5
curl -sS -X POST http://127.0.0.1:6788/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d "{\"model\":\"default\",\"messages\":[{\"role\":\"user\",\"content\":\"你好kimi\"}]}"
```

已实测返回普通助手回复。
