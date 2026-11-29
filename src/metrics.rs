//! 运行指标：原子计数器，供 GET /metrics 以 Prometheus 文本格式导出。 // 模块说明
use std::sync::atomic::{AtomicU64, Ordering}; // 引入原子计数与内存序 // 无锁统计

/// 全局运行指标集合：全部用原子量，handler 里直接累加，无需加锁。 // 结构体说明
pub struct Metrics { // 指标结构定义
    pub requests_total: AtomicU64, // 请求总数 // 累计计数
    pub requests_ok: AtomicU64, // 成功请求数 // 累计计数
    pub requests_err: AtomicU64, // 失败请求数 // 累计计数
    pub cache_hits: AtomicU64, // 缓存命中数 // 累计计数
    pub failovers: AtomicU64, // 故障转移次数 // 累计计数
    pub latency_sum_ms: AtomicU64, // 延迟累加毫秒 // 用于求平均
    pub latency_count: AtomicU64, // 延迟样本数 // 用于求平均
    pub tokens_estimated: AtomicU64, // 估算 token 累加 // 用量近似
    pub streams_true: AtomicU64, // 真流式请求数 // 累计计数
} // 指标结构结束

impl Metrics { // 指标方法实现 // 提供初始化与导出
    pub fn new() -> Self { // 构造零值指标 // 初始化
        Metrics { // 逐字段置零 // 返回
            requests_total: AtomicU64::new(0), // 请求总数清零 // 初始化
            requests_ok: AtomicU64::new(0), // 成功数清零 // 初始化
            requests_err: AtomicU64::new(0), // 失败数清零 // 初始化
            cache_hits: AtomicU64::new(0), // 命中数清零 // 初始化
            failovers: AtomicU64::new(0), // 转移数清零 // 初始化
            latency_sum_ms: AtomicU64::new(0), // 延迟和清零 // 初始化
            latency_count: AtomicU64::new(0), // 样本数清零 // 初始化
            tokens_estimated: AtomicU64::new(0), // token 清零 // 初始化
            streams_true: AtomicU64::new(0), // 真流式清零 // 初始化
        } // 构造结束
    } // 构造结束

    /// 记录一次请求完成：累加延迟与成功/失败计数。 // 函数说明
    pub fn record(&self, ok: bool, elapsed_ms: u64) { // 定义记录函数 // 无返回
        self.requests_total.fetch_add(1, Ordering::Relaxed); // 总数加一 // 累计
        if ok { self.requests_ok.fetch_add(1, Ordering::Relaxed); } // 成功加一 // 分支
        else { self.requests_err.fetch_add(1, Ordering::Relaxed); } // 失败加一 // 分支
        self.latency_sum_ms.fetch_add(elapsed_ms, Ordering::Relaxed); // 延迟累加 // 求平均用
        self.latency_count.fetch_add(1, Ordering::Relaxed); // 样本加一 // 求平均用
    } // 记录结束

    /// 导出 Prometheus 文本格式（含平均延迟 gauge）。 // 函数说明
    pub fn prometheus(&self, cache_len: usize, active: usize, waiting: usize, max_concurrent: usize) -> String { // 定义导出函数 // 返回文本
        let total = self.requests_total.load(Ordering::Relaxed); // 读请求总数 // 快照
        let ok = self.requests_ok.load(Ordering::Relaxed); // 读成功数 // 快照
        let err = self.requests_err.load(Ordering::Relaxed); // 读失败数 // 快照
        let hits = self.cache_hits.load(Ordering::Relaxed); // 读命中数 // 快照
        let failovers = self.failovers.load(Ordering::Relaxed); // 读转移数 // 快照
        let sum = self.latency_sum_ms.load(Ordering::Relaxed); // 读延迟和 // 快照
        let cnt = self.latency_count.load(Ordering::Relaxed); // 读样本数 // 快照
        let tokens = self.tokens_estimated.load(Ordering::Relaxed); // 读 token // 快照
        let true_streams = self.streams_true.load(Ordering::Relaxed); // 读真流式数 // 快照
        let avg = if cnt > 0 { sum as f64 / cnt as f64 } else { 0.0 }; // 计算平均延迟 // 防除零
        let mut out = String::new(); // 输出缓冲 // 拼接文本
        out.push_str("# HELP aireverseproxy_requests_total Total chat requests.\n# TYPE aireverseproxy_requests_total counter\n"); // 请求总数帮助与类型 // 注释行
        out.push_str(&format!("aireverseproxy_requests_total {total}\n")); // 请求总数值 // 指标行
        out.push_str("# HELP aireverseproxy_requests_ok Successful requests.\n# TYPE aireverseproxy_requests_ok counter\n"); // 成功帮助与类型 // 注释行
        out.push_str(&format!("aireverseproxy_requests_ok {ok}\n")); // 成功数值 // 指标行
        out.push_str("# HELP aireverseproxy_requests_err Failed requests.\n# TYPE aireverseproxy_requests_err counter\n"); // 失败帮助与类型 // 注释行
        out.push_str(&format!("aireverseproxy_requests_err {err}\n")); // 失败数值 // 指标行
        out.push_str("# HELP aireverseproxy_cache_hits Response cache hits.\n# TYPE aireverseproxy_cache_hits counter\n"); // 命中帮助与类型 // 注释行
        out.push_str(&format!("aireverseproxy_cache_hits {hits}\n")); // 命中数值 // 指标行
        out.push_str("# HELP aireverseproxy_failovers Site failover count.\n# TYPE aireverseproxy_failovers counter\n"); // 转移帮助与类型 // 注释行
        out.push_str(&format!("aireverseproxy_failovers {failovers}\n")); // 转移数值 // 指标行
        out.push_str("# HELP aireverseproxy_tokens_estimated Estimated tokens served.\n# TYPE aireverseproxy_tokens_estimated counter\n"); // token 帮助与类型 // 注释行
        out.push_str(&format!("aireverseproxy_tokens_estimated {tokens}\n")); // token 数值 // 指标行
        out.push_str("# HELP aireverseproxy_streams_true True-streaming requests.\n# TYPE aireverseproxy_streams_true counter\n"); // 真流式帮助与类型 // 注释行
        out.push_str(&format!("aireverseproxy_streams_true {true_streams}\n")); // 真流式数值 // 指标行
        out.push_str("# HELP aireverseproxy_latency_avg_ms Average request latency.\n# TYPE aireverseproxy_latency_avg_ms gauge\n"); // 平均延迟帮助与类型 // 注释行
        out.push_str(&format!("aireverseproxy_latency_avg_ms {avg:.2}\n")); // 平均延迟值 // 指标行
        out.push_str("# HELP aireverseproxy_cache_entries Current cache entries.\n# TYPE aireverseproxy_cache_entries gauge\n"); // 缓存条目帮助与类型 // 注释行
        out.push_str(&format!("aireverseproxy_cache_entries {cache_len}\n")); // 缓存条目值 // 指标行
        out.push_str("# HELP aireverseproxy_active In-flight requests.\n# TYPE aireverseproxy_active gauge\n"); // 在途帮助与类型 // 注释行
        out.push_str(&format!("aireverseproxy_active {active}\n")); // 在途值 // 指标行
        out.push_str("# HELP aireverseproxy_waiting Requests waiting for a slot.\n# TYPE aireverseproxy_waiting gauge\n"); // 排队帮助与类型 // 注释行
        out.push_str(&format!("aireverseproxy_waiting {waiting}\n")); // 排队值 // 指标行
        out.push_str("# HELP aireverseproxy_max_concurrent Concurrency limit.\n# TYPE aireverseproxy_max_concurrent gauge\n"); // 并发上限帮助与类型 // 注释行
        out.push_str(&format!("aireverseproxy_max_concurrent {max_concurrent}\n")); // 并发上限值 // 指标行
        out // 返回文本 // 导出
    } // 导出结束
} // 指标实现结束