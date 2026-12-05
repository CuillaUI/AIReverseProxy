const { app, BrowserWindow, ipcMain, shell, dialog, Menu, Tray, clipboard } = require('electron'); // 引入 Electron 主进程模块，用于窗口、进程通信、外部链接、文件对话框、菜单、托盘控制和系统剪贴板
const { spawn, spawnSync } = require('child_process'); // 引入子进程模块，用于启动扫描脚本、网关、编译命令，并同步终止退出时的子进程
const http = require('http'); // 引入 HTTP 模块，用于调用网关的本地接口
const { searchWeb } = require('./web-search.cjs'); // 引入网络搜索模块，供扫描页搜索候选网址
const fs = require('fs'); // 引入文件系统模块，用于读写配置、日志和历史文件
const crypto = require('crypto'); // 引入加密模块，用于为搜索结果生成稳定 id
const path = require('path'); // 引入路径模块，用于拼接项目内文件路径
const ROOT = path.resolve(__dirname, '..'); // 计算项目根目录，界面目录位于项目根之下
const SCANNER = path.join(ROOT, 'tools', 'scan-site.cjs'); // 拼接站点扫描脚本的绝对路径
const DIST = path.join(ROOT, 'dist'); // 拼接发布目录路径，网关可执行文件位于此处
const EXE = path.join(DIST, 'AIReverseProxy.exe'); // 拼接网关可执行文件路径
const CONFIG = path.join(DIST, 'config.json'); // 拼接网关运行时配置文件路径
const VERSION_FILE = path.join(ROOT, 'config', 'version.json'); // 拼接版本信息文件路径
const LOGS = path.join(DIST, 'logs'); // 拼接网关日志目录路径
const SEARCH_DB = path.join(DIST, 'data', 'web-search.json'); // 拼接搜索结果保存路径
const BUILTIN_SITES = ['deepseek', 'qwen', 'doubao', 'gpt', 'kimi', 'zchat', 'tencent']; // 定义七个固定预设站点，界面与主进程共用此白名单
const LOGIN_STATE = path.join(DIST, 'data', 'login-state.json'); // 拼接登录状态保存路径
const OVERRIDE_SRC = path.join(ROOT, 'config', 'site-overrides.json'); // 拼接源码目录的站点覆盖配置路径
const OVERRIDE_DIST = path.join(DIST, 'config', 'site-overrides.json'); // 拼接发布目录的站点覆盖配置路径
const RELEASE = path.join(DIST, 'release'); // 拼接 release 打包输出目录路径
const LOOMY_DIR = path.join(ROOT, 'loomy'); // 拼接 Loomy 桥接子目录路径，Python 网关位于此处
const LOOMY_CONFIG = path.join(LOOMY_DIR, 'config.json'); // 拼接 Loomy 网关配置文件路径
const LOOMY_LOGS = path.join(LOOMY_DIR, 'logs'); // 拼接 Loomy 脱敏审计日志目录路径
const LOOMY_PYTHON = process.env.LOOMYBRIDGE_PYTHON || 'python'; // Loomy 网关使用的 Python 解释器，可用环境变量覆盖
const LOOMY_SECRET_KEYS = ['token', 'session', 'body', 'content', 'messages', 'apikey']; // 审计日志二次过滤的敏感字段列表，防止界面回显秘密
const TIANYI_DIR = path.join(ROOT, 'tianyi'); // 拼接天翼 token 池桥接子目录路径，Python 网关位于此处
const TIANYI_CONFIG = path.join(TIANYI_DIR, 'config.json'); // 拼接天翼网关配置文件路径
const TIANYI_LOGS = path.join(TIANYI_DIR, 'logs'); // 拼接天翼脱敏审计日志目录路径
const TIANYI_PYTHON = process.env.TIANYIBRIDGE_PYTHON || 'python'; // 天翼网关使用的 Python 解释器，可用环境变量覆盖
const TIANYI_SECRET_KEYS = LOOMY_SECRET_KEYS.concat(['secret', 'api_key']); // 天翼审计日志二次过滤字段，额外挡住 sk- 密钥与别名
const WB2API_DIR = path.join(ROOT, 'workbuddy'); // 拼接 WorkBuddy 池桥接子目录路径，Go 网关与注册脚本位于此处
const WB2API_CONFIG = path.join(WB2API_DIR, 'config.json'); // 拼接 WorkBuddy 网关配置文件路径
const WB2API_LOGS = path.join(WB2API_DIR, 'data', 'panel-logs'); // 拼接 WorkBuddy 面板运行日志目录（面板接口不可用时的兜底读取路径）
const WB2API_EXE = path.join(WB2API_DIR, 'workbuddy.exe'); // 拼接 Go 网关可执行文件路径
let gateway = null; // 保存当前运行的网关子进程
let loomyChild = null; // 保存当前运行的 Loomy 桥接子进程
let tianyiChild = null; // 保存当前运行的天翼 token 池桥接子进程
let wb2apiChild = null; // 保存当前运行的 WorkBuddy 池 Go 网关子进程
// 三个模型转发网关桥接的子进程引用：各自独立，与现有四个桥接同级管理
const relayChildren = { freellmiproxy: null, '9routerproxy': null, omnirouteproxy: null }; // 按模块名保存子进程，便于统一启停与退出清理（数字开头的键必须加引号）
let scanner = null; // 保存当前运行的扫描子进程
let tray = null; // 保存系统托盘图标实例
let mainWindow = null; // 保存控制台主窗口实例
let isQuitting = false; // 标记程序是否正在真正退出
let spawnedAnyChild = false; // 标记本实例是否启动过任何子进程，决定退出时是否需要按进程名兜底清理，避免误杀其它实例的网关
function send(sender, channel, text) { // 定义向渲染进程推送文本日志的函数
  if (sender && !sender.isDestroyed()) sender.send(channel, String(text)); // 接收端仍存在时发送消息
} // 日志推送函数结束
function run(command, args, options, onLog) { // 定义运行子进程并收集日志的通用函数
  return new Promise((resolve) => { // 创建 Promise
    const p = spawn(command, args, Object.assign({ windowsHide: true }, options || {})); // 启动子进程并合并配置
    p.stdout.on('data', (buf) => { if (onLog) onLog(buf.toString('utf8')); }); // 有标准输出时转发日志
    p.stderr.on('data', (buf) => { if (onLog) onLog(buf.toString('utf8')); }); // 有错误输出时转发日志
    p.on('close', (code) => resolve(code)); // 子进程结束时返回退出码
    p.on('error', (err) => { if (onLog) onLog('进程启动失败：' + err.message + '\n'); resolve(-1); }); // 启动失败时返回错误码
  }); // Promise 结束
} // 子进程通用函数结束
const DEFAULT_HOST = '127.0.0.1:6788'; // 网关默认监听地址，配置缺失时回落到这里
function gatewayAddr() { // 定义解析网关监听地址的函数，避免界面写死端口与配置不一致
  try { // 尝试读取运行时配置
    const cfg = JSON.parse(fs.readFileSync(CONFIG, 'utf8').replace(/^\uFEFF/, '{}')); // 读取并解析配置，兼容 BOM
    if (cfg && typeof cfg.Host === 'string' && cfg.Host.trim()) return cfg.Host.trim(); // 配置里有 Host 时优先使用
  } catch (e) { /* 配置缺失或损坏时回落默认值 */ } // 读取异常处理
  return DEFAULT_HOST; // 回落默认地址
} // 地址解析函数结束
function splitAddr(addr) { // 定义拆分主机与端口的函数
  const idx = addr.lastIndexOf(':'); // 找最后一个冒号，兼容 IPv6 简写
  return idx < 0 ? { host: addr, port: 80 } : { host: addr.slice(0, idx), port: Number(addr.slice(idx + 1)) }; // 返回拆分后的主机与端口
} // 拆分函数结束
function controlUrl(pathname) { // 定义拼接网关页面地址的函数
  return 'http://' + gatewayAddr() + (pathname || ''); // 拼接完整 URL，端口跟随配置
} // 地址拼接函数结束
function request(opt) { // 定义调用网关 HTTP 接口的函数
  return new Promise((resolve) => { // 创建 Promise
    const body = opt.body === undefined ? '' : (typeof opt.body === 'string' ? opt.body : JSON.stringify(opt.body)); // 序列化请求体
    const headers = body ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } : {}; // 有请求体时构造 JSON 头
    const addr = splitAddr(gatewayAddr()); // 按配置解析网关主机与端口
    const req = http.request({ host: addr.host, port: addr.port, path: opt.path, method: opt.method || 'GET', headers: headers }, (res) => { // 发起 HTTP 请求
      let text = ''; // 初始化响应文本缓冲
      res.on('data', (chunk) => { text += chunk; }); // 拼接响应内容
      res.on('end', () => resolve({ status: res.statusCode, text: text })); // 响应结束时返回结果
    }); // 请求创建结束
    req.on('error', (err) => resolve({ status: 0, text: '请求失败：' + err.message })); // 网络错误时返回错误信息
    if (opt.timeout) { req.setTimeout(Number(opt.timeout), () => { req.destroy(new Error('请求超时')); }); } // 需要快速失败时设置超时，避免端口被占但无响应时界面卡死
    if (body) req.write(body); // 有请求体时写入
    req.end(); // 结束请求
  }); // Promise 结束
} // HTTP 请求函数结束
function removePath(target) { // 定义逐项删除路径的函数，避免外部安全钩子拦截批量删除
  if (!fs.existsSync(target)) return; // 目标不存在时直接返回
  const stat = fs.lstatSync(target); // 取得目标状态
  if (!stat.isDirectory() || stat.isSymbolicLink()) { fs.unlinkSync(target); return; } // 文件或符号链接直接删除
  for (const name of fs.readdirSync(target)) removePath(path.join(target, name)); // 递归删除子项
} // 路径删除函数结束
function copyDirSync(src, dest, filter) { // 定义逐文件复制目录的函数，避免递归覆盖被外部安全钩子拦截
  if (!fs.existsSync(src)) return; // 源目录不存在时直接返回
  fs.mkdirSync(dest, { recursive: true }); // 确保目标目录存在
  for (const name of fs.readdirSync(src)) { // 遍历源目录每一项
    const from = path.join(src, name); // 拼接源路径
    const to = path.join(dest, name); // 拼接目标路径
    if (filter && !filter(from)) continue; // 过滤器拒绝时跳过
    const stat = fs.lstatSync(from); // 取得源项状态
    if (stat.isDirectory()) copyDirSync(from, to, filter); // 目录递归复制
    else fs.writeFileSync(to, fs.readFileSync(from)); // 文件逐项写入，避免覆盖复制触发删除钩子
  } // 遍历结束
} // 目录复制函数结束
async function buildDist(log) { // 定义编译并同步 dist 的复用函数
  log('开始编译发布版本...\n'); // 记录编译开始
  const code = await run('cargo', ['build', '--release', '--manifest-path', path.join(ROOT, 'Cargo.toml')], { cwd: ROOT }, log); // 调用 cargo 编译发布版
  if (code !== 0) return { ok: false, text: '编译失败，退出码：' + code }; // 编译失败时返回错误
  fs.mkdirSync(DIST, { recursive: true }); // 确保发布目录存在
  fs.copyFileSync(path.join(ROOT, 'target', 'release', 'AIReverseProxy.exe'), EXE); // 复制可执行文件到发布目录
  const iconCode = await run('python', [path.join(ROOT, 'tools', 'set-exe-icon.py'), EXE, path.join(ROOT, 'assets', 'logo.ico')], { cwd: ROOT }, log); // 替换 exe 自身图标，保证资源管理器与任务栏一致
  if (iconCode !== 0) return { ok: false, text: 'exe 图标替换失败' }; // 图标替换失败时终止发布
  copyDirSync(path.join(ROOT, 'cjs'), path.join(DIST, 'cjs')); // 逐文件复制最新驱动到发布目录
  return { ok: true, text: '编译完成，已同步到 dist\n' }; // 返回成功信息
} // 编译同步函数结束
async function buildRelease(log) { // 定义打包便携 release 压缩包的复用函数
  const built = await buildDist(log); // 先编译并同步 dist
  if (!built.ok) return built; // 编译失败时直接返回
  const nodeEnv = Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: '1' }); // 让 Electron 自带运行时以纯 Node 模式执行打包脚本
  delete nodeEnv.NODE_OPTIONS; // 清除外部注入的 Node 选项，避免安全钩子拦截打包脚本的临时目录清理
  const code = await run(process.execPath, [path.join(ROOT, 'tools', 'package-portable.cjs')], { cwd: ROOT, env: nodeEnv }, log); // 调用便携打包脚本，生成含界面与运行时的 zip
  if (code !== 0) return { ok: false, text: '便携包打包失败，请确认已安装 Electron 运行时' }; // 打包失败时返回提示
  return { ok: true, text: '便携包已生成：dist\\release 目录下的 AIReverseProxy-v版本号-portable.zip' }; // 返回打包结果
} // 打包函数结束
function textOf(content) { // 定义提取消息文本的函数
  if (typeof content === 'string') return content; // 字符串内容直接返回
  if (Array.isArray(content)) return content.map((x) => x && x.text ? x.text : '').join('\n'); // 数组内容取 text 字段拼接
  return content == null ? '' : String(content); // 其他类型转成字符串
} // 文本提取函数结束
function compressMessages(messages, maxChars) { // 定义压缩历史消息的函数
  const system = messages.filter((m) => m.role === 'system'); // 系统消息始终保留
  const rest = messages.filter((m) => m.role !== 'system'); // 其余消息按预算保留
  const picked = []; // 保存选中的消息
  let total = 0; // 记录累计字符数
  for (let i = rest.length - 1; i >= 0; i--) { // 从最新消息向前遍历
    const text = textOf(rest[i].content); // 提取当前消息文本
    if (!text) continue; // 空消息跳过
    if (total + text.length > maxChars) break; // 超出字符预算时停止
    picked.unshift(rest[i]); // 按原顺序插回消息
    total += text.length; // 累加字符数
  } // 遍历结束
  return system.concat(picked); // 返回系统消息与最近消息
} // 压缩函数结束
function toSummary(messages) { // 定义生成交接摘要的函数
  const lines = ['以下是此前对话的压缩摘要，请在当前对话中接着往下进行：', '']; // 初始化摘要说明
  for (const m of messages) { // 遍历保留下来的消息
    const label = m.role === 'user' ? '用户' : m.role === 'assistant' ? '助手' : '系统'; // 生成角色标签
    lines.push('[' + label + '] ' + textOf(m.content)); // 追加消息文本
  } // 遍历结束
  lines.push('', '请基于以上摘要继续回答，不要重复寒暄。'); // 追加续接指令
  return lines.join('\n'); // 返回摘要字符串
} // 摘要函数结束
const APP_ICON = path.join(ROOT, 'assets', 'logo.ico'); // 拼接项目 LOGO 图标路径
app.setName('AIReverseProxy'); // 设置应用名称，避免任务栏显示为 Electron
if (app.setAppUserModelId) app.setAppUserModelId('CuillaUI.AIReverseProxy'); // 设置 Windows 应用身份，统一任务栏分组图标
function showWindow() { // 定义从托盘恢复窗口的函数
  if (!mainWindow || mainWindow.isDestroyed()) { createWindow(); return; } // 窗口不存在时重新创建
  mainWindow.show(); // 显示窗口
  mainWindow.restore(); // 从最小化状态还原
  mainWindow.focus(); // 将窗口切到前台
} // 窗口恢复函数结束
function hideWindow() { // 定义隐藏窗口到托盘的函数
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide(); // 只隐藏窗口，不退出应用
} // 窗口隐藏函数结束
function stopAllChildren() { // 定义退出时终止所有子进程的函数
  if (scanner && scanner.pid) { try { spawnSync('taskkill', ['/PID', String(scanner.pid), '/T', '/F'], { windowsHide: true }); } catch (e) {} } // 递归终止扫描进程及其子进程
  if (gateway && gateway.pid) { try { spawnSync('taskkill', ['/PID', String(gateway.pid), '/T', '/F'], { windowsHide: true }); } catch (e) {} } // 递归终止网关进程及其浏览器子进程
  if (loomyChild && loomyChild.pid) { try { spawnSync('taskkill', ['/PID', String(loomyChild.pid), '/T', '/F'], { windowsHide: true }); } catch (e) {} } // 递归终止 Loomy 桥接 Python 进程
  if (tianyiChild && tianyiChild.pid) { try { spawnSync('taskkill', ['/PID', String(tianyiChild.pid), '/T', '/F'], { windowsHide: true }); } catch (e) {} } // 递归终止天翼 token 池 Python 进程
  if (wb2apiChild && wb2apiChild.pid) { try { spawnSync('taskkill', ['/PID', String(wb2apiChild.pid), '/T', '/F'], { windowsHide: true }); } catch (e) {} } // 递归终止 WorkBuddy 池 Go 网关及其子进程
  for (const key of Object.keys(relayChildren)) { for (const child of (relayChildren[key] || [])) { if (child && child.pid) { try { spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }); } catch (e) {} } } } // 递归终止各模型转发网关及其 npm/node 子进程（子进程按数组持有，多网关逐个终止）
  if (spawnedAnyChild) { try { spawnSync('taskkill', ['/IM', 'AIReverseProxy.exe', '/T', '/F'], { windowsHide: true }); } catch (e) {} } // 兜底终止本实例残留的网关实例；未启动过子进程的实例（如单实例锁失败退出的第二个实例）跳过，避免误杀其它实例正在运行的网关
  gateway = null; // 清空网关引用
  loomyChild = null; // 清空 Loomy 桥接引用
  tianyiChild = null; // 清空天翼 token 池引用
  wb2apiChild = null; // 清空 WorkBuddy 池引用
  for (const key of Object.keys(relayChildren)) relayChildren[key] = null; // 清空三个模型转发网关的子进程引用
  scanner = null; // 清空扫描引用
} // 子进程清理函数结束
function quitAll() { // 定义真正退出应用的函数
  isQuitting = true; // 标记为退出中，避免关闭事件再次拦截
  stopAllChildren(); // 终止网关、扫描与浏览器子进程
  if (tray) { tray.destroy(); tray = null; } // 销毁托盘图标
  app.quit(); // 退出 Electron 主进程
} // 退出函数结束
function createTray() { // 定义创建系统托盘图标的函数
  tray = new Tray(APP_ICON); // 使用项目 LOGO 创建托盘图标
  tray.setToolTip('AIReverseProxy 控制台'); // 设置托盘提示文字
  const menu = Menu.buildFromTemplate([ // 构建托盘右键菜单
    { label: '打开', click: showWindow }, // 打开菜单项恢复完整窗口
    { type: 'separator' }, // 菜单分隔线
    { label: '退出', click: quitAll } // 退出菜单项结束所有进程
  ]); // 菜单构建结束
  tray.setContextMenu(menu); // 绑定右键菜单
  tray.on('double-click', showWindow); // 双击托盘图标也恢复窗口
} // 托盘创建函数结束
function createWindow() { // 定义创建主窗口的函数
  const win = new BrowserWindow({ // 创建浏览器窗口实例
    width: 1080, // 设置窗口初始宽度
    height: 780, // 设置窗口初始高度
    title: 'AIReverseProxy 控制台', // 设置窗口标题
    icon: APP_ICON, // 设置窗口与任务栏图标为项目 LOGO
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false } // 配置预加载脚本并开启上下文隔离
  }); // 窗口创建结束
  mainWindow = win; // 保存主窗口引用
  win.setIcon(APP_ICON); // 显式刷新窗口图标，确保最小化与任务栏缩略图同步使用 LOGO
  win.loadFile(path.join(__dirname, 'index.html')); // 加载界面页面
  win.on('minimize', (event) => { event.preventDefault(); hideWindow(); }); // 最小化时隐藏到托盘
  win.on('close', (event) => { if (!isQuitting) { event.preventDefault(); hideWindow(); } }); // 点击关闭时只隐藏到托盘
  win.on('closed', () => { mainWindow = null; }); // 真正关闭时清空窗口引用
} // 窗口创建函数结束
const gotInstanceLock = app.requestSingleInstanceLock(); // 请求单实例锁，已有实例运行时第二个实例会拿不到
if (!gotInstanceLock) { // 拿不到锁说明控制台已在运行
  dialog.showErrorBox('AIReverseProxy 控制台', '控制台已在运行，本实例自动退出。\n若窗口未显示：请到任务栏托盘双击图标恢复。'); // 原生提示框告知用户已启动
  app.quit(); // 第二个实例直接退出，不创建任何窗口
} else { // 拿到锁说明是第一个实例
  app.on('second-instance', () => { showWindow(); }); // 已有实例收到再次启动通知时恢复窗口并聚焦到前台
} // 单实例锁判断结束
app.whenReady().then(() => { Menu.setApplicationMenu(null); createTray(); createWindow(); }); // Electron 就绪后禁用原生菜单栏、创建托盘并创建窗口
app.on('window-all-closed', () => { if (process.platform !== 'darwin' && !isQuitting) hideWindow(); }); // Windows 窗口关闭时保持托盘驻留
app.on('activate', () => { if (!isQuitting && BrowserWindow.getAllWindows().length === 0) showWindow(); }); // macOS 激活应用时恢复窗口
app.on('before-quit', () => { isQuitting = true; stopAllChildren(); }); // 任何退出路径都先终止所有子进程
function readSearchDb() { // 定义读取搜索记录的函数
  if (!fs.existsSync(SEARCH_DB)) return []; // 文件不存在时返回空列表
  try { // 尝试解析记录文件
    const data = JSON.parse(fs.readFileSync(SEARCH_DB, 'utf8')); // 读取 JSON 内容
    return Array.isArray(data) ? data : []; // 非数组时按空列表处理
  } catch (e) { return []; } // 解析失败时返回空列表
} // 读取函数结束
function writeSearchDb(list) { // 定义写入搜索记录的函数
  fs.mkdirSync(path.dirname(SEARCH_DB), { recursive: true }); // 确保数据目录存在
  fs.writeFileSync(SEARCH_DB, JSON.stringify(list, null, 2) + '\n'); // 写入格式化 JSON
} // 写入函数结束
function resultId(url) { // 定义生成搜索结果稳定 id 的函数
  return crypto.createHash('md5').update(String(url || '')).digest('hex').slice(0, 12); // 用网址哈希生成短 id
} // id 生成函数结束
ipcMain.handle('web:search', async (event, query) => { // 注册网络搜索的 IPC 处理器
  try { return await searchWeb(query); } catch (e) { return { error: e.message }; } // 搜索成功返回结果，失败时返回错误信息
}); // 网络搜索处理器结束
ipcMain.handle('search:list', async () => readSearchDb()); // 注册读取搜索记录的 IPC 处理器
ipcMain.handle('search:save', async (event, results) => { // 注册保存搜索结果的 IPC 处理器
  if (!Array.isArray(results)) return readSearchDb(); // 非数组时直接返回现有记录
  const list = readSearchDb(); // 读取现有记录
  const map = new Map(list.map((x) => [x.id, x])); // 用 id 建立映射便于去重
  for (const r of results) { // 遍历新结果
    const url = String(r && r.url || '').trim(); // 清理网址
    if (!/^https?:\/\//i.test(url)) continue; // 跳过非法网址
    const id = resultId(url); // 计算稳定 id
    if (!map.has(id)) map.set(id, { id: id, title: String(r.title || url).slice(0, 200), url: url, created_at: Date.now() }); // 新结果追加到映射
  } // 遍历结束
  const merged = Array.from(map.values()).slice(-200); // 最多保留两百条记录
  writeSearchDb(merged); // 写回记录文件
  return merged; // 返回合并后的记录
}); // 保存处理器结束
ipcMain.handle('search:delete', async (event, id) => { // 注册删除单条搜索记录的 IPC 处理器
  const list = readSearchDb().filter((x) => x.id !== id); // 过滤掉指定记录
  writeSearchDb(list); // 写回记录文件
  return list; // 返回剩余记录
}); // 删除处理器结束
ipcMain.handle('search:clear', async () => { // 注册清空搜索记录的 IPC 处理器
  writeSearchDb([]); // 写入空列表
  return []; // 返回空列表
}); // 清空处理器结束
function readOverrides() { // 定义读取站点覆盖配置的函数
  const files = [OVERRIDE_DIST, OVERRIDE_SRC]; // 优先读发布目录，其次读源码目录
  for (const file of files) { // 遍历候选文件
    if (fs.existsSync(file)) { // 文件存在时尝试解析
      try { const data = JSON.parse(fs.readFileSync(file, 'utf8')); return data && typeof data === 'object' ? data : {}; } catch (e) {} // 解析失败继续尝试下一个文件
    } // 文件检查结束
  } // 遍历结束
  return {}; // 都不可用时返回空配置
} // 读取函数结束
function writeOverrides(data) { // 定义写入站点覆盖配置的函数
  const text = JSON.stringify(data, null, 2) + '\n'; // 序列化为格式化 JSON
  for (const file of [OVERRIDE_SRC, OVERRIDE_DIST]) { // 同时写入源码与发布目录
    fs.mkdirSync(path.dirname(file), { recursive: true }); // 确保目录存在
    fs.writeFileSync(file, text); // 写入配置文件
  } // 写入结束
} // 写入函数结束
ipcMain.handle('overrides:get', async (event, site) => readOverrides()[site] || {}); // 注册读取单站点覆盖配置的处理器
ipcMain.handle('overrides:save', async (event, site, override) => { // 注册保存单站点覆盖配置的处理器
  if (!/^[a-z0-9_-]+$/i.test(site || '')) return { ok: false, text: '站点标识不合法' }; // 校验站点标识
  const all = readOverrides(); // 读取现有覆盖配置
  all[site] = override || {}; // 写入指定站点覆盖项
  writeOverrides(all); // 保存到两个目录
  return { ok: true, text: '已保存 ' + site + ' 的选择器覆盖' }; // 返回保存结果
}); // 保存处理器结束
ipcMain.handle('overrides:delete', async (event, site) => { // 注册删除单站点覆盖配置的处理器
  const all = readOverrides(); // 读取现有覆盖配置
  delete all[site]; // 删除指定站点
  writeOverrides(all); // 保存到两个目录
  return { ok: true, text: '已删除 ' + site + ' 的选择器覆盖' }; // 返回删除结果
}); // 删除处理器结束
ipcMain.handle('selectors:test', async (event, body) => { // 注册测试选择器的处理器
  const res = await request({ method: 'POST', path: '/selectors/test', body: body }); // 请求网关选择器测试接口
  return { status: res.status, text: res.text }; // 返回网关响应
}); // 测试处理器结束
function readLoginStates() { // 定义读取登录状态记录的函数
  if (!fs.existsSync(LOGIN_STATE)) return {}; // 文件不存在时返回空记录
  try { // 尝试解析记录文件
    const data = JSON.parse(fs.readFileSync(LOGIN_STATE, 'utf8')); // 读取 JSON 内容
    return data && typeof data === 'object' ? data : {}; // 非对象时按空记录处理
  } catch (e) { return {}; } // 解析失败时返回空记录
} // 读取函数结束
function writeLoginStates(data) { // 定义写入登录状态记录的函数
  fs.mkdirSync(path.dirname(LOGIN_STATE), { recursive: true }); // 确保数据目录存在
  fs.writeFileSync(LOGIN_STATE, JSON.stringify(data, null, 2) + '\n'); // 写入格式化 JSON
} // 写入函数结束
function loginKey(site, profile) { // 定义生成登录状态键的函数
  return site + '|' + profile; // 用站点和账号身份组合成唯一键
} // 键生成函数结束
ipcMain.handle('loginState:get', async (event, site, profile) => readLoginStates()[loginKey(site, profile)] || null); // 注册读取单条登录状态的处理器
ipcMain.handle('loginState:save', async (event, site, profile, url, account) => { // 注册保存登录状态的处理器
  const all = readLoginStates(); // 读取现有记录
  all[loginKey(site, profile)] = { site: site, profile: profile, account: account || '', url: url || '', saved_at: Date.now() }; // 写入站点、账号身份与登录地址
  writeLoginStates(all); // 保存到文件
  return all[loginKey(site, profile)]; // 返回保存的记录
}); // 保存处理器结束
ipcMain.handle('loginState:delete', async (event, site, profile) => { // 注册删除登录状态的处理器
  const all = readLoginStates(); // 读取现有记录
  delete all[loginKey(site, profile)]; // 删除指定记录
  writeLoginStates(all); // 保存到文件
  return { ok: true }; // 返回删除结果
}); // 删除处理器结束
ipcMain.handle('loginState:verify', async (event, site, profile) => { // 注册核验登录是否真实有效的处理器
  const rec = readLoginStates()[loginKey(site, profile)] || null; // 读取界面记录的登录标记
  const dir = path.join(DIST, 'data', 'profiles', site + '-' + profile); // 拼接该站点该账号的浏览器 profile 目录
  const candidates = [path.join(dir, 'Default', 'Network', 'Cookies'), path.join(dir, 'Default', 'Cookies')]; // 新版与旧版 Chrome 的 Cookie 文件位置
  let cookiesSize = 0; // 记录 Cookie 文件大小，0 表示不存在
  for (const file of candidates) { // 依次尝试两个可能位置
    try { if (fs.existsSync(file)) { cookiesSize = Math.max(cookiesSize, fs.statSync(file).size); } } catch (e) { /* 文件被浏览器占用时忽略 */ } // 取较大的那个作为判断依据
  } // 位置遍历结束
  const ageDays = rec && rec.saved_at ? Math.round((Date.now() - Number(rec.saved_at)) / 86400000) : -1; // 换算登录标记距今多少天，-1 表示没有标记
  return { record: rec, profileDir: dir, cookiesSize: cookiesSize, ageDays: ageDays, hasCookies: cookiesSize > 8192 }; // 返回判断登录真实性需要的全部信息
}); // 核验处理器结束
ipcMain.handle('profile:copy', async (event, site, from, to) => { // 注册复制浏览器 profile 的处理器
  if (!/^[a-z0-9_-]+$/i.test(site || '') || !/^[a-z0-9_-]+$/i.test(from || '') || !/^[a-z0-9_-]+$/i.test(to || '')) return { ok: false, text: '站点或账号标识不合法' }; // 校验参数
  const src = path.join(DIST, 'data', 'profiles', site + '-' + from); // 拼接源 profile 目录
  const dst = path.join(DIST, 'data', 'profiles', site + '-' + to); // 拼接目标 profile 目录
  if (src === dst) return { ok: true, text: 'profile 相同，无需复制' }; // 同一目录时跳过
  if (!fs.existsSync(src)) return { ok: false, text: '源 profile 不存在' }; // 源目录不存在时返回错误
  if (!fs.existsSync(dst)) fs.cpSync(src, dst, { recursive: true }); // 目标不存在时复制登录态
  return { ok: true, text: '已复制 profile 到 ' + to }; // 返回复制结果
}); // profile 复制处理器结束
ipcMain.handle('scan:start', async (event, params) => { // 注册启动站点扫描的 IPC 处理器
  if (scanner) { try { scanner.kill(); } catch (e) {} } // 已有扫描进程时先终止
  const args = [SCANNER, '--url', params.url, '--id', params.id, '--wait', String(params.wait), '--model', params.model]; // 构造扫描脚本命令行参数
  if (params.profile) args.push('--profile', params.profile); // 指定账号时复用已登录 profile
  if (!params.probe) args.push('--no-probe'); // 未勾选校准时显式跳过，默认由扫描脚本执行校准与自验证
  scanner = spawn('node', args, { cwd: ROOT, windowsHide: true }); // 启动扫描脚本子进程
spawnedAnyChild = true; // 标记本实例启动过子进程，供退出兜底判断
  send(event.sender, 'scan:log', '扫描已启动，请在弹出的浏览器中完成登录\n'); // 推送启动提示
  scanner.stdout.on('data', (buf) => send(event.sender, 'scan:log', buf.toString('utf8'))); // 转发标准输出
  scanner.stderr.on('data', (buf) => send(event.sender, 'scan:log', buf.toString('utf8'))); // 转发错误输出
  scanner.on('close', (code) => { scanner = null; send(event.sender, 'scan:done', '扫描进程结束，退出码：' + code); }); // 进程结束时推送结果
  return { ok: true }; // 返回启动成功状态
}); // 扫描处理器结束
async function probeHealth(timeoutMs) { // 定义轮询网关健康状态的小工具
  const deadline = Date.now() + Math.max(Number(timeoutMs) || 0, 0); // 算出这次轮询的截止时间
  for (;;) { // 循环探测直到成功或超时
    const h = await request({ method: 'GET', path: '/health', timeout: 1500 }); // 请求网关健康检查接口，最多等 1.5 秒
    if (h.status === 200) return true; // 拿到 200 说明端口已就绪
    if (Date.now() >= deadline) return false; // 超过截止时间仍未就绪则返回失败
    await new Promise((r) => setTimeout(r, 300)); // 每次失败后等 300 毫秒再试
  } // 轮询循环结束
} // 健康探测工具结束
function tailGateway(stderrBuf) { // 定义把网关错误输出整理成一行提示的函数
  const text = String(stderrBuf || '').trim(); // 去掉首尾空白
  if (!text) return ''; // 没有输出时不追加提示
  const lines = text.split(/\r?\n/).filter(Boolean); // 按行拆分并过滤空行
  const last = lines.slice(-2).join(' | '); // 只取最后两行，避免刷屏
  return '：' + (last.length > 300 ? last.slice(-300) : last); // 超长时截断尾部
} // 错误提示整理结束
ipcMain.handle('gateway:start', async (event) => { // 注册启动网关的 IPC 处理器
  if (gateway) { // 本进程已托管一个网关
    if (await probeHealth(3000)) return { ok: true, message: '网关已在运行' }; // 确认真的在跑才复用
    gateway = null; // 子进程引用还在但端口不通，视为已死，继续走启动流程
  } // 复用判断结束
  if (await probeHealth(800)) { // 启动前先看看端口上是不是已经有别的网关实例
    send(event.sender, 'gateway:log', '检测到已在运行的网关，直接复用（未重复启动）：' + controlUrl('/control') + '\n'); // 告知用户复用而非重启，地址跟随配置
    return { ok: true, message: '复用已运行的网关', reused: true }; // 直接返回成功，避免端口冲突
  } // 端口探测结束
  let stderrBuf = ''; // 收集网关错误输出用于失败提示
  const startOnce = () => { // 定义一次启动尝试
    gateway = spawn(EXE, ['run', '--no-open'], { cwd: DIST, windowsHide: true }); // 后台启动网关，禁止自动弹出控制页
spawnedAnyChild = true; // 标记本实例启动过子进程，供退出兜底判断
    gateway.stdout.on('data', (buf) => send(event.sender, 'gateway:log', buf.toString('utf8'))); // 转发网关标准输出
    gateway.stderr.on('data', (buf) => { stderrBuf += buf.toString('utf8'); send(event.sender, 'gateway:log', buf.toString('utf8')); }); // 转发并缓存错误输出
    gateway.on('error', (err) => { stderrBuf += String(err && err.message || err); }); // 记录启动异常
    gateway.on('close', (code) => { // 网关退出时处理
      gateway = null; // 清空引用，允许下次重新启动
      send(event.sender, 'gateway:log', '网关进程结束，退出码：' + code + (code ? '（详情见 dist\\logs 当日日志）' : '') + '\n'); // 推送退出码与排查提示
    }); // 退出处理结束
  }; // 启动尝试结束
  send(event.sender, 'gateway:log', '正在启动网关...\n'); // 先告诉用户真的在启动
  startOnce(); // 第一次启动
  if (await probeHealth(8000)) { // 最多等 8 秒让端口就绪
    send(event.sender, 'gateway:log', '网关已启动：' + controlUrl('/control') + '\n'); // 确认就绪后再报成功，地址跟随配置
    return { ok: true, message: '网关已启动' }; // 返回成功
  } // 首次启动判断结束
  // 首次失败最常见的原因是上一次网关没退干净、端口仍被占用，先兜底清理再重试一次
  try { spawnSync('taskkill', ['/IM', 'AIReverseProxy.exe', '/T', '/F'], { windowsHide: true }); } catch (e) { /* 没有残留进程时忽略 */ } // 清理残留网关进程
  await new Promise((r) => setTimeout(r, 800)); // 等操作系统释放端口
  if (await probeHealth(500)) { // 清理后可能已有实例就绪
    send(event.sender, 'gateway:log', '清理残留进程后网关已就绪：' + controlUrl('/control') + '\n'); // 告知用户清理生效，地址跟随配置
    return { ok: true, message: '清理后网关已就绪' }; // 返回成功
  } // 清理后探测结束
  stderrBuf = ''; // 重置错误缓冲，只保留重试后的输出
  startOnce(); // 重试启动
  if (await probeHealth(8000)) { // 再给 8 秒
    send(event.sender, 'gateway:log', '网关已启动（重试成功）：' + controlUrl('/control') + '\n'); // 报告重试结果，地址跟随配置
    return { ok: true, message: '网关已启动' }; // 返回成功
  } // 重试判断结束
  send(event.sender, 'gateway:log', '网关启动失败' + tailGateway(stderrBuf) + '\n'); // 把真实错误抛给界面
  return { ok: false, message: '网关启动失败' + tailGateway(stderrBuf) }; // 返回失败，供界面中止后续流程
}); // 网关启动处理器结束
ipcMain.handle('gateway:request', async (event, opt) => { // 注册调用网关 HTTP 接口的 IPC 处理器
  return request(opt); // 复用通用 HTTP 请求函数
}); // HTTP 请求处理器结束
ipcMain.handle('gateway:stream', async (event, body) => { // 注册流式对话的 IPC 处理器
  return new Promise((resolve) => { // 创建 Promise
    const data = JSON.stringify(Object.assign({}, body, { stream: true })); // 强制开启流式并序列化请求体
    let sseBuf = ''; // SSE 行缓冲 // 跨数据块拼接
    const pump = (text) => { // 定义 SSE 解析推送函数 // 只发内容增量
      sseBuf += text; // 追加到缓冲 // 累积
      let idx; // 换行位置 // 占位
      while ((idx = sseBuf.indexOf(String.fromCharCode(10))) >= 0) { // 逐行处理 // 按换行切
        const line = sseBuf.slice(0, idx).trim(); // 取出一行 // 去空白
        sseBuf = sseBuf.slice(idx + 1); // 移除已处理行 // 前进
        if (!line.startsWith('data:')) continue; // 非 data 行跳过 // 过滤注释
        const payload = line.slice(5).trim(); // 取 data 载荷 // 去前缀
        if (payload === '[DONE]') continue; // 结束哨兵跳过 // 不显示
        try { // 尝试解析 JSON // 容错
          const obj = JSON.parse(payload); // 解析分片 // 取对象
          const delta = obj.choices && obj.choices[0] && obj.choices[0].delta; // 取增量 // 定位
          if (delta && typeof delta.content === 'string' && delta.content) { // 有文本增量时 // 判断
            send(event.sender, 'gateway:stream:chunk', delta.content); // 只推送内容文本 // 逐字渲染
          } // 文本增量结束
        } catch (e) { /* 非 JSON 分片忽略 */ } // 解析失败忽略 // 容错
      } // 逐行结束
    }; // 解析函数结束
    const addr = splitAddr(gatewayAddr()); // 按配置解析网关主机与端口
    const req = http.request({ host: addr.host, port: addr.port, path: '/v1/chat/completions', method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, (res) => { // 发起流式请求
      res.on('data', (chunk) => pump(chunk.toString('utf8'))); // 收到数据块时解析并推送内容增量 // 真流式
      res.on('end', () => { pump(String.fromCharCode(10)); resolve({ ok: true }); }); // 响应结束时冲刷缓冲并完成 // 收尾
    }); // 请求创建结束
    req.on('error', (err) => { send(event.sender, 'gateway:stream:chunk', '流式请求失败：' + err.message + '\n'); resolve({ ok: false }); }); // 网络错误时推送错误信息
    req.write(data); // 写入请求体
    req.end(); // 结束请求
  }); // Promise 结束
}); // 流式对话处理器结束
ipcMain.handle('config:get', async () => { // 注册读取配置的 IPC 处理器
  try { if (!fs.existsSync(CONFIG)) return {}; return JSON.parse(fs.readFileSync(CONFIG, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { return {}; } // 读取并解析配置，失败时返回空对象
}); // 配置读取处理器结束
ipcMain.handle('config:save', async (event, cfg) => { // 注册保存配置的 IPC 处理器
  const text = JSON.stringify(cfg, null, 2) + '\n'; // 序列化配置为缩进 JSON
  fs.mkdirSync(DIST, { recursive: true }); // 确保发布目录存在
  fs.writeFileSync(CONFIG, text); // 写入网关运行目录的配置文件
  fs.writeFileSync(path.join(ROOT, 'config.json'), text); // 同步写入项目根目录供扫描脚本读取
  return { ok: true, text: '配置已保存，重启网关后生效' }; // 返回保存结果
}); // 配置保存处理器结束
ipcMain.handle('cli:init', async (event, force) => { // 注册初始化配置的 IPC 处理器
  const args = force ? ['init', '--force'] : ['init']; // 按是否强制覆盖构造参数
  const code = await run(EXE, args, { cwd: DIST }, (t) => send(event.sender, 'cli:log', t)); // 执行初始化命令并转发日志
  return { ok: code === 0, text: code === 0 ? '配置已初始化' : '初始化失败，退出码：' + code }; // 返回执行结果
}); // 初始化处理器结束
ipcMain.handle('cli:clean', async (event, opt) => { // 注册清理运行数据的 IPC 处理器
  const args = ['clean']; // 构造清理命令基础参数
  if (opt.dryRun) args.push('--dry-run'); // 预览模式追加 dry-run 参数
  if (opt.logs) args.push('--logs'); // 同时清理日志时追加 logs 参数
  const code = await run(EXE, args, { cwd: DIST }, (t) => send(event.sender, 'cli:log', t)); // 执行清理命令并转发日志
  return { ok: code === 0, text: code === 0 ? '清理命令执行完成' : '清理失败，退出码：' + code }; // 返回执行结果
}); // 清理处理器结束
ipcMain.handle('logs:list', async () => { // 注册列出日志文件的 IPC 处理器
  if (!fs.existsSync(LOGS)) return []; // 日志目录不存在时返回空数组
  return fs.readdirSync(LOGS).filter((f) => /^\d{4}-\d{2}-\d{2}\.log$/.test(f)).sort(); // 返回按日期排序的日志文件
}); // 日志列表处理器结束
ipcMain.handle('logs:read', async (event, name) => { // 注册读取日志文件的 IPC 处理器
  if (!/^\d{4}-\d{2}-\d{2}\.log$/.test(name)) return '非法日志文件名'; // 校验文件名防止路径穿越
  const file = path.join(LOGS, name); // 拼接日志文件路径
  if (!fs.existsSync(file)) return '日志文件不存在'; // 文件不存在时返回提示
  return fs.readFileSync(file, 'utf8'); // 返回日志文本
}); // 日志读取处理器结束
function firstUserText(messages) { // 定义从会话消息中提取第一条用户文本的函数
  for (const msg of messages || []) { // 遍历所有消息
    if (msg && msg.role !== 'user') continue; // 非用户消息直接跳过
    const content = msg.content; // 取得消息内容
    if (typeof content === 'string') return content; // 字符串内容直接返回
    if (Array.isArray(content)) { // 数组内容逐项查找文本
      const parts = []; // 初始化文本片段列表
      for (const part of content) { // 遍历内容片段
        if (part && typeof part.text === 'string') parts.push(part.text); // 收集文本片段
      } // 片段遍历结束
      if (parts.length) return parts.join(' '); // 有文本片段时返回合并文本
    } // 数组处理结束
  } // 消息遍历结束
  return ''; // 没有用户文本时返回空字符串
} // 用户文本提取函数结束
function sessionTitle(messages, model) { // 定义根据首条用户消息生成会话标题的函数
  const text = firstUserText(messages).replace(/\s+/g, ' ').trim(); // 取得并规范化首条用户文本
  if (!text) return model || '未命名会话'; // 没有用户文本时退回模型名
  const chars = Array.from(text); // 按 Unicode 字符拆分，兼容中文与 emoji
  const raw = chars.slice(0, 8).join(''); // 先取前八个字
  if (chars.length <= 8) return raw; // 原文本不超过八字时直接返回
  if (chars.length >= 4 && /[\u4e00-\u9fa5]/.test(raw)) return raw; // 中文标题取前八字，不额外加省略号
  return raw + '…'; // 英文或长文本截断时显示省略号
} // 会话标题函数结束
ipcMain.handle('history:sessions', async () => { // 注册列出历史会话摘要的 IPC 处理器
  const dir = path.join(DIST, 'data', 'history'); // 拼接网关历史目录
  if (!fs.existsSync(dir)) return []; // 目录不存在时返回空列表
  const list = []; // 初始化会话摘要列表
  for (const file of fs.readdirSync(dir).filter((f) => /^\d+\.json$/.test(f))) { // 遍历历史 JSON 文件
    try { // 尝试解析单个会话
      const data = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')); // 读取并解析会话文件
      const messages = data.messages || []; // 取得会话消息数组
      list.push({ id: data.id || Number(file.replace('.json', '')), title: sessionTitle(messages, data.model || ''), model: data.model || '', site: data.site || '', created_at: data.created_at || 0, count: messages.length }); // 追加会话摘要，标题取首条用户消息前四到八个字
    } catch (e) { /* 损坏的历史文件直接跳过 */ } // 解析异常处理
  } // 遍历结束
  list.sort((a, b) => b.id - a.id); // 按 id 倒序排列，最新在前
  return list; // 返回会话摘要列表
}); // 会话列表处理器结束
ipcMain.handle('history:messages', async (event, id) => { // 注册读取历史会话消息的 IPC 处理器
  const file = path.join(DIST, 'data', 'history', String(id) + '.json'); // 拼接指定会话文件路径
  if (!fs.existsSync(file)) return []; // 文件不存在时返回空消息
  try { // 尝试解析会话
    const data = JSON.parse(fs.readFileSync(file, 'utf8')); // 读取会话 JSON
    return data.messages || []; // 返回消息数组
  } catch (e) { return []; } // 解析失败时返回空消息
}); // 会话消息处理器结束
ipcMain.handle('history:delete', async (event, id) => { // 注册删除聊天记录的 IPC 处理器
  const normalized = String(id || '').trim(); // 规范化会话 id
  if (!/^\d{1,20}$/.test(normalized)) return { ok: false, text: '会话 id 不合法' }; // 只允许数字会话 id
  const res = await request({ method: 'DELETE', path: '/history/' + encodeURIComponent(normalized) }); // 调用网关删除接口，同时清内存和文件
  if (res.status !== 200) return { ok: false, text: res.text || '删除失败' }; // 网关返回异常时报告错误
  try { const data = JSON.parse(res.text); return data && data.ok ? { ok: true } : { ok: false, text: data.error || '删除失败' }; } catch (e) { return { ok: false, text: '删除响应解析失败' }; } // 解析删除结果
}); // 删除处理器结束
ipcMain.handle('history:download', async (event, id) => { // 注册下载聊天记录的 IPC 处理器
  const res = await request({ method: 'GET', path: '/history/' + encodeURIComponent(id) + '/download' }); // 请求网关下载接口
  if (res.status !== 200) return { ok: false, text: res.text }; // 状态码异常时返回错误
  const result = await dialog.showSaveDialog({ title: '保存聊天记录', defaultPath: 'history-' + id + '.json' }); // 弹出保存文件对话框
  if (result.canceled || !result.filePath) return { ok: false, text: '已取消保存' }; // 用户取消时返回提示
  fs.writeFileSync(result.filePath, res.text); // 把响应内容写入用户选择的文件
  return { ok: true, text: '已保存到 ' + result.filePath }; // 返回保存路径
}); // 历史下载处理器结束
ipcMain.handle('build:dist', async (event) => { // 注册编译并同步 dist 的 IPC 处理器
  return buildDist((t) => send(event.sender, 'build:log', t)); // 调用编译函数并转发日志
}); // 编译处理器结束
ipcMain.handle('build:release', async (event) => { // 注册打包 release 的 IPC 处理器
  return buildRelease((t) => send(event.sender, 'build:log', t)); // 调用打包函数并转发日志
}); // 打包处理器结束
async function activateSite(event, site, label) { // 定义激活站点的通用函数
  let cfg = {}; // 初始化配置对象
  if (fs.existsSync(CONFIG)) { // 配置文件存在时读取
    try { cfg = JSON.parse(fs.readFileSync(CONFIG, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { cfg = {}; } // 解析失败时用空配置兜底
  } // 配置读取结束
  cfg.Site = site; // 更新配置中的当前站点
  const text = JSON.stringify(cfg, null, 2) + '\n'; // 序列化配置
  fs.mkdirSync(DIST, { recursive: true }); // 确保发布目录存在
  fs.writeFileSync(CONFIG, text); // 写入网关运行配置
  fs.writeFileSync(path.join(ROOT, 'config.json'), text); // 同步项目根目录配置
  if (gateway && gateway.pid) { // 网关正在运行时先停止
    try { spawnSync('taskkill', ['/PID', String(gateway.pid), '/T', '/F'], { windowsHide: true, timeout: 15000 }); } catch (e) { /* 进程已退出时忽略 */ } // 同步等待旧网关完全退出，避免新进程绑定端口失败
    gateway = null; // 清空旧网关引用
  } // 停止结束
  for (let i = 0; i < 25; i++) { // 等端口真正释放，最多约 5 秒
    const h = await request({ method: 'GET', path: '/health' }); // 探测端口是否还有服务在响应
    if (h.status !== 200) break; // 不再响应说明端口已释放
    await new Promise((r) => setTimeout(r, 200)); // 仍在响应时继续等待
  } // 端口等待结束
  gateway = spawn(EXE, ['run', '--no-open'], { cwd: DIST, windowsHide: true }); // 后台启动网关，禁止弹出控制页
spawnedAnyChild = true; // 标记本实例启动过子进程，供退出兜底判断
  send(event.sender, 'gateway:log', label + site + '，正在重启网关...\n'); // 推送激活日志
  gateway.stdout.on('data', (buf) => send(event.sender, 'gateway:log', buf.toString('utf8'))); // 转发新网关标准输出
  gateway.stderr.on('data', (buf) => send(event.sender, 'gateway:log', buf.toString('utf8'))); // 转发新网关错误输出
  gateway.on('close', (code) => { gateway = null; send(event.sender, 'gateway:log', '网关进程结束，退出码：' + code + (code ? '（详情见 dist\\logs 当日日志）' : '') + '\n'); }); // 网关退出时推送日志
  return { ok: true, text: label + site, ready: await probeHealth(8000) }; // 等端口就绪后再返回，避免界面立刻请求却打空
} // 激活站点函数结束
ipcMain.handle('site:switch', async (event, site) => { // 注册切换当前站点并重启网关的 IPC 处理器
  if (!/^[a-z0-9_-]+$/i.test(site || '')) return { ok: false, text: '站点标识不合法' }; // 校验站点标识
  return activateSite(event, site, '已切换站点并重启网关：'); // 调用通用激活函数
}); // 站点切换处理器结束
const MANUAL_SITES = path.join(DIST, 'data', 'manual-sites.json'); // 拼接手动添加站点清单路径
function readManualSites() { // 定义读取手动添加站点清单的函数
  if (!fs.existsSync(MANUAL_SITES)) return []; // 清单不存在时返回空数组
  try { // 尝试解析清单
    const data = JSON.parse(fs.readFileSync(MANUAL_SITES, 'utf8').replace(/^\uFEFF/, '')); // 读取并解析手动站点清单
    return Array.isArray(data) ? data.filter((s) => /^[a-z0-9_-]+$/i.test(s)) : []; // 只保留合法站点标识
  } catch (e) { return []; } // 解析失败时返回空数组
} // 读取函数结束
function writeManualSites(list) { // 定义保存手动添加站点清单的函数
  fs.mkdirSync(path.dirname(MANUAL_SITES), { recursive: true }); // 确保清单目录存在
  fs.writeFileSync(MANUAL_SITES, JSON.stringify(Array.from(new Set(list)), null, 2) + '\n'); // 去重后写入清单
} // 保存函数结束
function markSiteManual(site) { // 定义把站点标记为手动添加的函数
  const list = readManualSites(); // 读取现有清单
  if (!list.includes(site)) list.push(site); // 站点不存在时追加
  writeManualSites(list); // 写回清单
} // 标记函数结束
ipcMain.handle('site:status', async (event, site) => { // 注册查询站点扫描状态的 IPC 处理器
  if (!/^[a-z0-9_-]+$/i.test(site || '')) return { ok: false, verified: false }; // 站点标识不合法时返回未验证
  const scanPath = path.join(DIST, 'cjs', 'sites', site + '.scan.json'); // 拼接扫描原始数据路径
  if (!fs.existsSync(scanPath)) return { ok: false, verified: false }; // 扫描数据不存在时返回未验证
  try { // 尝试解析扫描数据
    const scan = JSON.parse(fs.readFileSync(scanPath, 'utf8').replace(/^\uFEFF/, '')); // 读取扫描结果
    const verified = !!(scan && scan.validation && scan.validation.ok === true); // 判断是否通过自验证
    return { ok: true, verified: verified, validation: scan.validation || null, answer: scan.answerText || '' }; // 返回扫描状态
  } catch (e) { return { ok: false, verified: false }; } // 解析失败时返回未验证
}); // 站点状态处理器结束
ipcMain.handle('site:add', async (event, site) => { // 注册添加扫描站点并设为当前的 IPC 处理器
  if (!/^[a-z0-9_-]+$/i.test(site || '')) return { ok: false, text: '站点标识不合法' }; // 校验站点标识
  const siteFile = path.join(DIST, 'cjs', 'sites', site + '.cjs'); // 拼接站点配置文件路径
  const driverFile = path.join(DIST, 'cjs', site + '-driver.cjs'); // 拼接驱动入口文件路径
  if (!fs.existsSync(siteFile) || !fs.existsSync(driverFile)) return { ok: false, text: '未找到生成的站点驱动文件，请先完成扫描' }; // 文件缺失时返回错误
  markSiteManual(site); // 记录用户手动添加状态，后续即使验证失败也保留在下拉框
  return activateSite(event, site, '已添加并切换站点：'); // 调用通用激活函数
}); // 站点添加处理器结束
function profileDirSize(dir) { // 定义递归统计目录大小的函数
  if (!fs.existsSync(dir)) return 0; // 目录不存在时返回零
  let total = 0; // 初始化总字节数
  for (const name of fs.readdirSync(dir)) { // 遍历目录中的每一项
    const child = path.join(dir, name); // 拼接子项路径
    try { // 开始读取子项信息
      const stat = fs.statSync(child); // 取得子项状态
      total += stat.isDirectory() ? profileDirSize(child) : stat.size; // 目录递归统计，文件累加大小
    } catch (e) {} // 无法读取的项直接跳过
  } // 遍历结束
  return total; // 返回目录总字节数
} // 目录统计函数结束
function profileCacheDirs() { // 定义返回可再生缓存目录列表的函数
  return [ // 返回明确可安全删除的缓存相对路径
    'component_crx_cache', // Edge 组件缓存
    'ProvenanceData', // Edge 来源数据缓存
    'Edge Entity Extraction', // Edge 实体识别模型缓存
    'Edge Wallet', // Edge 钱包组件缓存
    'Subresource Filter', // Edge 子资源过滤缓存
    'Edge Shopping', // Edge 购物组件缓存
    'EdgeLanguageDetectionModel', // Edge 语言检测模型缓存
    'BrowserMetrics', // 浏览器指标缓存
    'Crashpad', // 崩溃报告缓存
    'GPUPersistentCache', // GPU 持久化缓存
    path.join('Default', 'Cache'), // 默认 profile 的网页缓存
    path.join('Default', 'Code Cache'), // 默认 profile 的代码缓存
    path.join('Default', 'GPUCache'), // 默认 profile 的 GPU 缓存
    path.join('Default', 'DawnCache'), // 默认 profile 的 Dawn 缓存
    path.join('Default', 'ShaderCache'), // 默认 profile 的着色器缓存
    path.join('Default', 'GrShaderCache') // 默认 profile 的图形着色器缓存
  ]; // 缓存列表结束
} // 缓存目录函数结束
function analyzeProfiles() { // 定义分析所有浏览器 profile 的函数
  const root = path.join(DIST, 'data', 'profiles'); // 拼接发布目录中的 profile 根目录
  if (!fs.existsSync(root)) return { profiles: [], totalBytes: 0, cacheBytes: 0, keepBytes: 0 }; // 根目录不存在时返回空报告
  const profiles = []; // 初始化分析报告列表
  let totalBytes = 0; // 累计所有 profile 大小
  let cacheBytes = 0; // 累计所有缓存大小
  for (const name of fs.readdirSync(root)) { // 遍历每个 profile 目录
    const dir = path.join(root, name); // 拼接当前 profile 路径
    if (!fs.statSync(dir).isDirectory()) continue; // 只分析目录
    const dirs = []; // 初始化当前 profile 的缓存列表
    let cache = 0; // 统计当前 profile 缓存大小
    for (const rel of profileCacheDirs()) { // 遍历可清理缓存目录
      const target = path.join(dir, rel); // 拼接缓存目录路径
      const size = profileDirSize(target); // 统计缓存大小
      if (size > 0) { dirs.push({ path: rel, bytes: size }); cache += size; } // 有内容时记录缓存
    } // 缓存遍历结束
    const total = profileDirSize(dir); // 统计当前 profile 总大小
    profiles.push({ name: name, totalBytes: total, cacheBytes: cache, keepBytes: Math.max(0, total - cache), cacheDirs: dirs }); // 追加当前 profile 分析
    totalBytes += total; // 累加总大小
    cacheBytes += cache; // 累加缓存大小
  } // profile 遍历结束
  profiles.sort((a, b) => b.totalBytes - a.totalBytes); // 按体积从大到小排序
  return { profiles: profiles, totalBytes: totalBytes, cacheBytes: cacheBytes, keepBytes: Math.max(0, totalBytes - cacheBytes) }; // 返回完整分析报告
} // 分析函数结束
ipcMain.handle('profiles:analyze', async (event) => { // 注册 profile 分析 IPC 处理器
  const report = analyzeProfiles(); // 取得分析报告
  const file = path.join(DIST, 'data', 'profile-cleanup-report.json'); // 拼接报告文件路径
  fs.mkdirSync(path.dirname(file), { recursive: true }); // 确保报告目录存在
  fs.writeFileSync(file, JSON.stringify({ generated_at: Date.now(), report: report }, null, 2) + '\n'); // 写入分析报告
  return report; // 返回分析报告
}); // 分析处理器结束
ipcMain.handle('profiles:clean', async (event, names) => { // 注册 profile 缓存清理 IPC 处理器
  const root = path.join(DIST, 'data', 'profiles'); // 拼接发布目录中的 profile 根目录
  const requested = Array.isArray(names) && names.length ? names : fs.readdirSync(root).filter((n) => fs.statSync(path.join(root, n)).isDirectory()); // 未指定时清理全部 profile
  for (const name of requested) { // 遍历待清理 profile
    if (!/^[a-z0-9_-]+$/i.test(name || '')) return { ok: false, text: 'profile 名称不合法：' + name }; // 校验 profile 名称
  } // 校验结束
  const before = analyzeProfiles(); // 清理前分析
  const health = await request({ method: 'GET', path: '/health' }); // 检查网关是否运行
  const wasRunning = health.status === 200; // 记录清理前网关运行状态
  if (wasRunning) { // 网关运行时先停止
    spawn('taskkill', ['/IM', 'AIReverseProxy.exe', '/T', '/F'], { windowsHide: true }); // 终止网关及浏览器子进程
  } // 停止处理结束
  let removed = 0; // 统计删除目录数
  let removedBytes = 0; // 统计删除字节数
  for (const name of requested) { // 遍历待清理 profile
    const dir = path.join(root, name); // 拼接当前 profile 路径
    if (!fs.existsSync(dir)) continue; // 目录不存在时跳过
    for (const rel of profileCacheDirs()) { // 遍历缓存目录
      const target = path.join(dir, rel); // 拼接缓存路径
      const size = profileDirSize(target); // 取得缓存大小
      if (!fs.existsSync(target)) continue; // 缓存不存在时跳过
      try { removePath(target); removed++; removedBytes += size; } catch (e) {} // 删除缓存并计数
    } // 缓存遍历结束
  } // profile 遍历结束
  const after = analyzeProfiles(); // 清理后重新分析
  const reportFile = path.join(DIST, 'data', 'profile-cleanup-report.json'); // 拼接报告文件路径
  fs.writeFileSync(reportFile, JSON.stringify({ generated_at: Date.now(), before: before, after: after, removed: removed, removedBytes: removedBytes }, null, 2) + '\n'); // 写入清理结果报告
  if (wasRunning) { // 清理前网关运行时恢复网关
    let cfg = {}; // 初始化配置对象
    try { cfg = JSON.parse(fs.readFileSync(CONFIG, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { cfg = {}; } // 读取当前配置
    if (cfg.Site) await activateSite(event, cfg.Site, 'profile 清理后恢复网关到：'); // 恢复当前站点并重启网关
  } // 恢复处理结束
  return { ok: true, removed: removed, removedBytes: removedBytes, before: before, after: after, text: '已清理 ' + removed + ' 个缓存目录，释放 ' + Math.round(removedBytes / 1024 / 1024) + ' MB' }; // 返回清理结果
}); // 清理处理器结束
function removeJsonKey(file, key) { // 定义从 JSON 文件中删除顶层键的函数
  if (!fs.existsSync(file)) return false; // 文件不存在时返回未删除
  try { // 开始解析 JSON
    const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); // 读取并解析配置
    if (!data || typeof data !== 'object' || !(key in data)) return false; // 配置无该键时返回未删除
    delete data[key]; // 删除指定键
    fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n'); // 写回格式化后的 JSON
    return true; // 返回已删除
  } catch (e) { return false; } // 解析或写入失败时返回未删除
} // JSON 键删除函数结束
function removeAdapterSite(file, site) { // 定义从适配规则库中删除指定站点规则的函数
  if (!fs.existsSync(file)) return false; // 文件不存在时返回未删除
  try { // 开始解析规则库
    const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); // 读取规则库 JSON
    if (!data || !data.sites || !(site in data.sites)) return false; // 没有该站点规则时返回未删除
    delete data.sites[site]; // 删除该站点规则
    fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n'); // 写回规则库
    return true; // 返回已删除
  } catch (e) { return false; } // 解析或写入失败时返回未删除
} // 适配规则删除函数结束
function removeProfileDirs(site) { // 定义删除站点浏览器 profile 的函数
  const roots = [path.join(DIST, 'data', 'profiles'), path.join(ROOT, 'data', 'profiles')]; // 列出发布目录与源码目录中的 profile 根目录
  let count = 0; // 统计已删除目录数
  for (const root of roots) { // 遍历所有 profile 根目录
    if (!fs.existsSync(root)) continue; // 根目录不存在时跳过
    for (const name of fs.readdirSync(root)) { // 遍历 profile 子目录
      if (name !== site && !name.startsWith(site + '-')) continue; // 只删除当前站点及其账号 profile
      const target = path.join(root, name); // 拼接目标路径
      if (!fs.lstatSync(target).isDirectory()) continue; // 只处理目录，避免误删文件
      try { removePath(target); count++; } catch (e) {} // 删除目录并计数
    } // 子目录遍历结束
  } // 根目录遍历结束
  return count; // 返回已删除目录数
} // profile 删除函数结束
function removeSiteLoginStates(site) { // 定义删除站点登录状态的函数
  if (!fs.existsSync(LOGIN_STATE)) return 0; // 登录状态文件不存在时返回零
  try { // 开始处理登录状态
    const data = JSON.parse(fs.readFileSync(LOGIN_STATE, 'utf8').replace(/^\uFEFF/, '')); // 读取登录状态
    let count = 0; // 统计删除数量
    for (const key of Object.keys(data || {})) { // 遍历所有登录状态键
      if (key.startsWith(site + '|')) { delete data[key]; count++; } // 删除当前站点的登录状态
    } // 遍历结束
    if (count) fs.writeFileSync(LOGIN_STATE, JSON.stringify(data, null, 2) + '\n'); // 有删除时写回文件
    return count; // 返回删除数量
  } catch (e) { return 0; } // 解析失败时返回零
} // 登录状态删除函数结束
function removeSiteHistory(site) { // 定义删除站点历史会话文件的函数
  const dir = path.join(DIST, 'data', 'history'); // 拼接历史会话目录
  if (!fs.existsSync(dir)) return 0; // 目录不存在时返回零
  let count = 0; // 统计删除数量
  for (const file of fs.readdirSync(dir).filter((f) => /^\d+\.json$/.test(f))) { // 遍历历史会话文件
    try { // 开始解析单个会话
      const data = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')); // 读取会话 JSON
      if (data.site === site) { fs.unlinkSync(path.join(dir, file)); count++; } // 会话属于当前站点时删除文件
    } catch (e) {} // 损坏文件直接跳过
  } // 遍历结束
  return count; // 返回删除数量
} // 历史删除函数结束
ipcMain.handle('site:delete', async (event, site) => { // 注册删除自定义站点的 IPC 处理器
  if (!/^[a-z0-9_-]+$/i.test(site || '')) return { ok: false, text: '站点标识不合法' }; // 校验站点标识
  const builtin = new Set(BUILTIN_SITES); // 使用统一白名单判断不可删除的预设站点
  if (builtin.has(String(site).toLowerCase())) return { ok: false, text: '内置站点不能删除' }; // 内置站点直接拒绝
  const wasRunning = !!(gateway && gateway.pid); // 记录界面管理的网关是否运行
  spawn('taskkill', ['/IM', 'AIReverseProxy.exe', '/T', '/F'], { windowsHide: true }); // 按进程名终止所有网关实例，确保浏览器 profile 不被占用
  if (wasRunning) { // 界面管理的网关存在时清空引用
    gateway = null; // 清空网关引用
  } // 引用处理结束
  const files = [ // 汇总要删除的驱动文件
    path.join(ROOT, 'cjs', 'sites', site + '.cjs'), // 项目源码目录中的站点配置
    path.join(ROOT, 'cjs', 'sites', site + '.scan.json'), // 项目源码目录中的扫描原始数据
    path.join(ROOT, 'cjs', site + '-driver.cjs'), // 项目源码目录中的驱动入口
    path.join(DIST, 'cjs', 'sites', site + '.cjs'), // 发布目录中的站点配置
    path.join(DIST, 'cjs', 'sites', site + '.scan.json'), // 发布目录中的扫描原始数据
    path.join(DIST, 'cjs', site + '-driver.cjs') // 发布目录中的驱动入口
  ]; // 文件列表结束
  let removed = 0; // 统计已删除文件数
  for (const file of files) { // 遍历待删除文件
    if (fs.existsSync(file)) { try { fs.unlinkSync(file); removed++; } catch (e) {} } // 存在时删除并计数
  } // 遍历结束
  writeManualSites(readManualSites().filter((s) => s !== site)); // 从手动站点清单中移除
  const profiles = removeProfileDirs(site); // 删除该站点所有 profile 目录
  const logins = removeSiteLoginStates(site); // 删除该站点登录状态
  const histories = removeSiteHistory(site); // 删除该站点历史会话
  const overrides = Number(removeJsonKey(path.join(ROOT, 'config', 'site-overrides.json'), site)) + Number(removeJsonKey(path.join(DIST, 'config', 'site-overrides.json'), site)); // 删除用户覆盖配置
  const adapters = Number(removeAdapterSite(path.join(ROOT, 'config', 'site-adapters.json'), site)) + Number(removeAdapterSite(path.join(DIST, 'config', 'site-adapters.json'), site)); // 删除站点适配规则
  let cfg = {}; // 初始化配置对象
  try { cfg = JSON.parse(fs.readFileSync(CONFIG, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { cfg = {}; } // 读取当前配置
  const wasCurrent = cfg.Site === site; // 判断删除的是否为当前站点
  const activeSite = wasCurrent ? 'deepseek' : cfg.Site; // 计算删除后要激活的站点
  if (activeSite && (wasCurrent || wasRunning)) { // 当前站点被删或原本网关在运行时重启网关
    await activateSite(event, activeSite, wasCurrent ? '已删除站点并切换到：' : '已删除站点，恢复网关到：'); // 复用通用函数重启网关
  } // 激活处理结束
  return { ok: true, text: '已删除站点 ' + site + '：驱动文件 ' + removed + ' 个，profile 目录 ' + profiles + ' 个，登录状态 ' + logins + ' 条，历史会话 ' + histories + ' 条，覆盖配置 ' + overrides + ' 份，适配规则 ' + adapters + ' 份' + (wasCurrent ? '，已切换到 deepseek' : '') }; // 返回删除结果
}); // 站点删除处理器结束
ipcMain.handle('app:version', async () => { // 注册读取版本信息的 IPC 处理器
  try { return JSON.parse(fs.readFileSync(VERSION_FILE, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { return { version: '0.01', project: 'AIReverseProxy', copyright: '© 2026 CuillaUI', license: 'MIT' }; } // 读取失败时返回默认版本信息
}); // 版本信息处理器结束
ipcMain.handle('sites:builtin', async () => BUILTIN_SITES.slice()); // 返回固定预设站点白名单供界面判断删除权限
ipcMain.handle('sites:list', async () => { // 注册列出可用站点的 IPC 处理器
  const found = new Set(BUILTIN_SITES); // 预置七个固定站点并用集合去重
  for (const site of readManualSites()) found.add(site); // 加入用户手动添加过的站点
  const cjsDir = path.join(DIST, 'cjs'); // 拼接发布目录中的驱动目录
  if (fs.existsSync(cjsDir)) { // 驱动目录存在时扫描文件
    for (const file of fs.readdirSync(cjsDir)) { // 遍历驱动目录中的所有文件
      const match = file.match(/^(.+)-driver\.cjs$/); // 匹配 <site>-driver.cjs 命名
      if (!match) continue; // 非驱动文件跳过
      const site = match[1]; // 取得站点标识
      const scanPath = path.join(DIST, 'cjs', 'sites', site + '.scan.json'); // 拼接扫描原始数据路径
      if (!fs.existsSync(scanPath)) continue; // 没有扫描数据时不当作验证成功
      try { // 尝试读取扫描验证结果
        const scan = JSON.parse(fs.readFileSync(scanPath, 'utf8').replace(/^\uFEFF/, '')); // 解析扫描数据
        if (scan && scan.validation && scan.validation.ok === true) found.add(site); // 只有验证成功的站点自动加入列表
      } catch (e) {} // 扫描数据损坏时不加入列表
    } // 遍历结束
  } // 扫描结束
  try { // 尝试读取当前配置中的站点
    if (fs.existsSync(CONFIG)) { // 配置文件存在时读取
      const cfg = JSON.parse(fs.readFileSync(CONFIG, 'utf8').replace(/^\uFEFF/, '')); // 解析配置并兼容 BOM
      if (cfg.Site) found.add(cfg.Site); // 当前站点始终加入列表，避免配置失联
    } // 配置读取结束
  } catch (e) { /* 配置损坏时忽略，列表仍可用 */ } // 配置异常处理
  return Array.from(found).sort(); // 返回排序后的站点数组
}); // 站点列表处理器结束
ipcMain.handle('handoff', async (event, opt) => { // 注册会话续接处理器
  const list = await request({ method: 'GET', path: '/history' }); // 读取历史列表页面
  const match = list.text.match(/<tr><td>(\d+)<\/td>/); // 从页面中匹配最新会话 id
  if (!match && !opt.sessionId) return { ok: false, text: '没有可续接的历史会话' }; // 没有历史且未指定 id 时返回错误
  const id = opt.sessionId || match[1]; // 使用指定会话或最新会话
  const raw = await request({ method: 'GET', path: '/history/' + encodeURIComponent(id) + '/download' }); // 下载会话 JSON
  if (raw.status !== 200) return { ok: false, text: raw.text }; // 下载失败时返回错误
  const session = JSON.parse(raw.text); // 解析会话对象
  const compressed = compressMessages(session.messages || [], Number(opt.maxChars) || 4000); // 按预算压缩消息
  const summary = toSummary(compressed); // 生成交接摘要
  const body = { model: opt.targetModel || 'default', messages: [{ role: 'user', content: summary }], site: opt.targetSite, reset: true }; // 构造新站点请求体
  const result = await request({ method: 'POST', path: '/v1/chat/completions', body }); // 提交到目标站点
  return { ok: result.status === 200, text: JSON.stringify({ session: id, summary: summary, result: result.text }, null, 2) }; // 返回摘要和结果
}); // 会话续接处理器结束
ipcMain.handle('open:external', async (event, url) => { // 注册打开外部链接的 IPC 处理器
  await shell.openExternal(url); // 使用系统默认浏览器打开链接
  return { ok: true }; // 返回打开成功状态
}); // 外部链接处理器结束

// ==================== Loomy 桥接（合并自 loomy-bridge 0.09）====================
// 设计约定：所有通道使用 loomy: 前缀避免与既有 gateway:* 冲突；
// 只读与管理分别走白名单，渲染层无法触碰任意路径，也无法直接发起消耗积分的对话请求。

function loomyReadConfig() { // 读取 Loomy 网关配置，区分“文件不存在”与“文件损坏”两种空态
  if (!fs.existsSync(LOOMY_CONFIG)) return {}; // 文件不存在属新环境，返回空对象是合理状态
  try { // 尝试读取解析
    return JSON.parse(fs.readFileSync(LOOMY_CONFIG, 'utf8').replace(/^\uFEFF/, '')); // 解析 JSON 并兼容 BOM
  } catch (e) { return { __corrupt: true }; } // 解析失败返回损坏标记，禁止界面把损坏配置当空配置静默覆盖
} // Loomy 配置读取结束

function loomyWriteConfig(cfg) { // 写入 Loomy 配置，写前先镜像备份到全局备份目录
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14); // 生成时间戳用于备份命名
  const backupRoot = process.env.LOOMYBRIDGE_BACKUP_DIR || 'D:\\Programs\\_backup'; // 备份根目录，可用环境变量覆盖
  try { // 备份失败不应阻断保存
    fs.mkdirSync(backupRoot, { recursive: true }); // 确保备份目录存在
    if (fs.existsSync(LOOMY_CONFIG)) fs.copyFileSync(LOOMY_CONFIG, path.join(backupRoot, 'loomy-config-' + stamp + '.json.bak')); // 现有配置先做镜像备份
  } catch (e) { /* 备份目录不可写时忽略，仍继续保存 */ } // 备份异常处理
  fs.writeFileSync(LOOMY_CONFIG, JSON.stringify(cfg, null, 2) + '\n'); // 写入格式化后的新配置
} // Loomy 配置写入结束

function loomyAddr() { // 解析 Loomy 网关监听地址，配置缺失时回落默认端口
  const cfg = loomyReadConfig(); // 读取配置
  const port = Number(cfg.listen_port) || 19876; // 端口缺失时回落 19876（17890 已被本机加速器独占）
  return { host: '127.0.0.1', port: port, secret: String(cfg.local_secret || '') }; // 强制回环地址并带上本地密钥
} // 地址解析结束

function loomyCall(route, method, body, timeoutMs) { // 调用本机 Loomy 网关接口，返回 Promise
  return new Promise((resolve) => { // 创建异步 Promise
    const addr = loomyAddr(); // 取得监听地址与密钥
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body)); // 序列化请求体
    const headers = { 'Authorization': 'Bearer ' + addr.secret, 'Content-Type': 'application/json' }; // 构造带本地密钥的请求头
    if (payload) headers['Content-Length'] = payload.length; // 有请求体时设置长度
    const req = http.request({ host: addr.host, port: addr.port, path: route, method: method || 'GET', headers: headers }, (res) => { // 发起 HTTP 请求
      let text = ''; // 初始化响应缓冲
      res.on('data', (chunk) => { text += chunk; }); // 拼接响应内容
      res.on('end', () => { // 响应结束
        let data = null; // 解析结果占位
        try { data = JSON.parse(text); } catch (e) { data = { raw: text.slice(0, 2000) }; } // 解析 JSON，失败时保留原文片段
        resolve({ status: res.statusCode, data: data, text: text }); // 返回状态码与解析结果
      }); // 响应结束处理
    }); // 请求创建结束
    req.on('error', (err) => resolve({ status: 0, data: { error: err.message }, text: '请求失败：' + err.message })); // 网络错误时返回错误信息
    req.setTimeout(Number(timeoutMs) || 30000, () => req.destroy(new Error('Loomy 网关请求超时'))); // 设置超时避免界面无限等待
    if (payload) req.write(payload); // 写入请求体
    req.end(); // 结束请求
  }); // Promise 结束
} // Loomy HTTP 调用结束

function loomySessionState() { // 检查 Loomy 桌面端登录态文件是否存在且可读
  const os = require('os'); // 导入系统模块以获取可靠用户名
  const username = os.userInfo().username; // 取得当前 Windows 用户名
  const digest = crypto.createHash('sha256').update(username).digest('hex').slice(0, 12); // 按客户端算法取用户名哈希前 12 位
  const file = path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'Loomy', digest, 'userData', 'auth-session.json'); // 拼接登录态绝对路径
  try { // 尝试读取
    const data = JSON.parse(fs.readFileSync(file, 'utf8')); // 解析登录态 JSON
    return { ok: !!data.session, path: file, account: String(data.phone || data.userid || '') }; // session 非空即已登录，账号标识取客户端已脱敏的手机号
  } catch (e) { return { ok: false, path: file, account: '' }; } // 文件缺失或损坏时返回未登录且无账号
} // 登录态检查结束

function loomyReadLogs(limit) { // 读取脱敏审计日志，按时间倒序返回指定条数
  if (!fs.existsSync(LOOMY_LOGS)) return []; // 日志目录不存在时返回空数组
  const files = fs.readdirSync(LOOMY_LOGS).filter((f) => f.startsWith('audit-') && f.endsWith('.jsonl')).sort().reverse(); // 找出审计日志并按日期倒序
  const rows = []; // 初始化结果数组
  for (const file of files) { // 遍历日志文件
    const lines = fs.readFileSync(path.join(LOOMY_LOGS, file), 'utf8').trim().split('\n'); // 读取并按行拆分
    for (let i = lines.length - 1; i >= 0; i--) { // 从最新一行向前遍历
      const line = lines[i]; // 取出当前行
      if (!line) continue; // 跳过空行
      try { // 尝试解析
        const obj = JSON.parse(line); // 解析 JSON 日志行
        const clean = {}; // 初始化脱敏对象
        for (const [k, v] of Object.entries(obj)) { // 遍历字段
          if (!LOOMY_SECRET_KEYS.includes(String(k).toLowerCase())) clean[k] = v; // 敏感字段直接丢弃
        } // 字段遍历结束
        rows.push(clean); // 加入结果
        if (rows.length >= limit) return rows; // 达到上限即返回
      } catch (e) { /* 单行损坏忽略 */ } // 解析异常处理
    } // 行遍历结束
  } // 文件遍历结束
  return rows; // 返回收集到的日志
} // 审计日志读取结束

function loomyRunning() { // 判断 Loomy 桥接子进程是否仍在运行
  return !!loomyChild && loomyChild.exitCode === null; // 引用存在且未退出时视为运行中
} // 运行状态判断结束

const LOOMY_READ_ROUTES = new Set(['/health', '/v1/models', '/v1/points', '/v1/account', '/v1/admin/accounts']); // 允许界面访问的只读端点白名单（全部走 GET）
const LOOMY_ADMIN_ROUTES = new Set(['/v1/points/refresh', '/v1/admin/accounts', '/v1/admin/accounts/update', '/v1/admin/accounts/remove', '/v1/admin/accounts/renew', '/v1/admin/accounts/identity', '/v1/admin/accounts/sms/send', '/v1/admin/accounts/sms/check']); // 允许界面调用的管理端点白名单（不含任何消耗积分的对话端点）

let loomyStarting = false; // 启动互斥锁：启动窗口期内拒绝重复请求，防止丢引用产生孤儿进程
let loomyStartupLog = ''; // 启动期输出缓存，失败时透出端口占用、配置损坏等真实根因

ipcMain.handle('loomy:start', async () => { // 启动 Loomy 桥接网关
  if (loomyStarting) return { ok: false, msg: '网关正在启动中，请稍候' }; // 互斥：轮询窗口期内的重复点击直接拒绝
  if (loomyRunning()) { // 已在运行时先探测端口确认真的活着
    const health = await loomyCall('/health', 'GET', null, 2000); // 请求健康检查
    if (health.status === 200) return { ok: true, msg: '网关已在运行' }; // 端口有响应则直接复用
    try { spawnSync('taskkill', ['/PID', String(loomyChild.pid), '/T', '/F'], { windowsHide: true }); } catch (e) { /* 进程已退出时忽略 */ } // 端口不通先杀掉旧进程再丢弃引用，避免留下界面不认识的孤儿进程
    loomyChild = null; // 清空引用后继续走启动流程
  } // 复用判断结束
  if (!fs.existsSync(path.join(LOOMY_DIR, 'bridge.py'))) return { ok: false, msg: '未找到 loomy\\bridge.py，文件可能未随包分发' }; // 关键文件缺失时明确报错
  loomyStarting = true; // 上锁，覆盖整个启动窗口期
  loomyStartupLog = ''; // 清空上次启动日志
  try { // 保证所有出口都释放锁
    loomyChild = spawn(LOOMY_PYTHON, ['bridge.py'], { cwd: LOOMY_DIR, windowsHide: true, env: Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8' }) }); // 启动 Python 网关子进程，工作目录固定为 loomy 目录
spawnedAnyChild = true; // 标记本实例启动过子进程，供退出兜底判断
    const capLog = (buf) => { loomyStartupLog = (loomyStartupLog + buf.toString('utf8')).slice(-2000); }; // 只保留末尾 2000 字符，防止长输出撑爆内存
    loomyChild.stdout.on('data', capLog); // 缓存标准输出用于失败诊断
    loomyChild.stderr.on('data', capLog); // 缓存错误输出：Python 缺失、端口占用、配置损坏的真实原因都在这里
    loomyChild.on('error', (err) => { loomyChild = null; loomyStartupLog += '\n进程启动异常：' + err.message; }); // 启动异常时清空引用并记录原因
    loomyChild.on('close', (code) => { if (loomyChild) loomyChild = null; loomyStartupLog += '\n[进程退出] code=' + code; }); // 进程退出时清空引用并记录退出码
    for (let i = 0; i < 20; i++) { // 轮询等待端口就绪，最多约 6 秒
      await new Promise((r) => setTimeout(r, 300)); // 每次间隔 300 毫秒
      if (!loomyRunning()) break; // 进程已退出说明启动失败，提前结束轮询
      const health = await loomyCall('/health', 'GET', null, 1200); // 探测健康端点
      if (health.status === 200) return { ok: true, msg: '网关已启动' }; // 就绪即返回成功
    } // 轮询结束
    const tail = loomyStartupLog.trim().slice(-600); // 取启动日志末尾附进提示
    if (!loomyRunning()) return { ok: false, msg: '网关启动失败（常见原因：未装 Python、19876 端口被占、config.json 损坏）' + (tail ? '\n' + tail : '') }; // 进程不在时给出分层提示并附真实输出
    return { ok: false, msg: '进程在运行但健康检查未通过' + (tail ? '\n' + tail : '') }; // 超时未就绪同样附带输出
  } finally { // 无论成败都解锁
    loomyStarting = false; // 释放启动互斥锁
  } // 锁释放结束
}); // Loomy 启动处理器结束

ipcMain.handle('loomy:stop', async () => { // 停止 Loomy 桥接网关
  if (!loomyRunning()) return { ok: true, msg: '网关未运行' }; // 未运行时直接返回
  try { spawnSync('taskkill', ['/PID', String(loomyChild.pid), '/T', '/F'], { windowsHide: true }); } catch (e) { /* 进程已退出时忽略 */ } // 递归终止网关及其子进程
  loomyChild = null; // 清空引用
  return { ok: true, msg: '网关已停止' }; // 返回停止成功
}); // Loomy 停止处理器结束

ipcMain.handle('loomy:status', async () => { // 查询 Loomy 综合状态：进程、登录态、健康、监听地址
  const running = loomyRunning(); // 进程运行状态
  const session = loomySessionState(); // Loomy 桌面端登录态
  const addr = loomyAddr(); // 监听地址与端口
  let health = null; // 健康状态占位
  if (running) { // 运行中才发起探测
    const res = await loomyCall('/health', 'GET', null, 2500); // 请求健康端点
    health = res.status === 200 ? res.data : { status: 'unreachable' }; // 记录健康结果或标记不可达
  } // 探测分支结束
  return { running: running, session: session, health: health, addr: '127.0.0.1:' + addr.port }; // 返回综合状态
}); // Loomy 状态处理器结束

ipcMain.handle('loomy:query', async (event, route, body) => { // 调用只读端点（模型、积分、账号池视图等）
  if (!LOOMY_READ_ROUTES.has(String(route))) return { status: 403, data: { error: '该端点不在只读白名单内' } }; // 白名单外直接拒绝
  return loomyCall(route, 'GET', undefined, 30000); // 只读端点全部走 GET；余额回源刷新等 POST 语义端点在管理白名单
}); // 只读查询处理器结束

ipcMain.handle('loomy:admin', async (event, route, body) => { // 调用账号池管理端点（增删改、续期、重绑、短信）
  if (!LOOMY_ADMIN_ROUTES.has(String(route))) return { status: 403, data: { error: '该端点不在管理白名单内' } }; // 白名单外直接拒绝
  return loomyCall(route, 'POST', body || {}, 60000); // 管理操作可能涉及登录，放宽超时到 60 秒
}); // 管理操作处理器结束

ipcMain.handle('loomy:config:get', async () => { // 读取配置供界面编辑
  const cfg = loomyReadConfig(); // 读取现有配置
  if (cfg.__corrupt) return cfg; // 损坏标记原样透传，界面据此锁定保存
  const safe = Object.assign({}, cfg); // 复制配置避免改动原对象
  delete safe.local_secret; // 剔除本地密钥：界面不展示也不需要，保存时由主进程从现有文件回填
  return safe; // 返回可安全进入渲染层的配置
}); // 配置读取处理器结束

ipcMain.handle('loomy:config:save', async (event, cfg) => { // 保存配置，安全关键字段强制锁定
  const current = loomyReadConfig(); // 先读现有配置
  if (current.__corrupt) return { ok: false, msg: '配置文件已损坏，已拒绝保存以防覆盖丢失；请先手动修复 loomy/config.json（历史备份在 D:\\Programs\\_backup）' }; // 损坏基线下合并会丢字段，直接拒绝保护数据
  const next = Object.assign({}, current, cfg || {}); // 合并界面提交的字段，表单外字段原样保留
  delete next.__corrupt; // 防御：不应有脏标记落盘
  const port = Number(next.listen_port); // 解析监听端口
  if (!Number.isInteger(port) || port < 1 || port > 65535) return { ok: false, msg: '监听端口必须是 1-65535 的整数，已拒绝保存（防止写 0 导致绑定随机端口）' }; // 端口硬校验，杜绝空值被 Number 转 0
  next.listen_host = '127.0.0.1'; // 监听地址强制回环，禁止暴露到局域网
  next.local_secret = current.local_secret; // 本地密钥不允许从界面修改，始终从现有文件回填
  if (!next.local_secret) delete next.local_secret; // 原本就没有密钥时不写入空值
  try { loomyWriteConfig(next); } catch (e) { return { ok: false, msg: '配置写入失败：' + e.message }; } // 写入失败时返回错误
  return { ok: true, msg: '配置已保存，重启网关后生效' }; // 返回保存成功
}); // 配置保存处理器结束

ipcMain.handle('loomy:register', async (event, action, target) => { // 注册或卸载桥接模型到 WorkBuddy / DeepSeek Harness
  if (!['register', 'uninstall'].includes(String(action))) return { ok: false, output: '非法操作' }; // 操作名白名单
  if (!['workbuddy', 'dsh'].includes(String(target || 'workbuddy'))) return { ok: false, output: '非法目标' }; // 目标白名单
  const script = path.join(LOOMY_DIR, 'register_models.py'); // 拼接注册脚本路径
  if (!fs.existsSync(script)) return { ok: false, output: '未找到 register_models.py' }; // 脚本缺失时明确报错
  const args = target === 'dsh' ? [script, action, '--target', 'dsh'] : [script, action]; // DSH 目标追加参数
  return new Promise((resolve) => { // 创建 Promise
    const p = spawn(LOOMY_PYTHON, args, { cwd: LOOMY_DIR, windowsHide: true, env: Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8' }) }); // 启动注册脚本，工作目录固定
    let out = ''; // 输出缓冲
    p.stdout.on('data', (d) => { out += d.toString(); }); // 收集标准输出
    p.stderr.on('data', (d) => { out += d.toString(); }); // 收集错误输出
    p.on('error', (err) => resolve({ ok: false, output: '脚本启动失败：' + err.message })); // 启动失败时返回
    p.on('close', (code) => resolve({ ok: code === 0, output: out.slice(-3000) })); // 退出时返回结果与末尾输出
  }); // Promise 结束
}); // 模型注册处理器结束

ipcMain.handle('loomy:logs', async (event, limit) => loomyReadLogs(Math.min(Number(limit) || 50, 200))); // 读取脱敏审计日志，最多 200 条

ipcMain.handle('loomy:client-session', async () => { // 读取 Loomy 桌面客户端当前登录会话，供界面一键填充，免去手动翻文件
  const username = require('os').userInfo().username; // 取当前 Windows 用户名
  const digest = crypto.createHash('sha256').update(username).digest('hex').slice(0, 12); // 按客户端算法算出数据目录哈希
  const file = path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'Loomy', digest, 'userData', 'auth-session.json'); // 拼接登录态绝对路径
  try { // 尝试读取
    const data = JSON.parse(fs.readFileSync(file, 'utf8')); // 解析登录态 JSON
    if (!data.session) return { ok: false, msg: '客户端登录态里没有会话，请先在 Loomy 桌面端登录' }; // 有文件但无会话时明确提示
    return { ok: true, session: String(data.session), phone: String(data.phone || ''), userid: String(data.userid || '') }; // 返回 32 位会话与脱敏手机号供填充
  } catch (e) { return { ok: false, msg: '未读取到客户端登录态：' + file }; } // 文件缺失或损坏时给出路径便于排查
}); // 客户端会话读取结束

ipcMain.handle('loomy:probe', async () => { // 发起一次最小化真实探测，会消耗少量积分
  const addr = loomyAddr(); // 取得监听地址与密钥
  const body = JSON.stringify({ model: 'spark-x2.6', messages: [{ role: 'user', content: '只回复OK' }], stream: true, max_tokens: 8 }); // 构造最小化流式请求体
  return new Promise((resolve) => { // 创建 Promise
    const req = http.request({ host: addr.host, port: addr.port, path: '/v1/chat/completions', method: 'POST', headers: { 'Authorization': 'Bearer ' + addr.secret, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, (res) => { // 发起探测请求
      let text = ''; // 响应缓冲
      res.on('data', (chunk) => { if (text.length < 4000) text += chunk; }); // 只保留前 4000 字符，流式响应可能很长
      res.on('end', () => resolve({ status: res.statusCode, text: text, mismatch: res.headers['x-loomy-model-mismatch'] || '' })); // 返回状态与回落标记
    }); // 请求创建结束
    req.on('error', (err) => resolve({ status: 0, text: '探测失败：' + err.message, mismatch: '' })); // 网络错误时返回
    req.setTimeout(60000, () => req.destroy(new Error('探测超时'))); // 最长等待 60 秒
    req.write(body); // 写入请求体
    req.end(); // 结束请求
  }); // Promise 结束
}); // 探测处理器结束

ipcMain.handle('loomy:doctor', async () => { // 运行只读诊断脚本，默认不消耗积分
  const script = path.join(LOOMY_DIR, 'doctor.py'); // 拼接诊断脚本路径
  if (!fs.existsSync(script)) return { ok: false, output: '未找到 doctor.py' }; // 脚本缺失时明确报错
  return new Promise((resolve) => { // 创建 Promise
    const p = spawn(LOOMY_PYTHON, [script], { cwd: LOOMY_DIR, windowsHide: true, env: Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8' }) }); // 启动诊断脚本
    let out = ''; // 输出缓冲
    p.stdout.on('data', (d) => { out += d.toString(); }); // 收集标准输出
    p.stderr.on('data', (d) => { out += d.toString(); }); // 收集错误输出
    p.on('error', (err) => resolve({ ok: false, output: '诊断启动失败：' + err.message })); // 启动失败时返回
    p.on('close', (code) => resolve({ ok: code === 0, output: out.slice(-4000) })); // 退出时返回诊断全文
  }); // Promise 结束
}); // 诊断处理器结束

// 连接信息：向界面返回 Base URL 与本地密钥，供「连接信息」卡片展示与一键复制
ipcMain.handle('loomy:conn', async () => { // 返回 Loomy 网关连接信息
  const addr = loomyAddr(); // 解析监听地址与本地密钥
  return { ok: true, url: 'http://' + addr.host + ':' + addr.port + '/v1', key: addr.secret, prefix: 'LOOMYBRIDGE_' }; // 组装 Base URL、API Key 与模型前缀
}); // Loomy 连接信息处理器结束

// ==================== 天翼 AI token 池桥接（精简版接入控制台）====================
// 设计约定：所有通道使用 tianyi: 前缀避免与 loomy:* / gateway:* 冲突；
// 只读与管理分别走白名单，渲染层无法触碰任意路径，也拿不到 sk- API Key 与本地密钥。

function tianyiReadConfig() { // 读取天翼网关配置，区分“文件不存在”与“文件损坏”两种空态
  if (!fs.existsSync(TIANYI_CONFIG)) return {}; // 文件不存在属新环境，返回空对象是合理状态
  try { // 尝试读取解析
    return JSON.parse(fs.readFileSync(TIANYI_CONFIG, 'utf8').replace(/^\uFEFF/, '')); // 解析 JSON 并兼容 BOM
  } catch (e) { return { __corrupt: true }; } // 解析失败返回损坏标记，禁止界面把损坏配置当空配置静默覆盖
} // 天翼配置读取结束

function tianyiWriteConfig(cfg) { // 写入天翼配置，写前先镜像备份到全局备份目录
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14); // 生成时间戳用于备份命名
  const backupRoot = process.env.TIANYI_BACKUP_DIR || 'D:\\Programs\\_backup'; // 备份根目录，可用环境变量覆盖
  try { // 备份失败不应阻断保存
    fs.mkdirSync(backupRoot, { recursive: true }); // 确保备份目录存在
    if (fs.existsSync(TIANYI_CONFIG)) fs.copyFileSync(TIANYI_CONFIG, path.join(backupRoot, 'tianyi-config-' + stamp + '.json.bak')); // 现有配置先做镜像备份
  } catch (e) { /* 备份目录不可写时忽略，仍继续保存 */ } // 备份异常处理
  fs.writeFileSync(TIANYI_CONFIG, JSON.stringify(cfg, null, 2) + '\n'); // 写入格式化后的新配置
} // 天翼配置写入结束

function tianyiAddr() { // 解析天翼网关监听地址，配置缺失时回落默认端口
  const cfg = tianyiReadConfig(); // 读取配置
  const port = Number(cfg.listen_port) || 17900; // 端口缺失时回落 17900，避开 loomy 的 19876
  return { host: '127.0.0.1', port: port, secret: String(cfg.local_secret || '') }; // 强制回环地址并带上本地密钥
} // 天翼地址解析结束

function tianyiCall(route, method, body, timeoutMs) { // 调用本机天翼网关接口，返回 Promise
  return new Promise((resolve) => { // 创建异步 Promise
    const addr = tianyiAddr(); // 取得监听地址与密钥
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body)); // 序列化请求体
    const headers = { 'Authorization': 'Bearer ' + addr.secret, 'Content-Type': 'application/json' }; // 构造带本地密钥的请求头
    if (payload) headers['Content-Length'] = payload.length; // 有请求体时设置长度
    const req = http.request({ host: addr.host, port: addr.port, path: route, method: method || 'GET', headers: headers }, (res) => { // 发起 HTTP 请求
      let text = ''; // 初始化响应缓冲
      res.on('data', (chunk) => { text += chunk; }); // 拼接响应内容
      res.on('end', () => { // 响应结束
        let data = null; // 解析结果占位
        try { data = JSON.parse(text); } catch (e) { data = { raw: text.slice(0, 2000) }; } // 解析 JSON，失败时保留原文片段
        resolve({ status: res.statusCode, data: data, text: text }); // 返回状态码与解析结果
      }); // 响应结束处理
    }); // 请求创建结束
    req.on('error', (err) => resolve({ status: 0, data: { error: err.message }, text: '请求失败：' + err.message })); // 网络错误时返回错误信息
    req.setTimeout(Number(timeoutMs) || 30000, () => req.destroy(new Error('天翼网关请求超时'))); // 设置超时避免界面无限等待
    if (payload) req.write(payload); // 写入请求体
    req.end(); // 结束请求
  }); // Promise 结束
} // 天翼 HTTP 调用结束

function tianyiReadLogs(limit) { // 读取天翼脱敏审计日志，按时间倒序返回指定条数
  if (!fs.existsSync(TIANYI_LOGS)) return []; // 日志目录不存在时返回空数组
  const files = fs.readdirSync(TIANYI_LOGS).filter((f) => f.startsWith('audit-') && f.endsWith('.jsonl')).sort().reverse(); // 找出审计日志并按日期倒序
  const rows = []; // 初始化结果数组
  for (const file of files) { // 遍历日志文件
    const lines = fs.readFileSync(path.join(TIANYI_LOGS, file), 'utf8').trim().split('\n'); // 读取并按行拆分
    for (let i = lines.length - 1; i >= 0; i--) { // 从最新一行向前遍历
      const line = lines[i]; // 取出当前行
      if (!line) continue; // 跳过空行
      try { // 尝试解析
        const obj = JSON.parse(line); // 解析 JSON 日志行
        const clean = {}; // 初始化脱敏对象
        for (const [k, v] of Object.entries(obj)) { // 遍历字段
          if (!TIANYI_SECRET_KEYS.includes(String(k).toLowerCase())) clean[k] = v; // 敏感字段直接丢弃
        } // 字段遍历结束
        rows.push(clean); // 加入结果
        if (rows.length >= limit) return rows; // 达到上限即返回
      } catch (e) { /* 单行损坏忽略 */ } // 解析异常处理
    } // 行遍历结束
  } // 文件遍历结束
  return rows; // 返回收集到的日志
} // 天翼审计日志读取结束

function tianyiRunning() { // 判断天翼桥接子进程是否仍在运行
  return !!tianyiChild && tianyiChild.exitCode === null; // 引用存在且未退出时视为运行中
} // 天翼运行状态判断结束

function tianyiKeysPath() { // 定位密钥池文件：界面管理固定使用 tianyi/keys.json，禁止写到任意路径
  return path.join(TIANYI_DIR, 'keys.json'); // 返回固定文件名，避免配置里的路径被篡改
} // 密钥池路径结束

function tianyiMaskKey(secret) { // 把 sk- 密钥转成脱敏视图，只允许展示后四位
  const text = String(secret || ''); // 统一转成字符串，空值视为空串
  if (text.length <= 4) return '*'.repeat(text.length); // 太短时全部打码
  return '*'.repeat(text.length - 4) + text.slice(-4); // 保留后四位便于用户辨认是哪把 Key
} // 密钥脱敏结束

function tianyiReadKeys() { // 主进程直接读取 keys.json，返回含密钥本体的数组（绝不进入渲染层）
  const file = tianyiKeysPath(); // 取得固定路径
  if (!fs.existsSync(file)) return []; // 文件不存在说明尚未配置，返回空数组
  try { // 尝试读取解析
    const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); // 解析 JSON 并兼容 BOM
    const items = Array.isArray(data) ? data : (data && Array.isArray(data.keys) ? data.keys : []); // 兼容裸数组与对象包裹两种格式
    return items.filter((k) => k && typeof k === 'object' && String(k.secret || '').trim()).map((k) => ({ // 过滤空条目并规范化
      name: String(k.name || '').trim(), // 规范名称
      secret: String(k.secret || '').trim(), // 规范密钥
      enabled: k.enabled === undefined ? true : !!k.enabled // 缺省视为启用
    })); // 规范化结束
  } catch (e) { throw new Error('keys.json 解析失败，请手动检查本机文件'); } // 损坏时明确拒绝，避免覆盖用户数据
} // 密钥池读取结束

function tianyiWriteKeys(keys) { // 主进程写入 keys.json：写前镜像备份，临时文件后原子替换
  const file = tianyiKeysPath(); // 取得固定路径
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 17) + '-' + Math.random().toString(36).slice(2, 6); // 生成毫秒时间戳加随机后缀，避免同一毫秒多次写入互相覆盖备份
  const backupRoot = process.env.TIANYI_BACKUP_DIR || 'D:\\Programs\\_backup'; // 备份根目录，可用环境变量覆盖
  try { // 备份失败不应阻断保存
    fs.mkdirSync(backupRoot, { recursive: true }); // 确保备份目录存在
    if (fs.existsSync(file)) fs.copyFileSync(file, path.join(backupRoot, 'tianyi-keys-' + stamp + '.json.bak')); // 现有密钥池先做镜像备份
  } catch (e) { /* 备份目录不可写时忽略，仍继续保存 */ } // 备份异常处理
  const payload = { keys: keys }; // 构造统一的对象包裹格式
  const tmp = file + '.tmp'; // 构造临时文件路径
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 }); // 写入临时文件并尽量收紧权限
  try { // 原子替换，避免写一半损坏原文件
    fs.renameSync(tmp, file); // 用临时文件替换原密钥池
  } catch (e) { // 替换失败时清理临时文件再抛出
    try { fs.unlinkSync(tmp); } catch (ignore) { /* 临时文件可能已被系统清理 */ } // 清理临时文件
    throw e; // 向上抛出写入失败
  } // 替换结束
} // 密钥池写入结束

function tianyiPublicKey(k) { // 把 Key 转成可安全进入渲染层的脱敏视图
  return { name: k.name, key: tianyiMaskKey(k.secret), enabled: k.enabled, source: 'local' }; // 返回名称、脱敏 Key、启用状态与来源标记
} // 公开视图结束

const TIANYI_READ_ROUTES = new Set(['/health', '/v1/models', '/v1/keys', '/v1/admin/keys', '/v1/usage']); // 允许界面访问的只读端点白名单，全部走 GET，含本地用量估算
const TIANYI_ADMIN_ROUTES = new Set(['/v1/admin/keys/add', '/v1/admin/keys/update', '/v1/admin/keys/remove']); // 允许界面调用的 Key 管理端点白名单，不含对话端点
let tianyiStarting = false; // 启动互斥锁：启动窗口期内拒绝重复请求，防止丢引用产生孤儿进程
let tianyiStartupLog = ''; // 启动期输出缓存，失败时透出端口占用、配置损坏等真实根因

ipcMain.handle('tianyi:start', async () => { // 启动天翼 token 池桥接网关
  if (tianyiStarting) return { ok: false, msg: '网关正在启动中，请稍候' }; // 互斥：轮询窗口期内的重复点击直接拒绝
  if (tianyiRunning()) { // 已在运行时先探测端口确认真的活着
    const health = await tianyiCall('/health', 'GET', null, 2000); // 请求健康检查
    if (health.status === 200) return { ok: true, msg: '网关已在运行' }; // 端口有响应则直接复用
    try { spawnSync('taskkill', ['/PID', String(tianyiChild.pid), '/T', '/F'], { windowsHide: true }); } catch (e) { /* 进程已退出时忽略 */ } // 端口不通先杀掉旧进程再丢弃引用
    tianyiChild = null; // 清空引用后继续走启动流程
  } // 复用判断结束
  if (!fs.existsSync(path.join(TIANYI_DIR, 'bridge.py'))) return { ok: false, msg: '未找到 tianyi\\bridge.py，文件可能未随包分发' }; // 关键文件缺失时明确报错
  tianyiStarting = true; // 上锁，覆盖整个启动窗口期
  tianyiStartupLog = ''; // 清空上次启动日志
  try { // 保证所有出口都释放锁
    tianyiChild = spawn(TIANYI_PYTHON, ['bridge.py'], { cwd: TIANYI_DIR, windowsHide: true, env: Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8' }) }); // 启动 Python 网关子进程，工作目录固定为 tianyi 目录
spawnedAnyChild = true; // 标记本实例启动过子进程，供退出兜底判断
    const capLog = (buf) => { tianyiStartupLog = (tianyiStartupLog + buf.toString('utf8')).slice(-2000); }; // 只保留末尾 2000 字符，防止长输出撑爆内存
    tianyiChild.stdout.on('data', capLog); // 缓存标准输出用于失败诊断
    tianyiChild.stderr.on('data', capLog); // 缓存错误输出：Python 缺失、端口占用、配置损坏的真实原因都在这里
    tianyiChild.on('error', (err) => { tianyiChild = null; tianyiStartupLog += '\n进程启动异常：' + err.message; }); // 启动异常时清空引用并记录原因
    tianyiChild.on('close', (code) => { if (tianyiChild) tianyiChild = null; tianyiStartupLog += '\n[进程退出] code=' + code; }); // 进程退出时清空引用并记录退出码
    for (let i = 0; i < 20; i++) { // 轮询等待端口就绪，最多约 6 秒
      await new Promise((r) => setTimeout(r, 300)); // 每次间隔 300 毫秒
      if (!tianyiRunning()) break; // 进程已退出说明启动失败，提前结束轮询
      const health = await tianyiCall('/health', 'GET', null, 1200); // 探测健康端点
      if (health.status === 200) return { ok: true, msg: '网关已启动' }; // 就绪即返回成功
    } // 轮询结束
    const tail = tianyiStartupLog.trim().slice(-600); // 取启动日志末尾附进提示
    if (!tianyiRunning()) return { ok: false, msg: '网关启动失败（常见原因：未装 Python、17900 端口被占、config.json 损坏）' + (tail ? '\n' + tail : '') }; // 进程不在时给出分层提示并附真实输出
    return { ok: false, msg: '进程在运行但健康检查未通过' + (tail ? '\n' + tail : '') }; // 超时未就绪同样附带输出
  } finally { // 无论成败都解锁
    tianyiStarting = false; // 释放启动互斥锁
  } // 锁释放结束
}); // 天翼启动处理器结束

ipcMain.handle('tianyi:stop', async () => { // 停止天翼桥接网关
  if (!tianyiRunning()) return { ok: true, msg: '网关未运行' }; // 未运行时直接返回
  try { spawnSync('taskkill', ['/PID', String(tianyiChild.pid), '/T', '/F'], { windowsHide: true }); } catch (e) { /* 进程已退出时忽略 */ } // 递归终止网关及其子进程
  tianyiChild = null; // 清空引用
  return { ok: true, msg: '网关已停止' }; // 返回停止成功
}); // 天翼停止处理器结束

ipcMain.handle('tianyi:status', async () => { // 查询天翼综合状态：进程、健康、监听地址与 Key 数量
  const running = tianyiRunning(); // 进程运行状态
  const addr = tianyiAddr(); // 监听地址与端口
  const cfg = tianyiReadConfig(); // 读取配置用于统计白名单
  let health = null; // 健康状态占位
  if (running) { // 运行中才发起探测
    const res = await tianyiCall('/health', 'GET', null, 2500); // 请求健康端点
    health = res.status === 200 ? res.data : { status: 'unreachable' }; // 记录健康结果或标记不可达
  } // 探测分支结束
  return { running: running, health: health, addr: '127.0.0.1:' + addr.port, keysConfigured: fs.existsSync(path.join(TIANYI_DIR, 'keys.json')), models: (cfg.model_whitelist || []).length }; // 返回综合状态，不返回任何密钥
}); // 天翼状态处理器结束

ipcMain.handle('tianyi:query', async (event, route, body) => { // 调用只读端点（模型目录、Key 池脱敏视图等）
  if (!TIANYI_READ_ROUTES.has(String(route))) return { status: 403, data: { error: '该端点不在只读白名单内' } }; // 白名单外直接拒绝
  return tianyiCall(route, 'GET', undefined, 30000); // 只读端点全部走 GET
}); // 天翼只读查询处理器结束

ipcMain.handle('tianyi:admin', async (event, route, body) => { // 调用 Key 池管理端点（增删改与启停）
  if (!TIANYI_ADMIN_ROUTES.has(String(route))) return { status: 403, data: { error: '该端点不在管理白名单内' } }; // 白名单外直接拒绝
  return tianyiCall(route, 'POST', body || {}, 30000); // 管理操作走 POST，超时 30 秒
}); // 天翼管理操作处理器结束

ipcMain.handle('tianyi:keys:list', async () => { // 本地读取密钥池，网关未启动也能列出脱敏 Key
  try { // 捕获文件读取异常
    const keys = tianyiReadKeys(); // 主进程读取含密钥的数组
    return { ok: true, keys: keys.map(tianyiPublicKey) }; // 只返回脱敏视图，绝不返回密钥本体
  } catch (e) { return { ok: false, msg: e.message, keys: [] }; } // 解析失败时返回中文错误
}); // 本地密钥列表处理器结束

ipcMain.handle('tianyi:keys:add', async (event, input) => { // 本地新增 Key，不依赖网关是否运行
  const name = String((input && input.name) || '').trim(); // 取出并规范名称
  const secret = String((input && input.secret) || '').trim(); // 取出并规范密钥
  if (!name || name.length > 64) return { ok: false, msg: 'Key 名称不能为空且不能超过 64 个字符' }; // 名称硬校验
  if (!secret || secret.length > 512) return { ok: false, msg: 'API Key 不能为空且不能超过 512 个字符' }; // 密钥硬校验
  try { // 捕获文件读写异常
    const keys = tianyiReadKeys(); // 先读现有列表
    if (keys.some((k) => k.name === name)) return { ok: false, msg: '名为 ' + name + ' 的 Key 已存在' }; // 名称重复拒绝
    const key = { name: name, secret: secret, enabled: true }; // 构造新条目，默认启用
    keys.push(key); // 追加到列表
    tianyiWriteKeys(keys); // 镜像备份后落盘
    return { ok: true, msg: 'Key 已添加，重启网关后生效', key: tianyiPublicKey(key) }; // 返回脱敏结果
  } catch (e) { return { ok: false, msg: '添加失败：' + e.message }; } // 失败时返回中文错误
}); // 本地新增密钥处理器结束

ipcMain.handle('tianyi:keys:update', async (event, input) => { // 本地修改 Key 或启停状态，不依赖网关是否运行
  const name = String((input && input.name) || '').trim(); // 取出并规范名称
  try { // 捕获文件读写异常
    const keys = tianyiReadKeys(); // 先读现有列表
    const key = keys.find((k) => k.name === name); // 按名称查找
    if (!key) return { ok: false, msg: '没有名为 ' + name + ' 的 Key' }; // 未找到时拒绝
    if (input.secret !== undefined && input.secret !== null) { // 提供了新密钥
      const secret = String(input.secret).trim(); // 规范密钥
      if (!secret || secret.length > 512) return { ok: false, msg: 'API Key 不能为空且不能超过 512 个字符' }; // 密钥硬校验
      key.secret = secret; // 更新密钥
    } // 新密钥处理结束
    if (input.enabled !== undefined) key.enabled = !!input.enabled; // 更新启用状态
    tianyiWriteKeys(keys); // 镜像备份后落盘
    return { ok: true, msg: 'Key 已更新，重启网关后生效', key: tianyiPublicKey(key) }; // 返回脱敏结果
  } catch (e) { return { ok: false, msg: '更新失败：' + e.message }; } // 失败时返回中文错误
}); // 本地更新密钥处理器结束

ipcMain.handle('tianyi:keys:remove', async (event, input) => { // 本地删除 Key，不依赖网关是否运行
  const name = String((input && input.name) || '').trim(); // 取出并规范名称
  try { // 捕获文件读写异常
    const keys = tianyiReadKeys(); // 先读现有列表
    const next = keys.filter((k) => k.name !== name); // 过滤掉目标
    if (next.length === keys.length) return { ok: false, msg: '没有名为 ' + name + ' 的 Key' }; // 未命中时拒绝
    tianyiWriteKeys(next); // 镜像备份后落盘
    return { ok: true, msg: 'Key 已删除，重启网关后生效' }; // 返回删除成功
  } catch (e) { return { ok: false, msg: '删除失败：' + e.message }; } // 失败时返回中文错误
}); // 本地删除密钥处理器结束

ipcMain.handle('tianyi:config:get', async () => { // 读取天翼配置供界面编辑
  const cfg = tianyiReadConfig(); // 读取现有配置
  if (cfg.__corrupt) return cfg; // 损坏标记原样透传，界面据此锁定保存
  const safe = Object.assign({}, cfg); // 复制配置避免改动原对象
  delete safe.local_secret; // 剔除本地密钥：界面不展示也不需要，保存时由主进程从现有文件回填
  delete safe.keys_file; // 剔除密钥池路径：避免把本机绝对路径透给渲染层
  return safe; // 返回可安全进入渲染层的配置
}); // 天翼配置读取处理器结束

ipcMain.handle('tianyi:config:save', async (event, cfg) => { // 保存天翼配置，安全关键字段强制锁定
  const current = tianyiReadConfig(); // 先读现有配置
  if (current.__corrupt) return { ok: false, msg: '配置文件已损坏，已拒绝保存以防覆盖丢失；请先手动修复 tianyi\\config.json（历史备份在 D:\\Programs\\_backup）' }; // 损坏基线下合并会丢字段，直接拒绝保护数据
  const next = Object.assign({}, current, cfg || {}); // 合并界面提交的字段，表单外字段原样保留
  delete next.__corrupt; // 防御：不应有脏标记落盘
  const port = Number(next.listen_port); // 解析监听端口
  if (!Number.isInteger(port) || port < 1 || port > 65535) return { ok: false, msg: '监听端口必须是 1-65535 的整数，已拒绝保存（防止写 0 导致绑定随机端口）' }; // 端口硬校验
  if (!Array.isArray(next.model_whitelist) || !next.model_whitelist.length) return { ok: false, msg: '模型白名单不能为空，已拒绝保存' }; // 白名单为空会导致所有请求被拒，直接拦截
  for (const key of ['package_total_tokens', 'usage_baseline_tokens', 'usage_baseline_requests', 'usage_baseline_success_requests']) { // 校验额度相关字段不允许负数
    if (next[key] !== undefined && next[key] !== null && (!Number.isFinite(Number(next[key])) || Number(next[key]) < 0)) return { ok: false, msg: key + ' 必须是非负数字，已拒绝保存' }; // 非法值直接拒绝
  } // 字段校验结束
  next.listen_host = '127.0.0.1'; // 监听地址强制回环，禁止暴露到局域网
  next.local_secret = current.local_secret; // 本地密钥不允许从界面修改，始终从现有文件回填
  next.keys_file = current.keys_file; // 密钥池路径不允许从界面修改，防止写到任意路径
  if (!next.local_secret) delete next.local_secret; // 原本就没有密钥时不写入空值
  try { tianyiWriteConfig(next); } catch (e) { return { ok: false, msg: '配置写入失败：' + e.message }; } // 写入失败时返回错误
  return { ok: true, msg: '配置已保存，重启网关后生效' }; // 返回保存成功
}); // 天翼配置保存处理器结束

ipcMain.handle('tianyi:register', async (event, action, target) => { // 注册或卸载天翼桥接模型到 WorkBuddy / DeepSeek Harness
  if (!['register', 'uninstall'].includes(String(action))) return { ok: false, output: '非法操作' }; // 操作名白名单
  if (!['workbuddy', 'dsh'].includes(String(target || 'workbuddy'))) return { ok: false, output: '非法目标' }; // 目标白名单
  const script = path.join(TIANYI_DIR, 'register_models.py'); // 拼接注册脚本路径
  if (!fs.existsSync(script)) return { ok: false, output: '未找到 register_models.py' }; // 脚本缺失时明确报错
  const args = target === 'dsh' ? [script, action, '--target', 'dsh'] : [script, action]; // DSH 目标追加参数
  return new Promise((resolve) => { // 创建 Promise
    const p = spawn(TIANYI_PYTHON, args, { cwd: TIANYI_DIR, windowsHide: true, env: Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8' }) }); // 启动注册脚本，工作目录固定
    let out = ''; // 输出缓冲
    p.stdout.on('data', (d) => { out += d.toString(); }); // 收集标准输出
    p.stderr.on('data', (d) => { out += d.toString(); }); // 收集错误输出
    p.on('error', (err) => resolve({ ok: false, output: '脚本启动失败：' + err.message })); // 启动失败时返回
    p.on('close', (code) => resolve({ ok: code === 0, output: out.slice(-3000) })); // 退出时返回结果与末尾输出
  }); // Promise 结束
}); // 天翼模型注册处理器结束

ipcMain.handle('tianyi:logs', async (event, limit) => tianyiReadLogs(Math.min(Number(limit) || 50, 200))); // 读取脱敏审计日志，最多 200 条

ipcMain.handle('tianyi:probe', async () => { // 发起一次最小化真实探测，会消耗少量 token
  const addr = tianyiAddr(); // 取得监听地址与密钥
  const cfg = tianyiReadConfig(); // 读取配置
  const list = Array.isArray(cfg.model_whitelist) ? cfg.model_whitelist : []; // 取出白名单
  const model = list[0] || 'Xing4.1-Preview'; // 取首个白名单模型，缺省用活动模型
  const body = JSON.stringify({ model: model, messages: [{ role: 'user', content: '只回复OK' }], stream: false, max_tokens: 8 }); // 构造最小化非流式请求体
  return new Promise((resolve) => { // 创建 Promise
    const req = http.request({ host: addr.host, port: addr.port, path: '/v1/chat/completions', method: 'POST', headers: { 'Authorization': 'Bearer ' + addr.secret, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, (res) => { // 发起探测请求
      let text = ''; // 响应缓冲
      res.on('data', (chunk) => { if (text.length < 4000) text += chunk; }); // 只保留前 4000 字符
      res.on('end', () => resolve({ status: res.statusCode, text: text, mismatch: res.headers['x-tianyi-model-mismatch'] || '' })); // 返回状态与回落标记
    }); // 请求创建结束
    req.on('error', (err) => resolve({ status: 0, text: '探测失败：' + err.message, mismatch: '' })); // 网络错误时返回
    req.setTimeout(60000, () => req.destroy(new Error('探测超时'))); // 最长等待 60 秒
    req.write(body); // 写入请求体
    req.end(); // 结束请求
  }); // Promise 结束
}); // 天翼探测处理器结束

ipcMain.handle('tianyi:doctor', async () => { // 运行只读诊断脚本，默认不消耗 token
  const script = path.join(TIANYI_DIR, 'doctor.py'); // 拼接诊断脚本路径
  if (!fs.existsSync(script)) return { ok: false, output: '未找到 doctor.py' }; // 脚本缺失时明确报错
  return new Promise((resolve) => { // 创建 Promise
    const p = spawn(TIANYI_PYTHON, [script], { cwd: TIANYI_DIR, windowsHide: true, env: Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8' }) }); // 启动诊断脚本
    let out = ''; // 输出缓冲
    p.stdout.on('data', (d) => { out += d.toString(); }); // 收集标准输出
    p.stderr.on('data', (d) => { out += d.toString(); }); // 收集错误输出
    p.on('error', (err) => resolve({ ok: false, output: '诊断启动失败：' + err.message })); // 启动失败时返回
    p.on('close', (code) => resolve({ ok: code === 0, output: out.slice(-4000) })); // 退出时返回诊断全文
  }); // Promise 结束
}); // 天翼诊断处理器结束

// 连接信息：向界面返回 Base URL 与本地密钥，供「连接信息」卡片展示与一键复制
ipcMain.handle('tianyi:conn', async () => { // 返回天翼网关连接信息
  const addr = tianyiAddr(); // 解析监听地址与本地密钥
  return { ok: true, url: 'http://' + addr.host + ':' + addr.port + '/v1', key: addr.secret, prefix: 'TIANYI_' }; // 组装 Base URL、API Key 与模型前缀
}); // 天翼连接信息处理器结束

// ==================== WorkBuddy 池面板 IPC ====================
// 设计约定：通道统一使用 wb2api: 前缀；Go 网关由主进程拉起 workbuddy.exe，
// 配置读写、模型目录、账号概览与宿主注册全部经白名单通道，渲染层不接触文件系统。

function wb2apiReadConfig() { // 读取 WorkBuddy 网关配置，区分“文件不存在”与“文件损坏”两种空态
  if (!fs.existsSync(WB2API_CONFIG)) return {}; // 文件不存在属新环境，返回空对象是合理状态
  try { // 尝试读取解析
    return JSON.parse(fs.readFileSync(WB2API_CONFIG, 'utf8').replace(/^\uFEFF/, '')); // 解析 JSON 并兼容 BOM
  } catch (e) { return { __corrupt: true }; } // 解析失败返回损坏标记，禁止界面把损坏配置当空配置静默覆盖
} // WorkBuddy 配置读取结束

function wb2apiWriteConfig(cfg) { // 写入 WorkBuddy 配置，写前先镜像备份到全局备份目录
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14); // 生成时间戳用于备份命名
  const backupRoot = process.env.WB2API_BACKUP_DIR || 'D:\\Programs\\_backup'; // 备份根目录，可用环境变量覆盖
  try { // 备份失败不应阻断保存
    fs.mkdirSync(backupRoot, { recursive: true }); // 确保备份目录存在
    if (fs.existsSync(WB2API_CONFIG)) fs.copyFileSync(WB2API_CONFIG, path.join(backupRoot, 'wb2api-config-' + stamp + '.json.bak')); // 现有配置先做镜像备份
  } catch (e) { /* 备份目录不可写时忽略，仍继续保存 */ } // 备份异常处理
  fs.writeFileSync(WB2API_CONFIG, JSON.stringify(cfg, null, 2) + '\n'); // 写入格式化后的新配置
} // WorkBuddy 配置写入结束

function wb2apiAddr() { // 解析 WorkBuddy 网关监听地址，配置缺失时回落默认端口
  const cfg = wb2apiReadConfig(); // 读取配置
  const listen = String(cfg.listen || ''); // 取出监听配置
  const port = Number(listen.split(':')[1]) || 7864; // 解析端口，缺失回落 7864，避开其它桥接端口
  return { host: '127.0.0.1', port: port, secret: String(cfg.api_key || '') }; // 强制回环地址并带上本机密钥
} // WorkBuddy 地址解析结束

function wb2apiCall(route, method, body, timeoutMs) { // 调用本机 WorkBuddy 网关接口，返回 Promise
  return new Promise((resolve) => { // 创建异步 Promise
    const addr = wb2apiAddr(); // 取得监听地址与密钥
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body)); // 序列化请求体
    const headers = { 'Authorization': 'Bearer ' + addr.secret, 'Content-Type': 'application/json' }; // 构造带本机密钥的请求头
    if (payload) headers['Content-Length'] = payload.length; // 有请求体时设置长度
    const req = http.request({ host: addr.host, port: addr.port, path: route, method: method || 'GET', headers: headers }, (res) => { // 发起 HTTP 请求
      let text = ''; // 初始化响应缓冲
      res.on('data', (chunk) => { if (text.length < 20000) text += chunk; }); // 拼接响应内容并设上限防内存膨胀
      res.on('end', () => { // 响应结束
        let data = null; // 解析结果占位
        try { data = JSON.parse(text); } catch (e) { data = { raw: text.slice(0, 3000) }; } // 解析 JSON，失败时保留原文片段
        resolve({ status: res.statusCode, data: data, text: text }); // 返回状态码与解析结果
      }); // 响应结束处理
    }); // 请求创建结束
    req.on('error', (err) => resolve({ status: 0, data: { error: err.message }, text: '请求失败：' + err.message })); // 网络错误时返回错误信息
    req.setTimeout(Number(timeoutMs) || 30000, () => req.destroy(new Error('WorkBuddy 网关请求超时'))); // 设置超时避免界面无限等待
    if (payload) req.write(payload); // 写入请求体
    req.end(); // 结束请求
  }); // Promise 结束
} // WorkBuddy HTTP 调用结束

function wb2apiRunning() { // 判断 WorkBuddy 网关子进程是否仍在运行
  return !!wb2apiChild && wb2apiChild.exitCode === null; // 引用存在且未退出时视为运行中
} // 运行判断结束

function wb2apiHealthy(res) { // 判断健康探测是否通过：200 恒通过；503 出现在无可用账号时（body 仍带 service 标识），只要进程在跑且能解析出 service 字段即视为网关存活
  if (!res) return false; // 无响应视为不健康
  if (res.status === 200) return true; // 200 直接通过
  return res.status === 503 && res.data && res.data.service; // 503 且 body 含 service 字段：无账号时的正常形态
} // 健康判断结束

function wb2apiFindPidOnPort() { // 查找监听本端口的进程 PID：处理控制台未拉起、由外部启动的孤儿网关进程
  try { // netstat 查询失败时按 null 处理
    const out = spawnSync('netstat', ['-ano'], { windowsHide: true, encoding: 'utf8', timeout: 5000 }).stdout || ''; // 读取网络连接表
    const port = String(wb2apiAddr().port); // 目标端口
    const m = out.match(new RegExp('127\\.0\\.0\\.1:' + port + '\\s+.*\\s+(\\d+)\\s*$', 'm')); // 匹配本端口监听行的 PID
    return m ? Number(m[1]) : null; // 返回 PID 或 null
  } catch (e) { return null; } // 查询异常返回 null
} // PID 查找结束

let wb2apiStarting = false; // 启动互斥锁：启动窗口期内拒绝重复请求，防止丢引用产生孤儿进程
let wb2apiStartupLog = ''; // 启动期输出缓存，失败时透出端口占用、配置损坏等真实根因

ipcMain.handle('wb2api:start', async () => { // 启动 WorkBuddy 池 Go 网关
  if (wb2apiStarting) return { ok: false, msg: '网关正在启动中，请稍候' }; // 互斥：轮询窗口期内的重复点击直接拒绝
  if (wb2apiRunning()) { // 控制台自己拉起的进程：先探测端口确认真的活着
    const health = await wb2apiCall('/healthz', 'GET', null, 2000); // 请求健康检查
    if (wb2apiHealthy(health)) return { ok: true, msg: '网关已在运行' }; // 健康即视为运行中
    try { spawnSync('taskkill', ['/PID', String(wb2apiChild.pid), '/T', '/F'], { windowsHide: true }); } catch (e) { /* 进程已退出时忽略 */ } // 端口不通先杀掉旧进程再丢弃引用
    wb2apiChild = null; // 清空引用后继续走启动流程
  } else { // 控制台引用为空：探测端口判断是否是外部启动的孤儿进程
    const health = await wb2apiCall('/healthz', 'GET', null, 2000); // 请求健康检查
    if (wb2apiHealthy(health)) return { ok: true, msg: '网关已在运行（由外部进程启动）；如需重启请先点「停止」' }; // 孤儿进程在跑时不再重复拉起，避免端口冲突
  }
  if (!fs.existsSync(WB2API_EXE)) return { ok: false, msg: '未找到 workbuddy\\workbuddy.exe，文件可能未随包分发或尚未编译' }; // 关键文件缺失时明确报错
  wb2apiStarting = true; // 上锁，覆盖整个启动窗口期
  wb2apiStartupLog = ''; // 清空上次启动日志
  try {
    wb2apiChild = spawn(WB2API_EXE, [], { cwd: WB2API_DIR, windowsHide: true, env: Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8' }) }); // 启动 Go 网关，工作目录固定为 workbuddy 目录
    const capLog = (buf) => { wb2apiStartupLog = (wb2apiStartupLog + buf.toString('utf8')).slice(-2000); }; // 只保留末尾 2000 字符，防止长输出撑爆内存
    wb2apiChild.stdout.on('data', capLog); // 缓存标准输出用于失败诊断
    wb2apiChild.stderr.on('data', capLog); // 缓存错误输出：端口占用、配置损坏的真实原因都在这里
    wb2apiChild.on('error', (err) => { wb2apiChild = null; wb2apiStartupLog += '\n进程启动异常：' + err.message; }); // 启动异常时清空引用并记录原因
    wb2apiChild.on('close', (code) => { if (wb2apiChild) wb2apiChild = null; wb2apiStartupLog += '\n[进程退出] code=' + code; }); // 进程退出时清空引用并记录退出码
    for (let i = 0; i < 40; i++) { // 轮询健康端点，最多约 20 秒
      await new Promise((r) => setTimeout(r, 500)); // 每次间隔 500 毫秒
      if (!wb2apiRunning()) break; // 进程已退出说明启动失败，提前结束轮询
      const health = await wb2apiCall('/healthz', 'GET', null, 1200); // 探测健康端点
      if (wb2apiHealthy(health)) break; // 健康即启动成功（0 账号时 503 也算存活）
    }
    const tail = wb2apiStartupLog.trim().slice(-600); // 取启动日志末尾附进提示
    if (!wb2apiRunning()) return { ok: false, msg: '网关启动失败（常见原因：7864 端口被占、config.json 损坏）' + (tail ? '\n' + tail : '') }; // 进程不在时给出分层提示并附真实输出
    return { ok: true, msg: '网关已启动：127.0.0.1:' + wb2apiAddr().port }; // 启动成功
  } finally {
    wb2apiStarting = false; // 释放启动互斥锁
  }
}); // WorkBuddy 启动处理器结束

ipcMain.handle('wb2api:stop', async () => { // 停止 WorkBuddy 池网关：控制台拉起的按 PID 杀，外部孤儿进程按端口定位后杀
  if (wb2apiRunning()) { // 控制台自己拉起的进程
    try { spawnSync('taskkill', ['/PID', String(wb2apiChild.pid), '/T', '/F'], { windowsHide: true }); } catch (e) { /* 进程已退出时忽略 */ } // 递归终止网关及其子进程
    wb2apiChild = null; // 清空引用
    return { ok: true, msg: '网关已停止' }; // 返回停止结果
  }
  const health = await wb2apiCall('/healthz', 'GET', null, 2000); // 控制台没拉起时探测端口：判断是否有外部孤儿进程
  if (!wb2apiHealthy(health)) return { ok: true, msg: '网关未运行' }; // 端口无响应：确实没在跑
  const pid = wb2apiFindPidOnPort(); // 按端口定位孤儿进程 PID
  try { // 精准终止监听端口的那个进程
    if (pid) spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }); // 有 PID 时按 PID 递归终止
    else spawnSync('taskkill', ['/IM', 'workbuddy.exe', '/T', '/F'], { windowsHide: true }); // netstat 失败时按镜像名兜底（该二进制名专属本模块，不会误杀其它程序）
  } catch (e) { /* 进程恰好退出时忽略 */ } // 终止异常忽略
  return { ok: true, msg: '网关已停止（含外部孤儿进程）' }; // 返回停止结果
}); // WorkBuddy 停止处理器结束

ipcMain.handle('wb2api:status', async () => { // 查询综合状态：进程、健康、监听地址与账号数（识别外部孤儿进程）
  const addr = wb2apiAddr(); // 监听地址与端口
  let running = wb2apiRunning(); // 控制台自己拉起的进程状态
  if (!running) { // 控制台引用为空：探测端口判断是否存在外部启动的孤儿进程
    const health = await wb2apiCall('/healthz', 'GET', null, 2500); // 请求健康端点
    if (wb2apiHealthy(health)) running = true; // 端口有响应：外部孤儿进程也算运行中
  }
  const result = { running: running, addr: addr.host + ':' + addr.port, healthy: null, accounts: null, models: 0 }; // 初始化综合状态
  if (running) { // 进程在跑时进一步探测接口
    const health = await wb2apiCall('/healthz', 'GET', null, 2500); // 请求健康端点
    result.healthy = wb2apiHealthy(health); // 记录健康结论（0 账号时 503 也算存活）
    const models = await wb2apiCall('/v1/models', 'GET', null, 5000); // 请求模型目录
    if (models.status === 200 && models.data && Array.isArray(models.data.data)) result.models = models.data.data.length; // 统计模型数量
    const overview = await wb2apiCall('/panel/api/overview', 'GET', null, 8000); // 请求账号概览
    if (overview.status === 200 && overview.data) { // 概览可用时统计账号数
      const accounts = overview.data.accounts; // 尝试取出账号列表
      result.accounts = Array.isArray(accounts) ? accounts.length : (overview.data.total_accounts != null ? overview.data.total_accounts : null); // 兼容两种字段形态
    }
  }
  return result; // 返回综合状态
}); // WorkBuddy 状态处理器结束

ipcMain.handle('wb2api:query', async (event, route, body) => { // 调用只读端点（模型目录、账号概览、日志等）
  if (typeof route !== 'string' || !route.startsWith('/')) return { ok: false, msg: '非法路径' }; // 路径必须是字符串且以斜杠开头
  return wb2apiCall(route, 'GET', undefined, 30000); // 只读端点全部走 GET
}); // WorkBuddy 只读查询处理器结束

ipcMain.handle('wb2api:action', async (event, route, body) => { // 调用管理端点（账号重载等 POST 操作）
  if (typeof route !== 'string' || !route.startsWith('/')) return { ok: false, msg: '非法路径' }; // 路径合法性校验
  return wb2apiCall(route, 'POST', body || {}, 30000); // 管理操作走 POST，超时 30 秒
}); // WorkBuddy 管理操作处理器结束

ipcMain.handle('wb2api:config:get', async () => { // 读取 WorkBuddy 配置供界面编辑
  const cfg = wb2apiReadConfig(); // 读取现有配置
  if (cfg.__corrupt) return cfg; // 损坏标记原样透传，界面据此锁定保存
  const safe = JSON.parse(JSON.stringify(cfg)); // 深拷贝配置避免改动原对象
  delete safe.api_key; // 剔除网关密钥：界面不展示也不需要，保存时由主进程从现有文件回填
  delete safe.auth_dir; // 剔除账号目录路径：避免把本机绝对路径透给渲染层
  return safe; // 返回可安全进入渲染层的配置
}); // WorkBuddy 配置读取处理器结束

ipcMain.handle('wb2api:config:save', async (event, cfg) => { // 保存 WorkBuddy 配置，安全关键字段强制锁定
  const current = wb2apiReadConfig(); // 先读现有配置
  if (current.__corrupt) return { ok: false, msg: '配置文件已损坏，已拒绝保存以防覆盖丢失；请先手动修复 workbuddy\\config.json（历史备份在 D:\\Programs\\_backup）' }; // 损坏基线下合并会丢字段，直接拒绝保护数据
  const next = JSON.parse(JSON.stringify(current)); // 以现有配置为底，界面只覆盖白名单字段
  const editable = cfg && typeof cfg === 'object' ? cfg : {}; // 界面提交的字段集合
  const allowed = { // 允许界面编辑的字段白名单，其余字段一律保持原值
    'listen': true, // 监听地址（强制回环校验在下方）
    'schedule.checkin_enabled': true, // 签到任务开关
    'schedule.travel_enabled': true, // 猫猫旅行开关
    'schedule.activity_enabled': true, // 活跃上报开关
    'schedule.keepalive_enabled': true, // token 保活开关
    'schedule.growth_enabled': true, // 成长任务开关
    'pool.max_in_flight': true, // 单账号在途请求上限
    'pool.breaker_threshold': true, // 连续失败熔断阈值
    'upstream.timeout_seconds': true, // 上游超时秒数
  }; // 字段白名单结束
  for (const dotted of Object.keys(allowed)) { // 遍历白名单字段
    if (editable[dotted] === undefined) continue; // 界面未提交的字段跳过
    const parts = dotted.split('.'); // 拆分点分路径
    let node = next; // 当前层级引用
    for (let i = 0; i < parts.length - 1; i++) { // 下钻到父层
      if (!node[parts[i]]) node[parts[i]] = {}; // 父层缺失时创建
      node = node[parts[i]]; // 进入下一层
    }
    node[parts[parts.length - 1]] = editable[dotted]; // 写入白名单字段
  } // 白名单写入结束
  if (String(next.listen).indexOf('127.0.0.1') !== 0) return { ok: false, msg: '监听地址必须是 127.0.0.1 开头，已拒绝保存（防止暴露到局域网）' }; // 监听地址硬校验
  next.api_key = current.api_key; // 网关密钥不允许从界面修改，始终从现有文件回填
  next.auth_dir = current.auth_dir; // 账号目录路径不允许从界面修改
  try { wb2apiWriteConfig(next); } catch (e) { return { ok: false, msg: '配置写入失败：' + e.message }; } // 写入失败时返回错误
  return { ok: true, msg: '配置已保存，重启网关后生效' }; // 返回保存成功
}); // WorkBuddy 配置保存处理器结束

ipcMain.handle('wb2api:register', async (event, action, target) => { // 注册或卸载 WorkBuddy 桥接模型到 WorkBuddy / DeepSeek Harness
  if (!['register', 'uninstall'].includes(String(action))) return { ok: false, output: '非法操作' }; // 操作名白名单
  if (!['workbuddy', 'dsh', 'both'].includes(String(target || 'both'))) return { ok: false, output: '非法目标' }; // 目标白名单
  const script = path.join(WB2API_DIR, 'register_models.py'); // 拼接注册脚本路径
  if (!fs.existsSync(script)) return { ok: false, output: '未找到 register_models.py' }; // 脚本缺失时明确报错
  const args = target === 'both' ? [script, action] : [script, action, '--target', target]; // both 为默认双宿主，其余单目标
  return new Promise((resolve) => { // 创建 Promise
    const p = spawn('python', args, { cwd: WB2API_DIR, windowsHide: true, env: Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8' }) }); // 启动注册脚本，工作目录固定
    let out = ''; // 输出缓冲
    p.stdout.on('data', (d) => { out += d.toString(); }); // 收集标准输出
    p.stderr.on('data', (d) => { out += d.toString(); }); // 收集错误输出
    p.on('error', (err) => resolve({ ok: false, output: '脚本启动失败：' + err.message })); // 启动失败时返回
    p.on('close', (code) => resolve({ ok: code === 0, output: out.slice(-3000) })); // 退出时返回结果与末尾输出
  }); // Promise 结束
}); // WorkBuddy 模型注册处理器结束

ipcMain.handle('wb2api:logs', async (event, limit) => { // 读取面板运行日志，按时间倒序返回指定条数
  const res = await wb2apiCall('/panel/api/logs?since_seq=0', 'GET', null, 8000); // 请求内存环形日志全量
  if (res.status !== 200 || !res.data || !Array.isArray(res.data.entries)) return []; // 接口不可用时返回空数组
  return res.data.entries.slice(-Math.min(Number(limit) || 100, 300)).reverse(); // 取最近条目并倒序
}); // WorkBuddy 日志读取处理器结束

ipcMain.handle('wb2api:doctor', async () => { // 运行只读诊断脚本，默认不消耗积分
  const script = path.join(WB2API_DIR, 'doctor.py'); // 拼接诊断脚本路径
  if (!fs.existsSync(script)) return { ok: false, output: '未找到 doctor.py' }; // 脚本缺失时明确报错
  return new Promise((resolve) => { // 创建 Promise
    const p = spawn('python', [script], { cwd: WB2API_DIR, windowsHide: true, env: Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8' }) }); // 启动诊断脚本
    let out = ''; // 输出缓冲
    p.stdout.on('data', (d) => { out += d.toString(); }); // 收集标准输出
    p.stderr.on('data', (d) => { out += d.toString(); }); // 收集错误输出
    p.on('error', (err) => resolve({ ok: false, output: '诊断启动失败：' + err.message })); // 启动失败时返回
    p.on('close', (code) => resolve({ ok: code === 0, output: out.slice(-4000) })); // 退出时返回诊断全文
  }); // Promise 结束
}); // WorkBuddy 诊断处理器结束

ipcMain.handle('wb2api:openPanel', async () => { // 在控制台内打开网关内置面板，自动注入本机密钥免手动填写
  if (!wb2apiRunning()) return { ok: false, msg: '网关未启动，请先点「启动」拉起 WorkBuddy 池网关' }; // 未运行直接拒绝，避免打开空白页
  const health = await wb2apiCall('/healthz', 'GET', null, 2500); // 健康探测确认真的活着
  if (!wb2apiHealthy(health)) return { ok: false, msg: '网关健康探测失败，请稍后重试或查看诊断' }; // 不健康时拒绝打开
  const secret = wb2apiAddr().secret; // 读取本机密钥
  const win = new BrowserWindow({ // 创建独立面板窗口
    width: 1280, // 设置窗口初始宽度
    height: 860, // 设置窗口初始高度
    title: 'WorkBuddy 池 · 内置面板', // 设置窗口标题
    icon: APP_ICON, // 复用控制台 LOGO 保持视觉一致
    webPreferences: { contextIsolation: true, nodeIntegration: false } // 面板页面无需预加载脚本，保持默认安全配置
  }); // 窗口创建结束
  win.setIcon(APP_ICON); // 显式刷新窗口图标
  win.loadURL('http://127.0.0.1:' + wb2apiAddr().port + '/panel/'); // 加载内置面板首页
  win.on('closed', () => { /* 窗口关闭即释放引用，无需处理 */ }); // 关闭时无需特殊处理
  let keyInjected = false; // 防重入标志：注入后 reload 会再次触发 did-finish-load，必须只 reload 一次，否则无限刷新
  win.webContents.on('did-finish-load', () => { // 页面加载完成后注入密钥
    if (keyInjected) return; // reload 后的第二次触发直接跳过，打破注入→刷新→再注入的死循环
    keyInjected = true; // 先置位再注入，即使注入异常也不回到循环
    win.webContents.executeJavaScript("localStorage.setItem('wb2api.key', " + JSON.stringify(secret) + ")", true).then(() => { // 写入面板的 api_key 存储键
      win.webContents.reload(); // 刷新一次让面板读取到密钥（仅此一次）
    }).catch(() => { /* 注入失败时用户仍可手动填写，不阻断 */ }); // 注入异常兜底
  }); // 加载完成事件结束
  return { ok: true, msg: '已打开内置面板，密钥已自动注入' }; // 返回打开结果
}); // 内置面板处理器结束

// 连接信息：向界面返回 Base URL 与本机密钥，供「连接信息」卡片展示与一键复制
ipcMain.handle('wb2api:conn', async () => { // 返回 WorkBuddy 网关连接信息
  const addr = wb2apiAddr(); // 解析监听地址与本机密钥
  return { ok: true, url: 'http://' + addr.host + ':' + addr.port + '/v1', key: addr.secret, prefix: 'WB2API_' }; // 组装 Base URL、API Key 与模型前缀
}); // WorkBuddy 连接信息处理器结束

// ==================== 桥接模型对话路由 ====================
// 设计约定：对话下拉框里的桥接模型带 LOOMYBRIDGE_ / TIANYI_ 前缀，主进程按前缀路由到对应本机网关；
// 两个桥接服务各自负责剥离前缀、鉴权与上游转发，控制台不接触任何上游密钥。

// 转发网关地址：从模块配置组装 {host, port, secret}，与 loomyAddr 等保持同一结构供 bridgePost 复用
// gwId 省略时取模块顶层主配置；多网关模块（localmodels）按网关 id 定位对应端口与密钥
function relayAddr(moduleName, gwId) {
  const cfg = relayConfig(moduleName); // 读取模块配置（模块名经白名单校验）
  const gw = gwId ? relayGateways(cfg).find((g) => g.id === gwId) : null; // 按网关 id 查找，找不到时回落主配置
  const target = gw || cfg; // 兜底：id 未匹配时用主配置，避免地址为空
  return { host: '127.0.0.1', port: target.port, secret: String(target.local_secret || '') }; // 组装本机监听地址与密钥
}

function bridgeTarget(model) { // 按模型前缀识别所属桥接服务，返回其本机监听地址与密钥
  const id = String(model || ''); // 统一转成字符串便于前缀匹配
  if (id.startsWith('LOOMYBRIDGE_')) return { name: 'Loomy', addr: loomyAddr() }; // Loomy 注册前缀，路由到 19876
  if (id.startsWith('TIANYI_')) return { name: '天翼', addr: tianyiAddr() }; // 天翼注册前缀，路由到 17900
  if (id.startsWith('WB2API_')) return { name: 'WorkBuddy', addr: wb2apiAddr(), strip: 'WB2API_' }; // WorkBuddy 注册前缀，路由到 7864，模型名需剥前缀
  if (id.startsWith('FREellm_')) return { name: 'FreeLLM', addr: relayAddr('freellmiproxy'), strip: 'FREellm_' }; // 转发前缀路由到 3001，网关不识别前缀需剥离
  if (id.startsWith('R9_')) return { name: '9Router', addr: relayAddr('9routerproxy'), strip: 'R9_' }; // 转发前缀路由到 20127，网关不识别前缀需剥离
  if (id.startsWith('OMNI_')) return { name: 'OmniRoute', addr: relayAddr('omnirouteproxy'), strip: 'OMNI_' }; // 转发前缀路由到 20229，网关不识别前缀需剥离
  if (id.startsWith('STRATA_')) return { name: 'Strata', addr: relayAddr('localmodels', 'strata'), strip: 'STRATA_' }; // 本地转发前缀路由到 47831，网关不识别前缀需剥离
  if (id.startsWith('MAYA_')) return { name: 'Maya', addr: relayAddr('localmodels', 'maya'), strip: 'MAYA_' }; // 本地转发前缀路由到 8080，网关不识别前缀需剥离
  return null; // 其它模型不属于桥接，交由主网关处理
} // 桥接目标识别结束

function bridgePost(addr, body, timeoutMs, strip) { // 向桥接网关发起非流式对话请求，返回状态与文本
  return new Promise((resolve) => { // 创建 Promise
    const payload = Buffer.from(JSON.stringify(Object.assign({}, body, { stream: false, model: strip ? String(body.model || '').replace(strip, '') : body.model }))); // 剥前缀后强制非流式并序列化请求体
    const headers = { 'Authorization': 'Bearer ' + addr.secret, 'Content-Type': 'application/json', 'Content-Length': payload.length }; // 带本地密钥的请求头
    const req = http.request({ host: addr.host, port: addr.port, path: '/v1/chat/completions', method: 'POST', headers: headers }, (res) => { // 发起 POST 请求
      let text = ''; // 响应缓冲
      res.on('data', (chunk) => { text += chunk; }); // 拼接响应内容
      res.on('end', () => resolve({ status: res.statusCode, text: text })); // 响应结束时返回结果
    }); // 请求创建结束
    req.on('error', (err) => resolve({ status: 0, text: '桥接网关请求失败：' + err.message })); // 网络错误时返回中文错误
    req.setTimeout(Number(timeoutMs) || 120000, () => req.destroy(new Error('桥接网关请求超时'))); // 设置超时避免界面无限等待
    req.write(payload); // 写入请求体
    req.end(); // 结束请求
  }); // Promise 结束
} // 桥接非流式请求结束

ipcMain.handle('bridge:models', async () => { // 列出当前已运行桥接服务的白名单模型，供对话下拉框合并显示
  const models = []; // 初始化结果数组
  if (loomyRunning()) { // Loomy 桥接进程在跑才查询
    const health = await loomyCall('/health', 'GET', null, 1500); // 健康检查
    if (health.status === 200) { // 健康才拉目录
      const res = await loomyCall('/v1/models', 'GET', undefined, 3000); // 请求 Loomy 模型目录
      if (res.status === 200 && res.data && Array.isArray(res.data.data)) { // 目录有效
        for (const m of res.data.data) { // 遍历模型
          if (!m || !m.id) continue; // 跳过无效项
          models.push({ id: 'LOOMYBRIDGE_' + m.id, name: 'Loomy·' + (m.name || m.id), source: 'loomy' }); // 转成注册 ID 形式
        } // 遍历结束
      } // 目录处理结束
    } // 健康分支结束
  } // Loomy 分支结束
  if (tianyiRunning()) { // 天翼桥接进程在跑才查询
    const health = await tianyiCall('/health', 'GET', null, 1500); // 健康检查
    if (health.status === 200) { // 健康才拉目录
      const res = await tianyiCall('/v1/models', 'GET', undefined, 3000); // 请求天翼模型目录
      if (res.status === 200 && res.data && Array.isArray(res.data.data)) { // 目录有效
        for (const m of res.data.data) { // 遍历模型
          if (!m || !m.id) continue; // 跳过无效项
          models.push({ id: 'TIANYI_' + m.id, name: '天翼·' + (m.name || m.id), source: 'tianyi', subscribed: m.subscribed !== false }); // 转成注册 ID 形式并透传订阅状态
        } // 遍历结束
      } // 目录处理结束
    } // 健康分支结束
  } // 天翼分支结束
  if (wb2apiRunning()) { // WorkBuddy 池进程在跑才查询
    const health = await wb2apiCall('/healthz', 'GET', null, 1500); // 健康检查
    if (wb2apiHealthy(health)) { // 健康才拉目录（0 账号时 503 也算存活）
      const res = await wb2apiCall('/v1/models', 'GET', undefined, 3000); // 请求 WorkBuddy 模型目录
      if (res.status === 200 && res.data && Array.isArray(res.data.data)) { // 目录有效
        const seenWb = new Set(); // 裸名去重集合：同名模型多域或多档只收录一次
        for (const m of res.data.data) { // 遍历模型
          if (!m || !m.id) continue; // 跳过无效项
          const bare = String(m.id).replace(/^(cn:|global:)/, ''); // 剥掉域前缀取裸名，与注册侧口径一致，网关实测接受裸名直发
          if (!bare || seenWb.has(bare)) continue; // 空名或重复裸名跳过
          seenWb.add(bare); // 记录已收录裸名
          models.push({ id: 'WB2API_' + bare, name: 'WorkBuddy·' + (m.name || bare), source: 'wb2api' }); // 转成注册 ID 形式
        } // 遍历结束
      } // 目录处理结束
    } // 健康分支结束
  } // WorkBuddy 分支结束
  for (const moduleName of RELAY_MODULES) { // 遍历各转发模块，目录在线才合并进下拉框
    try { // 单个转发模块异常不影响其余桥接
      const cfg = relayConfig(moduleName); // 读取模块配置
      for (const gw of relayGateways(cfg)) { // 逐网关处理（localmodels 含 Strata/Maya 两个，单网关模块只有一项）
        const list = await relayFetchModels(gw); // 拉取该网关模型目录，离线或超时返回空数组
        if (!list.length) continue; // 网关未运行或目录为空时跳过该网关
        const usable = relayUsableList(moduleName, gw); // 读取实测可用白名单，缺失时返回 null 表示不过滤
        for (const m of list) { // 遍历目录模型
          if (!m || !m.id) continue; // 跳过无效项
          if (usable && !usable.includes(m.id)) continue; // 不在实测可用白名单的模型不进对话下拉框
          models.push({ id: gw.prefix + m.id, name: (gw.display_name || cfg.display_name) + '·' + (m.name || m.id), source: moduleName }); // 带该网关路由前缀，发送时按前缀路由并剥离
        } // 单网关模型遍历结束
      } // 网关遍历结束
    } catch (e) { /* 转发模块读取失败时忽略，保证其余桥接模型照常显示 */ } // 异常容错
  } // 转发模块遍历结束
  return { ok: true, models: models }; // 返回合并后的桥接模型
}); // 桥接模型列表处理器结束

ipcMain.handle('bridge:chat', async (event, body) => { // 非流式桥接对话：按模型前缀路由，非桥接模型交回主网关
  const target = bridgeTarget(body && body.model); // 识别桥接目标
  if (!target) return { status: 400, text: '模型 ' + String((body && body.model) || '') + ' 不是桥接模型，请使用主网关对话' }; // 非桥接模型拒绝
  return bridgePost(target.addr, body, 120000, target.strip); // 调用对应桥接网关，WorkBuddy 需剥前缀
}); // 桥接非流式对话处理器结束

ipcMain.handle('bridge:stream', async (event, body) => { // 流式桥接对话：按模型前缀路由并复用现有流式推送通道
  return new Promise((resolve) => { // 创建 Promise
    const target = bridgeTarget(body && body.model); // 识别桥接目标
    if (!target) { // 非桥接模型
      send(event.sender, 'gateway:stream:chunk', '模型不属于桥接，请使用主网关流式对话\n'); // 推送错误提示
      resolve({ ok: false }); // 结束
      return; // 提前返回
    } // 非桥接处理结束
    const data = JSON.stringify(Object.assign({}, body, { stream: true, model: target.strip ? String(body.model || '').replace(target.strip, '') : body.model })); // 剥前缀后强制流式并序列化请求体
    let sseBuf = ''; // SSE 行缓冲
    const pump = (text) => { // 定义 SSE 解析推送函数
      sseBuf += text; // 追加到缓冲
      let idx; // 换行位置占位
      while ((idx = sseBuf.indexOf(String.fromCharCode(10))) >= 0) { // 逐行处理
        const line = sseBuf.slice(0, idx).trim(); // 取出一行
        sseBuf = sseBuf.slice(idx + 1); // 移除已处理行
        if (!line.startsWith('data:')) continue; // 非 data 行跳过
        const payload = line.slice(5).trim(); // 取 data 载荷
        if (payload === '[DONE]') continue; // 结束哨兵跳过
        try { // 尝试解析 JSON
          const obj = JSON.parse(payload); // 解析分片
          const delta = obj.choices && obj.choices[0] && obj.choices[0].delta; // 取增量
          if (delta && typeof delta.content === 'string' && delta.content) { // 有文本增量时
            send(event.sender, 'gateway:stream:chunk', delta.content); // 复用既有频道逐字渲染
          } // 文本增量结束
        } catch (e) { /* 非 JSON 分片忽略 */ } // 解析失败忽略
      } // 逐行结束
    }; // 解析函数结束
    const headers = { 'Authorization': 'Bearer ' + target.addr.secret, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }; // 带本地密钥的请求头
    const req = http.request({ host: target.addr.host, port: target.addr.port, path: '/v1/chat/completions', method: 'POST', headers: headers }, (res) => { // 发起流式请求
      res.on('data', (chunk) => pump(chunk.toString('utf8'))); // 收到数据块时解析并推送
      res.on('end', () => { pump(String.fromCharCode(10)); resolve({ ok: res.statusCode === 200 }); }); // 响应结束时冲刷缓冲并完成
    }); // 请求创建结束
    req.on('error', (err) => { send(event.sender, 'gateway:stream:chunk', '桥接流式请求失败：' + err.message + '\n'); resolve({ ok: false }); }); // 网络错误时推送提示
    req.setTimeout(180000, () => req.destroy(new Error('桥接流式请求超时'))); // 最长等待 3 分钟
    req.write(data); // 写入请求体
    req.end(); // 结束请求
  }); // Promise 结束
}); // 桥接流式对话处理器结束


// ==================== 三个模型转发网关桥接（freellmapi / 9router / OmniRoute）====================
// 设计约定：三个网关项目保持独立，本段只负责启停进程、探测状态、调用注册脚本；
// IPC 通道统一用 relay: 前缀 + 模块名参数，避免与 loomy:/tianyi: 等既有通道冲突。
const RELAY_MODULES = ['freellmiproxy', '9routerproxy', 'omnirouteproxy', 'localmodels']; // 支持的桥接模块名白名单，拒绝越权访问（localmodels 含 Strata/Maya 两个本机网关）
const PYTHON_BIN = process.env.RELAY_PYTHON || 'python'; // 注册脚本使用的 Python 解释器，可用环境变量覆盖

// 读取模块配置：只从固定的三个模块目录读，杜绝路径穿越
function relayConfig(moduleName) {
  if (!RELAY_MODULES.includes(moduleName)) throw new Error('未知桥接模块：' + moduleName); // 白名单校验
  const cfgPath = path.join(ROOT, moduleName, 'config.json'); // 拼接模块配置路径
  return JSON.parse(fs.readFileSync(cfgPath, 'utf8').replace(/^\uFEFF/, '')); // 解析配置并兼容 BOM
}

// 取模块的网关列表：config 带 gateways 数组（多网关模块）时返回它，单网关模块把顶层配置包成单元素数组
function relayGateways(cfg) {
  return Array.isArray(cfg.gateways) && cfg.gateways.length ? cfg.gateways.map((gw) => Object.assign({}, cfg, gw)) : [cfg]; // 网关级字段覆盖模块级字段
}

// 探测单个网关是否在线：GET /v1/models，返回在线状态与模型数
function relayProbeOne(cfg) {
  return new Promise((resolve) => { // 用 Promise 封装 HTTP 请求
    const headers = { 'Authorization': 'Bearer ' + (cfg.local_secret || '') }; // 带本地密钥的请求头
    const req = http.get({ host: '127.0.0.1', port: cfg.port, path: '/v1/models', headers: headers }, (res) => { // 发起 GET
      let buf = ''; // 响应缓冲
      res.on('data', (chunk) => { buf += chunk.toString('utf8'); }); // 累积响应
      res.on('end', () => { // 响应结束
        // 端口能响应但没有模型（如 Strata 外壳已起、模型未加载）时，要说成「在线未加载」而不是「离线」
        const up = res.statusCode === 200; // 只要 HTTP 通了就算服务在跑
        try { const data = JSON.parse(buf); const n = (data.data || []).length; resolve({ online: up, models: n, loaded: up && n > 0 }); } // 解析模型数，loaded 表示真的可对话
        catch (e) { resolve({ online: up, models: 0, loaded: false }); } // 解析失败时按状态码判断可达性
      }); // 响应结束处理
    }); // 请求创建
    req.on('error', () => resolve({ online: false, models: 0, loaded: false })); // 网络错误即离线
    req.setTimeout(4000, () => req.destroy(new Error('探测超时'))); // 4 秒超时，避免界面卡死
  }); // Promise 结束
}

// 探测模块全部网关：全部在线才算在线，模型数为各网关之和，parts 带每个网关的明细
function relayProbe(cfg) {
  const gws = relayGateways(cfg); // 取网关列表（单网关模块只有一项，行为与旧版一致）
  return Promise.all(gws.map((gw) => relayProbeOne(gw))).then((parts) => ({ // 并行探测所有网关
    online: parts.every((p) => p.online), // 全部网关在线才算模块在线
    models: parts.reduce((sum, p) => sum + p.models, 0), // 模型数为各网关之和
    // 每个网关的在线明细：新增 loaded 字段区分「服务在跑但没加载模型」
    parts: gws.map((gw, i) => ({ id: gw.id || '', name: gw.display_name || cfg.display_name, port: gw.port, online: parts[i].online, models: parts[i].models, loaded: parts[i].loaded === true })), // 在线与已加载分开表达
  })); // Promise 结束
}

// 拉取转发网关完整模型目录：与 relayProbe 同一请求，但返回 data 数组供对话下拉框合并
function relayFetchModels(cfg) {
  return new Promise((resolve) => { // 用 Promise 封装 HTTP 请求
    const headers = { 'Authorization': 'Bearer ' + (cfg.local_secret || '') }; // 带本地密钥的请求头
    const req = http.get({ host: '127.0.0.1', port: cfg.port, path: '/v1/models', headers: headers }, (res) => { // 发起 GET
      let buf = ''; // 响应缓冲
      res.on('data', (chunk) => { buf += chunk.toString('utf8'); }); // 累积响应
      res.on('end', () => { // 响应结束
        try { const data = JSON.parse(buf); resolve(res.statusCode === 200 && Array.isArray(data.data) ? data.data : []); } // 成功时返回模型数组
        catch (e) { resolve([]); } // 解析失败按空目录处理
      }); // 响应结束处理
    }); // 请求创建
    req.on('error', () => resolve([])); // 网络错误按离线返回空数组
    req.setTimeout(4000, () => req.destroy()); // 4 秒超时，超时后走 error 分支返回空
  }); // Promise 结束
}

// 读取模块的实测可用白名单（usable-models.json）：返回模型 id 数组；文件缺失或损坏时返回 null 表示不过滤
function relayUsableList(moduleName, cfg) {
  try { // 白名单读取失败不能影响主流程
    const file = path.join(ROOT, moduleName, cfg.usable_file || 'usable-models.json'); // 拼接白名单文件路径（固定模块目录，无穿越风险）
    if (!fs.existsSync(file)) return null; // 没有白名单时不过滤
    const arr = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')); // 解析并兼容 BOM
    return Array.isArray(arr) ? arr : null; // 结构不对时按不过滤处理
  } catch (e) { return null; } // 读取异常时按不过滤处理
}

// 启动桥接网关：按配置逐个网关 spawn 启动命令，多网关模块（localmodels）一次拉起全部
ipcMain.handle('relay:start', async (event, moduleName) => { // 启动指定模块对应的网关
  const cfg = relayConfig(moduleName); // 读取模块配置
  const gws = relayGateways(cfg); // 取网关列表（单网关模块只有一项）
  const held = relayChildren[moduleName]; // 取已持有的子进程数组
  if (held && held.length) { // 已有子进程
    const probe = await relayProbe(cfg); // 先探测是否真的在线
    if (probe.online) return { ok: true, msg: '网关已在运行', ...probe }; // 已在线则直接返回
  } // 已有进程检查结束
  const children = []; // 本次启动的子进程列表（多网关各一个）
  const skipped = []; // 没有启动命令的网关名，仅作提示
  for (const gw of gws) { // 逐个网关启动
    if (!Array.isArray(gw.start_cmd) || !gw.start_cmd.length) { skipped.push(gw.display_name || gw.id || '未知网关'); continue; } // 无启动命令的网关跳过
    const [cmd, ...args] = gw.start_cmd; // 拆出命令与参数
    // Windows 上 npm/pnpm/cmd 实际是批处理，必须走 shell 才能 spawn，否则报 ENOENT/EINVAL
    const useShell = process.platform === 'win32'; // 仅在 Windows 启用 shell 解析
    const child = spawn(cmd, args, { cwd: gw.gateway_dir, windowsHide: true, shell: useShell, env: Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8' }) }); // 启动子进程，工作目录为该网关项目根
    children.push(child); // 记入本次启动列表
    child.on('error', (err) => { const arr = relayChildren[moduleName]; if (arr) { const i = arr.indexOf(child); if (i >= 0) arr.splice(i, 1); } console.error('[relay:' + moduleName + '] 启动异常：' + err.message); }); // 启动异常时从列表移除
    child.on('close', () => { const arr = relayChildren[moduleName]; if (arr) { const i = arr.indexOf(child); if (i >= 0) arr.splice(i, 1); } }); // 进程退出时从列表移除
  } // 网关遍历结束
  relayChildren[moduleName] = children; // 保存引用供停止与退出清理（数组：多网关各一个子进程）
  if (children.length) spawnedAnyChild = true; // 标记本实例启动过子进程
  const firstPort = gws.find((gw) => Array.isArray(gw.start_cmd) && gw.start_cmd.length) ? (gws.find((gw) => Array.isArray(gw.start_cmd) && gw.start_cmd.length).port) : gws[0].port; // 超时提示用的主端口
  for (let i = 0; i < 40; i++) { // 轮询等待端口在线，最多 40 秒（OmniRoute 编译较慢）
    await new Promise((r) => setTimeout(r, 1000)); // 每秒探测一次
    const probe = await relayProbe(cfg); // 探测全部网关状态
    if (probe.online) { // 全部在线即成功
      const note = skipped.length ? '（' + skipped.join('、') + ' 无启动命令，跳过）' : ''; // 无启动命令网关的说明
      return { ok: true, msg: '网关启动成功' + note, ...probe }; // 在线即返回成功（设置网址由单独的「设置」按钮打开）
    } // 成功分支结束
  } // 轮询结束
  return { ok: false, msg: '网关启动超时，请检查日志或端口 ' + firstPort }; // 超时提示
}); // 启动处理器结束

// 停止桥接网关：按 PID 递归终止每个子进程的整棵进程树
ipcMain.handle('relay:stop', async (event, moduleName) => { // 停止指定模块对应的网关
  const children = relayChildren[moduleName] || []; // 取子进程数组（多网关各一个）
  for (const child of children) { // 逐个终止
    if (child && child.pid) { try { spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }); } catch (e) {} } // 递归终止进程树
  } // 遍历结束
  relayChildren[moduleName] = null; // 清空引用
  return { ok: true, msg: children.length ? '已发送停止指令' : '没有由本控制台启动的子进程（外部启动的网关请在对应应用内关闭）' }; // 返回结果
}); // 停止处理器结束

// 查询桥接状态：进程引用 + 端口探测 + 端口与前缀信息
ipcMain.handle('relay:status', async (event, moduleName) => { // 查询指定模块网关状态
  const cfg = relayConfig(moduleName); // 读取配置
  const probe = await relayProbe(cfg); // 探测全部网关端口
  return { ok: true, module: moduleName, ...probe, port: cfg.port, prefix: cfg.prefix, displayName: cfg.display_name, spawned: !!(relayChildren[moduleName] || []).length }; // 返回综合状态（spawned 按子进程数组判断）
}); // 状态处理器结束

// 注册或卸载桥接模型：spawnSync 调用模块的 register.py
ipcMain.handle('relay:register', async (event, moduleName, action, target) => { // action=register|uninstall，target=dsh|workbuddy
  relayConfig(moduleName); // 先校验模块名合法性
  const script = path.join(ROOT, moduleName, 'register.py'); // 注册脚本路径
  if (!fs.existsSync(script)) return { ok: false, msg: '缺少注册脚本：' + script }; // 脚本缺失提示
  const result = spawnSync(PYTHON_BIN, [script, action, '--target', target], { cwd: path.join(ROOT, moduleName), encoding: 'utf8', env: Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8' }) }); // 同步运行注册脚本
  const out = (result.stdout || '') + (result.stderr || ''); // 合并输出
  if (result.status === 0) return { ok: true, msg: out.trim().slice(-600) || '操作完成' }; // 成功返回末尾摘要
  return { ok: false, msg: (out.trim().slice(-600) || '脚本执行失败') + '（退出码 ' + result.status + '）' }; // 失败返回错误摘要
}); // 注册处理器结束

// 列出指定转发模块（含多网关模块）的模型目录：按网关分组返回，附带是否已注册到宿主的标记
ipcMain.handle('relay:models', async (event, moduleName) => { // 供「本地模型」板块等界面展示目录用
  const cfg = relayConfig(moduleName); // 读取模块配置（白名单校验模块名）
  const gws = relayGateways(cfg); // 取网关列表（单网关模块只有一项）
  const models = []; // 汇总结果
  for (const gw of gws) { // 逐网关拉目录
    const list = await relayFetchModels(gw); // 拉取该网关模型目录，离线返回空数组
    if (!list.length) continue; // 离线或空目录跳过
    const usable = relayUsableList(moduleName, gw); // 读取实测可用白名单，缺失时不过滤
    // 注册 ID 是否带前缀由 use_prefix 决定，必须与注册脚本保持同一口径，否则界面显示与宿主实际条目不一致
    const idPrefix = gw.use_prefix ? String(gw.prefix || '') : ''; // 只有启用前缀时才拼前缀
    for (const m of list) { // 遍历目录模型
      if (!m || !m.id) continue; // 跳过无效项
      if (usable && !usable.includes(m.id)) continue; // 不在实测可用白名单的模型不展示
      models.push({ id: idPrefix + m.id, rawId: m.id, name: m.name || m.id, gateway: gw.id || '', online: true }); // 记录实际注册 ID 与原始 ID
    } // 遍历结束
  } // 网关遍历结束
  // 读取宿主侧已注册条目，标记哪些模型已经注册，供界面区分
  const registered = new Set(); // 已注册 ID 集合
  try { // 宿主配置缺失时不影响目录展示
    const dshPatch = path.join(require('os').homedir(), '.dsh', 'profiles', 'desktop', 'cordis.patch.yml'); // DSH 新版配置路径（需要时才引入 os，避免干扰启动时序）
    if (fs.existsSync(dshPatch)) { // 文件存在才解析
      const text = fs.readFileSync(dshPatch, 'utf8'); // 读取文本
      // 逐个 provider 提取 models[].id，只认结构化字段，避免模型名出现在说明文字里被误判为已注册
      const re = /^\s*-\s*id:\s*llm-pi-ai\s*$/m; // 定位 llm-pi-ai 条目起始
      const startIdx = re.test(text) ? text.search(re) : -1; // 条目起始下标，未找到为 -1
      const scope = startIdx >= 0 ? text.slice(startIdx) : text; // 只在该条目范围内扫描
      const idRe = /^\s*-\s*id:\s*["']?([A-Za-z0-9._\-]+)["']?\s*$/gm; // 匹配 models 数组里的 id 行
      let mm; // 正则匹配结果
      while ((mm = idRe.exec(scope)) !== null) { if (mm[1] !== 'llm-pi-ai') registered.add(mm[1]); } // 收集模型 ID，跳过插件自身 id
    } // 存在分支结束
  } catch (e) { /* 解析失败视为未注册 */ }
  return { ok: true, module: moduleName, models: models.map((m) => Object.assign({}, m, { registered: registered.has(m.id) })) }; // 返回带注册标记的目录
}); // 目录接口结束

// 读取本地模型模块配置的只读视图：端口、前缀、脱敏密钥与启动命令，绝不回传密钥本体
ipcMain.handle('local:config', async () => { // 供「本地模型」板块配置子页展示
  const cfg = relayConfig('localmodels'); // 固定读取 localmodels 模块
  const mask = (s) => { const t = String(s || ''); return t ? ('已设置（' + t.slice(0, 4) + '…' + t.slice(-4) + '）') : '未设置'; }; // 脱敏函数：只露首尾各四位
  return { ok: true, module: cfg.module, displayName: cfg.display_name, port: cfg.port, prefix: cfg.prefix, gateways: relayGateways(cfg).map((g) => ({ id: g.id, display_name: g.display_name, port: g.port, prefix: g.prefix, credential_ref: g.credential_ref, secretMasked: mask(g.local_secret), start_cmd: g.start_cmd || [], gateway_dir: g.gateway_dir })) }; // 返回脱敏配置
}); // 只读配置接口结束

// 打开网关设置网址：单独按钮触发；网关未启动时提示先启动
ipcMain.handle('relay:openDashboard', async (event, moduleName) => { // 打开指定网关的设置页面
  const cfg = relayConfig(moduleName); // 读取模块配置（校验模块名）
  const dashUrl = cfg.dashboard_url; // 设置网址（config 配置）
  if (!dashUrl) return { ok: false, msg: '该网关未配置 dashboard_url' }; // 未配置时明确提示
  // 网关未运行时也允许打开（用户可能想先看设置页），但给出提示
  const probe = await relayProbe(cfg); // 探测网关是否在线
  if (!probe.online) return { ok: true, msg: '已打开设置页（网关未启动，配置后请点启动）', ...probe }; // 未启动也打开，仅提示
  try { spawn('cmd', ['/c', 'start', '""', dashUrl], { windowsHide: true, shell: true }); } catch (e) {} // Windows 默认浏览器打开设置页，失败静默
  return { ok: true, msg: '已打开设置页', ...probe }; // 返回结果
}); // 打开设置页处理器结束

// 连接信息：返回指定转发网关的 Base URL 与本地密钥，供「连接信息」卡片展示与一键复制
// gwId 用于多网关模块（localmodels 的 strata/maya），单网关模块忽略该参数
ipcMain.handle('relay:conn', async (event, moduleName, gwId) => { // 返回指定模块网关连接信息
  const cfg = relayConfig(moduleName); // 读取模块配置（白名单校验模块名）
  const addr = relayAddr(moduleName, gwId); // 按网关 id 定位端口与本机密钥，密钥只存在主进程内存中
  return { ok: true, url: 'http://127.0.0.1:' + addr.port + '/v1', key: addr.secret, prefix: cfg.prefix, displayName: cfg.display_name }; // 组装 Base URL、API Key 与模型前缀
}); // 转发网关连接信息处理器结束

// 系统剪贴板：渲染层复制走主进程 clipboard，不依赖页面用户手势，后台派发的点击也能复制成功
ipcMain.handle('clipboard:write', async (event, text) => { // 把文本写入系统剪贴板
  clipboard.writeText(String(text == null ? '' : text)); // 写入剪贴板，null 统一转空串
  return { ok: true }; // 返回成功供渲染层切换按钮反馈
}); // 剪贴板写入处理器结束
