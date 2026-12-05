// 临时验证脚本：抽取 main.cjs 的本地密钥池函数与 IPC 处理器，在沙箱中验证增删改写不依赖网关。
const fs = require('fs'); // 引入文件系统模块，用于读取源码与检查临时文件
const path = require('path'); // 引入路径模块，用于拼接临时目录
const os = require('os'); // 引入系统模块，用于创建临时目录
const vm = require('vm'); // 引入虚拟机模块，用于隔离执行抽取出的函数
const PROJECT = path.resolve(__dirname, '..'); // 计算项目根目录
const source = fs.readFileSync(path.join(PROJECT, 'electron-ui', 'main.cjs'), 'utf8'); // 读取主进程源码
const fnStart = source.indexOf('function tianyiKeysPath()'); // 定位本地密钥池函数起点
const handlerStart = source.indexOf("ipcMain.handle('tianyi:keys:list'", fnStart); // 定位新增 IPC 处理器起点
const handlerEnd = source.indexOf("ipcMain.handle('tianyi:config:get'", handlerStart); // 定位处理器块终点
if (fnStart < 0 || handlerStart < 0 || handlerEnd < 0) throw new Error('未找到密钥池函数或 IPC 处理器'); // 源码结构变化时直接失败
const code = source.slice(fnStart, handlerEnd); // 抽取函数与处理器代码
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tianyi-keys-test-')); // 创建隔离的临时模块目录
const backupRoot = path.join(tmp, 'backups'); // 临时备份目录
const sandbox = { // 构造沙箱全局对象
  fs: fs, // 注入真实文件系统，但路径指向临时目录
  path: path, // 注入路径模块
  process: { env: { TIANYI_BACKUP_DIR: backupRoot } }, // 只暴露必要的环境变量，避免触碰真实备份目录
  TIANYI_DIR: tmp, // 把模块目录指向临时目录
  ipcMain: { handlers: {}, handle(name, fn) { this.handlers[name] = fn; } } // 模拟 IPC 注册，捕获处理器函数
}; // 沙箱对象结束
vm.createContext(sandbox); // 创建隔离执行上下文
vm.runInContext(code, sandbox); // 执行抽取出的函数与处理器注册
const handlers = sandbox.ipcMain.handlers; // 取得已注册的处理器
function check(name, ok) { // 断言辅助函数，收集结果
  if (!ok) throw new Error('断言失败：' + name); // 失败立即抛出
  console.log('  [OK] ' + name); // 输出通过项
} // 断言函数结束
(async () => { // 异步主流程
  const SECRET = 'sk-abcdefghijklmnopqrstuvwxyz'; // 测试用假密钥，不会外发
  let r = await handlers['tianyi:keys:list'](); // 初始列表
  check('空池列表成功', r.ok && r.keys.length === 0); // 断言空态
  r = await handlers['tianyi:keys:add'](null, { name: '主账号', secret: SECRET }); // 新增一把 Key
  check('网关未启动也能新增', r.ok === true); // 断言新增成功
  check('返回值不含完整密钥', !JSON.stringify(r).includes(SECRET) && r.key.key.endsWith(SECRET.slice(-4))); // 断言脱敏且只保留后四位
  const file = path.join(tmp, 'keys.json'); // 密钥池文件路径
  check('密钥已落到本机文件', JSON.parse(fs.readFileSync(file, 'utf8')).keys[0].secret === SECRET); // 断言明文只存在于本地文件
  r = await handlers['tianyi:keys:add'](null, { name: '主账号', secret: SECRET }); // 重名新增
  check('重名被拒绝', r.ok === false); // 断言幂等保护
  r = await handlers['tianyi:keys:list'](); // 再次列表
  check('列表返回脱敏 Key', r.ok && r.keys.length === 1 && !JSON.stringify(r).includes(SECRET)); // 断言列表不泄露
  r = await handlers['tianyi:keys:update'](null, { name: '主账号', enabled: false }); // 停用 Key
  check('停用成功', r.ok && r.key.enabled === false); // 断言启用状态更新
  r = await handlers['tianyi:keys:remove'](null, { name: '主账号' }); // 删除 Key
  const left = JSON.parse(fs.readFileSync(file, 'utf8')).keys; // 读取删除后的文件
  check('删除成功', r.ok && left.length === 0); // 断言删除
  const backups = fs.readdirSync(backupRoot).filter((f) => f.startsWith('tianyi-keys-')); // 统计备份文件
  check('已有文件每次写入前均镜像备份', backups.length >= 2); // 首次新增时文件尚不存在无需备份，后两次写入各备份一次
  fs.rmSync(tmp, { recursive: true, force: true }); // 清理临时目录
  console.log('本地密钥池 IPC 验证全部通过'); // 输出总结
})().catch((e) => { console.error(e.message); process.exitCode = 1; }); // 异常时以非零退出码结束
