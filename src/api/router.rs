use std::sync::Arc; // 引入原子引用计数 // 共享状态

use axum::routing::{delete, get, post}; // 引入路由方法 // 注册端点
use axum::Router; // 引入路由器 // 组装应用
use tower_http::cors::CorsLayer; // 引入 CORS 层 // 跨域

use crate::api::{chat, clients, config, health, history, login, metrics, middleware as request_log, models, pages, quota, queue, selectors}; // 引入所有路由处理器 // 含配置/指标/队列
use crate::app_status::AppState; // 引入共享状态 // 注入

pub fn BuildRouter(state: Arc<AppState>) -> Router { // 定义路由组装 // 返回路由器
    Router::new() // 新建路由器 // 起点
        // 基础状态 // 分组注释
        .route("/health", get(health::health)) // 健康检查 // 存活
        .route("/status", get(health::status)) // 运行状态 // 驱动/登录
        .route("/clients", get(clients::clients)) // 查看本机接入方统计 // 接入方
        .route("/queue", get(queue::queue)) // 队列与并发状态 // 排队可见
        .route("/metrics", get(metrics::metrics)) // Prometheus 指标导出 // 监控
        // 配置查看与热更新 // 分组注释
        .route("/config", get(config::get_config).post(config::post_config)) // 配置读写 // 热更新
        // 登录与页面 // 分组注释
        .route("/login", get(login::login)) // 人工登录 // 弹浏览器
        .route("/login/close", post(login::close_browser)) // 关闭登录时弹出的浏览器 // 清理
        .route("/selectors/test", post(selectors::test)) // 测试选择器在当前登录页面的匹配情况 // DOM 排障
        .route("/selectors/reload", post(selectors::reload)) // 热加载站点覆盖选择器 // 无需重启
        .route("/selectors/repair", post(selectors::repair)) // 自适应修复输入框选择器 // 写回覆盖
        .route("/control", get(pages::control)) // 控制台页面 // HTML
        .route("/guide", get(pages::guide)) // 新手引导页面 // HTML
        // 历史记录 // 分组注释
        .route("/history", get(history::list_history)) // 历史列表 // 查看
        .route("/history/{id}", get(history::OutportSession).delete(history::delete_history)) // 历史导出与删除 // 管理
        .route("/history/{id}/download", get(history::DownloadSession)) // 历史下载 // 导出
        // 模型与对话 // 分组注释
        .route("/ping", post(models::ping)) // 连通性探测 // ping
        .route("/quota", post(quota::quota)) // 额度探测，供界面提前预警与自动切换 // 额度
        .route("/v1/models", get(models::models)) // 模型列表 // OpenAI
        .route("/v1/chat/completions", post(chat::chat_completions)) // 对话 // OpenAI
        // 后添加的 layer 在更外层：CORS 先处理预检，再 access_log，再 guard，最后 handler // 顺序说明
        .layer(axum::middleware::from_fn_with_state(state.clone(), request_log::guard)) // 守卫：体积/鉴权/限流 // 最内层
        .layer(axum::middleware::from_fn_with_state(state.clone(), request_log::access_log)) // 中间件需要共享状态来统计接入方 // 日志
        .layer(CorsLayer::permissive()) // 宽松 CORS // 跨域
        .with_state(state) // 注入共享状态 // 完成
} // 路由组装结束