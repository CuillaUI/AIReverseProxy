const fs = require('fs'); // 引入文件系统模块，用于读取机器可读的站点适配规则库
const path = require('path'); // 引入路径模块，用于定位项目根目录下的规则文件
const FILE = path.join(__dirname, '..', '..', 'config', 'site-adapters.json'); // 计算规则库路径，源码与 dist 各有一份
function readAll() { // 定义读取规则库的函数
  if (!fs.existsSync(FILE)) return { sites: {}, patterns: [] }; // 规则库不存在时返回空规则
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { return { sites: {}, patterns: [] }; } // 解析失败时按空规则处理
} // 读取函数结束
function hostOf(url) { // 定义从地址提取域名的函数
  try { return new URL(String(url || '')).hostname.toLowerCase(); } catch (e) { return ''; } // 地址非法时返回空域名
} // 域名函数结束
function findAdapter(url, id) { // 定义按站点标识或域名查找规则的函数
  const all = readAll(); // 读取全部规则
  const key = String(id || '').toLowerCase(); // 规范化站点标识
  if (all.sites && all.sites[key]) return all.sites[key]; // 站点标识精确命中时直接返回规则
  const host = hostOf(url); // 提取目标域名
  if (!host) return null; // 没有域名时返回空
  for (const name of Object.keys(all.sites || {})) { // 遍历所有已登记站点
    const rule = all.sites[name]; // 取出当前规则
    if ((rule.hosts || []).some((h) => h.toLowerCase() === host || host.endsWith('.' + h.toLowerCase()))) return rule; // 域名命中时返回规则
  } // 遍历结束
  return null; // 没有匹配规则时返回空
} // 查找函数结束
function fillFromPattern(template, inputSel) { // 定义把通用输入模板替换为当前输入框选择器的函数
  return String(template || '').replace(/__INPUT__/g, JSON.stringify(inputSel || 'textarea')).replace(/__TEXT__/g, '__TEXT__'); // 替换输入框占位符并保留文本占位符
} // 模板函数结束
function applyRuleToScan(scan, rule) { // 定义把规则中的扫描字段应用到扫描结果的函数
  if (!rule || !rule.scan) return scan; // 规则为空时直接返回
  for (const key of Object.keys(rule.scan)) { scan[key] = rule.scan[key]; } // 逐项覆盖扫描结果
  return scan; // 返回应用后的扫描结果
} // 扫描规则函数结束
function applyGenericRules(scan) { // 定义应用通用规则的函数
  const all = readAll(); // 读取全部规则
  for (const pattern of all.patterns || []) { // 遍历通用规则
    const when = pattern.when || {}; // 取得触发条件
    if (when.inputEditable && !scan.inputEditable) continue; // 可编辑条件不满足时跳过
    if (when.missingUser && scan.user && !/user-area|user-info|profile|sidebar/i.test(scan.user)) continue; // 用户节点已存在且不是侧边栏时跳过
    if (pattern.fillTemplate && !scan.fillTemplate) scan.fillTemplate = fillFromPattern(pattern.fillTemplate, scan.input); // 缺少输入模板时应用富文本输入模板
    if (pattern.scan) applyRuleToScan(scan, pattern.scan); // 应用规则中的扫描字段
  } // 遍历结束
  return scan; // 返回应用后的扫描结果
} // 通用规则函数结束
function applyToScan(url, id, scan) { // 定义扫描阶段应用全部适配规则的函数
  const adapter = findAdapter(url, id); // 查找精确规则
  if (adapter) { // 找到精确规则时优先应用
    applyRuleToScan(scan, adapter.scan); // 应用扫描字段
    if (adapter.fillTemplate) scan.fillTemplate = fillFromPattern(adapter.fillTemplate, scan.input); // 应用输入模板
    if (adapter.exprs) scan.adapterExprs = Object.assign({}, scan.adapterExprs || {}, adapter.exprs); // 保存表达式覆盖
    if (adapter.account) scan.account = adapter.account; // 保存账号探测表达式
    if (Array.isArray(adapter.models) && adapter.models.length) scan.models = adapter.models; // 保存规则库给出的真实模型列表
    if (adapter.modelControl) scan.modelControl = adapter.modelControl; // 保存首页模型控件选择器
    if (adapter.modelOption) scan.modelOption = adapter.modelOption; // 保存首页模型选项选择器
    if (Array.isArray(adapter.modelControls)) scan.modelControls = adapter.modelControls; // 保存所有页面的模型控件选择器
    if (Array.isArray(adapter.modelOptions)) scan.modelOptions = adapter.modelOptions; // 保存所有页面的模型选项选择器
    if (adapter.modelConfirm) scan.modelConfirm = adapter.modelConfirm; // 保存模型弹窗确认按钮选择器
    scan.adapterId = id; // 记录命中的站点标识
  } // 精确规则结束
  applyGenericRules(scan); // 应用通用规则
  return adapter; // 返回命中的精确规则
} // 扫描应用函数结束
function mergeToConfig(siteConfig) { // 定义驱动启动时把规则合并到站点配置的函数
  if (!siteConfig || !siteConfig.id) return siteConfig; // 配置无效时直接返回
  const adapter = findAdapter(siteConfig.url, siteConfig.id); // 按站点标识或地址查找规则
  if (!adapter) return siteConfig; // 没有规则时直接返回原配置
  const merged = Object.assign({}, siteConfig); // 复制配置避免修改缓存
  merged.exprs = Object.assign({}, adapter.exprs || {}, siteConfig.exprs || {}); // 规则表达式覆盖自动生成表达式
  if (adapter.account && !merged.exprs.account) merged.exprs.account = adapter.account; // 补充账号探测表达式
  if (adapter.fillTemplate && !merged.fillTemplate) merged.fillTemplate = fillFromPattern(adapter.fillTemplate, (siteConfig.exprs && siteConfig.exprs.input) || 'textarea'); // 补充输入模板
  if (Array.isArray(adapter.models) && adapter.models.length) { // 规则库提供模型列表时覆盖生成结果
    merged.models = adapter.models; // 使用已验证模型列表
    merged.applyModel = async (ctx, model) => { // 定义规则库驱动的通用模型切换方法
      const target = model === 'default' ? adapter.models[0] : adapter.models.find((m) => m.id === model || m.name === model) || adapter.models[0]; // 解析目标模型
      if (!target) return; // 没有目标模型时返回
      const controls = Array.isArray(adapter.modelControls) && adapter.modelControls.length ? adapter.modelControls : [adapter.modelControl]; // 汇总所有页面可用的模型控件选择器
      for (const control of controls) { // 依次尝试点击模型控件
        if (!control) continue; // 空选择器跳过
        const opened = await ctx.clickSelector(control); // 用真实鼠标点击控件
        if (!opened) continue; // 当前页面没有该控件时继续尝试
        await ctx.sleep(300); // 等待菜单展开
        break; // 成功打开后结束尝试
      } // 控件尝试结束
      const options = Array.isArray(adapter.modelOptions) && adapter.modelOptions.length ? adapter.modelOptions : [adapter.modelOption]; // 汇总所有页面的模型选项选择器
      const picked = await ctx.evalJs(`(() => { const sels = ${JSON.stringify(options)}; const items = sels.flatMap((s) => Array.from(document.querySelectorAll(s))); const el = items.find((x) => { const title = x.getAttribute('title') || (x.querySelector('[title]') && x.querySelector('[title]').getAttribute('title')) || ''; const text = (x.querySelector('[class*="option-title"]') && x.querySelector('[class*="option-title"]').innerText) || x.innerText || ''; return title === ${JSON.stringify(target.name)} || text.replace(/\\s+New$/, '').trim() === ${JSON.stringify(target.name)} || text.trim() === ${JSON.stringify(target.name)}; }); if (!el) return false; el.click(); return true; })()`); // 在首页下拉或聊天弹窗中点击目标模型
      if (!picked) return; // 没找到模型选项时直接返回
      if (adapter.modelConfirm) { // 有确认按钮时提交模型选择
        await ctx.evalJs(`(() => { const el = document.querySelector(${JSON.stringify(adapter.modelConfirm)}); if (!el) return false; el.click(); return true; })()`); // 点击模型弹窗确认按钮
      } // 确认处理结束
      await ctx.sleep(300); // 等待切换生效
    }; // 模型切换方法结束
  } // 模型列表处理结束
  merged.adapterId = siteConfig.id; // 记录已应用规则
  return merged; // 返回合并后的配置
} // 配置合并函数结束
module.exports = { readAll, findAdapter, applyToScan, mergeToConfig }; // 导出规则库函数供扫描器与驱动复用
