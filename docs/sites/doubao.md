---
author: CuillaUI
homepage: https://cuillaui.github.io/
---
# 豆包（doubao.com）

## 基本信息

- 站点 ID：`doubao`
- 类型：内置站点
- 关键特征：页面失败图标会残留在 DOM 中，影响后续请求判断。

## 已验证处理

- 驱动配置中包含 `clearFailure` 表达式。
- `driver-core.cjs` 在 `sendQuestion` 前执行清除旧失败标记。
- 已同步到 `dist/cjs`。

## 历史故障

现象：第一条消息成功，第二条消息报：

```text
doubao rejected the message (login or quota required)
```

实际原因不是登录失效，而是并发请求携带大量 tools（约 108 个、prompt 近 10 万字），触发页面真实失败图标；图标残留在 DOM 后，后续请求被误判为失败。

## 建议

- 在配置管理页把 `IgnoreTools` 设为 true，避免超大工具提示词再次触发页面失败。
- 如果遇到“登录或额度”类报错，先检查是否只是旧失败图标残留。
