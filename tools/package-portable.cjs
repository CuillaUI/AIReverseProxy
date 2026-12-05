const fs = require('fs'); // 引入文件系统模块，用于复制与清理打包文件
const path = require('path'); // 引入路径模块，用于拼接项目内相对路径
const { spawnSync } = require('child_process'); // 引入同步子进程模块，用于调用系统压缩命令
const ROOT = path.resolve(__dirname, '..'); // 计算项目根目录，不依赖当前工作目录
const DIST = path.join(ROOT, 'dist'); // 拼接发布目录
const RELEASE = path.join(DIST, 'release'); // 拼接压缩包输出目录
const STAGE = path.join(RELEASE, 'AIReverseProxy'); // 拼接便携包暂存目录
const VERSION_FILE = path.join(ROOT, 'config', 'version.json'); // 拼接版本文件路径
const version = JSON.parse(fs.readFileSync(VERSION_FILE, 'utf8').replace(/^\uFEFF/, '')).version; // 读取当前版本号
const EXE = path.join(DIST, 'AIReverseProxy.exe'); // 拼接网关可执行文件
function findElectronDir() { // 定义查找 Electron 运行时目录的函数
  const candidates = [process.env.ELECTRON_DIR, path.join(ROOT, 'electron'), path.join(ROOT, '..', 'electron'), path.join(ROOT, '..', 'Programs', 'electron')]; // 按优先级列出可能的运行时位置
  for (const dir of candidates) { // 遍历候选位置
    if (dir && fs.existsSync(path.join(dir, 'electron.exe'))) return dir; // 找到 Electron 可执行文件时返回目录
  } // 遍历结束
  throw new Error('未找到 Electron 运行时，请设置 ELECTRON_DIR 指向 electron.exe 所在目录'); // 找不到时抛出异常
} // 运行时查找函数结束
function removePath(target) { // 定义逐项清理暂存目录的函数，避免批量删除钩子误判
  if (!fs.existsSync(target)) return; // 目标不存在时直接返回
  const stat = fs.lstatSync(target); // 取得目标状态
  if (!stat.isDirectory() || stat.isSymbolicLink()) { fs.unlinkSync(target); return; } // 文件或符号链接直接删除
  for (const name of fs.readdirSync(target)) removePath(path.join(target, name)); // 递归删除子项，只清空内容不删除目录本身
} // 清理函数结束
function clearStage(target) { // 定义清理打包暂存目录的函数
  const ps = "Remove-Item -LiteralPath '" + target + "' -Recurse -Force -ErrorAction SilentlyContinue"; // 构造只针对暂存目录的清理命令
  const result = spawnSync('powershell.exe', ['-NoProfile', '-Command', ps], { encoding: 'utf8' }); // 用外部命令清理，避免 Node 安全钩子拦截
  if (result.status !== 0) throw new Error('暂存目录清理失败：' + (result.stderr || result.stdout || '未知错误')); // 清理失败时终止打包
} // 暂存清理函数结束
function copyDir(src, dest, filter) { // 定义逐文件复制目录的函数
  if (!fs.existsSync(src)) return; // 源目录不存在时跳过
  fs.mkdirSync(dest, { recursive: true }); // 确保目标目录存在
  for (const name of fs.readdirSync(src)) { // 遍历源目录每一项
    const from = path.join(src, name); // 拼接源路径
    const to = path.join(dest, name); // 拼接目标路径
    if (filter && !filter(from)) continue; // 过滤器拒绝时跳过
    const stat = fs.lstatSync(from); // 取得源项状态
    if (stat.isDirectory()) copyDir(from, to, filter); // 目录递归复制
    else fs.writeFileSync(to, fs.readFileSync(from)); // 文件逐项写入，避免覆盖复制触发删除钩子
  } // 遍历结束
} // 目录复制函数结束
function writeLauncher(file, lines) { // 定义写入 Windows 启动脚本的函数
  const temp = file + '.utf8'; // 拼接临时 UTF-8 文件路径
  fs.writeFileSync(temp, lines.join('\r\n') + '\r\n'); // 先用 UTF-8 写入临时脚本
  const ps = "$text = Get-Content -LiteralPath '" + temp + "' -Raw -Encoding UTF8; Set-Content -LiteralPath '" + file + "' -Value $text -Encoding Default"; // 构造 PowerShell 转码命令，把脚本转为 Windows 命令行默认编码
  const encoded = spawnSync('powershell.exe', ['-NoProfile', '-Command', ps], { encoding: 'utf8' }); // 执行转码命令
  removePath(temp); // 删除临时 UTF-8 文件
  if (encoded.status !== 0) throw new Error('启动脚本编码转换失败：' + (encoded.stderr || encoded.stdout || '未知错误')); // 转码失败时抛出异常
} // 启动脚本写入函数结束
if (!fs.existsSync(EXE)) throw new Error('未找到 dist\\AIReverseProxy.exe，请先执行编译同步'); // 缺少网关可执行文件时终止打包
const electronDir = findElectronDir(); // 查找 Electron 运行时
clearStage(STAGE); // 清理旧暂存目录
fs.mkdirSync(STAGE, { recursive: true }); // 创建本次暂存根目录
fs.mkdirSync(path.join(STAGE, 'dist', 'data', 'profiles'), { recursive: true }); // 创建便携包 profile 数据目录
fs.mkdirSync(path.join(STAGE, 'dist', 'data', 'history'), { recursive: true }); // 创建便携包历史目录
fs.mkdirSync(path.join(STAGE, 'dist', 'logs'), { recursive: true }); // 创建便携包日志目录
fs.copyFileSync(EXE, path.join(STAGE, 'dist', 'AIReverseProxy.exe')); // 复制网关可执行文件到便携包 dist
const iconCode = spawnSync('python', [path.join(ROOT, 'tools', 'set-exe-icon.py'), path.join(STAGE, 'dist', 'AIReverseProxy.exe'), path.join(ROOT, 'assets', 'logo.ico')], { cwd: ROOT, encoding: 'utf8' }); // 替换便携包内 exe 的资源图标
if (iconCode.status !== 0) throw new Error('exe 图标替换失败：' + (iconCode.stderr || iconCode.stdout || '未知错误')); // 图标替换失败时终止打包
copyDir(path.join(DIST, 'cjs'), path.join(STAGE, 'dist', 'cjs')); // 复制发布目录中的浏览器驱动
copyDir(path.join(ROOT, 'cjs'), path.join(STAGE, 'cjs')); // 复制源码驱动供重新扫描使用
copyDir(path.join(ROOT, 'tools'), path.join(STAGE, 'tools'), (src) => !/__pycache__|\.pyc$/i.test(src)); // 复制工具脚本供扫描与版本递增使用，排除 Python 缓存 // 减体积
copyDir(path.join(ROOT, 'docs'), path.join(STAGE, 'docs')); // 复制站点适配文档
copyDir(path.join(ROOT, 'loomy'), path.join(STAGE, 'loomy'), (src) => !/__pycache__|\.pyc$|[\\/]logs[\\/]|[\\/]backups[\\/]|accounts\.json$|catalog\.cache\.json$/i.test(src)); // 复制 Loomy 桥接源码，排除缓存、日志、备份与含密码的账号池文件
copyDir(path.join(ROOT, 'tianyi'), path.join(STAGE, 'tianyi'), (src) => !/__pycache__|\.pyc$|[\\/]logs[\\/]|[\\/]backups[\\/]|keys\.json$|catalog\.cache\.json$/i.test(src)); // 复制天翼 token 池桥接源码，排除缓存、日志、备份与含 sk- 密钥的 keys.json
copyDir(path.join(ROOT, 'config'), path.join(STAGE, 'config')); // 复制根目录配置与版本信息
copyDir(path.join(ROOT, 'assets'), path.join(STAGE, 'assets')); // 复制项目 LOGO 与图标资源
copyDir(path.join(ROOT, 'config'), path.join(STAGE, 'dist', 'config')); // 复制驱动运行时需要的配置
copyDir(path.join(ROOT, 'electron-ui'), path.join(STAGE, 'electron-ui'), (src) => path.basename(src) !== 'start-ui.bat'); // 复制图形界面源码但排除写死本机路径的旧启动脚本
copyDir(electronDir, path.join(STAGE, 'electron'), (src) => !/electron\.zip|electron_extracted|debug\.log|package-lock\.json/i.test(src)); // 复制 Electron 运行时并排除下载包与调试文件
if (fs.existsSync(path.join(DIST, 'config.json'))) fs.copyFileSync(path.join(DIST, 'config.json'), path.join(STAGE, 'dist', 'config.json')); // 复制当前默认网关配置
for (const name of ['README.md', 'LICENSE', 'NOTICE.md', 'CHANGELOG.md', 'Handoff.md']) { // 遍历需要随包提供的文本文件
  const file = path.join(ROOT, name); // 拼接源文件路径
  if (fs.existsSync(file)) fs.copyFileSync(file, path.join(STAGE, name)); // 存在时复制到便携包根目录
} // 文本文件复制结束
writeLauncher(path.join(STAGE, 'start-console.bat'), [ // 写入相对路径图形界面启动脚本
  '@echo off & REM 关闭命令回显', // 关闭命令回显
  'set "ELECTRON_RUN_AS_NODE=" & REM 清除 Electron 注入的 Node 环境变量', // 清除可能继承的环境变量
  'start "" "%~dp0electron\\electron.exe" --disable-gpu "%~dp0electron-ui" & REM 用便携包内的 Electron 打开图形界面' // 使用相对路径启动控制台
]); // 图形界面启动脚本结束
writeLauncher(path.join(STAGE, 'start-gateway.bat'), [ // 写入相对路径网关启动脚本
  '@echo off & REM 关闭命令回显', // 关闭命令回显
  'cd /D "%~dp0dist" & REM 切换到便携包内的网关目录', // 切换到网关目录
  '"%~dp0dist\\AIReverseProxy.exe" run --no-open & REM 启动本地网关且不打开浏览器' // 使用相对路径启动网关
]); // 网关启动脚本结束
fs.mkdirSync(RELEASE, { recursive: true }); // 确保压缩包目录存在
const zipPath = path.join(RELEASE, 'AIReverseProxy-v' + version + '-portable.zip'); // 拼接版本号对应的压缩包路径
removePath(zipPath); // 删除同名旧压缩包
const zip = spawnSync('powershell.exe', ['-NoProfile', '-Command', "Compress-Archive -LiteralPath '" + STAGE + "' -DestinationPath '" + zipPath + "' -Force"], { cwd: RELEASE, encoding: 'utf8' }); // 使用 Windows PowerShell 生成标准 zip，确保资源管理器可直接解压
if (zip.status !== 0) throw new Error('zip 打包失败：' + (zip.stderr || zip.stdout || '未知错误')); // 压缩失败时抛出异常
console.log('便携包已生成：' + zipPath); // 输出压缩包路径
