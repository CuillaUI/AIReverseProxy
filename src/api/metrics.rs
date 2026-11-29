//! 指标路由：GET /metrics 以 Prometheus 文本格式导出运行指标。 // 模块说明
use std::sync::Arc; // 引入原子引用计数 // 共享状态
use std::sync::atomic::Ordering; // 引入原子内存序 // 读计数
use axum::extract::State; // 引入状态提取器 // 读取状态
use axum::http::header::CONTENT_TYPE; // 引入内容类型头 // 设置 MIME
use axum::response::{IntoResponse, Response}; // 引入响应构造 // 返回响应
use crate::app_status::AppState; // 引入共享状态 // 指标访问

/// `GET /metrics`：导出 Prometheus 文本（计数器 + gauge）。 // 函数说明
pub async fn metrics(State(st): State<Arc<AppState>>) -> Response { // 定义指标导出 // 返回响应
    let cfg = st.cfg(); // 取配置快照 // 并发上限
    let cache_len = st.cache.lock().await.len(); // 取缓存条目数 // gauge
    let active = st.active.load(Ordering::SeqCst); // 取在途请求数 // gauge
    let waiting = st.waiting.load(Ordering::SeqCst); // 取排队请求数 // gauge
    let text = st.metrics.prometheus(cache_len, active, waiting, cfg.MaxConcurrent.max(1)); // 生成文本 // 导出
    ([(CONTENT_TYPE, "text/plain; version=0.0.4; charset=utf-8")], text).into_response() // 带 MIME 返回 // Prometheus
} // 指标导出结束