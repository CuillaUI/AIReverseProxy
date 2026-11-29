//! 登录路由：以有头模式打开站点，等人工登录。

use std::sync::Arc;
use std::time::Duration;

use axum::extract::{Query, State};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde_json::{json, Value}; // 引入 JSON 构造宏与通用值类型
use tracing::info;

use crate::api::errors::{client_error, upstream_error};
use crate::app_status::AppState;

/// `GET /login`：以有头模式打开站点，等人工登录（最长 `LoginWaitSecs`）。
///
/// 支持按厂商登录，参数（均可省略）：
/// - `site` / `vendor`：deepseek / qwen / doubao / gpt，默认取当前配置的站点
/// - `profile`：浏览器 profile 名，默认 `default`
/// - `wait`：本次等待登录的秒数，默认 `LoginWaitSecs`
///
/// 驱动路径固定为 `<root>/cjs/<site>-driver.cjs`，不接受自定义路径。
pub async fn login(State(st): State<Arc<AppState>>, Query(q): Query<LoginParams>) -> Response {
    let site = q
        .site
        .or(q.vendor)
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| st.cfg().SiteName());
    let profile = q
        .profile
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "default".to_string());
    let manager = match st.manager_for_site(&site).await {
        Ok(m) => m,
        Err(e) => return client_error(&e),
    };
    let driver = match manager.get().await {
        Ok(d) => d,
        Err(e) => return upstream_error(&e),
    };
    let wait = q
        .wait
        .filter(|s| *s > 0)
        .map(Duration::from_secs)
        .unwrap_or_else(|| Duration::from_secs(st.cfg().LoginWaitSecs.max(1)));
    let params = json!({
        "profile": profile,
        "headless": false,
        "timeoutMs": wait.as_millis() as u64
    });
    info!(%site, %profile, wait_secs = wait.as_secs(), "login requested");
    // 驱动内部可能先启动浏览器并等页面加载（最长 30s），再进入人工登录等待；
    // 这里多留余量，否则登录还没开始网关就先超时返回 502。
    match driver
        .rpc("login", params, wait + Duration::from_secs(90))
        .await
    {
        Ok(mut v) => {
            if !v.is_object() {
                v = json!({ "result": v });
            }
            v["site"] = json!(site);
            v["profile"] = json!(profile);
            Json(v).into_response()
        }
        Err(e) => upstream_error(&e),
    }
}

#[derive(Debug, Default, serde::Deserialize)]
pub struct LoginParams { // 登录接口查询参数
    pub site: Option<String>, // 站点标识
    pub vendor: Option<String>, // 站点别称
    pub profile: Option<String>, // 浏览器 profile
    pub wait: Option<u64>, // 等待秒数
}
pub async fn close_browser(State(st): State<Arc<AppState>>, Json(body): Json<Value>) -> Response { // 注册关闭登录浏览器的处理器
    let site = body.get("site").and_then(|v| v.as_str()).unwrap_or("").trim().to_ascii_lowercase(); // 读取请求指定的站点
    let manager = if site.is_empty() { Arc::clone(&st.manager) } else { match st.manager_for_site(&site).await { // 按站点选择驱动管理器
        Ok(m) => m, // 管理器获取成功
        Err(e) => return upstream_error(&e), // 管理器获取失败时返回错误
    } }; // 管理器选择结束
    let driver = match manager.get().await { // 从管理器取得驱动
        Ok(d) => d, // 驱动获取成功
        Err(e) => return upstream_error(&e), // 驱动获取失败时返回错误
    }; // 驱动选择结束
    match driver.rpc("closeBrowser", json!({}), Duration::from_secs(10)).await { // 调用驱动的关闭浏览器方法
        Ok(v) => Json(v).into_response(), // 成功时返回结果
        Err(e) => upstream_error(&e), // 失败时返回上游错误
    } // RPC 调用结束
} // 关闭浏览器处理器结束
