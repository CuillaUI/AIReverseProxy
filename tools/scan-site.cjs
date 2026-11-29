const fs = require('fs'); // 引入文件系统模块，用于读写生成的驱动文件
const path = require('path'); // 引入路径模块，用于拼接项目内各种路径
const http = require('http'); // 引入 HTTP 模块，用于读取浏览器调试端口和目标列表
const crypto = require('crypto'); // 引入加密模块，用于构造 WebSocket 掩码
const { spawn } = require('child_process'); // 引入子进程模块，用于启动 Chrome 或 Edge
const readline = require('node:readline'); // 引入交互式命令行模块，用于逐项询问用户参数
const ROOT = path.resolve(__dirname, '..'); // 计算项目根目录，脚本位于 tools 子目录下
const { applyToScan: applyAdaptersToScan } = require('../cjs/lib/site-adapters.cjs'); // 引入站点适配规则库，让扫描阶段自动套用已验证规则
const SCAN_PROFILE = path.join(ROOT, 'data', 'scan-profile'); // 定义扫描专用的浏览器 profile 目录
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); } // 定义毫秒级延时函数
async function ask(rl, question, fallback) { // 定义带默认值的单问题询问函数
  const suffix = fallback !== undefined && fallback !== '' ? `（默认：${fallback}）` : ''; // 构造默认值提示后缀
  const answer = (await rl.question(question + suffix + '：')).trim(); // 读取用户输入并去掉首尾空格
  return answer === '' ? fallback : answer; // 用户直接回车时采用默认值
} // 询问函数结束
async function args() { // 定义参数收集函数，同时兼容命令行参数和交互式输入
  const av = process.argv.slice(2); // 取出命令行参数数组
  if (av.length > 0) { // 传入参数时沿用原有解析逻辑
    const out = { url: '', id: '', model: 'default', wait: 300, probe: true, profile: '' }; // 初始化参数对象，默认使用扫描专用 profile
    for (let i = 0; i < av.length; i++) { // 遍历所有命令行参数
      const a = av[i]; // 取出当前参数
      if (a === '--url') out.url = av[++i] || ''; // 解析目标聊天网站地址
      else if (a === '--id') out.id = av[++i] || ''; // 解析新站点标识
      else if (a === '--model') out.model = av[++i] || 'default'; // 解析默认模型 id
      else if (a === '--wait') out.wait = Number(av[++i] || 300); // 解析人工登录等待秒数
      else if (a === '--probe') out.probe = true; // 显式启用校准消息
      else if (a === '--no-probe') out.probe = false; // 显式跳过校准消息
      else if (a === '--profile') out.profile = av[++i] || ''; // 解析可选的已登录 profile 账号名
    } // 参数遍历结束
    if (!out.url) throw new Error('请用 --url 指定聊天网站地址'); // 缺少网站地址时直接报错
    if (!/^[a-z0-9_-]+$/i.test(out.id || '')) throw new Error('请用 --id 指定合法站点标识，例如 mysite'); // 校验站点标识合法性
    if (!/^[a-z0-9_-]+$/i.test(out.model || '')) throw new Error('--model 只能包含字母、数字、下划线和连字符'); // 校验模型 id 合法性
    return out; // 返回解析后的参数对象
  } // 命令行解析分支结束
  if (!process.stdin.isTTY) throw new Error('当前环境不支持交互式输入，请改用命令行参数'); // 非终端环境提示改用参数
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); // 创建交互式问答接口
  try { // 开始收集用户输入
    console.log('请输入扫描参数，直接回车采用默认值'); // 提示用户输入方式
    const url = await ask(rl, '目标聊天网站地址', ''); // 询问网站地址
    if (!url) throw new Error('网站地址不能为空'); // 地址为空时报错
    const id = await ask(rl, '新站点标识（字母/数字/下划线/连字符）', ''); // 询问站点标识
    if (!/^[a-z0-9_-]+$/i.test(id)) throw new Error('站点标识不合法'); // 校验站点标识
    const waitRaw = await ask(rl, '等待人工登录秒数', '300'); // 询问等待秒数
    const wait = Number(waitRaw); // 把输入转成数字
    if (!Number.isFinite(wait) || wait <= 0) throw new Error('等待秒数必须是正整数'); // 校验等待秒数
    const probeRaw = await ask(rl, '是否发送校准消息并自验证（y/n）', 'y'); // 询问是否发送校准消息并自验证，默认开启
    const probe = /^(y|yes|是)$/i.test(probeRaw); // 解析 yes 或 no
    const model = await ask(rl, '对外暴露的默认模型 id', 'default'); // 询问默认模型 id
    if (!/^[a-z0-9_-]+$/i.test(model)) throw new Error('模型 id 不合法'); // 校验模型 id
    const profile = await ask(rl, '复用已登录 profile 的账号名，留空用扫描专用 profile', ''); // 询问是否复用已登录 profile
    if (profile && !/^[a-z0-9_-]+$/i.test(profile)) throw new Error('profile 账号名不合法'); // 校验 profile 账号名
    return { url, id, wait, probe, model, profile }; // 返回交互式收集到的参数
  } finally { // 无论成功失败都关闭问答接口
    rl.close(); // 关闭 readline 释放输入流
  } // finally 结束
} // 参数收集函数结束
function findChrome() { // 定义浏览器可执行文件探测函数
  const cfgPath = path.join(ROOT, 'config.json'); // 拼接项目根目录的配置文件路径
  if (fs.existsSync(cfgPath)) { // 配置文件存在时尝试读取自定义浏览器路径
    try { // 开始尝试解析配置
      const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8').replace(/^\uFEFF/, '')); // 读取并解析配置，兼容 UTF-8 BOM
      if (cfg.ChromePath && fs.existsSync(cfg.ChromePath)) return cfg.ChromePath; // 配置里指定了有效路径就直接使用
    } catch (e) { /* 配置损坏时继续走自动探测 */ } // 配置解析失败时忽略并继续
  } // 配置读取结束
  const candidates = [ // 准备常见浏览器安装路径列表
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', // 常见 Edge 路径一
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe', // 常见 Edge 路径二
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', // 常见 Chrome 路径一
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe', // 常见 Chrome 路径二
    '/usr/bin/google-chrome', // Linux 下的 Chrome 路径
    '/usr/bin/chromium', // Linux 下的 Chromium 路径
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' // macOS 下的 Chrome 路径
  ]; // 路径列表结束
  for (const p of candidates) { if (p && fs.existsSync(p)) return p; } // 返回第一个存在的浏览器路径
  throw new Error('未找到 Chrome/Edge，请在 config.json 中设置 ChromePath'); // 找不到浏览器时报错
} // 浏览器探测函数结束
function getJson(url) { // 定义读取 JSON 接口的函数
  return new Promise((resolve, reject) => { // 创建 Promise
    http.get(url, (res) => { // 发起 GET 请求
      let data = ''; // 初始化响应数据缓冲
      res.on('data', (c) => { data += c; }); // 拼接响应数据
      res.on('end', () => { // 响应结束时解析数据
        try { resolve(JSON.parse(data)); } catch (e) { reject(e); } // 解析 JSON，失败则拒绝
      }); // 结束回调结束
    }).on('error', reject); // 网络错误时拒绝 Promise
  }); // Promise 结束
} // JSON 读取函数结束
function encodeFrame(payload, opcode = 1) { // 定义 WebSocket 文本帧编码函数
  const len = payload.length; // 获取负载字节长度
  const mask = crypto.randomBytes(4); // 生成四字节随机掩码
  let header; // 声明帧头变量
  if (len < 126) { header = Buffer.alloc(2); header[1] = 0x80 | len; } // 短负载使用两字节帧头
  else if (len < 65536) { header = Buffer.alloc(4); header[1] = 0x80 | 126; header.writeUInt16BE(len, 2); } // 中等负载使用四字节帧头
  else { header = Buffer.alloc(10); header[1] = 0x80 | 127; header.writeBigUInt64BE(BigInt(len), 2); } // 长负载使用十字节帧头
  header[0] = 0x80 | opcode; // 设置 FIN 位和操作码
  const body = Buffer.from(payload); // 把负载转成字节缓冲区
  for (let i = 0; i < body.length; i++) body[i] ^= mask[i % 4]; // 按掩码异或混淆负载
  return Buffer.concat([header, mask, body]); // 拼接帧头、掩码和负载并返回
} // 帧编码函数结束
function makeWs(socket, head) { // 定义轻量 WebSocket 客户端
  let buf = head && head.length ? Buffer.from(head) : Buffer.alloc(0); // 初始化接收缓冲区
  const handlers = []; // 保存消息回调列表
  function feed() { // 定义帧解析函数
    for (;;) { // 无限循环处理缓冲区
      if (buf.length < 2) return; // 缓冲区不足两字节时退出
      const b0 = buf[0]; const b1 = buf[1]; // 读取帧头两个字节
      const opcode = b0 & 0x0f; // 取出操作码
      const masked = (b1 & 0x80) !== 0; // 判断是否带掩码
      let len = b1 & 0x7f; // 读取长度字段
      let off = 2; // 记录负载起始偏移
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; } // 解析扩展长度
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; } // 解析超长长度
      const maskLen = masked ? 4 : 0; // 计算掩码长度
      if (buf.length < off + maskLen + len) return; // 数据不完整时退出等待更多数据
      let payload = buf.subarray(off + maskLen, off + maskLen + len); // 取出负载内容
      if (masked) { const mask = buf.subarray(off, off + 4); payload = Buffer.from(payload); for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4]; } // 有掩码则解码
      buf = buf.subarray(off + maskLen + len); // 移除已处理的数据
      if (opcode === 8) { try { socket.end(); } catch (e) {} return; } // 收到关闭帧时关闭连接
      if (opcode === 9) { socket.write(encodeFrame(payload, 10)); continue; } // 收到 Ping 帧时回复 Pong
      if (opcode === 10) continue; // 忽略 Pong 帧
      const text = payload.toString('utf8'); // 把负载转成 UTF-8 文本
      for (const fn of handlers) fn(text); // 分发给所有消息回调
    } // 循环结束
  } // 帧解析函数结束
  socket.on('data', (chunk) => { buf = Buffer.concat([buf, chunk]); feed(); }); // 收到数据时追加缓冲并解析
  socket.on('error', () => {}); // 忽略浏览器关闭连接时产生的 socket 错误
  return { // 返回连接对象
    send(text) { socket.write(encodeFrame(Buffer.from(text, 'utf8'))); }, // 提供发送文本的方法
    on(fn) { handlers.push(fn); }, // 提供注册消息回调的方法
    close() { try { socket.end(); } catch (e) {} } // 提供关闭连接的方法
  }; // 返回对象结束
} // WebSocket 客户端函数结束
function wsConnect(wsUrl) { // 定义连接 WebSocket 的函数
  return new Promise((resolve, reject) => { // 创建 Promise
    const u = new URL(wsUrl); // 解析 WebSocket 地址
    const req = http.request({ // 发起协议升级请求
      host: u.hostname, // 设置主机地址
      port: u.port || 80, // 设置端口
      path: u.pathname + (u.search || ''), // 设置请求路径
      headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64') } // 设置握手请求头
    }); // 请求创建结束
    const timer = setTimeout(() => { req.destroy(); reject(new Error('WebSocket 连接超时')); }, 15000); // 设置十五秒连接超时
    req.on('upgrade', (res, socket, head) => { clearTimeout(timer); resolve(makeWs(socket, head)); }); // 握手成功时返回连接对象
    req.on('error', (err) => { clearTimeout(timer); reject(err); }); // 握手失败时拒绝 Promise
    req.end(); // 结束请求发送
  }); // Promise 结束
} // WebSocket 连接函数结束
class Cdp { // 定义简化版 CDP 客户端类
  constructor(ws) { // 构造函数接收 WebSocket 连接
    this.ws = ws; // 保存连接对象
    this.seq = 0; // 初始化请求序号
    this.pending = new Map(); // 保存等待响应的请求
    ws.on((raw) => { // 注册消息接收回调
      let msg; // 声明消息变量
      try { msg = JSON.parse(raw); } catch (e) { return; } // 解析消息，失败则忽略
      if (msg.id && this.pending.has(msg.id)) { // 如果是响应消息
        const item = this.pending.get(msg.id); // 取出对应的等待项
        this.pending.delete(msg.id); // 删除等待项
        if (msg.error) item.reject(new Error(msg.error.message || 'CDP 调用失败')); // 有错误则拒绝 Promise
        else item.resolve(msg.result); // 无错误则兑现 Promise
      } // 响应处理结束
    }); // 消息回调结束
  } // 构造函数结束
  call(method, params = {}) { // 定义调用 CDP 方法
    const id = ++this.seq; // 递增请求序号
    return new Promise((resolve, reject) => { // 创建 Promise
      this.pending.set(id, { resolve, reject }); // 记录等待项
      this.ws.send(JSON.stringify({ id, method, params })); // 发送请求报文
    }); // Promise 结束
  } // 方法调用结束
  async eval(expression) { // 定义执行页面脚本的方法
    const r = await this.call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); // 调用运行时求值
    if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text || '页面脚本执行异常'); // 有异常时抛出包含详细描述的错误
    return r.result && r.result.value; // 返回脚本结果
  } // 求值方法结束
} // CDP 类结束
function STATE_JS() { // 定义登录态探测脚本生成函数
  return `(() => { /* 开始探测表达式 */` + // 返回表达式开头
    `const url = location.href; /* 读取当前地址 */` + // 添加地址读取语句
    `const body = (document.body && document.body.innerText || '').slice(0, 200); /* 截取页面文本 */` + // 添加文本截取语句
    `const pass = !!document.querySelector('input[type="password"]'); /* 检测密码输入框 */` + // 添加密码框检测语句
    `const btns = Array.from(document.querySelectorAll('button,a,[role="button"]')); /* 收集按钮元素 */` + // 添加按钮收集语句
    `const login = btns.some((e) => /^(登录|登陆|sign in|log in)$/i.test((e.innerText || '').trim())); /* 检测登录按钮 */` + // 添加登录按钮检测
    `const reg = btns.some((e) => /^(注册|sign up)$/i.test((e.innerText || '').trim())); /* 检测注册按钮 */` + // 添加注册按钮检测
    `const needsLogin = /(\\/auth|\\/login|\\/signin)/i.test(url) || pass || login || reg; /* 综合判断是否需要登录，出现登录或注册按钮即视为未登录 */` + // 添加综合判断语句
    `const inputs = Array.from(document.querySelectorAll('textarea,[contenteditable="true"],input[type="text"]')); /* 收集输入元素 */` + // 添加输入元素收集
    `const hasInput = inputs.some((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }); /* 判断输入框是否可见 */` + // 添加可见性判断
    `return { url, needsLogin, hasInput, body }; /* 返回探测结果 */` + // 添加返回语句
    `})()`; // 结束表达式
} // 登录态脚本函数结束
const SCAN_JS = [ // 定义页面扫描脚本的行数组
  `(() => { // 开始扫描表达式`, // 表达式开头
  `const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }; // 定义可见性判断函数`, // 可见性判断
  `const sel = (el) => { // 定义生成 CSS 选择器的函数`, // 选择器函数开头
  `if (!el) return ''; // 元素为空时返回空字符串`, // 空元素处理
  `if (el.id && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) return '#' + CSS.escape(el.id); // 优先使用唯一 id`, // id 选择器
  `const cls = (typeof el.className === 'string' ? el.className : '').trim().split(/\\s+/).filter(Boolean); // 提取类名数组`, // 类名提取
  `if (cls.length) { // 存在类名时`, // 类名分支开头
  `const s = el.tagName.toLowerCase() + '.' + cls.map(CSS.escape).join('.'); // 构造标签加类选择器`, // 构造选择器
  `if (document.querySelectorAll(s).length === 1) return s; // 选择器唯一时直接返回`, // 唯一性检查
  `} // 类名分支结束`, // 类名分支结尾
  `return el.tagName.toLowerCase(); // 兜底返回标签选择器`, // 兜底返回
  `}; // 选择器函数结束`, // 选择器函数结尾
  `const inputs = Array.from(document.querySelectorAll('textarea,[contenteditable="true"],input[type="text"]')).filter(vis); // 收集可见输入框`, // 输入框收集
  `inputs.sort((a,b) => (b.getBoundingClientRect().width*b.getBoundingClientRect().height)-(a.getBoundingClientRect().width*a.getBoundingClientRect().height)); // 按面积降序排序`, // 输入框排序
  `const inputEl = inputs[0] || null; // 取面积最大的输入框作为目标`, // 输入框选定
  `const btns = Array.from(document.querySelectorAll('button,[role="button"],a,div[class*="send"],span[class*="send"]')).filter(vis); // 收集可见按钮`, // 按钮收集
  `const sendEl = btns.find((e) => /send|发送|提交|submit/i.test(((e.innerText||'')+' '+(e.getAttribute('aria-label')||'')+' '+(e.className||'')).trim())) || null; // 查找发送按钮`, // 发送按钮推断
  `const sig = (e) => e.tagName.toLowerCase() + '.' + ((typeof e.className === 'string' ? e.className : '').trim().split(/\\s+/).filter(Boolean).slice(0,3).map(CSS.escape).join('.')); // 定义元素签名函数`, // 签名函数
  `const blocks = Array.from(document.querySelectorAll('div,p,li,section,article')).filter(vis).filter((e) => (e.innerText||'').trim().length > 2); // 收集有文本的块元素`, // 文本块收集
  `const groups = new Map(); // 创建签名分组表`, // 分组表创建
  `for (const e of blocks) { const k = sig(e); groups.set(k, (groups.get(k) || 0) + 1); } // 统计每种签名出现次数`, // 签名统计
  `const userSig = Array.from(groups.entries()).filter(([k]) => /user|human|mine|self|question|prompt/i.test(k)).sort((a,b)=>b[1]-a[1])[0] || null; // 推断用户消息签名`, // 用户签名推断
  `const botSig = Array.from(groups.entries()).filter(([k]) => /assistant|ai|bot|response|answer|reply|markdown|content/i.test(k)).sort((a,b)=>b[1]-a[1])[0] || null; // 推断助手消息签名`, // 助手签名推断
  `const answerEls = blocks.filter((e) => /answer|response|reply|markdown|content|prose/i.test(sig(e)) && (e.innerText||'').trim().length > 20); // 筛选长文本回复元素`, // 回复元素筛选
  `answerEls.sort((a,b)=>(a.innerText||'').length-(b.innerText||'').length); // 按文本长度升序排序`, // 回复元素排序
  `let answerEl = answerEls[answerEls.length - 1] || null; // 默认取最短的长文本回复元素`, // 回复元素选定
  `if (!answerEl && botSig) answerEl = document.querySelector(botSig[0]); // 没有候选时退回到助手签名`, // 回复元素兜底
  `const genEl = Array.from(document.querySelectorAll('[class*="loading"],[class*="generating"],[class*="stop"],[class*="thinking"],[class*="typing"]')).filter(vis)[0] || null; // 查找生成中指示器`, // 生成器指示推断
  `const newEl = btns.find((e) => /new|新对话|新建|clear/i.test(((e.innerText||'')+' '+(e.getAttribute('aria-label')||'')+' '+(e.className||'')).trim())) || null; // 查找新建对话按钮`, // 新对话按钮推断
  `const modelEl = Array.from(document.querySelectorAll('[class*="model"],[class*="badge"]')).filter(vis)[0] || null; // 查找模型控件`, // 模型控件推断
  `const out = { // 开始构造扫描结果`, // 结果对象开头
  `url: location.href, // 记录当前页面地址`, // 地址字段
  `host: location.hostname, // 记录当前页面域名`, // 域名字段
  `input: sel(inputEl), // 记录输入框选择器`, // 输入字段
  `inputEditable: inputEl ? inputEl.getAttribute('contenteditable') === 'true' : false, // 记录输入框是否为可编辑区域`, // 可编辑标记
  `send: sel(sendEl), // 记录发送按钮选择器`, // 发送字段
  `user: userSig ? userSig[0] : '', // 记录用户消息选择器`, // 用户消息字段
  `assistant: botSig ? botSig[0] : '', // 记录助手消息选择器`, // 助手消息字段
  `answer: sel(answerEl), // 记录回复提取选择器`, // 回复字段
  `answerText: answerEl ? (answerEl.innerText || '').slice(0, 500) : '', // 记录当前回复文本便于校准`, // 回复文本字段
  `generating: sel(genEl), // 记录生成中指示器选择器`, // 生成中字段
  `newChat: sel(newEl), // 记录新建对话按钮选择器`, // 新对话字段
  `model: sel(modelEl), // 记录模型控件选择器`, // 模型字段
  `counts: { user: userSig ? userSig[1] : 0, assistant: botSig ? botSig[1] : 0 } // 记录签名出现次数用于置信度`, // 置信度字段
  `}; // 结果对象结束`, // 结果对象结尾
  `return out; // 返回扫描结果`, // 返回结果
  `})()` // 结束扫描表达式
].join('\n'); // 拼接成完整页面脚本
async function waitPort(dir) { // 定义等待浏览器调试端口就绪的函数
  const file = path.join(dir, 'DevToolsActivePort'); // 拼接端口文件路径
  for (let i = 0; i < 100; i++) { // 最多等待约十秒
    if (fs.existsSync(file)) { // 端口文件已生成时读取内容
      const line = fs.readFileSync(file, 'utf8').split(/\r?\n/)[0] || ''; // 读取第一行端口号
      if (/^\d+$/.test(line)) { try { await getJson(`http://127.0.0.1:${line}/json/version`); return Number(line); } catch (e) {} } // 端口合法且可访问时返回数字
    } // 端口文件检查结束
    await sleep(100); // 等待一百毫秒后重试
  } // 重试循环结束
  throw new Error('浏览器调试端口未就绪'); // 超时时抛出错误
} // 端口等待函数结束
async function connectPage(port) { // 定义连接页面调试目标的函数
  for (let i = 0; i < 50; i++) { // 最多重试五十次
    const list = await getJson(`http://127.0.0.1:${port}/json/list`); // 读取调试目标列表
    const page = list.find((x) => x.type === 'page' && /^(http|https):/.test(x.url)); // 找到网页类型的目标
    if (page) { // 找到目标时建立连接
      const ws = await wsConnect(page.webSocketDebuggerUrl); // 建立 WebSocket 连接
      return new Cdp(ws); // 返回 CDP 客户端
    } // 目标处理结束
    await sleep(200); // 未找到时短暂等待
  } // 重试循环结束
  throw new Error('未找到可连接的网页目标'); // 超时时抛出错误
} // 页面连接函数结束
async function waitLogin(cdp, waitSec) { // 定义等待人工登录的函数
  const deadline = Date.now() + waitSec * 1000; // 计算超时时间点
  console.log(`请在弹出的浏览器中登录，最长等待 ${waitSec} 秒（手机验证码或微信扫码均可）`); // 提示用户完成登录
  while (Date.now() < deadline) { // 在超时前循环检查
    const st = await cdp.eval(STATE_JS()); // 执行登录态探测脚本
    if (st && st.hasInput && !st.needsLogin) return st; // 输入框出现且不在登录页时视为成功
    await sleep(1000); // 每秒检查一次
  } // 等待循环结束
  throw new Error('等待登录超时'); // 超时时抛出错误
} // 登录等待函数结束
async function launch(url, waitSec, profileDir) { // 定义启动浏览器并完成登录的函数，可指定 profile 目录
  const dir = profileDir || SCAN_PROFILE; // 未指定时使用扫描专用 profile
  fs.mkdirSync(dir, { recursive: true }); // 确保使用的 profile 目录存在
  try { fs.unlinkSync(path.join(dir, 'DevToolsActivePort')); } catch (e) {} // 删除旧的调试端口文件避免误读
  const exe = findChrome(); // 获取浏览器可执行文件路径
  const proc = spawn(exe, [ // 启动浏览器子进程
    '--remote-debugging-port=0', // 让浏览器随机分配调试端口
    `--user-data-dir=${dir}`, // 使用指定的 profile 目录
    '--no-first-run', // 跳过首次运行向导
    '--no-default-browser-check', // 跳过默认浏览器检查
    '--disable-extensions', // 禁用扩展减少干扰
    '--disable-blink-features=AutomationControlled', // 降低自动化特征
    '--window-size=1280,900', // 设置窗口大小
    '--new-window', // 强制新开窗口
    url // 打开目标网站
  ], { stdio: 'ignore', detached: false }); // 子进程配置
  const port = await waitPort(dir); // 等待调试端口就绪
  const cdp = await connectPage(port); // 连接页面调试目标
  await waitLogin(cdp, waitSec); // 等待人工登录完成
  return { proc, cdp }; // 返回进程和 CDP 客户端
} // 浏览器启动函数结束
const DOM_UTIL_JS = ` // 定义页面元素工具脚本
const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }; // 定义可见元素判断函数
const sel = (el) => { // 定义生成稳定 CSS 选择器的函数
  if (!el || el.nodeType !== 1) return ''; // 元素无效时返回空字符串
  if (el.id && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) return '#' + CSS.escape(el.id); // 唯一 id 优先
  const parts = []; // 初始化选择器路径
  let node = el; // 从当前元素向上遍历
  while (node && node !== document.body) { // 遍历到 body 前停止
    const tag = node.tagName.toLowerCase(); // 取得标签名
    const cls = (typeof node.className === 'string' ? node.className : '').trim().split(/\\s+/).filter(Boolean).slice(0, 3); // 取前三个类名
    const base = tag + (cls.length ? '.' + cls.map(CSS.escape).join('.') : ''); // 构造当前层级选择器
    const peers = Array.from(node.parentElement ? node.parentElement.children : []).filter((x) => x.tagName.toLowerCase() === tag); // 取得同级同标签元素
    const same = peers.filter((x) => (typeof x.className === 'string' ? x.className : '').trim().split(/\\s+/).filter(Boolean).slice(0, 3).join('.') === cls.join('.')); // 筛选同类名元素
    if (same.length === 1) { parts.unshift(base); break; } // 当前层级唯一时结束遍历
    parts.unshift(base + ':nth-of-type(' + (same.indexOf(node) + 1) + ')'); // 不唯一时追加序号
    node = node.parentElement; // 继续向上遍历
  } // 遍历结束
  return parts.join(' > '); // 返回完整选择器
}; // 选择器函数结束
`; // 工具脚本结束
const SNAPSHOT_JS = `(() => { ${DOM_UTIL_JS} // 定义发送前 DOM 快照脚本
const snap = {}; // 初始化文本快照
const els = Array.from(document.querySelectorAll('div,p,li,section,article')).filter(vis).filter((e) => (e.innerText || '').trim().length > 2); // 收集有文本的可见块
for (const e of els) { const key = sel(e); if (!key || snap[key]) continue; snap[key] = (e.innerText || '').trim().slice(0, 500); } // 记录每个块的文本
window.__scanSnapshot = snap; // 保存到页面全局供发送后比对
return Object.keys(snap).length; // 返回快照条目数
})()`; // 快照脚本结束
const LEARN_JS = (text) => `(() => { ${DOM_UTIL_JS} // 定义发送后学习脚本
const probeText = ${JSON.stringify(text)}; // 写入本次校准文本
const snap = window.__scanSnapshot || {}; // 读取发送前快照
const els = Array.from(document.querySelectorAll('div,p,li,section,article')).filter(vis).filter((e) => (e.innerText || '').trim().length > 2); // 重新收集可见文本块
const userEls = els.filter((e) => (e.innerText || '').includes(probeText)).sort((a, b) => (a.innerText || '').length - (b.innerText || '').length); // 找到包含校准文本的最小节点
const userEl = userEls[0] || null; // 取最小的用户消息节点
const fresh = els.filter((e) => { const key = sel(e); const t = (e.innerText || '').trim().slice(0, 500); return t.length > 10 && snap[key] !== t && (!userEl || !userEl.contains(e)); }).sort((a, b) => (a.innerText || '').length - (b.innerText || '').length); // 找出新增且不属于用户消息的块
const aiEl = fresh.find((e) => /ai|bot|assistant|answer|reply|markdown|prose|msg-ai/i.test((e.id || '') + ' ' + (typeof e.className === 'string' ? e.className : ''))) || fresh[0] || null; // 优先选名字像助手回复的新增块
return { user: sel(userEl), assistant: sel(aiEl), answer: sel(aiEl), answerText: aiEl ? (aiEl.innerText || '').trim().slice(0, 500) : '' }; // 返回学习到的选择器
})()`; // 学习脚本结束
const MODEL_SCAN_JS = `(() => { ${DOM_UTIL_JS} // 定义模型菜单探测脚本
const btn = Array.from(document.querySelectorAll('button,[role="button"],[class*="model"],[class*="select"]')).filter(vis).find((e) => /model|模型/i.test((e.id || '') + ' ' + (typeof e.className === 'string' ? e.className : '') + ' ' + (e.innerText || '')) && !/layout-menu|side-menu/i.test((typeof e.className === 'string' ? e.className : ''))); // 查找模型切换按钮并排除侧边栏菜单
if (btn) btn.click(); // 打开模型菜单
const items = Array.from(document.querySelectorAll('[role="menuitemradio"],[data-value],[class*="menu-item"],[class*="option"],li')).filter(vis).filter((e) => !/layout-menu|side-menu|recommend/i.test((typeof e.className === 'string' ? e.className : ''))).map((e) => { const title = e.getAttribute('title') || (e.querySelector('[title]') && e.querySelector('[title]').getAttribute('title')) || ''; const name = (title || (e.querySelector('[class*="title"]') && e.querySelector('[class*="title"]').innerText) || e.innerText || '').replace(/\\s+/g, ' ').trim().replace(/\\s+New$/, '').slice(0, 80); return { id: e.getAttribute('data-value') || '', name: name }; }).filter((x) => x.name && !/^(对话|多模态体验|模型接入|AI 应用|API 管理|历史记录)$/.test(x.name)).slice(0, 10); // 收集真正的模型选项并过滤导航文字
document.body.click(); // 关闭菜单
return items; // 返回模型选项
})()`; // 模型脚本结束
async function probe(cdp, scan) { // 定义发送校准消息并学习选择器的函数
  console.log('将发送一条校准消息，可能消耗网站一次对话额度'); // 提示用户可能消耗额度
  const probeText = 'SCAN_PROBE_' + Date.now(); // 生成带时间戳的校准文本避免误判历史消息
  const inputSel = scan.input || 'textarea'; // 取得输入框选择器或兜底标签
  const sendSel = scan.send || 'button'; // 取得发送按钮选择器或兜底标签
  await cdp.eval(SNAPSHOT_JS); // 保存发送前的 DOM 文本快照
  const fallbackFill = `(() => { const el = document.querySelector(${JSON.stringify(inputSel)}); if (!el) return false; el.focus(); const tag = el.tagName.toLowerCase(); const proto = tag === 'textarea' ? HTMLTextAreaElement.prototype : tag === 'input' ? HTMLInputElement.prototype : null; const setter = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : null; if (setter && setter.set) setter.set.call(el, ${JSON.stringify(probeText)}); else if ('value' in el) el.value = ${JSON.stringify(probeText)}; if (el.isContentEditable) el.textContent = ${JSON.stringify(probeText)}; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`; // 构造未命中规则时的默认填值表达式
  const fillJs = scan.fillTemplate ? scan.fillTemplate.replace('__TEXT__', JSON.stringify(probeText)) : fallbackFill; // 优先使用适配库提供的真实输入模板
  const filled = await cdp.eval(fillJs); // 在页面中填入校准文本
  if (!filled) { console.warn('校准失败：找不到可填写的输入框'); return; } // 输入框不可用时结束校准
  await sleep(500); // 等待框架更新输入状态，避免按钮仍处于禁用
  const fallbackSend = `(() => { const el = document.querySelector(${JSON.stringify(sendSel)}); if (el && !el.disabled) { el.click(); return true; } return false; })()`; // 构造未命中规则时的默认发送表达式
  const sendJs = scan.adapterExprs && scan.adapterExprs.send ? scan.adapterExprs.send : fallbackSend; // 优先使用适配库提供的发送表达式
  let clicked = false; // 初始化发送点击结果
  for (let i = 0; i < 5 && !clicked; i++) { // 发送按钮状态异步更新时最多重试五次
    try { clicked = !!(await cdp.eval(sendJs)); } catch (e) { clicked = false; } // 求值失败时继续重试
    if (!clicked) await sleep(300); // 未点击成功时短暂等待
  } // 发送重试结束
  console.log('校准输入结果=' + !!filled + '，发送点击结果=' + !!clicked); // 输出输入与发送诊断信息
  if (!clicked) { // 按钮不可用时改用回车发送
    await cdp.eval(`(() => { const el = document.querySelector(${JSON.stringify(inputSel)}); if (!el) return false; el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true })); return true; })()`); // 补发回车事件
  } // 回车兜底结束
  const deadline = Date.now() + 60000; // 设置六十秒等待截止时间
  const adapterAnswer = scan.adapterExprs && scan.adapterExprs.answer ? scan.adapterExprs.answer : ''; // 取得适配库提供的回复表达式
  let lastAdapterText = ''; // 记录最后一次适配表达式取到的文本
  let learned = null; // 保存学习到的选择器
  while (Date.now() < deadline) { // 循环等待回复出现
    learned = await cdp.eval(LEARN_JS(probeText)); // 对比发送前后 DOM 学习消息容器
    if (adapterAnswer) { // 命中适配规则时只用已验证表达式判断回复是否出现
      let adapterText = ''; // 初始化适配表达式取到的回复文本
      try { adapterText = String(await cdp.eval(adapterAnswer) || '').trim(); } catch (e) { adapterText = ''; } // 求值失败时按空文本处理
      lastAdapterText = adapterText; // 保存本次文本便于超时诊断
      if (adapterText && adapterText !== probeText && adapterText.length > probeText.length + 10) { // 适配表达式拿到有实质内容的回复时结束等待，允许模型引用探针字符串
        scan.answerText = adapterText; // 保存适配表达式取到的回复文本
        break; // 跳出等待循环
      } // 回复判断结束
    } else if (learned && learned.answerText && learned.answerText !== probeText) { // 没有适配规则时才用通用学习结果
      break; // 通用学习找到真实回复时结束等待
    } // 等待判断结束
    await sleep(1000); // 每秒重试一次
  } // 等待循环结束
  if (learned && learned.answerText && learned.answerText !== probeText) { // 校准成功时覆盖启发式选择器
    if (learned.user) scan.user = learned.user; // 覆盖用户消息选择器
    if (learned.assistant) scan.assistant = learned.assistant; // 覆盖助手消息选择器
    if (learned.answer) scan.answer = learned.answer; // 覆盖回复提取选择器
    scan.answerText = learned.answerText; // 保存校准得到的回复文本
    scan.probeText = probeText; // 记录校准文本便于诊断
  } else { console.warn('校准超时，回复选择器仍使用启发式结果；本次学习文本=' + String((learned && learned.answerText) || '').slice(0, 120) + '；适配文本=' + String(lastAdapterText).slice(0, 120)); } // 校准失败时输出学习文本与适配文本便于诊断
  try { // 尝试探测模型菜单
    const models = await cdp.eval(MODEL_SCAN_JS); // 执行模型菜单探测
    if (Array.isArray(models) && models.length) { // 找到菜单项时生成模型列表
      const list = []; // 初始化模型列表
      const seen = new Set(); // 去重集合
      for (const m of models) { // 遍历菜单项
        const id = String(m.id || m.name || '').replace(/\\s+/g, '-').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40); // 生成合法模型 id
        if (!id || seen.has(id)) continue; // 跳过无效与重复项
        seen.add(id); // 记录已添加
        list.push({ id: id, name: m.name || id }); // 追加模型
      } // 遍历结束
      if (list.length) scan.models = list; // 有可用模型时覆盖默认模型
    } // 模型列表处理结束
  } catch (e) { /* 模型菜单探测失败时保留默认模型 */ } // 模型探测异常处理
} // 校准函数结束
function siteFile(opts, scan) { // 定义生成站点配置文件内容的函数
  const inputSel = scan.input || 'textarea'; // 取得输入框选择器
  const sendSel = scan.send || 'button'; // 取得发送按钮选择器
  const userSel = scan.user || 'div'; // 取得用户消息选择器
  const botSel = scan.assistant || 'div'; // 取得助手消息选择器
  const answerSel = scan.answer || botSel; // 取得回复提取选择器
  const genSel = scan.generating || '[class*="loading"]'; // 取得生成中指示器选择器
  const fillExpr = `(() => { const el = document.querySelector(${JSON.stringify(inputSel)}); if (!el) return false; el.focus(); const tag = el.tagName.toLowerCase(); const proto = tag === 'textarea' ? HTMLTextAreaElement.prototype : tag === 'input' ? HTMLInputElement.prototype : null; const setter = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : null; if (setter && setter.set) setter.set.call(el, \${JSON.stringify(text)}); else if ('value' in el) el.value = \${JSON.stringify(text)}; if (el.isContentEditable) el.textContent = \${JSON.stringify(text)}; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`; // 构造填入问题文本的表达式，兼容 contenteditable 元素
  const answerExpr = `(() => { const els = document.querySelectorAll(${JSON.stringify(answerSel)}); const node = els[els.length - 1]; if (!node) return ''; const walk = (n, out) => { if (!n) return; if (n.nodeType === 3) { out.push(n.textContent); return; } if (n.nodeType !== 1) return; const tag = n.tagName.toLowerCase(); if (tag === 'pre') { out.push('\\\\n' + (n.textContent || '') + '\\\\n'); return; } for (const c of n.childNodes) walk(c, out); if (['p','div','li','br','h1','h2','h3'].includes(tag)) out.push('\\\\n'); }; const out = []; walk(node, out); return out.join('').trim(); })()`; // 构造提取回复文本的表达式
  const lines = []; // 初始化生成文件行数组
  lines.push(`module.exports = { // 导出自动生成的站点驱动配置对象`); // 添加导出语句
  lines.push(`id: ${JSON.stringify(opts.id)}, // 站点标识，需与 config.json 的 Site 保持一致`); // 添加站点标识
  lines.push(`url: ${JSON.stringify(scan.url)}, // 登录后实际停留的聊天页面地址`); // 添加聊天地址
  lines.push(`hostMatch: ${JSON.stringify(scan.host)}, // 用于判断当前页面是否仍在本站点`); // 添加域名匹配
  lines.push(`loginError: '未登录，请先访问 /login 完成人工登录', // 未登录时返回给客户端的提示`); // 添加登录错误提示
  lines.push(`readyError: '聊天页面未就绪，请检查驱动选择器', // 等待输入框超时时的提示`); // 添加就绪错误提示
  lines.push(`exprs: { // 开始定义页面探测与操作表达式`,); // 添加表达式对象开头
  lines.push(`state: ${JSON.stringify(STATE_JS())}, // 探测当前地址、登录态和输入框是否可见`); // 添加状态探测表达式
  lines.push(`input: \`(() => { const el = document.querySelector(${JSON.stringify(inputSel)}); if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; })()\`, // 判断输入框是否可见`); // 添加输入框判断表达式
  lines.push(`fill: (text) => \`${fillExpr}\`, // 把问题文本填入输入框并触发输入事件`); // 添加填入表达式
  lines.push(`send: \`(() => { const input = document.querySelector(${JSON.stringify(inputSel)}); const el = document.querySelector(${JSON.stringify(sendSel)}); if (el && !el.disabled) { el.click(); return true; } if (!input) return false; input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true })); return true; })()\`, // 点击发送按钮，按钮不可用时补发回车事件`); // 添加带回车兜底的发送表达式
  lines.push(`userCount: \`document.querySelectorAll(${JSON.stringify(userSel)}).length\`, // 统计已发送的用户消息数量`); // 添加用户消息计数
  lines.push(`assistantCount: \`document.querySelectorAll(${JSON.stringify(botSel)}).length\`, // 统计助手回复消息数量`); // 添加助手消息计数
  lines.push(`generating: \`(() => { const els = document.querySelectorAll(${JSON.stringify(genSel)}); for (const el of els) { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); if (r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0') return true; } return false; })()\`, // 判断是否存在可见的生成中标记`); // 添加更稳健的生成判断表达式
  lines.push(`answer: \`${answerExpr}\`, // 提取最后一条助手回复的文本内容`); // 添加回复提取表达式
  if (scan.newChat) lines.push(`newChat: \`(() => { const el = document.querySelector(${JSON.stringify(scan.newChat)}); if (!el) return false; el.click(); return true; })()\`, // 点击新建对话按钮`); // 添加新对话表达式
  for (const [key, value] of Object.entries(scan.adapterExprs || {})) { // 遍历适配库提供的表达式覆盖项
    lines.push(`${key}: ${JSON.stringify(value)}, // 来自站点适配规则库的已验证表达式`); // 写入覆盖表达式，后面的定义会覆盖前面的默认表达式
  } // 表达式覆盖写入结束
  lines.push(`}, // 表达式对象结束`); // 添加表达式对象结尾
  if (scan.fillTemplate) lines.push(`fillTemplate: ${JSON.stringify(scan.fillTemplate)}, // 来自站点适配规则库的真实输入模板`); // 写入输入模板，驱动运行时优先使用
  if (scan.account) lines.push(`account: ${JSON.stringify(scan.account)}, // 来自站点适配规则库的账号探测表达式`); // 写入账号探测表达式，登录成功后用于回填账号
  const models = Array.isArray(scan.models) && scan.models.length ? scan.models : [{ id: opts.model, name: '默认模型' }]; // 使用探测到的模型列表，没有则退回默认模型
  lines.push(`models: ${JSON.stringify(models)}, // 对外暴露的模型列表`); // 添加模型列表
  const modelControls = Array.isArray(scan.modelControls) && scan.modelControls.length ? scan.modelControls : (scan.modelControl ? [scan.modelControl] : []); // 汇总所有页面可用的模型控件选择器
  const modelOptions = Array.isArray(scan.modelOptions) && scan.modelOptions.length ? scan.modelOptions : (scan.modelOption ? [scan.modelOption] : []); // 汇总所有页面可用的模型选项选择器
  if (models.length > 1 && modelControls.length && modelOptions.length) { // 适配库提供模型控件时使用专用切换方法
    lines.push(`async applyModel(ctx, model) { // 定义站内模型切换方法`); // 添加方法开头
    lines.push(`  const all = ${JSON.stringify(models)}; // 写入已验证模型列表`); // 添加模型列表常量
    lines.push(`  const target = model === 'default' ? all[0] : (all.find((m) => m.id === model || m.name === model) || all[0]); // 解析目标模型`); // 添加目标模型解析
    lines.push(`  if (!target) return; // 没有目标模型时直接返回`); // 添加空目标保护
    lines.push(`  const controls = ${JSON.stringify(modelControls)}; // 写入首页与聊天页模型控件选择器`); // 添加控件列表
    lines.push(`  for (const control of controls) { // 遍历所有模型控件`); // 添加控件遍历开头
    lines.push(`    if (await ctx.clickSelector(control)) { await ctx.sleep(300); break; } // 点击成功并等待菜单展开后结束遍历`); // 添加点击与等待
    lines.push(`  } // 控件遍历结束`); // 添加控件遍历结尾
    lines.push(`  await ctx.evalJs(\`(() => { const sels = ${JSON.stringify(modelOptions)}; const items = sels.flatMap((s) => Array.from(document.querySelectorAll(s))); const el = items.find((x) => { const title = x.getAttribute('title') || (x.querySelector('[title]') && x.querySelector('[title]').getAttribute('title')) || ''; const text = (x.querySelector('[class*="option-title"]') && x.querySelector('[class*="option-title"]').innerText) || x.innerText || ''; return title === \${JSON.stringify(target.name)} || text.replace(/\\s+New$/, '').trim() === \${JSON.stringify(target.name)} || text.trim() === \${JSON.stringify(target.name)}; }); if (!el) return false; el.click(); return true; })()\`); // 在首页下拉或聊天弹窗中点击目标模型`); // 添加目标点击表达式
    if (scan.modelConfirm) lines.push(`  await ctx.evalJs(\`(() => { const el = document.querySelector(${JSON.stringify(scan.modelConfirm)}); if (!el) return false; el.click(); return true; })()\`); // 点击模型弹窗确认按钮`); // 添加确认按钮表达式
    lines.push(`  await ctx.sleep(300); // 等待切换生效`); // 添加等待
    lines.push(`}, // 模型切换方法结束`); // 添加方法结尾
  } else if (models.length > 1) { // 没有专用模型控件时使用通用切换方法
    lines.push(`async applyModel(ctx, model) { // 定义站内模型切换方法`); // 添加方法开头
    lines.push(`  const target = model === 'default' ? ${JSON.stringify(models[0].id)} : model; // default 映射到第一个模型`); // 添加目标模型解析
    lines.push(`  await ctx.evalJs(\`(() => { const btn = Array.from(document.querySelectorAll('button,[role="button"],[class*="model"]')).find((e) => /model|模型/i.test((e.id || '') + ' ' + (typeof e.className === 'string' ? e.className : '') + ' ' + (e.innerText || ''))); if (btn) btn.click(); const items = Array.from(document.querySelectorAll('[role="menuitemradio"],[data-value],[class*="menu-item"]')); const el = items.find((x) => x.dataset.value === \${JSON.stringify(target)} || (x.innerText || '').includes(target) || (x.getAttribute('data-value') || '').includes(target)); if (!el || /locked/i.test(el.className)) return false; el.click(); return true; })()\`); // 打开菜单并点击目标模型`); // 添加模型切换表达式
    lines.push(`  await ctx.sleep(300); // 等待切换生效`); // 添加等待
    lines.push(`}, // 模型切换方法结束`); // 添加方法结尾
  } // 多模型处理结束
  lines.push(`}; // 配置对象结束`); // 添加配置对象结尾
  return lines; // 返回生成的文件行数组
} // 站点文件生成函数结束
function driverFile(opts) { // 定义生成驱动入口文件内容的函数
  return [ // 返回行数组
    `const { createRuntime } = require('./lib/driver-core.cjs'); // 引入公共运行时，复用 CDP 与 JSON-RPC 逻辑`, // 运行时引入行
    `createRuntime(require('./sites/${opts.id}.cjs')).start(); // 加载生成的站点配置并启动驱动` // 驱动启动行
  ]; // 行数组结束
} // 驱动文件生成函数结束
function writeFiles(opts, scan) { // 定义写入生成文件的函数
  const siteDir = path.join(ROOT, 'cjs', 'sites'); // 计算站点配置目录
  fs.mkdirSync(siteDir, { recursive: true }); // 确保站点配置目录存在
  const sitePath = path.join(siteDir, opts.id + '.cjs'); // 计算站点配置文件路径
  const driverPath = path.join(ROOT, 'cjs', opts.id + '-driver.cjs'); // 计算驱动入口文件路径
  fs.writeFileSync(sitePath, siteFile(opts, scan).join('\n') + '\n'); // 写入站点配置文件
  fs.writeFileSync(driverPath, driverFile(opts).join('\n') + '\n'); // 写入驱动入口文件
  fs.writeFileSync(path.join(siteDir, opts.id + '.scan.json'), JSON.stringify(scan, null, 2) + '\n'); // 写入扫描原始数据便于人工修正
  const distCjs = path.join(ROOT, 'dist', 'cjs'); // 计算发布目录的 cjs 路径
  if (fs.existsSync(distCjs)) { // 仅当发布目录存在时执行同步
    fs.mkdirSync(path.join(distCjs, 'sites'), { recursive: true }); // 确保发布目录的 sites 子目录存在
    fs.copyFileSync(sitePath, path.join(distCjs, 'sites', opts.id + '.cjs')); // 复制站点配置到发布目录
    fs.copyFileSync(driverPath, path.join(distCjs, opts.id + '-driver.cjs')); // 复制驱动入口到发布目录
  } // 同步结束
  console.log(`已生成: ${sitePath}`); // 打印站点配置文件路径
  console.log(`已生成: ${driverPath}`); // 打印驱动入口文件路径
  console.log(`扫描原始数据: ${path.join(siteDir, opts.id + '.scan.json')}`); // 打印扫描数据路径
  console.log('下一步：把 config.json 的 Site 改为 ' + opts.id + '，重启 AIReverseProxy 并访问 /login?site=' + opts.id); // 提示后续操作
  if (!scan.input || !scan.send || !scan.answer) console.warn('警告：部分关键选择器未识别，请根据 .scan.json 手动修正'); // 低置信度时提醒用户
  return { sitePath: sitePath, scanPath: path.join(siteDir, opts.id + '.scan.json') }; // 返回生成文件路径供自验证使用
} // 文件写入函数结束
async function validate(cdp, paths, scan, opts) { // 定义生成驱动后的端到端自验证函数
  delete require.cache[require.resolve(paths.sitePath)]; // 清除旧缓存确保加载刚生成的文件
  const cfg = require(paths.sitePath); // 读取刚生成的站点配置
  let answer = ''; // 保存验证得到的回复
  if (scan.probeText) { // 已发送校准消息时直接复用页面上的回复
    answer = await cdp.eval(cfg.exprs.answer); // 用生成配置提取当前回复
  } else { // 未校准时补发一条自测消息
    const text = 'SELF_TEST_' + Date.now(); // 生成自测文本
    await cdp.eval(cfg.exprs.fill(text)); // 填入自测文本
    await cdp.eval(cfg.exprs.send); // 发送自测文本
    const deadline = Date.now() + 45000; // 设置四十五秒截止时间
    while (Date.now() < deadline) { // 循环等待回复
      answer = await cdp.eval(cfg.exprs.answer); // 提取回复
      if (answer && String(answer).trim() && !String(answer).includes(text)) break; // 拿到有效回复时结束
      await sleep(1000); // 每秒重试
    } // 等待结束
  } // 验证方式结束
  const text = String(answer || '').trim(); // 清理回复文本
  const initial = String(scan.initialAnswerText || '').trim(); // 读取发送前的页面文本
  const stale = initial.length > 20 && text.length > 10 && initial.includes(text.slice(0, 20)); // 回复开头已出现在发送前页面中时视为未产出新回复
  const probeEcho = !!(scan.probeText && text && text.length <= String(scan.probeText).length + 10 && text.includes(scan.probeText)); // 仅当回复几乎只是校准文本回显时才算失败
  const passed = text.length > 0 && !probeEcho && !stale; // 非空、不是单纯校准回显、且不是旧页面文本才算通过
  scan.validation = { ok: passed, answer: text.slice(0, 500), error: passed ? '' : '取到的是发送前的页面文本或未获取有效回复，请确认站点已登录并可发送校准消息' }; // 把验证结果写入扫描数据
  fs.writeFileSync(paths.scanPath, JSON.stringify(scan, null, 2) + '\n'); // 重写扫描原始数据供诊断
  if (passed) console.log('自验证通过：生成的驱动表达式已能获取回复'); // 输出成功提示
  else console.warn('警告：自验证未通过，请查看 .scan.json 的 validation 字段'); // 输出失败提示
  return passed; // 返回验证结果
} // 自验证函数结束
async function main() { // 定义主函数
  const opts = await args(); // 收集命令行参数或交互式输入
  let proc = null; // 保存浏览器进程引用
  try { // 开始尝试执行扫描
    const profileDir = opts.profile ? path.join(ROOT, 'dist', 'data', 'profiles', opts.id + '-' + opts.profile) : SCAN_PROFILE; // 指定账号时复用已登录 profile，否则使用扫描专用 profile
    const launched = await launch(opts.url, opts.wait, profileDir); // 启动浏览器并等待人工登录
    proc = launched.proc; // 保存浏览器进程
    const cdp = launched.cdp; // 取出 CDP 客户端
    const scan = await cdp.eval(SCAN_JS); // 执行页面 DOM 扫描
    if (!scan) throw new Error('页面扫描没有返回结果'); // 结果为空时抛出错误
    const adapter = applyAdaptersToScan(opts.url, opts.id, scan); // 第一次应用站点适配规则，优先修正扫描误判
    if (adapter) console.log('已命中站点适配规则：' + opts.id); // 提示命中了已登记规则
    scan.initialAnswerText = scan.answerText || ''; // 保存发送前的页面文本用于识别虚假的回复
    if (opts.probe) await probe(cdp, scan); // 默认发送校准消息并学习真实选择器
    applyAdaptersToScan(opts.url, opts.id, scan); // 第二次应用规则，防止学习结果覆盖已验证选择器
    const paths = writeFiles(opts, scan); // 生成并同步驱动文件
    await validate(cdp, paths, scan, opts); // 用生成的表达式做端到端自验证
  } finally { // 无论成功失败都执行清理
    if (proc) { try { proc.kill(); } catch (e) {} } // 关闭扫描用的浏览器进程
  } // 清理结束
} // 主函数结束
if (require.main === module) { // 仅作为命令行脚本运行时执行主函数
  main().catch((e) => { console.error('扫描失败: ' + e.message); process.exitCode = 1; }); // 执行主函数并统一处理顶层错误
} // 入口判断结束
module.exports = { Cdp, connectPage, launch, waitPort, SCAN_PROFILE, siteFile, applyAdaptersToScan }; // 导出给页面探测脚本、图形界面与测试复用
