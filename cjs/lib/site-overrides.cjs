const fs = require('fs'); // 引入文件系统模块用于读取覆盖配置
const path = require('path'); // 引入路径模块用于定位覆盖文件
const { mergeToConfig: mergeAdapterToConfig } = require('./site-adapters.cjs'); // 引入站点适配规则库，规则优先级低于用户覆盖
const FILE = path.join(__dirname, '..', '..', 'config', 'site-overrides.json'); // 计算覆盖配置文件路径，源码与 dist 各有一份
function readAll() { // 定义读取全部覆盖配置的函数
  if (!fs.existsSync(FILE)) return {}; // 文件不存在时返回空对象
  try { // 尝试解析 JSON
    const data = JSON.parse(fs.readFileSync(FILE, 'utf8')); // 读取并解析文件内容
    return data && typeof data === 'object' ? data : {}; // 非对象时按空配置处理
  } catch (e) { return {}; } // 解析失败时返回空配置
} // 读取函数结束
function get(site) { // 定义读取单个站点覆盖配置的函数
  return readAll()[site] || {}; // 返回对应站点配置，不存在时返回空对象
} // 单站点读取函数结束
function merge(siteConfig) { // 定义把适配规则与覆盖配置合并到站点驱动配置的函数
  const adapted = mergeAdapterToConfig(siteConfig); // 先应用机器可读的站点适配规则
  const override = adapted && adapted.id ? get(adapted.id) : {}; // 按站点 id 读取用户覆盖项
  const merged = Object.assign({}, adapted); // 复制适配后的配置避免修改缓存对象
  if (!override || Object.keys(override).length === 0) return merged; // 没有覆盖项时返回已适配配置
  merged.exprs = Object.assign({}, adapted.exprs || {}, override.exprs || {}); // 表达式按字段覆盖，用户覆盖优先
  if (override.url) merged.url = override.url; // 覆盖登录地址
  if (override.hostMatch) merged.hostMatch = override.hostMatch; // 覆盖域名匹配
  if (Array.isArray(override.models) && override.models.length) merged.models = override.models; // 覆盖模型列表
  if (typeof override.cdpInput === 'boolean') merged.cdpInput = override.cdpInput; // 覆盖是否使用 CDP 真实输入通道
  if (typeof override.fillTemplate === 'string') merged.fillTemplate = override.fillTemplate; // 覆盖带 __TEXT__ 占位符的填值脚本
  return merged; // 返回合并后的配置
} // 合并函数结束
module.exports = { FILE, readAll, get, merge }; // 导出覆盖配置工具
