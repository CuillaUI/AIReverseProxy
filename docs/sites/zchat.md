---
author: CuillaUI
homepage: https://cuillaui.github.io/
---
# Z.ai / zchat（zchat.z.ai）

## 基本信息

- 站点 ID：`zchat`
- 地址：`https://zchat.z.ai/`
- 关键特征：发送按钮是标准 button，但消息节点不能用外层容器统计。

## 已验证选择器与表达式

- 输入框：`#chat-input`（textarea）
- 发送按钮：`#send-message-button`
- 用户消息：`.user-message`
- 助手消息：`.chat-assistant`
- 回复正文：最后一条 `.chat-assistant` 的 `innerText`
- 生成中判断：固定 `false`
- 回复容器备选：`.chat-assistant, #response-content-container`

## 自动适配

`zchat` 已写入 `config/site-adapters.json`：重新扫描 `https://zchat.z.ai/` 时会自动命中规则，校准阶段只用规则表达式等待真实回复，不再被通用启发式结果提前结束。最新一次自动扫描已通过 `validation.ok === true`。

## 历史故障

现象：网站里能看到用户消息和助手回复，但网关拿不到回复。

原因：

- `userCount` 错用 `#messages-container`，外层容器数量不随消息变化。
- `assistantCount` 与 `answer` 错用宽泛的 `div.flex.flex-col.flex-auto`。
- 扫描结果的 `validation.ok` 实际为 false，但站点仍被添加成功。

## 验证方式

```bash
curl -sS http://127.0.0.1:6788/login?site=zchat&profile=default&wait=5
curl -sS -X POST http://127.0.0.1:6788/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d "{\"model\":\"default\",\"messages\":[{\"role\":\"user\",\"content\":\"你好\"}]}"
```

已实测返回“ZAI测试成功”。
