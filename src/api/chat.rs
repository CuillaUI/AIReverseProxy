//! OpenAI 对话协议：把请求翻译成 driver 的 streamAsk，并把回复转成 JSON/SSE。 // 模块说明
//! 集成：真流式增量、多站点故障转移、响应缓存、usage 估算、运行指标、排队计数。 // 能力说明

use std::convert::Infallible; // 引入不可达类型 // SSE 错误占位
use std::sync::Arc; // 引入原子引用计数 // 共享状态
use std::sync::atomic::Ordering; // 引入原子内存序 // 计数更新
use std::time::{Duration, Instant}; // 引入时长与计时 // 超时与延迟

use axum::extract::{Extension, State}; // 引入提取器 // 请求 id 与状态
use axum::response::sse::{Event, KeepAlive, Sse}; // 引入 SSE 类型 // 流式响应
use axum::response::{IntoResponse, Response}; // 引入响应构造 // 返回响应
use axum::Json; // 引入 JSON 包装 // 非流式响应
use serde_json::{json, Value}; // 引入 JSON 宏与值 // 构造协议体
use tokio::sync::mpsc; // 引入异步通道 // SSE 背压
use tokio_stream::wrappers::ReceiverStream; // 引入接收端流 // SSE 源
use tracing::{debug, info, warn}; // 引入日志宏 // 记录

use crate::api::errors::upstream_error; // 引入上游错误构造 // 错误响应
use crate::api::tools::{next_history_id, now_secs}; // 引入 id 与时间 // 历史与时间戳
use crate::app_status::{AppState, ReqId}; // 引入共享状态与请求 id // 状态访问
use crate::cache::cache_key; // 引入缓存键生成 // 响应缓存
use crate::config::config::Config; // 引入配置类型 // 运行配置
use crate::driver::{Driver, DriverManager, StreamEnd}; // 引入驱动类型 // 进程通信
use crate::openai::{self, ChatRequest}; // 引入协议转换 // OpenAI 兼容

/// `POST /v1/chat/completions`：非流式一次性返回，流式按真增量或假切片发 SSE。 // 函数说明
pub async fn chat_completions( // 定义对话处理器 // 返回响应
    State(st): State<Arc<AppState>>, // 共享状态 // 注入
    Extension(rid): Extension<ReqId>, // 请求 id // 注入
    Json(req): Json<ChatRequest>, // 请求体 // 反序列化
) -> Response { // 返回类型 // 响应
    let started = Instant::now(); // 开始计时 // 延迟统计
    let cfg = st.cfg(); // 取配置快照 // 热更新友好
    let reset = req.reset.unwrap_or(false); // 是否强制新对话 // 上下文决策
    let model = req.model.clone().unwrap_or_else(|| fallback_model(&cfg)); // 模型标识 // 兜底
    let mode = openai::mode_of(&model); // 快速/专家模式 // 选择器
    let created = now_secs(); // 创建时间戳 // 协议字段
    let id = format!("chatcmpl-{created}"); // 响应 id // 唯一
    let history_id = next_history_id(); // 历史 id // 记录
    let history_messages: Vec<Value> = req.messages.iter().filter_map(|m| serde_json::to_value(m).ok()).collect(); // 原样保留请求消息 // 历史
    let question = openai::build_question(&req, reset); // 构造问题（reset 带摘要） // 上下文
    let prompt_chars = question.chars().count(); // 问题字符数 // 日志
    let tools = if cfg.IgnoreTools { Vec::new() } else { req.tools.clone() }; // 工具定义 // 可忽略
    let tools_text = openai::build_tools_text(&tools); // 工具提示词 // 转译
    let images = openai::extract_images(&req); // 提取多模态图片 // 注入页面
    let primary_site = { // 计算主站点 // 请求优先
        let s = req.site.clone().unwrap_or_default().trim().to_ascii_lowercase(); // 取请求站点 // 归一化
        if s.is_empty() { cfg.SiteName() } else { s } // 空则用配置站点 // 兜底
    }; // 主站点结束
    info!(request_id = %rid.0, model = %model, mode, stream = req.stream, site = %primary_site, messages = req.messages.len(), tools = tools.len(), prompt_chars, "chat request"); // 请求日志 // 记录
    let true_stream = req.stream && cfg.TrueStream && tools.is_empty(); // 真流式判定：流式+开关+无工具 // 模式选择
    let ckey = cache_key(&primary_site, &model, &question, &tools_text); // 缓存键 // 复用判定
    let now = now_secs(); // 当前时间 // 缓存 TTL

    // 响应缓存命中：相同请求短时间重复时直接返回，不再操作浏览器 // 缓存说明
    if cfg.CacheTtlSecs > 0 { // 缓存开启时 // 判断
        let hit = st.cache.lock().await.get(&ckey, now); // 查缓存 // 命中判定
        if let Some(Value::String(text)) = hit { // 命中纯文本时 // 复用
            st.metrics.cache_hits.fetch_add(1, Ordering::Relaxed); // 命中计数 // 指标
            let prompt_tokens = openai::estimate_tokens(&question) + openai::estimate_tokens(&tools_text); // 估算提示 token // 用量
            let completion_tokens = openai::estimate_tokens(&text); // 估算回复 token // 用量
            st.metrics.tokens_estimated.fetch_add(prompt_tokens + completion_tokens, Ordering::Relaxed); // 累加 token // 指标
            st.metrics.record(true, started.elapsed().as_millis() as u64); // 记录成功 // 指标
            info!(request_id = %rid.0, "cache hit"); // 命中日志 // 记录
            if req.stream { // 流式命中 // 回放
                return replay_stream_response(&id, created, &model, &text); // 回放缓存文本 // SSE
            } // 流式结束
            let message = json!({ "role": "assistant", "content": text }); // 构造助手消息 // 非流式
            return Json(completion_json(&id, created, &model, message, "stop", prompt_tokens, completion_tokens)).into_response(); // 返回缓存响应 // JSON
        } // 命中结束
    } // 缓存判断结束

    // 非流式：故障转移重试 + 一次性返回 // 非流式说明
    if !req.stream { // 非流式分支 // 判断
        st.waiting.fetch_add(1, Ordering::SeqCst); // 排队计数加一 // 等待槽位
        let _permit = st.sem.acquire().await; // 获取并发槽位 // RAII 归还
        st.waiting.fetch_sub(1, Ordering::SeqCst); // 排队计数减一 // 取得槽位
        let candidates = build_candidates(&primary_site, &cfg); // 构造站点候选链 // 故障转移
        let mut last_err = String::from("no site available"); // 最近错误 // 兜底
        let mut used_site = primary_site.clone(); // 实际使用站点 // 记录
        let mut result: Option<StreamEnd> = None; // 成功结果 // 占位
        for site in &candidates { // 遍历候选站点 // 逐个尝试
            let manager = match st.manager_for_site(site).await { Ok(m) => m, Err(e) => { last_err = e; continue; } }; // 取管理器 // 失败跳过
            let driver = match manager.get().await { Ok(d) => d, Err(e) => { last_err = e; continue; } }; // 取驱动 // 失败跳过
            match ask(&driver, question.clone(), tools_text.clone(), tools.clone(), &model, mode, &cfg, site, reset, false, &images).await { // 发起请求 // 等待结果
                Ok(end) => { // 成功时 // 采用
                    if *site != primary_site { st.metrics.failovers.fetch_add(1, Ordering::Relaxed); } // 转移计数 // 指标
                    used_site = site.clone(); // 记录使用站点 // 历史归类
                    result = Some(end); // 保存结果 // 退出循环
                    break; // 成功即停 // 不再尝试
                } // 成功结束
                Err(e) => { warn!(request_id = %rid.0, site = %site, error = %e, "site failed, trying next"); last_err = e; continue; } // 失败转下一站点 // 故障转移
            } // 匹配结束
        } // 遍历结束
        let end = match result { // 取成功结果 // 判断
            Some(end) => end, // 有结果 // 使用
            None => { // 全失败 // 报错
                st.metrics.record(false, started.elapsed().as_millis() as u64); // 记录失败 // 指标
                warn!(request_id = %rid.0, error = %last_err, "chat failed on all sites"); // 失败日志 // 记录
                return upstream_error(&last_err); // 返回上游错误 // 结构化
            } // 无结果结束
        }; // 匹配结束
        let reply = end.result.clone().unwrap_or_default(); // 回复文本 // 取结果
        let reply_chars = reply.chars().count(); // 回复字符数 // 日志
        let tool_call = end.result.as_deref().and_then(openai::parse_tool_call_yaml); // 解析工具调用 // TYC 块
        let finish = if tool_call.is_some() { "tool_calls" } else { "stop" }; // 结束原因 // 协议
        let mut message = json!({ "role": "assistant", "content": reply.clone() }); // 助手消息 // 构造
        if let Some(call) = &tool_call { // 有工具调用时 // 覆盖
            message["content"] = Value::Null; // content 置 null // OpenAI 约定
            message["tool_calls"] = json!([tool_call_json(call, 0)]); // 填 tool_calls // 结构化
        } // 工具处理结束
        let prompt_tokens = openai::estimate_tokens(&question) + openai::estimate_tokens(&tools_text); // 估算提示 token // 用量
        let completion_tokens = openai::estimate_tokens(&reply); // 估算回复 token // 用量
        st.metrics.tokens_estimated.fetch_add(prompt_tokens + completion_tokens, Ordering::Relaxed); // 累加 token // 指标
        st.metrics.record(true, started.elapsed().as_millis() as u64); // 记录成功 // 指标
        // 写入会话历史：请求消息 + 助手回复 // 历史说明
        { // 历史作用域 // 加锁
            let mut history = st.history.lock().await; // 取历史锁 // 串行
            let mut messages = history_messages; // 请求消息 // 基底
            messages.push(message.clone()); // 追加助手回复 // 完整
            match history.Import(history_id, messages) { // 导入会话 // 写入
                Err(err) => warn!(session = history_id, error = %err, "history import failed"), // 失败提示 // 不阻断
                Ok(()) => { // 成功时 // 补元数据
                    history.SetModel(history_id, &model); // 设置模型 // 归类
                    history.SetSite(history_id, &used_site); // 设置站点 // 归类
                    if let Err(err) = history.SaveSession(history_id) { warn!(session = history_id, error = %err, "history save failed"); } // 落盘 // 容错
                } // 成功结束
            } // 导入结束
        } // 历史作用域结束
        // 缓存纯文本成功结果（工具调用不缓存，上下文相关） // 缓存说明
        if tool_call.is_none() && cfg.CacheTtlSecs > 0 { // 无工具且缓存开启 // 判断
            st.cache.lock().await.put(ckey, Value::String(reply), cfg.CacheTtlSecs, now, cfg.CacheMaxEntries); // 写缓存 // 复用
        } // 缓存结束
        info!(request_id = %rid.0, site = %used_site, reply_chars, tool_calls = usize::from(tool_call.is_some()), elapsed_ms = started.elapsed().as_millis() as u64, "chat reply"); // 回复日志 // 记录
        return Json(completion_json(&id, created, &model, message, finish, prompt_tokens, completion_tokens)).into_response(); // 返回非流式响应 // JSON
    } // 非流式分支结束

    // 流式：handler 只返回响应头 + 流，真正上游请求放到 spawn 任务 // 流式说明
    let (tx, rx) = mpsc::channel::<Result<Event, Infallible>>(32); // SSE 通道 // 背压 32
    let state = st.clone(); // 克隆状态 // 任务持有
    let history_model = model.clone(); // 历史模型 // 外层先落盘用
    let request_messages = history_messages.clone(); // 请求消息 // 外层先落盘用
    let task_model = model.clone(); // 历史模型克隆 // 流式任务用
    let task_messages = history_messages.clone(); // 请求消息克隆 // 流式任务用
    let stream_site = primary_site.clone(); // 流式站点 // 任务用
    let stream_cfg = cfg.clone(); // 配置快照 // 任务用
    let stream_question = question.clone(); // 问题 // 任务用
    let stream_tools_text = tools_text.clone(); // 工具文本 // 任务用
    let stream_tools = tools.clone(); // 工具 // 任务用
    let stream_images = images.clone(); // 图片 // 任务用
    let stream_model = model.clone(); // 模型 // 任务用
    let stream_id_resp = id.clone(); // 响应 id // 任务用
    let stream_ckey = ckey.clone(); // 缓存键 // 任务用
    let stream_now = now; // 时间戳 // 任务用
    tokio::spawn(async move { // 流式任务 // 后台执行
        let request_id = rid.0.clone(); // 请求 id // 日志
        state.waiting.fetch_add(1, Ordering::SeqCst); // 排队加一 // 等待槽位
        let _permit = state.sem.acquire().await; // 获取槽位 // RAII
        state.waiting.fetch_sub(1, Ordering::SeqCst); // 排队减一 // 取得
        // 先发空 role 分片：客户端确认流已建立 // 问候说明
        let greeting = chunk_json(&stream_id_resp, created, &stream_model, json!({ "role": "assistant", "content": "" }), Value::Null); // 问候分片 // 构造
        if tx.send(Ok(Event::default().data(greeting.to_string()))).await.is_err() { debug!(request_id = %request_id, "client disconnected before upstream"); return; } // 客户端断开 // 提前退出
        // 故障转移预选：挑一个额度未耗尽且驱动可用的站点 // 预选说明
        let (manager, used_site) = select_site(&state, &stream_site, &stream_cfg).await; // 选站点 // 故障转移
        if used_site != stream_site { state.metrics.failovers.fetch_add(1, Ordering::Relaxed); } // 转移计数 // 指标
        let driver = match manager.get().await { // 取驱动 // 可能失败
            Ok(d) => d, // 成功 // 使用
            Err(e) => { // 失败 // 报错收尾
                state.metrics.record(false, started.elapsed().as_millis() as u64); // 记录失败 // 指标
                send_error_and_done(&tx, &stream_id_resp, created, &stream_model, &e).await; // 发错误并结束 // SSE
                return; // 退出 // 结束
            } // 失败结束
        }; // 驱动获取结束
        let timeout = Duration::from_secs(stream_cfg.TimeoutSecs.max(1)); // 超时 // 配置
        if true_stream { // 真流式分支 // 增量推送
            state.metrics.streams_true.fetch_add(1, Ordering::Relaxed); // 真流式计数 // 指标
            let params = stream_params(&stream_question, &stream_tools_text, &stream_tools, &stream_model, mode, &stream_cfg, &used_site, reset, true, &stream_images); // 构造参数 // 真流式
            let stream_id = match register_stream(&driver, params).await { // 注册流 // 取 streamId
                Ok(sid) => sid, // 成功 // 使用
                Err(e) => { state.metrics.record(false, started.elapsed().as_millis() as u64); send_error_and_done(&tx, &stream_id_resp, created, &stream_model, &e).await; return; } // 失败收尾 // 退出
            }; // 注册结束
            let mut chunk_rx = driver.subscribe_chunks(&stream_id); // 订阅增量 // 实时接收
            let mut prev = String::new(); // 已发送全文 // 增量基准
            let mut streamed = String::new(); // 最新全文 // 历史记录
            while let Some(text) = chunk_rx.recv().await { // 逐段接收增量 // 直到流结束
                let delta = if text.starts_with(&prev) { text[prev.len()..].to_string() } else { text.clone() }; // 计算增量 // 前缀扩展
                prev = text.clone(); // 更新基准 // 下次比较
                streamed = text; // 记录全文 // 历史用
                if delta.is_empty() { continue; } // 空增量跳过 // 无内容
                let body = chunk_json(&stream_id_resp, created, &stream_model, json!({ "content": delta }), Value::Null); // 增量分片 // 构造
                if tx.send(Ok(Event::default().data(body.to_string()))).await.is_err() { debug!(request_id = %request_id, "client disconnected mid-stream"); return; } // 断开退出 // 背压
            } // 增量循环结束（通道关闭即 stream-end 已发生）
            // 取最终结果（stream-end 已存入 early，wait_stream 立即返回） // 收尾说明
            let end = match driver.wait_stream(&stream_id, timeout + Duration::from_secs(60)).await { // 等最终结果 // 容错
                Ok(end) => end, // 成功 // 使用
                Err(e) => { state.metrics.record(false, started.elapsed().as_millis() as u64); send_error_and_done(&tx, &stream_id_resp, created, &stream_model, &e).await; return; } // 失败收尾 // 退出
            }; // 匹配结束
            if !end.ok { // 上游失败 // 报错
                let e = friendly_error(&end.error.unwrap_or_default(), &stream_cfg, &used_site); // 友好错误 // 转译
                state.metrics.record(false, started.elapsed().as_millis() as u64); // 记录失败 // 指标
                send_error_and_done(&tx, &stream_id_resp, created, &stream_model, &e).await; // 发错误并结束 // SSE
                return; // 退出 // 结束
            } // 失败结束
            let reply = end.result.unwrap_or(streamed); // 最终回复（清洗后） // 优先清洗文本
            let completion_tokens = openai::estimate_tokens(&reply); // 估算回复 token // 用量
            let prompt_tokens = openai::estimate_tokens(&stream_question) + openai::estimate_tokens(&stream_tools_text); // 估算提示 token // 用量
            state.metrics.tokens_estimated.fetch_add(prompt_tokens + completion_tokens, Ordering::Relaxed); // 累加 token // 指标
            state.metrics.record(true, started.elapsed().as_millis() as u64); // 记录成功 // 指标
            let finish_body = chunk_json(&stream_id_resp, created, &stream_model, json!({}), json!("stop")); // 结束分片 // finish_reason
            let _ = tx.send(Ok(Event::default().data(finish_body.to_string()))).await; // 发结束 // SSE
            save_history(&state, history_id, task_messages, json!({ "role": "assistant", "content": reply.clone() }), &task_model, &used_site).await; // 写历史 // 记录
            if stream_cfg.CacheTtlSecs > 0 { state.cache.lock().await.put(stream_ckey, Value::String(reply), stream_cfg.CacheTtlSecs, stream_now, stream_cfg.CacheMaxEntries); } // 写缓存 // 复用
            let _ = tx.send(Ok(Event::default().data("[DONE]"))).await; // 结束哨兵 // SSE
            info!(request_id = %request_id, site = %used_site, elapsed_ms = started.elapsed().as_millis() as u64, "true-stream reply"); // 真流式日志 // 记录
            return; // 真流式完成 // 退出
        } // 真流式分支结束
        // 假流式（有工具或关闭真流式）：等完整结果再切片 // 假流式说明
        match ask(&driver, stream_question.clone(), stream_tools_text.clone(), stream_tools.clone(), &stream_model, mode, &stream_cfg, &used_site, reset, false, &stream_images).await { // 发起请求 // 等完整
            Ok(end) => { // 成功 // 切片发送
                let reply = end.result.clone().unwrap_or_default(); // 回复文本 // 取结果
                let reply_chars = reply.chars().count(); // 字符数 // 日志
                let tool_call = end.result.as_deref().and_then(openai::parse_tool_call_yaml); // 解析工具 // TYC
                let tool_calls = usize::from(tool_call.is_some()); // 工具数 // 日志
                match tool_call { // 分支处理 // 工具或文本
                    None => { // 纯文本 // 切片
                        for part in openai::split_chars(&reply, 120) { // 按字符切片 // 假流式
                            let body = chunk_json(&stream_id_resp, created, &stream_model, json!({ "content": part }), Value::Null); // 文本分片 // 构造
                            if tx.send(Ok(Event::default().data(body.to_string()))).await.is_err() { debug!(request_id = %request_id, "client disconnected mid-stream"); return; } // 断开退出 // 背压
                        } // 切片结束
                        let finish_body = chunk_json(&stream_id_resp, created, &stream_model, json!({}), json!("stop")); // 结束分片 // stop
                        let _ = tx.send(Ok(Event::default().data(finish_body.to_string()))).await; // 发结束 // SSE
                        save_history(&state, history_id, task_messages, json!({ "role": "assistant", "content": reply.clone() }), &task_model, &used_site).await; // 写历史 // 记录
                        if stream_cfg.CacheTtlSecs > 0 { state.cache.lock().await.put(stream_ckey, Value::String(reply.clone()), stream_cfg.CacheTtlSecs, stream_now, stream_cfg.CacheMaxEntries); } // 写缓存 // 复用
                    } // 纯文本结束
                    Some(call) => { // 工具调用 // 流式 tool_calls
                        let name = call.get("name").and_then(|v| v.as_str()).unwrap_or_default().to_string(); // 工具名 // 取
                        let args = args_json_string(&call); // 参数 JSON 字符串 // 取
                        let head = json!({ "tool_calls": [{ "index": 0, "id": tool_call_id(0), "type": "function", "function": { "name": name, "arguments": "" } }] }); // 首片带 id/name // 构造
                        let body = chunk_json(&stream_id_resp, created, &stream_model, head, Value::Null); // 首片 // 构造
                        if tx.send(Ok(Event::default().data(body.to_string()))).await.is_err() { debug!(request_id = %request_id, "client disconnected mid-stream"); return; } // 断开退出 // 背压
                        for part in openai::split_chars(&args, 60) { // 参数切片 // 累加
                            let delta = json!({ "tool_calls": [{ "index": 0, "function": { "arguments": part } }] }); // 参数分片 // 构造
                            let body = chunk_json(&stream_id_resp, created, &stream_model, delta, Value::Null); // 分片 // 构造
                            if tx.send(Ok(Event::default().data(body.to_string()))).await.is_err() { debug!(request_id = %request_id, "client disconnected mid-stream"); return; } // 断开退出 // 背压
                        } // 参数切片结束
                        let finish_body = chunk_json(&stream_id_resp, created, &stream_model, json!({}), json!("tool_calls")); // 结束分片 // tool_calls
                        let _ = tx.send(Ok(Event::default().data(finish_body.to_string()))).await; // 发结束 // SSE
                        save_history(&state, history_id, task_messages, json!({ "role": "assistant", "content": Value::Null, "tool_calls": [tool_call_json(&call, 0)] }), &task_model, &used_site).await; // 写历史 // 记录
                    } // 工具结束
                } // 分支结束
                let prompt_tokens = openai::estimate_tokens(&stream_question) + openai::estimate_tokens(&stream_tools_text); // 估算提示 token // 用量
                let completion_tokens = openai::estimate_tokens(&reply); // 估算回复 token // 用量
                state.metrics.tokens_estimated.fetch_add(prompt_tokens + completion_tokens, Ordering::Relaxed); // 累加 token // 指标
                state.metrics.record(true, started.elapsed().as_millis() as u64); // 记录成功 // 指标
                info!(request_id = %request_id, site = %used_site, reply_chars, tool_calls, elapsed_ms = started.elapsed().as_millis() as u64, "stream reply"); // 流式日志 // 记录
            } // 成功结束
            Err(e) => { // 失败 // 报错收尾
                state.metrics.record(false, started.elapsed().as_millis() as u64); // 记录失败 // 指标
                warn!(request_id = %request_id, error = %e, "stream failed"); // 失败日志 // 记录
                send_error_and_done(&tx, &stream_id_resp, created, &stream_model, &e).await; // 发错误并结束 // SSE
                return; // 退出 // 结束
            } // 失败结束
        } // 匹配结束
        let _ = tx.send(Ok(Event::default().data("[DONE]"))).await; // 结束哨兵 // SSE
    }); // 流式任务结束

    let response = Sse::new(ReceiverStream::new(rx)).keep_alive(KeepAlive::default()).into_response(); // 构造 SSE 响应 // 保活
    // 先落一份请求记录（流中断也能查到），助手回复由任务补写 // 历史说明
    { // 历史作用域 // 加锁
        let mut history = st.history.lock().await; // 取历史锁 // 串行
        match history.ImportIfAbsent(history_id, request_messages) { // 不存在时导入 // 先落盘
            Err(err) => warn!(session = history_id, error = %err, "history import failed"), // 失败提示 // 不阻断
            Ok(()) => { // 成功 // 补元数据
                history.SetModel(history_id, &history_model); // 设置模型 // 归类
                history.SetSite(history_id, &primary_site); // 设置站点 // 归类
                if let Err(err) = history.SaveSession(history_id) { warn!(session = history_id, error = %err, "history save failed"); } // 落盘 // 容错
            } // 成功结束
        } // 导入结束
    } // 历史作用域结束
    response // 返回 SSE 响应 // 流式
} // 对话处理器结束

/// 构造站点候选链：主站点 + 配置的备用站点（去重、去空）。 // 函数说明
fn build_candidates(primary: &str, cfg: &Config) -> Vec<String> { // 定义候选构造 // 返回站点列表
    let mut candidates = vec![primary.to_string()]; // 主站点优先 // 初始化
    for s in &cfg.FallbackSites { // 遍历备用站点 // 追加
        let s = s.trim().to_ascii_lowercase(); // 归一化 // 小写
        if !s.is_empty() && !candidates.contains(&s) { candidates.push(s); } // 非空且不重复 // 加入
    } // 遍历结束
    candidates // 返回候选链 // 故障转移
} // 候选构造结束

/// 流式故障转移预选：依次检查候选站点的驱动可用性与额度，返回第一个健康站点。 // 函数说明
async fn select_site(st: &AppState, primary: &str, cfg: &Config) -> (Arc<DriverManager>, String) { // 定义预选 // 返回管理器与站点
    let candidates = build_candidates(primary, cfg); // 候选链 // 复用
    for site in &candidates { // 遍历候选 // 逐个检查
        let manager = match st.manager_for_site(site).await { Ok(m) => m, Err(_) => continue }; // 取管理器 // 失败跳过
        let driver = match manager.get().await { Ok(d) => d, Err(_) => continue }; // 取驱动 // 不可用跳过
        let limited = driver.rpc("quota", json!({}), Duration::from_secs(8)).await // 额度探测 // 尽力而为
            .ok().and_then(|v| v.get("limited").and_then(|l| l.as_bool())).unwrap_or(false); // 取 limited 标志 // 默认未耗尽
        if limited { continue; } // 额度耗尽跳过 // 转下一站点
        return (manager, site.clone()); // 返回健康站点 // 选中
    } // 遍历结束
    let manager = st.manager_for_site(primary).await.unwrap_or_else(|_| st.manager.clone()); // 全不健康回退主站点 // 让真实错误 surfaced
    (manager, primary.to_string()) // 返回主站点 // 兜底
} // 预选结束

/// 构造 streamAsk 参数。 // 函数说明
fn stream_params(question: &str, tools_text: &str, tools: &[Value], model: &str, mode: &str, cfg: &Config, site_name: &str, reset: bool, true_stream: bool, images: &[String]) -> Value { // 定义参数构造 // 返回 JSON
    let timeout = Duration::from_secs(cfg.TimeoutSecs.max(1)); // 超时 // 配置
    let mut params = json!({ // 基础参数 // 构造
        "question": question, // 问题文本 // 主体
        "model": model, // 模型标识 // 选择
        "profile": "default", // 浏览器 profile // 默认
        "headless": cfg.Headless, // 无头开关 // 配置
        "reset": "auto", // 自动续接 // 默认
        "maxTurnsPerChat": 50, // 单会话最大轮数 // 自动摘要
        "timeoutMs": timeout.as_millis() as u64, // 超时毫秒 // 内层
        "trueStream": true_stream // 真流式开关 // 驱动增量
    }); // 基础参数结束
    if reset { params["reset"] = json!(true); } // 强制新会话 // 覆盖
    if !tools_text.is_empty() { params["toolsText"] = json!(tools_text); } // 工具提示词 // 有则带
    if !tools.is_empty() { params["tools"] = json!(tools); } // 工具定义 // 有则带
    if mode == "expert" && site_name == "deepseek" { params["calibKey"] = json!("deepseek-reasoner"); } // DeepSeek 专家校准 // 回放点击
    if !images.is_empty() { params["images"] = json!(images); } // 多模态图片 // 交给驱动注入
    params // 返回参数 // 构造完成
} // 参数构造结束

/// 注册流：发 streamAsk RPC，返回 streamId。 // 函数说明
async fn register_stream(driver: &Arc<Driver>, params: Value) -> Result<String, String> { // 定义注册 // 返回 streamId
    let started = driver.rpc("streamAsk", params, Duration::from_secs(30)).await?; // 发 RPC // 取响应
    let stream_id = started.get("streamId").and_then(|v| v.as_str()).ok_or_else(|| "driver returned no streamId".to_string())?.to_string(); // 取 streamId // 校验
    debug!(stream_id = %stream_id, "driver stream registered"); // 注册日志 // 记录
    Ok(stream_id) // 返回 streamId // 成功
} // 注册结束

/// 发起一次请求并等最终结果（非流式 / 假流式用）。 // 函数说明
async fn ask(driver: &Arc<Driver>, question: String, tools_text: String, tools: Vec<Value>, model: &str, mode: &str, cfg: &Config, site_name: &str, reset: bool, true_stream: bool, images: &[String]) -> Result<StreamEnd, String> { // 定义请求 // 返回结果
    let timeout = Duration::from_secs(cfg.TimeoutSecs.max(1)); // 超时 // 配置
    let params = stream_params(&question, &tools_text, &tools, model, mode, cfg, site_name, reset, true_stream, images); // 构造参数 // 复用
    let stream_id = register_stream(driver, params).await?; // 注册流 // 取 id
    let end = driver.wait_stream(&stream_id, timeout + Duration::from_secs(60)).await?; // 等最终结果 // 多留 60 秒
    if !end.ok { // 上游失败 // 转译
        let err = end.error.unwrap_or_else(|| format!("{site_name} web error")); // 取错误 // 兜底
        return Err(friendly_error(&err, cfg, site_name)); // 友好错误 // 返回
    } // 失败结束
    Ok(end) // 返回结果 // 成功
} // 请求结束

/// 保存会话历史：请求消息 + 助手回复，并设置模型/站点元数据。 // 函数说明
async fn save_history(st: &AppState, history_id: u64, mut messages: Vec<Value>, reply: Value, model: &str, site: &str) { // 定义历史保存 // 无返回
    messages.push(reply); // 追加助手回复 // 完整
    let mut history = st.history.lock().await; // 取历史锁 // 串行
    match history.Import(history_id, messages) { // 导入会话 // 写入
        Err(err) => warn!(session = history_id, error = %err, "history import failed"), // 失败提示 // 不阻断
        Ok(()) => { // 成功 // 补元数据
            history.SetModel(history_id, model); // 设置模型 // 归类
            history.SetSite(history_id, site); // 设置站点 // 归类
            if let Err(err) = history.SaveSession(history_id) { warn!(session = history_id, error = %err, "history save failed"); } // 落盘 // 容错
        } // 成功结束
    } // 导入结束
} // 历史保存结束

/// 发送错误分片 + 结束分片 + DONE 哨兵（流式失败收尾）。 // 函数说明
async fn send_error_and_done(tx: &mpsc::Sender<Result<Event, Infallible>>, id: &str, created: u64, model: &str, err: &str) { // 定义错误收尾 // 无返回
    let text = format!("[错误] {err}"); // 错误文本 // 前缀
    let body = chunk_json(id, created, model, json!({ "content": text }), Value::Null); // 错误分片 // 构造
    let _ = tx.send(Ok(Event::default().data(body.to_string()))).await; // 发错误 // SSE
    let finish = chunk_json(id, created, model, json!({}), json!("stop")); // 结束分片 // stop
    let _ = tx.send(Ok(Event::default().data(finish.to_string()))).await; // 发结束 // SSE
    let _ = tx.send(Ok(Event::default().data("[DONE]"))).await; // 结束哨兵 // SSE
} // 错误收尾结束

/// 回放缓存文本为 SSE 响应（缓存命中时的流式返回）。 // 函数说明
fn replay_stream_response(id: &str, created: u64, model: &str, text: &str) -> Response { // 定义回放 // 返回响应
    let (tx, rx) = mpsc::channel::<Result<Event, Infallible>>(32); // SSE 通道 // 背压
    let id = id.to_string(); // 克隆 id // 任务用
    let model = model.to_string(); // 克隆模型 // 任务用
    let text = text.to_string(); // 克隆文本 // 任务用
    tokio::spawn(async move { // 回放任务 // 后台
        let greeting = chunk_json(&id, created, &model, json!({ "role": "assistant", "content": "" }), Value::Null); // 问候分片 // 构造
        let _ = tx.send(Ok(Event::default().data(greeting.to_string()))).await; // 发问候 // SSE
        for part in openai::split_chars(&text, 120) { // 切片 // 回放
            let body = chunk_json(&id, created, &model, json!({ "content": part }), Value::Null); // 文本分片 // 构造
            if tx.send(Ok(Event::default().data(body.to_string()))).await.is_err() { return; } // 断开退出 // 背压
        } // 切片结束
        let finish = chunk_json(&id, created, &model, json!({}), json!("stop")); // 结束分片 // stop
        let _ = tx.send(Ok(Event::default().data(finish.to_string()))).await; // 发结束 // SSE
        let _ = tx.send(Ok(Event::default().data("[DONE]"))).await; // 结束哨兵 // SSE
    }); // 任务结束
    Sse::new(ReceiverStream::new(rx)).keep_alive(KeepAlive::default()).into_response() // 构造 SSE 响应 // 返回
} // 回放结束

/// 构造一个 SSE 分片 JSON。 // 函数说明
fn chunk_json(id: &str, created: u64, model: &str, delta: Value, finish: Value) -> Value { // 定义分片构造 // 返回 JSON
    json!({ // 构造分片 // OpenAI 格式
        "id": id, // 响应 id // 关联
        "object": "chat.completion.chunk", // 对象类型 // 分片
        "created": created, // 创建时间 // 协议
        "model": model, // 模型 // 协议
        "choices": [{ "index": 0, "delta": delta, "finish_reason": finish }] // 选择项 // 增量与结束
    }) // 构造结束
} // 分片构造结束

/// 构造非流式完整响应 JSON（含 usage 估算）。 // 函数说明
fn completion_json(id: &str, created: u64, model: &str, message: Value, finish: &str, prompt_tokens: u64, completion_tokens: u64) -> Value { // 定义完整响应构造 // 返回 JSON
    json!({ // 构造响应 // OpenAI 格式
        "id": id, // 响应 id // 唯一
        "object": "chat.completion", // 对象类型 // 完整
        "created": created, // 创建时间 // 协议
        "model": model, // 模型 // 协议
        "choices": [{ "index": 0, "message": message, "finish_reason": finish }], // 选择项 // 消息与结束
        "usage": { "prompt_tokens": prompt_tokens, "completion_tokens": completion_tokens, "total_tokens": prompt_tokens + completion_tokens } // 用量估算 // 近似
    }) // 构造结束
} // 完整响应构造结束

/// 把驱动原始错误翻译成对 API 使用者友好的提示（登录态缺失带可操作指引）。 // 函数说明
fn friendly_error(err: &str, cfg: &Config, site_name: &str) -> String { // 定义友好错误 // 返回文本
    if err.starts_with("login required") { // 登录缺失时 // 改写
        let site = if site_name.is_empty() { cfg.SiteName() } else { site_name.to_string() }; // 取站点名 // 兜底
        format!( // 构造指引 // 带登录地址
            "{site} web is not logged in. Open http://{}/login?site={site} in a browser (GET /login opens one), sign in once (phone code or WeChat QR), then retry. The session is stored in the local browser profile, so it is per machine.", // 登录指引模板 // 可操作
            cfg.Host // 监听地址 // 拼接
        ) // 构造结束
    } else { // 其他错误 // 原样
        err.to_string() // 返回原始错误 // 保留
    } // 条件结束
} // 友好错误结束

/// 把 YAML 解析出的 tool_call 转成 OpenAI 的 tool_calls 项（arguments 必须是 JSON 字符串）。 // 函数说明
fn tool_call_json(call: &Value, index: usize) -> Value { // 定义工具项构造 // 返回 JSON
    let name = call.get("name").and_then(|v| v.as_str()).unwrap_or_default(); // 取工具名 // 兜底
    json!({ // 构造工具项 // OpenAI 格式
        "index": index, // 序号 // 归组
        "id": tool_call_id(index), // 唯一 id // 关联
        "type": "function", // 类型 // 函数
        "function": { "name": name, "arguments": args_json_string(call) } // 函数名与参数 // 结构化
    }) // 构造结束
} // 工具项构造结束

/// args 可能是对象/字符串/标量，统一序列化成 JSON 字符串。 // 函数说明
fn args_json_string(call: &Value) -> String { // 定义参数序列化 // 返回字符串
    match call.get("args") { // 取 args // 分支
        Some(Value::String(s)) => s.clone(), // 已是字符串 // 直接用
        Some(v) => serde_json::to_string(v).unwrap_or_else(|_| "{}".to_string()), // 对象序列化 // 兜底
        None => "{}".to_string(), // 缺失兜底 // 空对象
    } // 匹配结束
} // 参数序列化结束

/// 每次调用给一个唯一 id，客户端靠它把后续分片归组。 // 函数说明
fn tool_call_id(index: usize) -> String { // 定义工具 id // 返回字符串
    let millis = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0); // 取毫秒时间戳 // 唯一
    format!("call_{millis}_{index}") // 拼接 id // 唯一
} // 工具 id 结束

/// 请求没带 model 时按站点给个默认值。 // 函数说明
fn fallback_model(cfg: &Config) -> String { // 定义默认模型 // 返回字符串
    match cfg.SiteName().as_str() { // 按站点分支 // 选择
        "qwen" => "qwen3.7-plus".to_string(), // 千问默认 // 模型
        "doubao" => "doubao-pro".to_string(), // 豆包默认 // 模型
        "gpt" => "auto".to_string(), // GPT 默认 // 模型
        _ => "deepseek-chat".to_string(), // 其他默认 // 模型
    } // 匹配结束
} // 默认模型结束