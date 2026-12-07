---
author: CuillaUI
homepage: https://cuillaui.github.io/
---
# AIReverseProxy 使用指南（v0.30）

本文档覆盖网关的日常使用与 v0.24–v0.30 新增能力。架构与目录见 [README.md](../README.md)。

## 1. 启动与登录

1. 双击桌面 `AIReverseProxy 控制台.bat`，或运行 `electron-ui/start-ui.bat`。
2. 网关控制页点 **登录**：登录会自动启动网关，退出软件时网关自动停止。
3. 选择站点，在弹出浏览器中扫码/验证码登录（登录态保存在本机 profile）。
4. 对话页输入消息，Enter 发送，Shift+Enter 换行；勾选 **流式输出** 可逐字显示回复。

命令行启动：`dist/AIReverseProxy.exe run --no-open`。

## 2. 接入 OpenAI 客户端

- baseURL：`http://127.0.0.1:6788/v1`
- apiKey：未设 `ApiKey` 时随便填；设了则必须填一致的值。

```bash
curl http://127.0.0.1:6788/v1/chat/completions \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer sk-local-xxx" \
  -d '{"model":"deepseek-chat","messages":[{"role":"user","content":"你好"}],"stream":true}'
```

扩展字段：
- `site`：本次请求指定站点（如 `"qwen"`），省略用当前站点。
- `reset`：`true` 强制开新对话，并自动把历史压缩成摘要前缀补回上下文。

## 3. 真流式

- 默认开启（`TrueStream=true`）。无 `tools` 时，网页生成增量实时推送，客户端逐字收到。
- 带 `tools` 时退回假流式（等完整回复再切片），以保证工具块完整可解析。
- GUI 对话页勾选“流式输出”即逐字渲染。

## 4. 多站点故障转移

```json
{ "Site": "deepseek", "FallbackSites": ["qwen", "doubao"] }
```

主站点额度耗尽/驱动不可用时自动切到备用站点。非流式逐个重试；流式在请求前做额度预检选健康站点。切换次数见 `/metrics` 的 `aireverseproxy_failovers`。

## 5. 响应缓存

```json
{ "CacheTtlSecs": 60, "CacheMaxEntries": 128 }
```

相同请求 TTL 内直接命中，不操作浏览器。仅缓存纯文本回复。`0` 关闭。

## 6. 鉴权 / 限流 / 体积上限

```json
{ "ApiKey": "sk-local-xxx", "RateLimitPerMin": 60, "MaxBodyBytes": 1048576 }
```

- `ApiKey` 保护 `/v1/*`（401）；管理接口保持开放。
- `RateLimitPerMin` 每 IP 每分钟上限（429），`0` 关闭。
- `MaxBodyBytes` 请求体上限（413）。

## 7. 配置热更新

```bash
curl -X POST http://127.0.0.1:6788/config \
  -H "Content-Type: application/json" \
  -d '{"TimeoutSecs":180,"CacheTtlSecs":60,"FallbackSites":["qwen"]}'
```

即时生效：TimeoutSecs / ApiKey / FallbackSites / MaxBodyBytes / RateLimitPerMin / CacheTtlSecs / CacheMaxEntries / TrueStream / IgnoreTools / WatchdogSecs。
需重启：Host / MaxConcurrent / ChromePath / Proxy / Site。
`GET /config` 查看当前配置（ApiKey 脱敏）。

## 8. 选择器维护

- 热加载：`POST /selectors/reload {"site":"zchat"}`，改完 `site-overrides.json` 无需重启。
- 自适应修复：`POST /selectors/repair {"site":"zchat"}`，探测通用输入框并写回通用填值模板（需已登录并打开聊天页）。
- GUI 网关控制页有 **热加载选择器** / **修复输入框** 按钮。
- 测试匹配：`POST /selectors/test`，详见 README 第 9 节与 `docs/sites/README.md`。

## 9. 多模态图片

请求 content 数组里放 `image_url`：

```json
{"role":"user","content":[
  {"type":"text","text":"描述这张图"},
  {"type":"image_url","image_url":{"url":"data:image/png;base64,..."}}
]}
```

图片经 CDP 注入页面附件 input。尽力而为：站点须有 `input[type=file]`，否则跳过（日志可见）。

## 10. 监控与队列

- `GET /metrics`：Prometheus 文本（请求/成功/失败/缓存命中/故障转移/估算 token/平均延迟/在途/排队等）。
- `GET /queue`：`{active, waiting, max_concurrent, available_permits}`。
- GUI 网关控制页 **运行状态** 行每 5 秒自动刷新，显示驱动健康与队列深度。

## 11. 驱动 watchdog

```json
{ "WatchdogSecs": 30 }
```

每 30 秒巡检主驱动进程，死亡则清理槽位，下次请求自动重建。`0` 关闭。

## 12. usage 估算

网页端无精确 token，网关按 CJK≈1 token/字、ASCII≈4 字符/token 给近似值，写入响应 `usage` 与 `/metrics` 的 `aireverseproxy_tokens_estimated`。仅供参考，非精确计费。

## 13. 结构化错误码

| code | HTTP | 含义 |
|---|---|---|
| login_required | 401 | 未登录，去 /login 登录 |
| invalid_api_key | 401 | API Key 缺失/错误 |
| quota_exhausted | 429 | 额度耗尽 |
| rate_limited | 429 | 触发限流 |
| payload_too_large | 413 | 请求体超限 |
| network_timeout | 504 | 网络/超时 |
| selector_stale | 502 | DOM 选择器失效 |
| driver_unavailable | 502 | 驱动进程不可用 |
| web_driver | 502 | 其他上游错误 |

## 14. 跨平台构建

- Windows：`Makefile`（cmd.exe）。
- macOS/Linux：`make -f Makefile.unix release`（需本机 Chrome/Chromium + Node 18+；Linux 实机验证待补）。

## 15. 安全

- 默认仅监听 127.0.0.1，勿暴露公网。
- 真实 Cookie 由 Chromium 用 OS 密钥（Windows DPAPI）加密；`login-state.json` 只存非敏感标记。
- 网页自动化可能违反站点条款，自行评估风险。