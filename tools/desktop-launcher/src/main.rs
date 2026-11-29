#![windows_subsystem = "windows"] // 声明 Windows 图形子系统，双击启动时不弹出命令行窗口
use std::env; // 引入环境变量模块，用于读取可选的自定义路径
use std::fs; // 引入文件系统模块，用于写入启动失败说明
use std::path::{Path, PathBuf}; // 引入路径类型，用于拼接候选路径
use std::process::{Command, Stdio}; // 引入命令模块，用于启动 Electron 控制台
fn first_existing(paths: &[PathBuf]) -> Option<PathBuf> { // 定义返回第一个存在路径的函数
    for p in paths { // 遍历所有候选路径
        if p.exists() { return Some(p.clone()); } // 找到存在路径时立即返回
    } // 遍历结束
    None // 所有候选路径都不存在时返回空值
} // 函数结束
fn ui_candidates(exe_dir: &Path) -> Vec<PathBuf> { // 定义生成界面目录候选列表的函数
    let mut paths = Vec::new(); // 创建候选路径列表
    if let Ok(v) = env::var("AIREVERSEPROXY_UI") { paths.push(PathBuf::from(v)); } // 优先使用环境变量指定路径
    paths.push(exe_dir.join("AIReverseProxy").join("electron-ui")); // 支持桌面旁的便携目录
    paths.push(PathBuf::from(r"D:\Programs\AIReverseProxy\electron-ui")); // 支持当前项目的固定安装位置
    paths // 返回候选路径列表
} // 函数结束
fn electron_candidates(ui: &Path, exe_dir: &Path) -> Vec<PathBuf> { // 定义生成 Electron 候选路径的函数
    let mut paths = Vec::new(); // 创建候选路径列表
    if let Ok(v) = env::var("AIREVERSEPROXY_ELECTRON") { paths.push(PathBuf::from(v)); } // 优先使用环境变量指定运行时
    paths.push(ui.join("electron").join("electron.exe")); // 支持界面目录内的便携运行时
    paths.push(ui.join("..").join("electron").join("electron.exe")); // 支持项目根目录旁的运行时
    paths.push(exe_dir.join("AIReverseProxy").join("electron").join("electron.exe")); // 支持桌面便携目录内的运行时
    paths.push(PathBuf::from(r"D:\Programs\electron\electron.exe")); // 支持当前电脑上的固定运行时位置
    paths // 返回候选路径列表
} // 函数结束
fn write_failure(exe_dir: &Path, message: &str) { // 定义写入启动失败说明的函数
    let file = exe_dir.join("AIReverseProxy 启动失败.txt"); // 拼接失败说明文件路径
    let _ = fs::write(file, message); // 忽略写入失败，避免启动器再次报错
} // 函数结束
fn main() { // 定义程序入口
    let exe = env::current_exe().unwrap_or_else(|_| PathBuf::from("desktop-launcher.exe")); // 取得启动器自身路径
    let exe_dir = exe.parent().unwrap_or_else(|| Path::new(".")); // 取得启动器所在目录
    let ui = match first_existing(&ui_candidates(exe_dir)) { // 查找可用的界面目录
        Some(p) => p, // 找到界面目录时使用它
        None => { write_failure(exe_dir, "找不到 AIReverseProxy 界面目录。请设置 AIREVERSEPROXY_UI 指向 electron-ui 文件夹。"); return; } // 找不到时写入说明并退出
    }; // 界面目录查找结束
    let electron = match first_existing(&electron_candidates(&ui, exe_dir)) { // 查找可用的 Electron 运行时
        Some(p) => p, // 找到运行时时使用它
        None => { write_failure(exe_dir, "找不到 Electron 运行时。请设置 AIREVERSEPROXY_ELECTRON 指向 electron.exe。"); return; } // 找不到时写入说明并退出
    }; // 运行时查找结束
    let work_dir = ui.parent().unwrap_or(&ui); // 计算 Electron 启动时的工作目录
    let spawned = Command::new(electron) // 创建 Electron 启动命令
        .arg("--disable-gpu") // 禁用 GPU，避免外部显卡渲染异常
        .arg(&ui) // 传入图形界面目录
        .current_dir(work_dir) // 设置工作目录为项目根目录
        .env_remove("ELECTRON_RUN_AS_NODE") // 清除可能继承的 Node 模式环境变量
        .stdin(Stdio::null()) // 丢弃标准输入
        .stdout(Stdio::null()) // 丢弃标准输出
        .stderr(Stdio::null()) // 丢弃标准错误
        .spawn(); // 启动 Electron 子进程
    if spawned.is_err() { write_failure(exe_dir, "Electron 启动失败，请检查运行时文件是否完整。"); } // 启动失败时写入说明
} // 程序入口结束
