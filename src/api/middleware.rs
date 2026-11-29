//! 请求日志中间件：生成 request id、记录访问日志，并统计本机接入方 // 模块说明
use std::net::SocketAddr; // 引入 socket 地址类型，用于取得客户端 IP
use std::sync::Arc; // 引入原子引用计数，用于共享应用状态
use std::sync::atomic::Ordering; // 引入原子内存序，用于更新在途请求计数
use std::time::Instant; // 引入计时类型，用于统计耗时
use axum::extract::{ConnectInfo, State}; // 引入连接信息与状态提取器
use axum::http::{HeaderValue, Request}; // 引入 HTTP 头与请求类型 // 构造响应头
use axum::http::header::{AUTHORIZATION, CONTENT_LENGTH}; // 引入鉴权与体积头 // 守卫检查
use axum::middleware::Next; // 引入中间件下一站类型 // 链式调用
use axum::response::Response; // 引入响应类型 // 返回响应
use tracing::{error, info, warn}; // 引入日志宏 // 记录
use crate::api::errors::{auth_error, payload_too_large, rate_limited}; // 引入守卫错误构造 // 拒绝响应
use crate::api::tools::{next_request_id, now_secs}; // 引入请求 id 生成与时间戳函数 // 标识与限流
use crate::app_status::{AppState, ClientInfo, ReqId, CLIENT_TTL_SECS}; // 引入共享状态、客户端信息类型与过期时长
fn agent_name(ua: &str) -> String { // 定义根据 User-Agent 推断友好名称的函数
    let u = ua.to_ascii_lowercase(); // 转小写便于匹配
    if u.contains("opencode") { return "opencode".to_string(); } // 识别 opencode
    if u.contains("workbuddy") { return "workbuddy".to_string(); } // 识别 WorkBuddy
    if u.contains("curl") { return "curl".to_string(); } // 识别 curl
    if u.contains("python") { return "python".to_string(); } // 识别 Python 客户端
    if u.contains("node") { return "node".to_string(); } // 识别 Node 客户端
    if u.contains("electron") { return "electron".to_string(); } // 识别 Electron 客户端
    if u.contains("openai") { return "openai-sdk".to_string(); } // 识别 OpenAI SDK
    if u.is_empty() { return "unknown".to_string(); } // 空 User-Agent 标记为未知
    "other".to_string() // 其他客户端统一标记为 other
} // 名称推断函数结束
/// 每个请求一条访问日志，并把 request id 塞进 extensions 供 handler 读取。
pub async fn access_log(State(st): State<Arc<AppState>>, mut req: Request<axum::body::Body>, next: Next) -> Response { // 定义访问日志与客户端统计中间件
    let rid = req
        .headers()
        .get("x-request-id")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string())
        .unwrap_or_else(next_request_id); // 读取或生成请求 id
    let method = req.method().clone(); // 保存请求方法
    let path = req.uri().path().to_string(); // 保存请求路径
    let ua = req.headers().get("user-agent").and_then(|v| v.to_str().ok()).unwrap_or("").to_string(); // 读取 User-Agent
    let ip = req.extensions().get::<ConnectInfo<SocketAddr>>().map(|c| c.0.ip().to_string()).unwrap_or_else(|| req.headers().get("x-forwarded-for").and_then(|v| v.to_str().ok()).unwrap_or("unknown").to_string()); // 读取客户端 IP，优先连接信息再退回代理头
    if path != "/clients" { // 不把统计接口自身的请求计入客户端列表
        let key = format!("{}|{}", ip, ua); // 用 IP 与 User-Agent 组成唯一键
        let mut clients = st.clients.lock().await; // 获取客户端统计表锁
        let now = now_secs(); // 取得当前时间戳
        clients.retain(|_, item| now.saturating_sub(item.last_seen) <= CLIENT_TTL_SECS); // 清除超过五分钟未访问的接入方
        let entry = clients.entry(key).or_insert_with(|| ClientInfo { // 不存在时新建客户端记录
            name: agent_name(&ua), // 推断友好名称
            user_agent: ua.clone(), // 保存原始 User-Agent
            ip: ip.clone(), // 保存客户端 IP
            requests: 0, // 初始化请求数
            last_seen: 0, // 初始化最后访问时间
            paths: Vec::new(), // 初始化路径列表
        }); // 记录创建结束
        entry.requests += 1; // 累加请求数
        entry.last_seen = now; // 更新最后访问时间
        if entry.paths.len() >= 12 { entry.paths.remove(0); } // 只保留最近十二条路径
        entry.paths.push(path.clone()); // 追加本次访问路径
    } // 统计结束
    let counted = path != "/clients"; // 统计接口自身不计入在途请求
    if counted { st.active.fetch_add(1, Ordering::SeqCst); } // 需要计数时在途请求加一
    req.extensions_mut().insert(ReqId(rid.clone())); // 把请求 id 放入扩展供 handler 使用
    let started = Instant::now(); // 开始计时
    let mut res = next.run(req).await; // 调用后续处理器
    if counted { st.active.fetch_sub(1, Ordering::SeqCst); } // 需要计数时在途请求减一
    let elapsed_ms = started.elapsed().as_millis() as u64; // 计算耗时毫秒
    if let Ok(value) = HeaderValue::from_str(&rid) { // 请求 id 合法时写回响应头
        res.headers_mut().insert("x-request-id", value); // 写入 x-request-id 响应头
    } // 响应头写入结束
    let status = res.status().as_u16(); // 取得响应状态码
    match status { // 按状态码选择日志级别
        500..=599 => error!(request_id = %rid, %method, %path, status, elapsed_ms, "request"), // 服务端错误用 error
        400..=499 => warn!(request_id = %rid, %method, %path, status, elapsed_ms, "request"), // 客户端错误用 warn
        _ => info!(request_id = %rid, %method, %path, status, elapsed_ms, "request"), // 其他用 info
    } // 日志级别结束
    res // 返回响应
} // 中间件函数结束

/// 守卫中间件：请求体上限、API Key 鉴权（仅 /v1）、每 IP 限流。 // 函数说明
/// 在 access_log 之后、handler 之前执行，违规请求直接拒绝。 // 执行顺序说明
pub async fn guard(State(st): State<Arc<AppState>>, req: Request<axum::body::Body>, next: Next) -> Response { // 定义守卫中间件 // 返回响应
    let cfg = st.cfg(); // 取配置快照 // 守卫参数
    let path = req.uri().path().to_string(); // 取请求路径 // 鉴权范围
    // 请求体上限：Content-Length 超过 MaxBodyBytes 直接 413 // 体积守卫
    if cfg.MaxBodyBytes > 0 { // 启用体积限制时 // 判断
        if let Some(len) = req.headers().get(CONTENT_LENGTH).and_then(|v| v.to_str().ok()).and_then(|s| s.parse::<usize>().ok()) { // 解析 Content-Length // 取体积
            if len > cfg.MaxBodyBytes { // 超限时 // 拒绝
                return payload_too_large(&format!("请求体 {len} 字节超过上限 {} 字节", cfg.MaxBodyBytes)); // 返回 413 // 提示
            } // 超限结束
        } // 解析结束
    } // 体积守卫结束
    // API Key 鉴权：仅保护 /v1 OpenAI 接口，控制台/登录等本地管理接口保持开放 // 鉴权说明
    if !cfg.ApiKey.is_empty() && path.starts_with("/v1") { // 设了密钥且访问 /v1 // 判断
        let auth = req.headers().get(AUTHORIZATION).and_then(|v| v.to_str().ok()).unwrap_or(""); // 取 Authorization 头 // 凭证
        let expected = format!("Bearer {}", cfg.ApiKey); // 构造期望值 // Bearer 方案
        if auth != expected { // 不匹配时 // 拒绝
            return auth_error("API Key 缺失或不正确，请在 Authorization: Bearer <key> 中携带正确密钥"); // 返回 401 // 提示
        } // 不匹配结束
    } // 鉴权结束
    // 每 IP 限流：滑动窗口一分钟，超过 RateLimitPerMin 返回 429 // 限流说明
    if cfg.RateLimitPerMin > 0 { // 启用限流时 // 判断
        let ip = req.extensions().get::<ConnectInfo<SocketAddr>>().map(|c| c.0.ip().to_string()).unwrap_or_else(|| "unknown".to_string()); // 取客户端 IP // 限流键
        if !st.rate_allow(&ip, cfg.RateLimitPerMin, now_secs()).await { // 超限时 // 拒绝
            return rate_limited(&format!("请求过于频繁，每分钟上限 {} 次", cfg.RateLimitPerMin)); // 返回 429 // 提示
        } // 超限结束
    } // 限流结束
    next.run(req).await // 放行到 handler // 链式
} // 守卫中间件结束
