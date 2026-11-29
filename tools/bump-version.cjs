const fs = require('fs'); // 引入文件系统模块，用于读写版本文件与更新日志
const path = require('path'); // 引入路径模块，用于定位项目根目录文件
const ROOT = path.resolve(__dirname, '..'); // 计算项目根目录
const VERSION_FILE = path.join(ROOT, 'config', 'version.json'); // 拼接版本文件路径
const CHANGELOG = path.join(ROOT, 'CHANGELOG.md'); // 拼接更新日志路径
const note = process.argv.slice(2).join(' ').trim() || '代码更新'; // 取得本次修改说明，缺失时使用默认说明
function parseFloatVersion(value) { // 定义把版本字符串转为数字的函数
  const n = Number.parseFloat(value); // 解析版本号
  if (!Number.isFinite(n)) throw new Error('版本号格式错误：' + value); // 非法版本号时抛出异常
  return Math.round(n * 100) / 100; // 保留两位小数
} // 版本解析函数结束
function formatVersion(value) { // 定义格式化版本号的函数
  return value.toFixed(2); // 始终输出两位小数
} // 格式化函数结束
const data = JSON.parse(fs.readFileSync(VERSION_FILE, 'utf8').replace(/^\uFEFF/, '')); // 读取当前版本信息
const next = parseFloatVersion(data.version) + 0.01; // 计算下一个版本号
data.version = formatVersion(next); // 写回新版本号
fs.writeFileSync(VERSION_FILE, JSON.stringify(data, null, 2) + '\n'); // 保存版本文件
const date = new Date().toISOString().slice(0, 10); // 取得当前日期
let log = fs.existsSync(CHANGELOG) ? fs.readFileSync(CHANGELOG, 'utf8') : '# 更新日志\n'; // 读取现有更新日志
log = log.replace(/^(#\s*更新日志\s*\n)/, '$1\n## ' + data.version + '\n\n- ' + date + '：' + note + '\n'); // 在标题后插入新版本记录
log = log.replace(/^(#\s*更新日志\s*\n)(?:\r?\n)+/, '$1\n'); // 清理标题后累积的空行
fs.writeFileSync(CHANGELOG, log); // 保存更新日志
console.log('版本已更新为 ' + data.version); // 输出新版本号
