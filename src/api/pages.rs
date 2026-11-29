//! 浏览器页面模块，提供新手引导页与控制台页面。 // 声明模块用途
use std::sync::Arc; // 引入共享引用类型，用于 Axum 状态参数
use axum::extract::State; // 引入 Axum 状态提取器，用于读取全局状态
use axum::response::Html; // 引入 HTML 响应包装类型
use crate::app_root; // 引入应用路径模块，用于解析驱动与数据目录
use crate::app_status::AppState; // 引入全局应用状态类型
/// 控制台与引导页展示的固定预设站点列表。 // 声明站点列表常量
pub(crate) const VENDORS: &[(&str, &str)] = &[ // 定义站点标识与显示名称的映射
    ("deepseek", "DeepSeek"), // 预设站点 DeepSeek
    ("qwen", "通义千问 Qwen"), // 预设站点通义千问
    ("doubao", "豆包 Doubao"), // 预设站点豆包
    ("gpt", "ChatGPT"), // 预设站点 ChatGPT
    ("kimi", "Kimi"), // 预设站点 Kimi
    ("zchat", "智谱 Zchat"), // 预设站点智谱
    ("tencent", "腾讯 AI Studio"), // 预设站点腾讯 AI Studio
]; // 站点列表结束
/// 生成新手引导页面。 // 声明引导页函数
pub async fn guide(State(st): State<Arc<AppState>>) -> Html<String> { // 定义引导页处理函数
    let cfg = st.cfg(); // 读取当前配置快照
    let host = escape_html(&cfg.Host.replace("0.0.0.0", "127.0.0.1")); // 生成本机可访问地址并转义
    let site = escape_html(&cfg.SiteName()); // 读取并转义当前站点名称
    let mut vendors = String::new(); // 创建登录按钮字符串
    for (id, name) in VENDORS { // 遍历全部预设站点
        let label = escape_html(name); // 转义站点显示名称
        vendors.push_str(&format!( // 写入登录按钮链接
            r#"<a class="btn" href="/login?site={id}">登录 {label}</a>"# // 生成站点登录按钮
        )); // 登录按钮写入结束
    } // 遍历结束
    Html(format!( // 创建 HTML 响应
        r#"<!doctype html><!-- 文档类型声明 -->
<html lang="zh-CN"><head><meta charset="utf-8"><title>AIReverseProxy 新手引导</title><!-- 页面头部 -->
<style>/* 样式开始 */
body{{font:14px/1.7 system-ui,"Segoe UI",sans-serif;max-width:720px;margin:40px auto;padding:0 16px;color:#222}}/* 页面基础样式 */
h1{{font-size:22px;margin:0 0 4px}}.sub{{color:#666;margin:0 0 24px}}/* 标题与副标题样式 */
.step{{border:1px solid #eee;border-radius:8px;padding:14px 16px;margin-bottom:12px}}/* 步骤卡片样式 */
.step h2{{font-size:15px;margin:0 0 6px}}/* 步骤标题样式 */
.n{{display:inline-block;width:22px;height:22px;line-height:22px;text-align:center;border-radius:50%;background:#0b57d0;color:#fff;font-size:12px;margin-right:8px}}/* 步骤序号样式 */
code{{background:#f4f4f4;padding:1px 5px;border-radius:4px}}/* 行内代码样式 */
.btn{{display:inline-block;margin:8px 8px 0 0;padding:6px 12px;border-radius:6px;background:#0b57d0;color:#fff;text-decoration:none;font-size:13px}}/* 按钮样式 */
.btn.ghost{{background:#f4f4f4;color:#0b57d0}}/* 次要按钮样式 */
</style></head><body><!-- 页面主体开始 -->
<h1>欢迎使用 AIReverseProxy</h1><!-- 引导页标题 -->
<p class="sub">检测到这是第一次运行，已自动生成 <code>config.json</code>。按下面三步即可用起来。</p><!-- 引导说明 -->
<div class="step"><h2><span class="n">1</span>确认站点与驱动</h2><!-- 第一步标题 -->
当前站点：<code>{site}</code>。需要换厂商时，修改 <code>config.json</code> 的 <code>Site</code>/<code>Driver</code> 后重启。<!-- 第一步说明 -->
</div><!-- 第一步结束 -->
<div class="step"><h2><span class="n">2</span>登录网页端</h2><!-- 第二步标题 -->
先点下面的按钮，在弹出的浏览器里完成人工登录（首次必须有头窗口）：<!-- 第二步说明 -->
<div>{vendors}</div><!-- 七个站点登录按钮 -->
</div><!-- 第二步结束 -->
<div class="step"><h2><span class="n">3</span>连接 OpenAI 客户端</h2><!-- 第三步标题 -->
把客户端地址设为 <code>http://{host}/v1</code>，apiKey 随便填即可。<!-- 第三步说明 -->
</div><!-- 第三步结束 -->
<p><a class="btn ghost" href="/control">进入控制台</a></p><!-- 控制台入口 -->
</body></html><!-- 页面主体结束 -->
"# // 引导页 HTML 模板结束
    )) // HTML 响应结束
} // 引导页函数结束
/// 生成网关控制台页面。 // 声明控制台函数
pub async fn control(State(st): State<Arc<AppState>>) -> Html<String> { // 定义控制台处理函数
    let cfg = st.cfg(); // 读取当前配置快照
    let site = escape_html(&cfg.SiteName()); // 读取并转义当前站点名称
    let host = escape_html(&cfg.Host); // 读取并转义监听地址
    let driver = escape_html(&app_root::DriverPath(&cfg.SiteName()).display().to_string()); // 生成并转义驱动路径
    let base = escape_html(&app_root::DataDir().display().to_string()); // 生成并转义数据目录
    let headless = if cfg.Headless { "无头" } else { "有头" }; // 生成浏览器模式说明
    let mut vendors = String::new(); // 创建登录链接字符串
    for (id, name) in VENDORS { // 遍历全部预设站点
        let label = escape_html(name); // 转义站点显示名称
        vendors.push_str(&format!(r#"<a href="/login?site={id}">{label}</a><br>"#)); // 生成站点登录链接
    } // 遍历结束
    Html(format!( // 创建 HTML 响应
        r#"<!doctype html><!-- 文档类型声明 -->
<html lang="zh-CN"><head><meta charset="utf-8"><title>AIReverseProxy</title><!-- 页面头部 -->
<style>/* 样式开始 */
body{{font:14px/1.6 system-ui,"Segoe UI",sans-serif;max-width:760px;margin:40px auto;padding:0 16px;color:#222}}/* 页面基础样式 */
h1{{font-size:20px}}code{{background:#f4f4f4;padding:1px 5px;border-radius:4px}}/* 标题与代码样式 */
table{{border-collapse:collapse;width:100%}}td{{border-bottom:1px solid #eee;padding:6px 4px;vertical-align:top}}/* 表格样式 */
a{{color:#0b57d0;text-decoration:none}}a:hover{{text-decoration:underline}}/* 链接样式 */
</style></head><body><!-- 页面主体开始 -->
<h1>欢迎使用 AIReverseProxy</h1><!-- 控制台标题 -->
<table><!-- 信息表格开始 -->
<tr><td>站点</td><td><code>{site}</code></td></tr><!-- 当前站点信息 -->
<tr><td>监听</td><td><code>{host}</code>（{headless}）</td></tr><!-- 监听地址与浏览器模式 -->
<tr><td>驱动</td><td><code>{driver}</code></td></tr><!-- 当前驱动路径 -->
<tr><td>数据目录</td><td><code>{base}</code></td></tr><!-- 数据目录路径 -->
<tr><td>厂商登录</td><td>{vendors}</td></tr><!-- 七个预设站点登录入口 -->
<tr><td>登录</td><td><a href="/login">/login</a>（弹出浏览器，人工登录）</td></tr><!-- 通用登录入口 -->
<tr><td>历史</td><td><a href="/history">/history</a>（查看并导出聊天记录）</td></tr><!-- 历史记录入口 -->
<tr><td>状态</td><td><a href="/status">/status</a></td></tr><!-- 状态接口入口 -->
<tr><td>模型</td><td><a href="/v1/models">/v1/models</a></td></tr><!-- 模型列表入口 -->
<tr><td>对话</td><td><code>POST /v1/chat/completions</code></td></tr><!-- 对话接口说明 -->
<tr><td>健康检查</td><td><a href="/health">/health</a></td></tr><!-- 健康检查入口 -->
</table><!-- 信息表格结束 -->
<p>OpenAI 客户端用 <code>baseURL=http://{host}/v1</code>，apiKey 随便填。</p><!-- 客户端配置说明 -->
</body></html><!-- 页面主体结束 -->
"# // 控制台 HTML 模板结束
    )) // HTML 响应结束
} // 控制台函数结束
/// 转义 HTML 特殊字符。 // 声明转义函数
pub(crate) fn escape_html(s: &str) -> String { // 定义 HTML 转义函数
    s.replace('&', "&amp;") // 转义与号
        .replace('<', "&lt;") // 转义小于号
        .replace('>', "&gt;") // 转义大于号
        .replace('"', "&quot;") // 转义双引号
} // 转义函数结束
