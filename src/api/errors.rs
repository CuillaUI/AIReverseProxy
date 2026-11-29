//! 统一的错误响应构造：全部遵循 OpenAI 标准 error 结构，并附带可程序化处理的 code。 // 模块说明

use axum::http::StatusCode; // 引入 HTTP 状态码枚举 // 用于设置响应状态
use axum::response::{IntoResponse, Response}; // 引入响应构造特征与类型 // 用于返回响应
use axum::Json; // 引入 JSON 响应包装器 // 用于序列化错误体
use serde_json::json; // 引入 JSON 构造宏 // 用于拼装错误对象

/// 把驱动/上游的原始错误文本归类成稳定的错误码，便于下游客户端程序化处理。 // 函数说明
/// 返回值是 (error_type, error_code, http_status) 三元组。 // 返回说明
pub(crate) fn classify(message: &str) -> (&'static str, &'static str, StatusCode) { // 定义错误分类函数
    let m = message.to_ascii_lowercase(); // 统一转小写便于关键词匹配 // 归一化文本
    if m.contains("login required") || m.contains("not logged in") || m.contains("未登录") || m.contains("needslogin") { // 登录态缺失关键词 // 判断登录
        return ("invalid_request_error", "login_required", StatusCode::UNAUTHORIZED); // 返回 401 登录错误 // 登录归类
    } // 登录判断结束
    if m.contains("quota") || m.contains("上限") || m.contains("限额") || m.contains("额度") || m.contains("limit reached") || m.contains("rate limit") || m.contains("已达") { // 额度耗尽关键词 // 判断额度
        return ("insufficient_quota", "quota_exhausted", StatusCode::TOO_MANY_REQUESTS); // 返回 429 额度错误 // 额度归类
    } // 额度判断结束
    if m.contains("timeout") || m.contains("timed out") || m.contains("超时") || m.contains("econnrefused") || m.contains("cloudflare") || m.contains("网络") || m.contains("not reachable") || m.contains("enotfound") { // 网络/超时关键词 // 判断网络
        return ("timeout_error", "network_timeout", StatusCode::GATEWAY_TIMEOUT); // 返回 504 网络错误 // 网络归类
    } // 网络判断结束
    if m.contains("composer") || m.contains("selector") || m.contains("选择器") || m.contains("dom") || m.contains("not found") || m.contains("input") || m.contains("send button") { // DOM/选择器失效关键词 // 判断选择器
        return ("upstream_error", "selector_stale", StatusCode::BAD_GATEWAY); // 返回 502 选择器错误 // 选择器归类
    } // 选择器判断结束
    if m.contains("driver is not running") || m.contains("driver exited") || m.contains("not ready") || m.contains("node 运行时") || m.contains("找不到可用的 node") || m.contains("dropped") { // 驱动进程不可用关键词 // 判断驱动
        return ("upstream_error", "driver_unavailable", StatusCode::BAD_GATEWAY); // 返回 502 驱动错误 // 驱动归类
    } // 驱动判断结束
    ("upstream_error", "web_driver", StatusCode::BAD_GATEWAY) // 兜底：通用上游错误 // 默认归类
} // 分类函数结束

/// 上游错误：按错误文本自动归类 code 与状态码，返回 OpenAI 标准 error 结构。 // 函数说明
pub(crate) fn upstream_error(message: &str) -> Response { // 定义上游错误响应构造
    let (kind, code, status) = classify(message); // 取得分类结果 // 调用分类
    ( // 构造元组响应
        status, // 使用分类得到的状态码 // 设置状态
        Json(json!({ // 序列化标准错误体 // 构造 JSON
            "error": { "message": message, "type": kind, "code": code } // OpenAI 标准 error 字段 // 错误对象
        })), // JSON 结束
    ) // 元组结束
        .into_response() // 转成响应 // 返回响应
} // 上游错误函数结束

/// 参数/配置错误（例如未知厂商）：400，方便控制台直接看到原因。 // 函数说明
pub(crate) fn client_error(message: &str) -> Response { // 定义客户端错误响应构造
    ( // 构造元组响应
        StatusCode::BAD_REQUEST, // 固定 400 状态码 // 设置状态
        Json(json!({ // 序列化标准错误体 // 构造 JSON
            "error": { "message": message, "type": "invalid_request_error", "code": "bad_request" } // 标准 error 字段 // 错误对象
        })), // JSON 结束
    ) // 元组结束
        .into_response() // 转成响应 // 返回响应
} // 客户端错误函数结束

/// 鉴权失败：401，API Key 缺失或不匹配时使用。 // 函数说明
pub(crate) fn auth_error(message: &str) -> Response { // 定义鉴权错误响应构造
    ( // 构造元组响应
        StatusCode::UNAUTHORIZED, // 固定 401 状态码 // 设置状态
        Json(json!({ // 序列化标准错误体 // 构造 JSON
            "error": { "message": message, "type": "invalid_request_error", "code": "invalid_api_key" } // 标准 error 字段 // 错误对象
        })), // JSON 结束
    ) // 元组结束
        .into_response() // 转成响应 // 返回响应
} // 鉴权错误函数结束

/// 请求体过大：413，超过配置的上限时使用。 // 函数说明
pub(crate) fn payload_too_large(message: &str) -> Response { // 定义请求体过大响应构造
    ( // 构造元组响应
        StatusCode::PAYLOAD_TOO_LARGE, // 固定 413 状态码 // 设置状态
        Json(json!({ // 序列化标准错误体 // 构造 JSON
            "error": { "message": message, "type": "invalid_request_error", "code": "payload_too_large" } // 标准 error 字段 // 错误对象
        })), // JSON 结束
    ) // 元组结束
        .into_response() // 转成响应 // 返回响应
} // 请求体过大函数结束

/// 触发限流：429，单位时间请求数超限时使用。 // 函数说明
pub(crate) fn rate_limited(message: &str) -> Response { // 定义限流响应构造
    ( // 构造元组响应
        StatusCode::TOO_MANY_REQUESTS, // 固定 429 状态码 // 设置状态
        Json(json!({ // 序列化标准错误体 // 构造 JSON
            "error": { "message": message, "type": "rate_limit_error", "code": "rate_limited" } // 标准 error 字段 // 错误对象
        })), // JSON 结束
    ) // 元组结束
        .into_response() // 转成响应 // 返回响应
} // 限流函数结束