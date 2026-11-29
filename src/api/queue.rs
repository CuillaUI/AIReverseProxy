//! 队列路由：GET /queue 暴露并发槽位与排队深度，供界面显示。 // 模块说明
use std::sync::Arc; // 引入原子引用计数 // 共享状态
use std::sync::atomic::Ordering; // 引入原子内存序 // 读计数
use axum::extract::State; // 引入状态提取器 // 读取状态
use axum::Json; // 引入 JSON 包装 // 序列化
use serde_json::{json, Value}; // 引入 JSON 宏与值 // 构造体
use crate::app_status::AppState; // 引入共享状态 // 队列访问

/// `GET /queue`：返回在途数、排队数、并发上限与空闲槽位。 // 函数说明
pub async fn queue(State(st): State<Arc<AppState>>) -> Json<Value> { // 定义队列查询 // 返回 JSON
    let cfg = st.cfg(); // 取配置快照 // 并发上限
    Json(json!({ // 构造队列状态 // 字段
        "active": st.active.load(Ordering::SeqCst), // 在途请求数 // 计数
        "waiting": st.waiting.load(Ordering::SeqCst), // 排队请求数 // 计数
        "max_concurrent": cfg.MaxConcurrent.max(1), // 并发上限 // 配置
        "available_permits": st.sem.available_permits() // 空闲槽位 // 信号量
    })) // 返回 // 响应
} // 队列查询结束