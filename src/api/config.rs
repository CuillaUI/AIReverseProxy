//! 配置路由：GET 查看当前配置（脱敏），POST 运行时热更新。 // 模块说明
use std::sync::Arc; // 引入原子引用计数 // 共享状态
use axum::extract::State; // 引入状态提取器 // 读取状态
use axum::response::{IntoResponse, Response}; // 引入响应构造 // 返回响应
use axum::Json; // 引入 JSON 包装 // 序列化
use serde_json::{json, Value}; // 引入 JSON 宏与值 // 构造体
use crate::api::errors::client_error; // 引入客户端错误 // 参数错误
use crate::app_status::AppState; // 引入共享状态 // 配置访问

/// 把配置里的 ApiKey 脱敏成掩码，避免明文外泄。 // 函数说明
fn mask(mut v: Value) -> Value { // 定义脱敏 // 返回脱敏值
    let has_key = v.get("ApiKey").and_then(|x| x.as_str()).map(|s| !s.is_empty()).unwrap_or(false); // 判断是否设了密钥 // 非空
    if has_key { v["ApiKey"] = json!("***"); } // 有密钥时打码 // 脱敏
    v // 返回 // 脱敏后
} // 脱敏结束

/// `GET /config`：返回当前生效配置（ApiKey 脱敏）。 // 函数说明
pub async fn get_config(State(st): State<Arc<AppState>>) -> Json<Value> { // 定义读取配置 // 返回 JSON
    let v = serde_json::to_value(st.cfg()).unwrap_or(Value::Null); // 配置转 JSON // 快照
    Json(mask(v)) // 脱敏返回 // 响应
} // 读取配置结束

/// `POST /config`：合并部分配置补丁，热更新内存并落盘。 // 函数说明
/// 注意：Host/MaxConcurrent/ChromePath/Proxy/Site 影响进程绑定或驱动 spawn，需重启才生效。 // 限制说明
pub async fn post_config(State(st): State<Arc<AppState>>, Json(patch): Json<Value>) -> Response { // 定义热更新 // 返回响应
    match st.update_config(&patch) { // 应用补丁 // 合并校验
        Ok(cfg) => { // 成功 // 返回新配置
            let v = mask(serde_json::to_value(cfg).unwrap_or(Value::Null)); // 脱敏新配置 // 掩码
            Json(json!({ // 构造响应 // 带提示
                "ok": true, // 成功标志 // 状态
                "config": v, // 新配置 // 脱敏
                "note": "TimeoutSecs/ApiKey/FallbackSites/缓存/限流/TrueStream 等已即时生效；Host/MaxConcurrent/ChromePath/Proxy/Site 需重启网关生效" // 生效说明 // 提示
            })).into_response() // 返回 // 响应
        } // 成功结束
        Err(e) => client_error(&e), // 失败返回 400 // 参数错误
    } // 匹配结束
} // 热更新结束