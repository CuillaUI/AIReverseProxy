//! 纯转换层：OpenAI 数据结构 <-> driver 需要的文本/JSON。
//! 这里没有任何 I/O 或共享状态，可以单独读写、单独测试。

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

// serde 默认会忽略未知字段，所以 temperature和max_tokens 等不用声明。
// #[serde(default)] = 请求里缺这个字段时用 Default::default()，避免反序列化失败。
#[derive(Debug, Deserialize)]
pub struct ChatRequest {
    pub model: Option<String>,
    pub messages: Vec<Message>,
    #[serde(default)]
    pub tools: Vec<Value>,
    #[serde(default)]
    pub stream: bool,
    #[serde(default)]
    pub site: Option<String>, // 可选：指定本次请求走哪个站点驱动，便于额度切换
    #[serde(default)]
    pub reset: Option<bool>, // 可选：强制目标站点开启新对话后提交压缩摘要
}

// content 在 OpenAI 协议里可能是字符串，也可能是 [{type:"text",text:"..."}] 数组,所以先解析为Value值，之后由过滤并归一化。
// 同时实现 Serialize，便于原样写进会话历史。
#[derive(Debug, Deserialize, Serialize)]
pub struct Message {

    pub role: String,
    #[serde(default)]
    pub content: Option<Value>,
    // 工具结果消息会带这两个字段；网页端拿不到原生 id，只能拼进文本里告诉模型
    #[serde(default)]
    pub tool_call_id: Option<String>,
    #[serde(default)]
    pub name: Option<String>,
}

// 模型 id 只是“选择器”，真正的模式由 driver 的 applyModel / 校准点击决定
pub fn mode_of(model: &str) -> &'static str {
    let m = model.to_ascii_lowercase();
    if m.contains("reason") || m.contains("expert") || m.contains("r1") || m.contains("think") {
        "expert"
    } else {
        "quick"
    }
}

// 把两种 content 形态统一成纯文本；非文本 part（图片等）直接丢掉
fn content_text(content: &Option<Value>) -> String {
    match content {
        None | Some(Value::Null) => String::new(),
        Some(Value::String(s)) => s.clone(),
        Some(Value::Array(parts)) => parts
            .iter()
            .filter_map(|p| {
                let kind = p.get("type").and_then(|v| v.as_str());
                if kind == Some("text") {
                    p.get("text")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string())
                } else {
                    None
                }
            })
            .collect::<Vec<_>>()
            .join("\n"),
        Some(other) => other.to_string(),
    }
}

// 只发最后一条消息：网页端页面自己保留历史，发全量历史容易超长导致发送失败。 // 函数说明
// reset=true 开新对话时，网页端历史被清空，这里把之前的对话压缩成摘要前缀补回上下文。 // 增强说明
pub fn build_question(req: &ChatRequest, reset: bool) -> String { // 定义问题构造（带 reset 上下文） // 返回文本
    let last = match req.messages.last() { // 取最后一条消息 // 主体
        Some(m) => m, // 有消息时 // 使用
        None => return "(no message)".to_string(), // 无消息兜底 // 返回
    }; // 匹配结束
    let text = content_text(&last.content); // 归一化最后一条文本 // 取内容
    let last_formatted = match last.role.as_str() { // 按角色格式化最后一条 // 分支
        "user" => format!("[用户]\n{text}"), // 用户消息 // 前缀
        "assistant" => format!("[助手]\n{text}"), // 助手消息 // 前缀
        // 工具结果务必带 id/name 并显式要求不要重复调用，否则网页模型会原地重放同一个工具 // 注释
        "tool" => { // 工具结果分支 // 特殊处理
            let id = last.tool_call_id.as_deref().unwrap_or("-"); // 取工具 id // 兜底
            let name = last.name.as_deref().unwrap_or("-"); // 取工具名 // 兜底
            format!( // 构造工具结果文本 // 带约束
                "[工具结果 id={id} name={name}]\n工具 {name} 已经执行完成，不要再次调用同一个工具。请基于下面的结果继续下一步，或直接给出最终回答：\n{text}" // 工具结果模板 // 防重放
            ) // 构造结束
        } // 工具分支结束
        "system" => format!("[系统指令]\n{text}"), // 系统指令 // 前缀
        other => format!("[{other}]\n{text}"), // 其他角色 // 通用前缀
    }; // 角色匹配结束
    // 仅当强制新对话且存在历史时，补一段压缩摘要，避免上下文丢失 // 条件说明
    if reset && req.messages.len() > 1 { // 新对话且有历史 // 判断
        let summary = summarize_history(&req.messages[..req.messages.len() - 1]); // 压缩之前的消息 // 生成摘要
        if !summary.is_empty() { // 摘要非空时 // 判断
            return format!("[之前的对话摘要，仅供参考上下文，不必逐条回应]\n{summary}\n\n{last_formatted}"); // 摘要前缀 + 最后一条 // 拼接
        } // 判断结束
    } // 条件结束
    last_formatted // 默认只发最后一条 // 返回
} // 问题构造结束

/// 把历史消息压缩成有界摘要：每条截断到 200 字符，总长不超过 2000 字符。 // 函数说明
fn summarize_history(messages: &[Message]) -> String { // 定义历史摘要 // 返回文本
    let mut lines: Vec<String> = Vec::new(); // 摘要行缓冲 // 收集
    let mut total = 0usize; // 累计字符数 // 控长
    for m in messages { // 遍历历史消息 // 逐条
        let text = content_text(&m.content); // 归一化文本 // 取内容
        if text.trim().is_empty() { continue; } // 跳过空消息 // 过滤
        let short: String = text.chars().take(200).collect(); // 截断到 200 字符 // 防超长
        let line = format!("{}: {}", m.role, short.replace('\n', " ")); // 角色 + 单行文本 // 格式化
        if total + line.chars().count() > 2000 { break; } // 超总长上限停止 // 有界
        total += line.chars().count(); // 累加长度 // 计数
        lines.push(line); // 收集摘要行 // 追加
    } // 遍历结束
    lines.join("\n") // 拼接摘要 // 返回
} // 历史摘要结束

/// 近似估算 token 数：CJK 字符约 1 token/字，ASCII 约 4 字符/token。 // 函数说明
/// 网页端拿不到精确 token，这里给下游客户端一个可用的近似值（非精确）。 // 用途说明
pub fn estimate_tokens(text: &str) -> u64 { // 定义 token 估算 // 返回近似数
    let mut cjk = 0u64; // CJK 字符计数 // 按字
    let mut other = 0u64; // 其他字符计数 // 按 4 字符
    for ch in text.chars() { // 遍历字符 // 分类
        let c = ch as u32; // 取码点 // 判断范围
        if (0x4E00..=0x9FFF).contains(&c) || (0x3000..=0x303F).contains(&c) || (0xFF00..=0xFFEF).contains(&c) { // CJK 与全角范围 // 中日韩
            cjk += 1; // CJK 加一 // 约 1 token
        } else { // 其他字符 // ASCII 等
            other += 1; // 其他加一 // 约 1/4 token
        } // 分类结束
    } // 遍历结束
    cjk + (other + 3) / 4 // CJK + 其他/4 向上取整 // 近似和
} // token 估算结束

// 网页版没有原生 function calling，只能用提示词让它输出约定的 TYC 代码块（内容为 YAML），
// 再由 driver 侧的多层容错解析成结构化的 toolCalls。
/// 从消息 content 数组里提取 image_url 部分（data: base64 或 http 链接）。 // 函数说明
/// 网页版多模态输入用：把图片交给驱动注入页面附件通道（尽力而为，站点相关）。 // 用途说明
pub fn extract_images(req: &ChatRequest) -> Vec<String> { // 定义图片提取 // 返回 URL 列表
    let mut imgs: Vec<String> = Vec::new(); // 图片缓冲 // 收集
    for m in &req.messages { // 遍历消息 // 逐条
        if let Some(Value::Array(parts)) = &m.content { // content 是数组时 // 多模态
            for p in parts { // 遍历部分 // 逐个
                if p.get("type").and_then(|v| v.as_str()) == Some("image_url") { // 图片部分 // 判断
                    if let Some(url) = p.get("image_url").and_then(|i| i.get("url")).and_then(|u| u.as_str()) { // 取 url // 嵌套
                        if !url.is_empty() { imgs.push(url.to_string()); } // 非空收集 // 追加
                    } // 取 url 结束
                } // 图片判断结束
            } // 遍历部分结束
        } // 数组判断结束
    } // 遍历消息结束
    imgs // 返回图片列表 // 完成
} // 图片提取结束

pub fn build_tools_text(tools: &[Value]) -> String {
    if tools.is_empty() {
        return String::new();
    }
    let fence = "```";
    let mut lines = vec![
        "你可以调用工具来完成用户任务。工具会自动执行，不需要担心权限问题——直接调用即可。".to_string(),
        String::new(),
        "当你需要调用工具时，你的整个回复必须是一个 TYC 代码块（标签为 TYC，内容为 YAML）——前后不要有任何文字、解释或标点："
            .to_string(),
        String::new(),
        format!("{fence}TYC"),
        "name: 工具名".to_string(),
        "args:".to_string(),
        "  参数1: 值1".to_string(),
        fence.to_string(),
        String::new(),
        "关键规则：".to_string(),
        "- 调用工具时整个回复 ONLY 代码块（无散文）。任务完成后才用纯文本回答。".to_string(),
        "- 一次只调用一个工具。".to_string(),
        "- 代码块标签必须是 TYC，内容是合法 YAML。".to_string(),
        "- 必须包含 name 和 args 两个键。".to_string(),
        "- 字符串值如果包含冒号、井号或换行，请用双引号包裹。".to_string(),
        "- 收到“工具结果”后，说明该工具已经执行完成：绝不要重复调用同一个工具，必须基于结果继续或直接给出最终回答。".to_string(),
        String::new(),
        "可用工具：".to_string(),
    ];
    //TODO:改为使用yaml,看看能不能避免工具判定被封号
    for tool in tools {
        let f = tool.get("function").unwrap_or(tool);
        let name = f.get("name").and_then(|v| v.as_str()).unwrap_or("?");
        let desc = f.get("description").and_then(|v| v.as_str()).unwrap_or("");
        lines.push(format!("- {name}: {desc}"));
        if let Some(params) = f.get("parameters") {
            lines.push(format!(
                "  参数 schema (JSON): {}",
                serde_json::to_string(params).unwrap_or_default()
            ));
        }
    }
    lines.join("\n")
}

/// 从模型回复中提取 ```TYC 代码块并解析其中的 YAML
pub fn parse_tool_call_yaml(text: &str) -> Option<Value> {
    // 1. 找 ```TYC ... ``` 块（标签大小写不敏感）
    let body = extract_tyc_block(text)?;

    // 2. 解析 YAML -> serde_json::Value
    //    serde_yaml 的 Value 和 serde_json::Value 不通用，需要中转
    let yaml_val: serde_yaml::Value = serde_yaml::from_str(body).ok()?;
    let json_val: Value = serde_json::to_value(yaml_val).ok()?;

    // 3. 校验必须有 name / args
    if json_val.get("name").is_none() || json_val.get("args").is_none() {
        return None;
    }
    Some(json_val)
}

// 扫过所有围栏代码块，返回第一个标签为 TYC 的块内容（已 trim）。
// 不直接 find("```TYC")：模型可能在 ``` 和标签之间带空格，或标签大小写不一致。
fn extract_tyc_block(text: &str) -> Option<&str> {
    let mut from = 0;
    while let Some(pos) = text[from..].find("```") {
        let fence_start = from + pos;
        let after = &text[fence_start + 3..];
        let line_end = after.find('\n')?;
        let tag = after[..line_end].trim();
        let body_start = fence_start + 3 + line_end + 1;
        if tag.eq_ignore_ascii_case("TYC") {
            let rest = &text[body_start..];
            let end = rest.find("```")?;
            return Some(rest[..end].trim());
        }
        from = fence_start + 3;
    }
    None
}
// 按字符切而不是按字节切，否则多字节 UTF-8 会被切开变成乱码
pub fn split_chars(text: &str, size: usize) -> Vec<String> {
    let chars: Vec<char> = text.chars().collect();
    chars
        .chunks(size.max(1))
        .map(|c| c.iter().collect::<String>())
        .collect()
}

// driver 的 `models` RPC 不可用时的列表（按站点）。
pub fn fallback_models(site: &str, created: u64) -> Vec<Value> {
    let list: &[(&str, &str)] = match site {
        "qwen" => &[
            ("qwen3.7-plus", "Qwen 3.7 Plus"),
            ("qwen3.8-max", "Qwen 3.8 Max"),
        ],
        "doubao" => &[
            ("doubao-pro", "快速"),
            ("doubao-think", "深度思考"),
            ("doubao-expert", "专家"),
        ],
        "gpt" => &[
            ("auto", "Auto"),
            ("gpt-5-5", "GPT-5.5"),
            ("gpt-5-4-thinking", "GPT-5.4 Thinking"),
            ("gpt-5-3-mini", "GPT-5.3 Mini"),
            ("gpt-5-mini", "GPT-5 mini"),
        ],
        // 腾讯 AI Studio：模型名取自站点适配规则，切换模型走弹窗确认
        "tencent" => &[
            ("hy4-flash", "Hy4 flash"),
            ("hy4", "Hy4"),
            ("hy3", "Hy3"),
            ("hunyuan-translation-pro-chat", "Hy-MT3-30B-A3B"),
            ("hunyuan-mt-7b-chat", "Hy-MT3-7B"),
            ("hunyuan-mt-1.8b-chat", "Hy-MT3-1.8B"),
        ],
        "deepseek" => &[
            ("deepseek-chat", "DeepSeek 快速"),
            ("deepseek-reasoner", "DeepSeek 专家"),
        ],
        // 其余站点（kimi / zchat / baidu-wenxin 等）的模型由页面决定，只暴露一个统一入口；
        // 这里绝不能再回落到 deepseek 的模型名，否则切换站点后模型列表会“串味”
        _ => &[("default", "默认模型")],
    };
    list.iter()
        .map(|(id, name)| {
            json!({
                "id": id,
                "object": "model",
                "created": created,
                "owned_by": format!("{site}-web"),
                "name": name
            })
        })
        .collect()
}
