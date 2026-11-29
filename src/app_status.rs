//! 进程内共享状态：所有 handler 通过 axum 的 `State<Arc<AppState>>` 拿到它。 // 模块说明

use std::collections::{HashMap, VecDeque}; // 引入哈希表与双端队列 // 客户端统计与限流
use std::sync::Arc; // 引入原子引用计数 // 共享状态
use std::sync::atomic::{AtomicUsize, Ordering}; // 引入原子计数与内存序 // 在途与排队计数
use std::sync::RwLock; // 引入读写锁 // 配置热更新
use serde::Serialize; // 引入序列化特征 // 输出客户端信息

use tokio::sync::{Mutex, Semaphore}; // 引入异步互斥锁和信号量 // 并发控制

use crate::app_root; // 引入程序根目录模块 // 派生路径
use crate::cache::ResponseCache; // 引入响应缓存 // 复用回复
use crate::config::config::{Config, GetConfig}; // 引入配置类型与读取 // 配置来源
use crate::driver::{DriverManager, DriverOptions}; // 引入驱动管理 // 进程管理
use crate::metrics::Metrics; // 引入运行指标 // 统计导出
use crate::model::history::History; // 引入会话历史 // 记录导出

// 请求 id 通过 request extensions 在中间件与 handler 之间传递； // 注释说明
// Extension<T> 提取器取的就是 req.extensions() 里的值，所以 T 需要 Clone。 // 注释说明
#[derive(Clone)] // 派生克隆 // 便于传递
pub struct ReqId(pub String); // 请求 id 包装类型 // 携带 id

pub const CLIENT_TTL_SECS: u64 = 300; // 接入方统计保留五分钟，超时自动清除 // 常量
/// 单个接入方（按 IP + User-Agent 区分）的统计信息 // 结构体说明
#[derive(Clone, Serialize)] // 派生克隆与序列化 // 输出用
pub struct ClientInfo { // 客户端信息结构体
    pub name: String, // 根据 User-Agent 推断的友好名称 // 友好名
    pub user_agent: String, // 原始 User-Agent 文本 // 原始 UA
    pub ip: String, // 客户端 IP 地址 // 来源 IP
    pub requests: u64, // 累计请求数 // 计数
    pub last_seen: u64, // 最后访问时间戳（秒） // 时间
    pub paths: Vec<String>, // 最近访问的路径 // 路径列表
} // 结构体结束

pub struct AppState { // 共享状态结构体
    // 懒启动的 node 驱动,第一次用到时才开始 spawn 浏览器 // 注释
    pub manager: Arc<DriverManager>, // 主站点驱动管理 // 默认驱动
    // 其他厂商的驱动:按 site 懒创建并复用（/login?site=qwen 等） // 注释
    managers: Mutex<HashMap<String, Arc<DriverManager>>>, // 其他站点驱动表 // 懒创建
    // 限制同时占用浏览器的请求数（网页端只适合串行） // 注释
    pub sem: Arc<Semaphore>, // 并发信号量 // 限流
    // 会话历史：每个 api 调用一条，便于导出聊天记录 // 注释
    pub history: Mutex<History>, // 会话历史 // 记录
    // 配置改为读写锁持有，支持运行时热更新（不再是一次性静态引用） // 注释
    pub cfg: Arc<RwLock<Config>>, // 可热更新配置 // 读写锁
    // 本机接入方统计：键为 IP + User-Agent // 注释
    pub clients: Mutex<HashMap<String, ClientInfo>>, // 客户端统计表 // 统计
    // 当前在途请求数 // 注释
    pub active: AtomicUsize, // 在途计数 // 原子
    // 正在等待并发槽位的请求数（排队深度） // 注释
    pub waiting: AtomicUsize, // 排队计数 // 原子
    // 响应缓存：相同请求短时间复用 // 注释
    pub cache: Mutex<ResponseCache>, // 响应缓存 // 复用
    // 运行指标：原子计数器集合 // 注释
    pub metrics: Arc<Metrics>, // 运行指标 // 统计
    // 每 IP 限流时间戳队列：键为 IP，值为最近请求时间（秒） // 注释
    pub rate: Mutex<HashMap<String, VecDeque<u64>>>, // 限流表 // 防滥用
} // 状态结构结束

impl AppState { // 状态方法实现 // 提供构造与访问
    pub fn new() -> Arc<AppState> { // 构造共享状态 // 返回 Arc
        let cfg = GetConfig().clone(); // 克隆启动配置 // 作为初值
        let manager = DriverManager::new( // 创建主驱动管理 // 懒启动
            app_root::DriverPath(&cfg.SiteName()), // 主站点驱动路径 // 定位
            app_root::DataDir(), // 数据目录 // 基址
            driver_options(&cfg), // 驱动运行参数 // 浏览器/代理
        ); // 管理创建结束
        // 历史文件坏了不影响网关，提示后从空历史开始 // 注释
        let mut history = History::WithPath(app_root::DataDir().join("history")); // 创建历史 // 指定目录
        if let Err(err) = history.Load() { // 加载历史 // 容错
            eprintln!("{err}"); // 加载失败提示 // 不阻断
        } // 加载结束
        let max_concurrent = cfg.MaxConcurrent.max(1); // 并发上限至少 1 // 防零
        Arc::new(AppState { // 构造状态 // 返回
            manager, // 主驱动管理 // 装入
            managers: Mutex::new(HashMap::new()), // 空的其他站点表 // 初始化
            sem: Arc::new(Semaphore::new(max_concurrent)), // 并发信号量 // 初始化
            history: Mutex::new(history), // 会话历史 // 装入
            cfg: Arc::new(RwLock::new(cfg)), // 可热更新配置 // 读写锁
            clients: Mutex::new(HashMap::new()), // 初始化空的客户端统计表 // 初始化
            active: AtomicUsize::new(0), // 初始化在途请求计数 // 零
            waiting: AtomicUsize::new(0), // 初始化排队计数 // 零
            cache: Mutex::new(ResponseCache::new()), // 初始化响应缓存 // 空
            metrics: Arc::new(Metrics::new()), // 初始化运行指标 // 零
            rate: Mutex::new(HashMap::new()), // 初始化限流表 // 空
        }) // 构造结束
    } // 构造结束

    /// 取当前配置快照（克隆，避免跨 await 持锁）。 // 函数说明
    pub fn cfg(&self) -> Config { // 定义配置快照 // 返回克隆
        self.cfg.read().unwrap().clone() // 读锁克隆 // 快照
    } // 快照结束

    /// 运行时热更新配置：合并补丁、写回内存并落盘，返回新配置快照。 // 函数说明
    pub fn update_config(&self, patch: &serde_json::Value) -> Result<Config, String> { // 定义热更新 // 返回新配置
        let next = self.cfg().merged(patch)?; // 合并补丁 // 类型校验
        next.save()?; // 落盘持久化 // 重启保留
        *self.cfg.write().unwrap() = next.clone(); // 写回内存 // 立即生效
        Ok(next) // 返回新配置 // 成功
    } // 热更新结束

    /// 每 IP 限流检查：返回 true 表示放行，false 表示超限。 // 函数说明
    pub async fn rate_allow(&self, ip: &str, limit: u32, now: u64) -> bool { // 定义限流检查 // 返回是否放行
        if limit == 0 { return true; } // 关闭限流时直接放行 // 不限制
        let mut rate = self.rate.lock().await; // 取得限流表锁 // 串行
        let q = rate.entry(ip.to_string()).or_default(); // 取该 IP 队列 // 不存在则建
        while let Some(front) = q.front() { // 清理一分钟前的时间戳 // 滑动窗口
            if now.saturating_sub(*front) >= 60 { q.pop_front(); } else { break; } // 过期弹出 // 否则停
        } // 清理结束
        if q.len() as u32 >= limit { return false; } // 达到上限拒绝 // 超限
        q.push_back(now); // 记录本次请求时间 // 入队
        true // 放行 // 允许
    } // 限流结束

    /// 取某个厂商的驱动管理器：当前配置的站点复用主 manager， // 函数说明
    /// 其他厂商按 `<root>/cjs/<site>-driver.cjs` 懒启动并缓存。 // 函数说明
    pub async fn manager_for_site(&self, site: &str) -> Result<Arc<DriverManager>, String> { // 定义站点管理获取 // 返回管理器
        let site = site.trim().to_ascii_lowercase(); // 归一化站点名 // 小写去空白
        if site.is_empty() { // 空站点时 // 判断
            return Err("site 不能为空（deepseek/qwen/doubao/gpt）".to_string()); // 报错 // 提示
        } // 判断结束
        let cfg = self.cfg(); // 取配置快照 // 当前站点
        if site == cfg.SiteName().to_ascii_lowercase() { // 是当前站点时 // 复用主管理
            return Ok(self.manager.clone()); // 返回主管理 // 复用
        } // 判断结束

        let driver_path = app_root::DriverPath(&site); // 取得驱动路径 // 定位
        if !driver_path.is_file() { // 驱动不存在时 // 判断
            return Err(format!( // 报错 // 提示缺失
                "厂商 {site} 的驱动脚本不存在: {}（应位于程序根目录的 cjs/ 下）", // 错误信息 // 带路径
                driver_path.display() // 显示路径 // 便于定位
            )); // 错误结束
        } // 判断结束

        let mut managers = self.managers.lock().await; // 取得站点表锁 // 串行
        if let Some(manager) = managers.get(&site) { // 已缓存时 // 复用
            return Ok(manager.clone()); // 返回缓存 // 复用
        } // 判断结束
        let manager = DriverManager::new(driver_path, app_root::DataDir(), driver_options(&cfg)); // 创建新管理 // 懒启动
        managers.insert(site, manager.clone()); // 缓存管理器 // 存入
        Ok(manager) // 返回管理器 // 成功
    } // 站点管理获取结束
} // 状态实现结束

/// 组装下发驱动的运行时参数（chrome 路径已按程序根目录解析）。 // 函数说明
fn driver_options(cfg: &Config) -> DriverOptions { // 定义参数组装 // 返回选项
    DriverOptions { // 构造选项 // 逐字段
        chrome_path: cfg // 浏览器路径 // 解析
            .ChromePath // 取配置字段 // 来源
            .as_deref() // 转 &str // 便于解析
            .and_then(app_root::ResolveChrome) // 解析路径 // 相对转绝对
            .map(|p| p.to_string_lossy().into_owned()), // 转字符串 // 装入
        proxy: cfg.Proxy.trim().to_string(), // 代理地址 // 去空白
    } // 构造结束
} // 参数组装结束