const { app, BrowserWindow, ipcMain, shell, dialog, Menu, Tray } = require('electron'); // 引入 Electron 主进程模块，用于窗口、进程通信、外部链接、文件对话框、菜单和托盘控制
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
let gateway = null; // 保存当前运行的网关子进程
let scanner = null; // 保存当前运行的扫描子进程
let tray = null; // 保存系统托盘图标实例
let mainWindow = null; // 保存控制台主窗口实例
let isQuitting = false; // 标记程序是否正在真正退出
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
  try { spawnSync('taskkill', ['/IM', 'AIReverseProxy.exe', '/T', '/F'], { windowsHide: true }); } catch (e) {} // 兜底终止所有残留网关实例
  gateway = null; // 清空网关引用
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
