//! 选择器测试路由：在已登录页面上验证覆盖选择器是否能匹配元素。

use std::sync::Arc; // 引入共享引用类型
use std::time::Duration; // 引入超时类型

use axum::extract::State; // 引入状态提取器
use axum::response::{IntoResponse, Response}; // 引入响应 trait 与类型
use axum::Json; // 引入 JSON 响应包装
use serde_json::{json, Map, Value}; // 引入 JSON 构造与对象类型
use tracing::info; // 引入日志宏

use crate::api::errors::upstream_error; // 引入上游错误响应函数
use crate::app_status::AppState; // 引入应用状态类型

pub async fn test(State(st): State<Arc<AppState>>, Json(body): Json<Value>) -> Response { // 定义选择器测试处理器
  let site = body.get("site").and_then(|v| v.as_str()).unwrap_or("").trim().to_ascii_lowercase(); // 读取请求指定的站点
  let manager = if site.is_empty() { Arc::clone(&st.manager) } else { match st.manager_for_site(&site).await { // 按站点选择驱动管理器
    Ok(m) => m, // 管理器获取成功
    Err(e) => return upstream_error(&e), // 管理器获取失败时返回错误
  } }; // 管理器选择结束
  let driver = match manager.get().await { // 从管理器取得驱动
    Ok(d) => d, // 驱动获取成功
    Err(e) => return upstream_error(&e), // 驱动获取失败时返回错误
  }; // 驱动选择结束
  if let Some(expression) = body.get("expression").and_then(|v| v.as_str()) { // 支持直接执行调试表达式
    return match driver.rpc("eval", json!({ "expression": expression }), Duration::from_secs(10)).await { // 调用驱动执行表达式
      Ok(v) => Json(json!({ "result": v })).into_response(), // 返回表达式结果
      Err(e) => upstream_error(&e), // 执行失败时返回错误
    }; // 表达式处理结束
  } // 调试表达式分支结束
  let selectors = body.get("selectors").and_then(|v| v.as_object()).cloned().unwrap_or_default(); // 读取待测试的选择器集合
  let mut results = Map::new(); // 初始化结果对象
  for (key, val) in selectors { // 遍历每个选择器
    let sel = val.as_str().unwrap_or(""); // 取选择器字符串
    let expr = format!("(() => {{ const els = document.querySelectorAll({}); let visible = 0; for (const el of els) {{ const r = el.getBoundingClientRect(); if (r.width > 0 && r.height > 0) visible++; }} return {{ count: els.length, visible, html: els.length ? els[els.length - 1].outerHTML.slice(0, 800) : '' }}; }})()", json!(sel)); // 构造页面表达式，返回匹配数量与最后一个元素的 HTML 片段
    match driver.rpc("eval", json!({ "expression": expr }), Duration::from_secs(10)).await { // 在驱动页面中执行表达式
      Ok(v) => { results.insert(key, v); }, // 执行成功时记录结果
      Err(e) => { results.insert(key, json!({ "error": e })); }, // 执行失败时记录错误
    } // RPC 处理结束
  } // 遍历结束
  info!(site = %site, "selectors test completed"); // 记录测试完成日志
  Json(json!({ "site": site, "results": results })).into_response() // 返回测试结果
} // 测试处理器结束

/// 按请求 site 取驱动（空则用主驱动），供 reload/repair 复用。 // 函数说明
async fn driver_for(st: &AppState, body: &Value) -> Result<Arc<crate::driver::Driver>, String> { // 定义驱动获取 // 返回驱动
  let site = body.get("site").and_then(|v| v.as_str()).unwrap_or("").trim().to_ascii_lowercase(); // 取站点 // 归一化
  let manager = if site.is_empty() { Arc::clone(&st.manager) } else { st.manager_for_site(&site).await? }; // 选管理器 // 主或指定
  manager.get().await // 取驱动 // 懒启动
} // 驱动获取结束

/// `POST /selectors/reload`：热加载 site-overrides.json，无需重启浏览器。 // 函数说明
pub async fn reload(State(st): State<Arc<AppState>>, Json(body): Json<Value>) -> Response { // 定义热加载处理器
  let driver = match driver_for(&st, &body).await { // 取驱动 // 容错
    Ok(d) => d, // 成功 // 使用
    Err(e) => return upstream_error(&e), // 失败返回错误 // 结构化
  }; // 驱动获取结束
  match driver.rpc("reloadOverrides", json!({}), Duration::from_secs(10)).await { // 调用驱动热加载 // RPC
    Ok(v) => Json(v).into_response(), // 返回结果 // 成功
    Err(e) => upstream_error(&e), // 失败返回错误 // 结构化
  } // RPC 结束
} // 热加载处理器结束

/// `POST /selectors/repair`：自适应修复——探测通用输入框并写回覆盖配置。 // 函数说明
pub async fn repair(State(st): State<Arc<AppState>>, Json(body): Json<Value>) -> Response { // 定义修复处理器
  let driver = match driver_for(&st, &body).await { // 取驱动 // 容错
    Ok(d) => d, // 成功 // 使用
    Err(e) => return upstream_error(&e), // 失败返回错误 // 结构化
  }; // 驱动获取结束
  match driver.rpc("repair", json!({}), Duration::from_secs(60)).await { // 调用驱动修复 // 留足探测时间
    Ok(v) => Json(v).into_response(), // 返回修复结果 // 成功
    Err(e) => upstream_error(&e), // 失败返回错误 // 结构化
  } // RPC 结束
} // 修复处理器结束
