pub mod chat; // 对话协议路由模块 // OpenAI 兼容
pub mod clients; // 客户端统计路由模块 // 接入方
pub mod config; // 配置查看与热更新路由模块 // 运行时配置
pub mod errors; // 统一错误构造模块 // 结构化错误
pub mod health; // 健康检查路由模块 // 状态
pub mod history; // 会话历史路由模块 // 记录导出
pub mod login; // 登录路由模块 // 人工登录
pub mod metrics; // 指标导出路由模块 // Prometheus
pub mod middleware; // 请求日志与守卫中间件模块 // 鉴权限流
pub mod models; // 模型列表路由模块 // 模型探测
pub mod pages; // 引导页与控制台页面模块 // HTML
pub mod quota; // 额度探测路由模块 // 额度预警
pub mod queue; // 队列状态路由模块 // 并发可见
pub mod router; // 路由组装模块 // 注册
pub mod selectors; // 选择器测试路由模块 // DOM 排障
pub mod tools; // 公共工具函数模块 // id 与时间
