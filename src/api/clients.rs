//! 客户端统计路由：返回当前在途请求数与已识别的本机接入方 // 模块说明
use std::sync::Arc; // 引入原子引用计数，用于共享应用状态
use std::sync::atomic::Ordering; // 引入原子内存序，用于读取在途请求数
use axum::extract::State; // 引入状态提取器
use axum::Json; // 引入 JSON 响应类型
use serde_json::{json, Value}; // 引入 JSON 构造宏与通用值类型
use crate::app_status::{AppState, CLIENT_TTL_SECS}; // 引入共享状态与过期时长
use crate::api::tools::now_secs; // 引入时间戳函数
pub async fn clients(State(st): State<Arc<AppState>>) -> Json<Value> { // 定义客户端统计处理器
    let list = { // 在局部作用域内加锁，尽快释放锁
        let mut map = st.clients.lock().await; // 获取客户端统计表锁
        let now = now_secs(); // 取得当前时间戳
        map.retain(|_, item| now.saturating_sub(item.last_seen) <= CLIENT_TTL_SECS); // 读取时也清除过期统计
        let mut items: Vec<_> = map.values().cloned().collect(); // 克隆出客户端列表
        items.sort_by(|a, b| b.last_seen.cmp(&a.last_seen)); // 按最后访问时间倒序排序
        items // 返回排序后的列表
    }; // 锁释放结束
    Json(json!({ // 构造 JSON 响应
        "active": st.active.load(Ordering::SeqCst), // 当前在途请求数
        "clients": list // 接入方列表
    })) // 返回响应
} // 处理器结束
