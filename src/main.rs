mod api; // 引入 HTTP API 路由模块 // 接口层
pub mod app_root; // 引入程序根目录模块 // 路径派生
pub mod app_status; // 引入共享状态模块 // 进程状态
pub mod cache; // 引入响应缓存模块 // 复用回复
pub mod config; // 引入配置模块 // 运行配置
pub mod driver; // 引入驱动通信模块 // 进程管理
pub mod flag; // 引入命令行模块 // 子命令
pub mod metrics; // 引入运行指标模块 // 统计导出
pub mod model; // 引入数据模型模块 // 会话历史
pub mod openai; // 引入协议转换模块 // OpenAI 兼容

/// CLI 解析与子命令都放在 flag 模块
#[tokio::main]
async fn main() {
    flag::Dispatch().await;//调用命令行主程序
}
