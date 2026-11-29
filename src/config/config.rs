use serde::{Deserialize, Serialize}; // 引入序列化与反序列化特征 // 用于配置读写
use std::fs::{create_dir_all, read_to_string, OpenOptions}; // 引入文件系统操作 // 用于目录与文件读写
use std::io; // 引入 IO 模块 // 用于地址解析错误类型
use std::net::SocketAddr; // 引入 socket 地址类型 // 用于监听地址
use std::net::ToSocketAddrs; // 引入地址解析特征 // 用于解析 Host
use std::sync::OnceLock; // 引入一次性初始化容器 // 用于全局配置

use crate::app_root; // 引入程序根目录模块 // 用于派生路径

/// 运行配置。路径从 [`app_root::Root`] 派生 // 结构体说明
#[derive(Debug, Clone, Serialize, Deserialize)] // 派生调试、克隆与序列化 // 支持读写与快照
#[serde(default)] // 缺省字段用 Default 兜底 // 兼容旧配置文件
pub struct Config { // 配置结构体定义
    /// 监听地址 // 字段说明
    pub Host: String, // 监听地址字符串 // 绑定端口
    /// 最小记录等级,迟点改为日志库枚举 // 字段说明
    pub LogLeastLevel: String, // 日志级别字符串 // 控制日志
    /// 使用的默认站点标识:deepseek/qwen/doubao/gpt // 字段说明
    pub Site: String, // 默认站点标识 // 选择驱动
    /// 是否无头浏览器;首次登录必须为 false // 字段说明
    pub Headless: bool, // 无头浏览器开关 // 控制浏览器
    /// 等待网页端回答的秒数 // 字段说明
    pub TimeoutSecs: u64, // 回答超时秒数 // 控制等待
    /// 等待人工登录的秒数 // 字段说明
    pub LoginWaitSecs: u64, // 登录等待秒数 // 控制登录
    /// 同时占用浏览器的请求数(网页端只适合串行,建议 1) // 字段说明
    pub MaxConcurrent: usize, // 最大并发数 // 控制信号量
    /// 指定浏览器可执行文件:相对程序根目录或绝对路径;空则自动选择 // 字段说明
    pub ChromePath: Option<String>, // 浏览器路径 // 指定浏览器
    /// 浏览器代理,如 http://127.0.0.1:7890;空则不用 // 字段说明
    pub Proxy: String, // 代理地址 // 控制代理
    /// 是否忽略请求里的 tools,避免网页端输出 tool_call 格式 // 字段说明
    pub IgnoreTools: bool, // 忽略工具开关 // 控制工具
    ///速率控制.为null时自动(预备字段) // 字段说明
    pub SpeedControl: Option<u8>, // 速率控制 // 预留字段
    /// 可选 API Key：非空时所有 /v1 请求须带 Authorization: Bearer <key> // 字段说明
    pub ApiKey: String, // 鉴权密钥 // 保护接口
    /// 故障转移站点链：主站点失败/额度耗尽时依次尝试 // 字段说明
    pub FallbackSites: Vec<String>, // 备用站点列表 // 自动切换
    /// 请求体上限字节数：超过返回 413，默认 1MiB // 字段说明
    pub MaxBodyBytes: usize, // 请求体上限 // 防止撑爆
    /// 每 IP 每分钟请求上限：0 表示关闭限流 // 字段说明
    pub RateLimitPerMin: u32, // 限流阈值 // 防止滥用
    /// 响应缓存存活秒数：0 表示关闭缓存 // 字段说明
    pub CacheTtlSecs: u64, // 缓存 TTL // 复用回复
    /// 响应缓存最大条目数 // 字段说明
    pub CacheMaxEntries: usize, // 缓存容量 // 限制内存
    /// 真流式开关：true 时网页生成增量实时推送 SSE // 字段说明
    pub TrueStream: bool, // 真流式开关 // 控制流式
    /// 驱动健康探测间隔秒数：0 表示关闭 watchdog // 字段说明
    pub WatchdogSecs: u64, // 看门狗间隔 // 自动恢复
} // 配置结构体结束

impl Default for Config { // 实现默认值 // 提供兜底配置
    fn default() -> Self { // 默认构造 // 返回默认配置
        Config { // 构造配置 // 逐字段赋默认
            Host: "127.0.0.1:6788".into(), // 默认监听本机 6788 // 安全默认
            LogLeastLevel: "".into(), // 默认日志级别空 // 用 info
            Site: "".into(), // 默认站点空 // 回落 deepseek
            Headless: true, // 默认无头 // 后台运行
            TimeoutSecs: 240, // 默认回答超时 240 秒 // 留足等待
            LoginWaitSecs: 300, // 默认登录等待 300 秒 // 留足扫码
            MaxConcurrent: 1, // 默认串行 // 网页端适合
            ChromePath: None, // 默认自动探测浏览器 // 不指定
            Proxy: "".into(), // 默认不用代理 // 直连
            IgnoreTools: false, // 默认不忽略工具 // 支持工具
            SpeedControl: None, // 默认速率自动 // 预留
            ApiKey: "".into(), // 默认无鉴权 // 仅本机
            FallbackSites: Vec::new(), // 默认无备用站点 // 不切换
            MaxBodyBytes: 1_048_576, // 默认请求体上限 1MiB // 防超大
            RateLimitPerMin: 0, // 默认关闭限流 // 本机宽松
            CacheTtlSecs: 0, // 默认关闭缓存 // 不缓存
            CacheMaxEntries: 128, // 默认缓存 128 条 // 限制内存
            TrueStream: true, // 默认开启真流式 // 体验优先
            WatchdogSecs: 0, // 默认关闭看门狗 // 按需开启
        } // 构造结束
    } // 默认构造结束
} // Default 实现结束

impl Config { // 配置方法实现 // 提供读写与校验
    /// 从 JSON 文件读取配置（容忍 Windows 记事本写入的 UTF-8 BOM）。 // 函数说明
    pub fn ReadFromJson(path: &str) -> Result<Config, String> { // 定义读取函数 // 返回配置或错误
        let text = read_to_string(path).map_err(|e| format!("读取配置文件失败 {path}: {e}"))?; // 读取文件文本 // 失败时报错
        let text = text.strip_prefix('\u{feff}').unwrap_or(&text); // 去除 BOM 前缀 // 兼容记事本
        let cfg: Config = // 反序列化配置 // 解析 JSON
            serde_json::from_str(text).map_err(|e| format!("解析配置文件失败 {path}: {e}"))?; // 解析失败时报错 // 返回错误
        Ok(cfg) // 返回解析结果 // 成功
    } // 读取函数结束

    /// 启动前做一次静态校验:地址可解析、驱动脚本存在。 // 函数说明
    pub fn Check(&self) -> Result<(), String> { // 定义校验函数 // 返回校验结果
        self.HostAndPort() // 解析监听地址 // 校验地址
            .map_err(|e| format!("Host {:?} 无法解析为 SocketAddr: {e}", self.Host))?; // 解析失败时报错 // 返回错误
        let driver = app_root::DriverPath(&self.SiteName()); // 取得驱动脚本路径 // 定位驱动
        if !driver.is_file() { // 驱动不存在时 // 判断文件
            return Err(format!( // 返回错误 // 提示缺失
                "驱动脚本不存在: {}（应位于程序根目录的 cjs/ 下）", // 错误信息 // 带路径
                driver.display() // 显示路径 // 便于定位
            )); // 错误结束
        } // 判断结束
        Ok(()) // 校验通过 // 成功
    } // 校验函数结束

    /// 解析出监听地址。 // 函数说明
    pub fn HostAndPort(&self) -> io::Result<SocketAddr> { // 定义地址解析 // 返回 socket 地址
        self.Host // 取 Host 字段 // 解析来源
            .to_socket_addrs()? // 解析为地址迭代器 // 可能失败
            .next() // 取第一个地址 // 单选
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "Host 解析结果为空")) // 空结果时报错 // 兜底
    } // 地址解析结束

    pub fn HostAndPortOrPanic(&self) -> SocketAddr { // 定义带 panic 的解析 // 启动时用
        self.HostAndPort() // 调用解析 // 取得地址
            .unwrap_or_else(|e| panic!("配置的 Host {:?} 无法解析为 SocketAddr: {e}", self.Host)) // 失败时 panic // 启动失败
    } // panic 解析结束

    /// 站点标识：空值回落到 deepseek，其余统一小写。 // 函数说明
    pub fn SiteName(&self) -> String { // 定义站点名归一化 // 返回站点
        let site = self.Site.trim().to_ascii_lowercase(); // 去空白转小写 // 归一化
        if site.is_empty() { // 空值时 // 判断空
            "deepseek".to_string() // 回落 deepseek // 默认站点
        } else { // 非空时 // 否则
            site // 返回归一化站点 // 使用原值
        } // 判断结束
    } // 站点名函数结束

    /// 把一份部分配置补丁合并进当前配置，只接受已知字段，返回合并后的新配置。 // 函数说明
    /// 用于运行时热更新：未知字段被忽略，类型由 serde 校验。 // 用途说明
    pub fn merged(&self, patch: &serde_json::Value) -> Result<Config, String> { // 定义合并函数 // 返回新配置
        let mut base = serde_json::to_value(self).map_err(|e| format!("序列化当前配置失败: {e}"))?; // 当前配置转 JSON // 作为基底
        if let Some(obj) = patch.as_object() { // 补丁是对象时 // 逐字段合并
            for (key, val) in obj { // 遍历补丁字段 // 逐个处理
                if base.get(key).is_some() { // 仅接受已知字段 // 白名单过滤
                    base[key] = val.clone(); // 覆盖对应字段 // 应用补丁
                } // 白名单结束
            } // 遍历结束
        } // 对象判断结束
        let cfg: Config = serde_json::from_value(base).map_err(|e| format!("合并配置失败（字段类型不合法）: {e}"))?; // 反序列化回配置 // 类型校验
        cfg.HostAndPort().map_err(|e| format!("合并后的 Host 无法解析: {e}"))?; // 校验新地址 // 防止非法
        Ok(cfg) // 返回合并结果 // 成功
    } // 合并函数结束

    /// 把配置按缩进 JSON 落盘到程序根目录的 config.json。 // 函数说明
    pub fn save(&self) -> Result<(), String> { // 定义保存函数 // 返回保存结果
        let path = app_root::ConfigPath(); // 取得配置路径 // 定位文件
        if let Some(parent) = path.parent().filter(|p| !p.as_os_str().is_empty()) { // 有上级目录时 // 确保目录
            create_dir_all(parent).map_err(|e| format!("创建目录 {} 失败: {e}", parent.display()))?; // 创建目录 // 失败报错
        } // 目录处理结束
        let text = serde_json::to_string_pretty(self).map_err(|e| format!("序列化配置失败: {e}"))?; // 序列化为缩进 JSON // 便于阅读
        std::fs::write(&path, format!("{text}\n")).map_err(|e| format!("写入 {} 失败: {e}", path.display()))?; // 写入文件 // 失败报错
        Ok(()) // 保存成功 // 返回
    } // 保存函数结束

    /// 初始化日志：固定写到 `<root>/logs/<本地日期>.log`。 // 函数说明
    /// 日志级别只来自配置，不读取 `RUST_LOG` 等环境变量。 // 用途说明
    pub fn InitLog() -> Result<(), String> { // 定义日志初始化 // 返回结果
        use chrono::Local; // 引入本地时间 // 用于日期文件名
        use tracing_subscriber::{fmt, EnvFilter}; // 引入日志格式化与过滤 // 用于初始化

        let cfg = GetConfig(); // 取得全局配置 // 读取级别
        let dir = app_root::LogDir(); // 取得日志目录 // 定位目录
        create_dir_all(&dir).map_err(|e| format!("创建日志目录 {} 失败: {e}", dir.display()))?; // 创建日志目录 // 失败报错

        let path = dir.join(format!("{}.log", Local::now().format("%Y-%m-%d"))); // 拼接日期日志文件名 // 按天分文件
        let file = OpenOptions::new() // 构造打开选项 // 追加写入
            .create(true) // 不存在时创建 // 自动建文件
            .append(true) // 追加模式 // 不覆盖
            .open(&path) // 打开文件 // 取得句柄
            .map_err(|e| format!("创建日志文件 {} 失败: {e}", path.display()))?; // 失败报错 // 返回错误

        let level = cfg.LogLeastLevel.trim(); // 读取日志级别 // 去空白
        let filter = if level.is_empty() { // 级别为空时 // 判断空
            EnvFilter::new("info") // 默认 info // 兜底级别
        } else { // 非空时 // 否则
            EnvFilter::try_new(level).map_err(|e| format!("日志级别 {level} 非法: {e}"))? // 解析级别 // 非法报错
        }; // 级别处理结束

        fmt() // 构造格式化器 // 初始化日志
            .with_env_filter(filter) // 设置过滤器 // 应用级别
            .with_ansi(false) // 关闭 ANSI 颜色 // 文件日志
            .with_writer(file) // 设置写入器 // 写到文件
            .try_init() // 尝试初始化 // 全局一次
            .map_err(|e| format!("初始化日志失败: {e}"))?; // 失败报错 // 返回错误

        Ok(()) // 初始化成功 // 返回
    } // 日志初始化结束
} // Config 实现结束

static GlobalConfig: OnceLock<Config> = OnceLock::new(); // 全局配置容器 // 启动时初始化一次

/// 初始化：仅第一次调用生效。 // 函数说明
pub fn InitConfig(cfg: Config) -> Result<(), String> { // 定义初始化函数 // 返回结果
    match GlobalConfig.set(cfg) { // 尝试设置全局配置 // 仅一次
        Ok(()) => Ok(()), // 设置成功 // 返回
        Err(err) => Err(format!("初始化配置失败：配置已经初始化过（{:?}）", err)), // 重复初始化报错 // 返回错误
    } // 匹配结束
} // 初始化函数结束

/// 读取：未初始化时用 Default 兜底，返回 &'static Config（零拷贝）。 // 函数说明
pub fn GetConfig() -> &'static Config { // 定义读取函数 // 返回静态引用
    GlobalConfig.get_or_init(Config::default) // 取得或初始化 // 兜底默认
} // 读取函数结束