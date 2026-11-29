//! 响应缓存：相同 (站点+模型+问题+工具) 的短时间重复请求直接命中，减少浏览器操作。 // 模块说明
use std::collections::HashMap; // 引入哈希表 // 存储缓存条目
use serde_json::Value; // 引入 JSON 值类型 // 缓存完整响应

/// 单条缓存：完整响应 JSON + 过期时间戳（秒）。 // 结构体说明
pub struct CacheEntry { // 缓存条目定义
    pub value: Value, // 缓存的响应体 // 命中时直接返回
    pub expires: u64, // 过期时间戳 // 超时失效
    pub inserted: u64, // 插入时间戳 // 用于淘汰排序
} // 条目结构结束

/// 带 TTL 与容量上限的响应缓存。 // 结构体说明
pub struct ResponseCache { // 缓存结构定义
    map: HashMap<String, CacheEntry>, // 键到条目的映射 // 主存储
} // 缓存结构结束

impl ResponseCache { // 缓存方法实现 // 提供读写
    pub fn new() -> Self { // 构造空缓存 // 初始化
        ResponseCache { map: HashMap::new() } // 空映射 // 返回
    } // 构造结束

    /// 命中且未过期时返回缓存值，否则返回 None 并顺手清理过期项。 // 函数说明
    pub fn get(&mut self, key: &str, now: u64) -> Option<Value> { // 定义读取函数 // 返回缓存值
        self.map.retain(|_, e| e.expires > now); // 先清理所有过期项 // 保持新鲜
        self.map.get(key).map(|e| e.value.clone()) // 命中时克隆返回 // 未命中 None
    } // 读取结束

    /// 写入缓存：ttl<=0 时不缓存；超过容量先清过期再按插入时间淘汰最旧。 // 函数说明
    pub fn put(&mut self, key: String, value: Value, ttl: u64, now: u64, max: usize) { // 定义写入函数 // 无返回
        if ttl == 0 || max == 0 { return; } // 关闭缓存时直接返回 // 不写入
        self.map.retain(|_, e| e.expires > now); // 清理过期项 // 腾空间
        while self.map.len() >= max { // 仍超容量时 // 循环淘汰
            let oldest = self.map.iter().min_by_key(|(_, e)| e.inserted).map(|(k, _)| k.clone()); // 找最旧键 // 按插入时间
            match oldest { // 匹配最旧键 // 删除
                Some(k) => { self.map.remove(&k); } // 删除最旧条目 // 腾位
                None => break, // 空表时退出 // 防死循环
            } // 匹配结束
        } // 淘汰循环结束
        self.map.insert(key, CacheEntry { value, expires: now + ttl, inserted: now }); // 插入新条目 // 设置过期
    } // 写入结束

    /// 当前缓存条目数（供指标导出）。 // 函数说明
    pub fn len(&self) -> usize { // 定义长度函数 // 返回条目数
        self.map.len() // 映射大小 // 返回
    } // 长度结束
} // 缓存实现结束

/// 由请求要素生成稳定缓存键：站点|模型|问题|工具文本。 // 函数说明
pub fn cache_key(site: &str, model: &str, question: &str, tools_text: &str) -> String { // 定义键生成 // 返回字符串
    format!("{site}|{model}|{question}|{tools_text}") // 拼接要素 // 稳定键
} // 键生成结束