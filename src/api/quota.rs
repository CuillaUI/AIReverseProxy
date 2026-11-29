//! 额度探测路由：向站点驱动查询网页端展示的剩余对话额度信息 // 模块说明
use std::sync::Arc; // 引入原子引用计数，用于共享应用状态
use std::time::Duration; // 引入超时时长类型
use axum::extract::State; // 引入 axum 状态提取器
use axum::response::{IntoResponse, Response}; // 引入响应构造特征与类型
use axum::Json; // 引入 JSON 提取器
use serde_json::{json, Value}; // 引入 JSON 构造宏与通用值类型
use crate::api::errors::upstream_error; // 引入上游错误响应构造函数
use crate::app_status::AppState; // 引入进程内共享状态
pub async fn quota(State(st): State<Arc<AppState>>, Json(body): Json<Value>) -> Response { // 定义额度查询处理器
    let site = body.get("site").and_then(|v| v.as_str()).unwrap_or("").trim().to_ascii_lowercase(); // 读取请求指定的站点并统一小写
    let manager = if site.is_empty() { Arc::clone(&st.manager) } else { match st.manager_for_site(&site).await { // 按站点选择驱动管理器
        Ok(m) => m, // 管理器获取成功
        Err(e) => return upstream_error(&e), // 管理器获取失败时返回上游错误
    } }; // 管理器选择结束
    let driver = match manager.get().await { // 从管理器取得实际驱动
        Ok(d) => d, // 驱动获取成功
        Err(e) => return upstream_error(&e), // 驱动获取失败时返回上游错误
    }; // 驱动选择结束
    let result = match driver.rpc("quota", json!({}), Duration::from_secs(10)).await { // 向驱动发起额度查询 RPC
        Ok(v) => v, // RPC 成功时取得结果
        Err(e) => return upstream_error(&e), // RPC 失败时返回上游错误
    }; // RPC 调用结束
    let name = if site.is_empty() { st.cfg().SiteName() } else { site }; // 未指定站点时使用配置中的默认站点名
    Json(json!({ "site": name, "result": result })).into_response() // 返回站点名与额度探测结果
} // 处理器结束
