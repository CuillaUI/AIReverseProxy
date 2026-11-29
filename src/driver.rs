//! 与 Node 版 `cjs/*-driver.cjs` 的通信层。
//!
//! 协议是「一行一个 JSON」的 RPC（不是 LSP 那种 `Content-Length` 分帧）：
//! - 请求：`{"id":1,"method":"streamAsk","params":{...}}`
//! - 应答：`{"id":1,"ok":true,"result":{...}}`
//! - 事件：`{"event":"stream-end","streamId":"s1",...}`（无 id，异步推送）
//!
//! 底层是推送模型，上层想要 `Future`，所以用三张表

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Deserialize;
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, Command};
use tokio::sync::{mpsc, oneshot, watch, Mutex as AsyncMutex}; // 引入异步通道原语 // 增量流式
use tracing::{debug, info, warn};

// driver 解析出来的工具调用：形如 {"type":"tool_call","name":"...","args":{...}}
// 注意：cjs 驱动返回的键是 `arguments`（JSON 字符串），旧版才是 `args`，两个都要收。
#[derive(Clone, Debug, Deserialize)]
pub struct DriverToolCall {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub args: Option<Value>,
    #[serde(default)]
    pub arguments: Option<Value>,
}

impl DriverToolCall {
    /// 取参数：优先 `args`，退回 `arguments`（字符串或对象都可能）。
    pub fn args_value(&self) -> Option<&Value> {
        self.args.as_ref().or(self.arguments.as_ref())
    }
}

#[derive(Clone, Debug, Default, Deserialize)]
pub struct StreamEnd {
    #[serde(default)]
    pub ok: bool,
    #[serde(default)]
    pub result: Option<String>,
    #[serde(default)]
    pub error: Option<String>,
    // 驱动用的是驼峰 toolCalls；serde 默认不会自动匹配，必须显式 rename
    #[serde(default, rename = "toolCalls")]
    pub tool_calls: Vec<DriverToolCall>,
}

/// DS网页端的特殊性,其模型切换是通过点击一个"深度思考"的功能实现,因此需要使用录制的方式来进行切换.
/// 专家模式的“校准数据”：driver 回放这串点击来切模型。
/// 首次启动写到 `<base>/calibration.json`，driver 自己读（专门给deepseek 驱动用）。
const CALIBRATION: &str = r#"{
  "deepseek-reasoner": [
    { "tag": "div", "cls": "dfb78875", "text": "专家模式", "aria": "", "role": "" }
  ]
}"#;

/// 启动驱动时下发的运行时参数（不经过环境变量）。
#[derive(Clone, Debug, Default)]
pub struct DriverOptions {
    /// 浏览器可执行文件（绝对路径），空则驱动自动探测
    pub chrome_path: Option<String>,
    /// 浏览器代理，空则不用
    pub proxy: String,
}

/// Node 运行时解析结果：可执行文件路径 + 是否需要以“纯 Node 模式”启动。
struct NodeRuntime {
    // 真正要执行的可执行文件
    program: PathBuf,
    // 用 Electron 兜底时为 true，需要注入 ELECTRON_RUN_AS_NODE=1 让它当 node 用
    run_as_node: bool,
}

/// 按优先级挑选 Node 运行时，保证便携包在没装 Node 的机器上也能跑：
/// 1. `node\node.exe`（用户自带或随包分发的官方 Node，版本可控）
/// 2. `electron\electron.exe`（便携包必带；ELECTRON_RUN_AS_NODE=1 时它就是纯净的 Node）
/// 3. PATH 里的 `node`（开发机常见，兜底）
fn resolve_node() -> NodeRuntime {
    // 手动覆盖通道：排障时可用 AIREVERSEPROXY_NODE 指到任意 node.exe / electron.exe
    if let Ok(value) = std::env::var("AIREVERSEPROXY_NODE") {
        let trimmed = value.trim().trim_matches('"');
        if !trimmed.is_empty() {
            let program = PathBuf::from(trimmed);
            if program.is_file() {
                // 文件名里带 electron 就按 Electron 兜底模式处理
                let is_electron = program
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .map(|s| s.to_ascii_lowercase().contains("electron"))
                    .unwrap_or(false);
                return NodeRuntime {
                    program,
                    run_as_node: is_electron,
                };
            }
        }
    }
    // 程序根目录、上一级、上两级都查：开发时 exe 在 target\release 或 dist，便携包里在包内 dist\
    let root = crate::app_root::Root();
    let mut dirs: Vec<&Path> = vec![root];
    if let Some(parent) = root.parent() {
        dirs.push(parent);
        if let Some(grand) = parent.parent() {
            dirs.push(grand);
        }
    }
    // 去重，避免 root 就是盘根时重复扫描同一目录
    let mut seen: Vec<PathBuf> = Vec::new();
    let dirs: Vec<&Path> = dirs
        .into_iter()
        .filter(|dir| {
            let key = dir.to_path_buf();
            if seen.contains(&key) {
                false
            } else {
                seen.push(key);
                true
            }
        })
        .collect();
    // 第一优先：显式分发的 node 运行时
    let node_name = if cfg!(windows) { "node.exe" } else { "node" };
    for dir in &dirs {
        let exe = dir.join("node").join(node_name);
        if exe.is_file() {
            return NodeRuntime {
                program: exe,
                run_as_node: false,
            };
        }
    }
    // 第二优先：便携包自带的 Electron（体积已有，复用它的内置 Node，不额外增加包体）
    let electron_name = if cfg!(windows) { "electron.exe" } else { "electron" };
    for dir in &dirs {
        let exe = dir.join("electron").join(electron_name);
        if exe.is_file() {
            return NodeRuntime {
                program: exe,
                run_as_node: true,
            };
        }
    }
    // 最后兜底：交给系统 PATH 解析，spawn 失败时再给出可操作的提示
    NodeRuntime {
        program: PathBuf::from("node"),
        run_as_node: false,
    }
}

/// 相对路径一律按程序根目录展开，避免 Node/浏览器子进程解析不一致。
fn absolute_path(path: &Path) -> PathBuf {
    if path.is_absolute() {
        path.to_path_buf()
    } else {
        crate::app_root::Root().join(path)
    }
}

fn is_deepseek(driver_path: &Path) -> bool {
    driver_path
        .file_name()
        .and_then(|name| name.to_str())
        .map(|name| name.starts_with("deepseek"))
        .unwrap_or(false)
}

pub struct Driver {
    // 保留句柄：tokio 的 Child 默认不会 kill_on_drop，丢了就成孤儿进程；
    // 同时这也是超时/退出时 kill 的入口。
    child: Mutex<Child>,
    // 多个请求可能同时写同一个管道，必须串行化；因为跨 .await 持锁，只能用 tokio 的异步 Mutex
    stdin: AsyncMutex<ChildStdin>,
    // 请求 id 用原子量
    seq: AtomicU64,
    // std::sync::Mutex 足够：临界区里没有 .await，比 tokio::Mutex 便宜
    pending: Mutex<HashMap<u64, oneshot::Sender<Result<Value, String>>>>,
    // streamId -> 正在 await 最终结果的调用方
    streams: Mutex<HashMap<String, oneshot::Sender<StreamEnd>>>,
    // stream-end 可能比 wait_stream 先到，先存这里，避免结果丢失（竞态补偿）
    early: Mutex<HashMap<String, StreamEnd>>,
    // streamId -> 增量文本发送端：真流式时把网页生成增量实时推给调用方
    chunks: Mutex<HashMap<String, mpsc::Sender<String>>>,
    // 增量可能比订阅先到，先缓冲这里，订阅时一次性 drain（竞态补偿）
    early_chunks: Mutex<HashMap<String, Vec<String>>>,
    // watch 适合“状态变化广播”：用 borrow() 读当前值，send(true) 唤醒等待者
    ready_tx: watch::Sender<bool>,
    ready_rx: watch::Receiver<bool>,
    // stdout 读到 EOF 时置 false，让等待方立刻失败，而不是干等到超时
    alive: AtomicBool,
}

impl Driver {
    pub async fn start(
        driver_path: &Path,
        base: &Path,
        options: &DriverOptions,
    ) -> Result<Arc<Driver>, String> {
        // 配置里的相对路径按程序根目录补全：浏览器/Node 子进程对相对路径的解析
        // 不一定跟网关一致（尤其 `--user-data-dir`），必须传绝对路径。
        let driver_path = absolute_path(driver_path);
        let base = absolute_path(base);
        // 只有 deepseek 需要校准数据；其它驱动的 calibration.json 没有消费方
        if is_deepseek(&driver_path) {
            std::fs::create_dir_all(&base).map_err(|e| format!("mkdir base: {e}"))?;
            let calib = base.join("calibration.json");
            if !calib.exists() {
                let _ = std::fs::write(&calib, CALIBRATION);
            }
        }
        // 三段管道：stdin 发请求，stdout 收应答/事件，stderr 转发日志
        // 换机器登录失败的根因就在这一行：旧逻辑写死 "node"，没装 Node 的机器直接 spawn 失败。
        let node = resolve_node();
        let mut cmd = Command::new(&node.program);
        // 用 Electron 兜底时必须置位，否则它会当成 GUI 程序启动而不是脚本解释器
        if node.run_as_node {
            cmd.env("ELECTRON_RUN_AS_NODE", "1");
        }
        cmd.arg(&driver_path)
            .current_dir(crate::app_root::Root())
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped());
        let mut child = cmd.spawn().map_err(|e| {
            format!(
                "找不到可用的 Node 运行时（尝试执行 {}）：{e}。\
                 解决办法：安装 Node.js，或把 node.exe 放到程序目录的 node\\ 文件夹；\
                 使用便携包时请确认 electron\\electron.exe 还在包里。",
                node.program.display()
            )
        })?;
        info!(
            pid = ?child.id(),
            driver = %driver_path.display(),
            base = %base.display(),
            node = %node.program.display(),
            run_as_node = node.run_as_node,
            "driver spawned"
        );
        // take() 把管道所有权从 Child 手里拿走（对应字段变成 None），之后由 Driver 持有
        let stdin = child.stdin.take().ok_or("no child stdin")?;
        let stdout = child.stdout.take().ok_or("no child stdout")?;
        let stderr = child.stderr.take().ok_or("no child stderr")?;
        // watch::channel 初值 false；读取任务收到 ready 事件时 send(true)
        let (ready_tx, ready_rx) = watch::channel(false);
        let driver = Arc::new(Driver {
            child: Mutex::new(child),
            stdin: AsyncMutex::new(stdin),
            seq: AtomicU64::new(0),
            pending: Mutex::new(HashMap::new()),
            streams: Mutex::new(HashMap::new()),
            early: Mutex::new(HashMap::new()),
            chunks: Mutex::new(HashMap::new()), // 初始化增量通道表 // 真流式
            early_chunks: Mutex::new(HashMap::new()), // 初始化增量缓冲表 // 竞态补偿
            ready_tx,
            ready_rx,
            alive: AtomicBool::new(true),
        });
        // 共享 Arc：读取任务需要回调 dispatch，而 Driver 又要留给调用方使用
        tokio::spawn(read_stdout(driver.clone(), stdout));
        tokio::spawn(read_stderr(driver.clone(), stderr));
        // 启动失败时主动收回node 进程
        match driver.wait_ready(Duration::from_secs(25)).await {
            Ok(()) => {
                // 浏览器路径/代理通过 RPC 下发
                let config = json!({
                    "config": {
                        "chromePath": options.chrome_path.clone().unwrap_or_default(),
                        "proxy": options.proxy.clone(),
                    }
                });
                if let Err(err) = driver
                    .rpc("config", config, Duration::from_secs(5))
                    .await
                {
                    warn!(error = %err, "driver config rpc failed");
                }
                Ok(driver)
            }
            Err(e) => {
                if let Ok(mut c) = driver.child.lock() {
                    let _ = c.start_kill();
                }
                Err(e)
            }
        }
    }

    pub fn is_alive(&self) -> bool {
        self.alive.load(Ordering::SeqCst)
    }

    // 轮询而不是单纯等 watch 通知：顺便检查进程是否已死，能更快报错
    pub async fn wait_ready(&self, dur: Duration) -> Result<(), String> {
        let deadline = tokio::time::Instant::now() + dur;
        loop {
            // borrow() 读 watch 的当前值（不阻塞），send(true) 后这里立刻可见
            if *self.ready_rx.borrow() {
                return Ok(());
            }
            if !self.is_alive() {
                return Err("driver exited before ready（看 stderr 日志：路径/Node/浏览器）".to_string());
            }
            if tokio::time::Instant::now() >= deadline {
                return Err("driver not ready (timeout)".to_string());
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }

    // 发一条 RPC 并等对应 id 的应答；id 是请求/响应之间唯一的关联键
    pub async fn rpc(&self, method: &str, params: Value, timeout: Duration) -> Result<Value, String> {
        if !self.is_alive() {
            return Err("driver is not running".to_string());
        }
        // 先登记 oneshot 再写管道：应答可能来得非常快，顺序反了会丢
        let id = self.seq.fetch_add(1, Ordering::SeqCst) + 1;
        let (tx, rx) = oneshot::channel();
        self.pending.lock().unwrap().insert(id, tx);
        // 协议以换行分帧，所以写入时一定要补 \n
        let line = json!({ "id": id, "method": method, "params": params }).to_string();
        {
            let mut stdin = self.stdin.lock().await;
            if let Err(e) = stdin.write_all(format!("{line}\n").as_bytes()).await {
                self.pending.lock().unwrap().remove(&id);
                return Err(format!("write to driver: {e}"));
            }
        }
        // timeout 包住的是本地等待，不会取消 driver 侧的任务；超时后清理登记防泄漏
        match tokio::time::timeout(timeout, rx).await {
            Ok(Ok(res)) => res,
            Ok(Err(_)) => Err("driver dropped the request".to_string()),
            Err(_) => {
                self.pending.lock().unwrap().remove(&id);
                Err(format!("driver rpc timeout: {method}"))
            }
        }
    }

    // streamAsk 只返回 streamId，最终文本靠后续 stream-end 事件送达
    pub async fn wait_stream(&self, stream_id: &str, timeout: Duration) -> Result<StreamEnd, String> {
        // 竞态：事件可能比本函数更早到达，dispatch 会暂存在 early
        if let Some(end) = self.early.lock().unwrap().remove(stream_id) {
            return Ok(end);
        }
        let (tx, rx) = oneshot::channel();
        self.streams
            .lock()
            .unwrap()
            .insert(stream_id.to_string(), tx);
        match tokio::time::timeout(timeout, rx).await {
            Ok(Ok(end)) => Ok(end),
            Ok(Err(_)) => Err("driver dropped the stream".to_string()),
            Err(_) => {
                self.streams.lock().unwrap().remove(stream_id);
                Err("waiting for the reply timed out".to_string())
            }
        }
    }

    // 订阅某个流的增量文本：返回接收端，网页每生成一段就推一次（真流式）。
    // 订阅前已到的增量先缓冲在 early_chunks，这里一次性 drain，避免丢首段。
    pub fn subscribe_chunks(&self, stream_id: &str) -> mpsc::Receiver<String> { // 定义增量订阅 // 返回接收端
        let (tx, rx) = mpsc::channel::<String>(256); // 建增量通道 // 容量 256 背压
        let early = self.early_chunks.lock().unwrap().remove(stream_id).unwrap_or_default(); // 取早到增量 // 清空缓冲
        self.chunks.lock().unwrap().insert(stream_id.to_string(), tx.clone()); // 登记发送端 // 供 dispatch 推送
        for chunk in early { let _ = tx.try_send(chunk); } // 补发早到增量 // 非阻塞
        rx // 返回接收端 // 调用方读取
    } // 增量订阅结束

    // 先让 driver 走自己的 shutdown（它会顺带关掉浏览器），再 kill 兜底
    pub async fn shutdown(&self) {
        if !self.is_alive() {
            return;
        }
        let _ = self
            .rpc("shutdown", json!({}), Duration::from_secs(3))
            .await;
        tokio::time::sleep(Duration::from_millis(300)).await;
        if let Ok(mut c) = self.child.lock() {
            let _ = c.start_kill();
        }
    }

    // 分发一行 JSON：带 id 的是 RPC 应答，否则按 event 处理
    fn dispatch(&self, value: Value) {
        if let Some(id) = value.get("id").and_then(|v| v.as_u64()) {
            if let Some(tx) = self.pending.lock().unwrap().remove(&id) {
                let out = if value.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) {
                    Ok(value.get("result").cloned().unwrap_or(Value::Null))
                } else {
                    Err(value
                        .get("error")
                        .and_then(|v| v.as_str())
                        .unwrap_or("driver error")
                        .to_string())
                };
                let _ = tx.send(out);
            }
            return;
        }
        let event = value.get("event").and_then(|v| v.as_str()).unwrap_or("");
        match event {
            "ready" => {
                let _ = self.ready_tx.send(true);
            }
            // 流式结果的终点：有等待者就直接交付，没有就说明来早了，存进 early
            "stream-end" => {
                let sid = match value.get("streamId").and_then(|v| v.as_str()) {
                    Some(s) => s.to_string(),
                    None => return,
                };
                // 反序列化失败就退化成默认值，至少让等待方拿到一个 ok=false
                let end: StreamEnd = serde_json::from_value(value).unwrap_or_default();
                let tx = self.streams.lock().unwrap().remove(&sid);
                // 流结束：移除增量发送端（接收端随之关闭），并清理早到缓冲
                self.chunks.lock().unwrap().remove(&sid); // 关闭增量通道 // 接收端收到 None
                self.early_chunks.lock().unwrap().remove(&sid); // 清理增量缓冲 // 防泄漏
                match tx {
                    Some(tx) => {
                        let _ = tx.send(end);
                    }
                    None => {
                        self.early.lock().unwrap().insert(sid, end);
                    }
                }
            }
            // 真流式增量：网页每生成一段文本就推一次，转发给订阅者
            "stream-chunk" => { // 增量事件分支 // 实时推送
                let sid = match value.get("streamId").and_then(|v| v.as_str()) { // 取流 id // 关联
                    Some(s) => s.to_string(), // 有 id 时 // 使用
                    None => return, // 无 id 丢弃 // 防御
                }; // 匹配结束
                let text = value.get("text").and_then(|v| v.as_str()).unwrap_or("").to_string(); // 取当前全文 // 增量来源
                if text.is_empty() { return; } // 空文本跳过 // 无意义
                let mut chunks = self.chunks.lock().unwrap(); // 取增量表锁 // 串行
                if let Some(tx) = chunks.get(&sid) { // 有订阅者时 // 推送
                    let _ = tx.try_send(text); // 非阻塞发送 // 满则丢（背压）
                } else { // 无订阅者时 // 来早了
                    drop(chunks); // 先释放锁 // 避免死锁
                    self.early_chunks.lock().unwrap().entry(sid).or_default().push(text); // 缓冲早到增量 // 待订阅
                } // 分支结束
            } // 增量分支结束
            "progress" | "login-progress" => {
                let detail = value
                    .get("detail")
                    .or_else(|| value.get("url"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                if !detail.is_empty() {
                    debug!(event, detail, "driver event");
                }
            }
            _ => {}
        }
    }

    // 进程异常退出：把所有等待者直接唤醒为错误，避免请求一直挂到超时
    fn fail_all(&self, reason: &str) {
        self.alive.store(false, Ordering::SeqCst);
        let mut pending = self.pending.lock().unwrap();
        for (_, tx) in pending.drain() {
            let _ = tx.send(Err(reason.to_string()));
        }
        let mut streams = self.streams.lock().unwrap();
        for (_, tx) in streams.drain() {
            let _ = tx.send(StreamEnd {
                ok: false,
                error: Some(reason.to_string()),
                ..Default::default()
            });
        }
    }
}

// 唯一的 stdout 读取者：BufReader::lines 按 \n 切行，一行一个 JSON
async fn read_stdout(driver: Arc<Driver>, stdout: tokio::process::ChildStdout) {
    let mut lines = BufReader::new(stdout).lines();
    loop {
        match lines.next_line().await {
            Ok(Some(line)) => {
                let line = line.trim();
                if line.is_empty() {
                    continue;
                }

                if let Ok(value) = serde_json::from_str::<Value>(line) {
                    driver.dispatch(value);
                }
            }
            Ok(None) => break,
            Err(_) => break,
        }
    }
    driver.fail_all("driver exited");
    warn!("driver process exited, all pending requests rejected");
}

// driver 把自身日志（如 [qwen] launching ...）写在 stderr，这里原样转发到 tracing
async fn read_stderr(_driver: Arc<Driver>, stderr: tokio::process::ChildStderr) {
    let mut lines = BufReader::new(stderr).lines();
    while let Ok(Some(line)) = lines.next_line().await {
        if !line.trim().is_empty() {
            info!(target: "driver", "{}", line.trim());
        }
    }
}

// 懒启动 + 失效重建。用 tokio::Mutex 是因为 get() 里要 await 启动过程，std 锁不能跨 await 持有
pub struct DriverManager {
    inner: AsyncMutex<Option<Arc<Driver>>>,
    driver_path: PathBuf,
    base: PathBuf,
    options: DriverOptions,
}

impl DriverManager {
    pub fn new(
        driver_path: PathBuf,
        base: PathBuf,
        options: DriverOptions,
    ) -> Arc<DriverManager> {
        Arc::new(DriverManager {
            inner: AsyncMutex::new(None),
            driver_path,
            base,
            options,
        })
    }

    // 存活就复用；进程挂了或还没启动就在这里重建，调用方不用关心
    pub async fn get(&self) -> Result<Arc<Driver>, String> {
        let mut guard = self.inner.lock().await;
        if let Some(driver) = guard.as_ref() {
            if driver.is_alive() {
                return Ok(driver.clone());
            }
        }
        let driver =
            Driver::start(&self.driver_path, &self.base, &self.options).await?;
        *guard = Some(driver.clone());
        Ok(driver)
    }

    pub async fn shutdown(&self) { // 定义关闭 // 无返回
        let mut guard = self.inner.lock().await; // 取内部锁 // 串行
        if let Some(driver) = guard.take() { // 有驱动时 // 取出
            driver.shutdown().await; // 关闭驱动 // 顺带关浏览器
        } // 判断结束
    } // 关闭结束

    /// 看门狗单次巡检：驱动进程已死则清理槽位（下次请求自动重建），返回是否健康。 // 函数说明
    /// 只在驱动已存在时检查，不会主动拉起浏览器，避免空闲时浪费资源。 // 行为说明
    pub async fn watchdog_tick(&self) -> bool { // 定义巡检 // 返回健康标志
        let mut guard = self.inner.lock().await; // 取内部锁 // 串行
        if let Some(driver) = guard.as_ref() { // 有驱动时 // 检查
            if !driver.is_alive() { // 进程已死 // 判定
                *guard = None; // 清理槽位 // 下次重建
                return false; // 报告不健康 // 已清理
            } // 死亡结束
        } // 判断结束
        true // 健康（含空闲无驱动） // 返回
    } // 巡检结束
}
