const fs = require('fs');
const path = require('path');
const http = require('http'); // 引入 HTTP 模块 // 下载图片
const https = require('https'); // 引入 HTTPS 模块 // 下载加密图片
const crypto = require('crypto');
const { spawn } = require('child_process');
const { merge: mergeSiteOverrides, FILE: OVERRIDE_FILE, readAll: readOverrides } = require('./site-overrides.cjs'); // 引入站点覆盖配置合并/路径/读取函数 // 热加载与修复写回

const VERSION = '0.2.0'; // 驱动协议版本号
const QUOTA_EXPR = `(() => { /* 默认额度探测表达式 */` + // 开始拼接默认额度探测脚本
  `const t = (document.body && document.body.innerText || '').slice(0, 20000); /* 截取页面文本 */` + // 读取页面可见文本
  `const m = t.match(/(剩余|还可|今日|每日)[^\\n]{0,20}?(\\d+)\\s*(次|条|轮)|(\\d+)\\s*(次|条|轮)[^\\n]{0,10}?(剩余|可用)/); /* 匹配剩余次数 */` + // 正则提取剩余额度
  `const lim = /(已达|达到|超出)[^\\n]{0,10}(上限|限额)|limit reached|rate limit/i.test(t); /* 匹配已达上限 */` + // 正则判断是否触顶
  `return { limited: lim, remaining: m ? Number(m[2] || m[4]) : null, text: m ? m[0] : lim ? '已达上限' : '' }; /* 返回结果 */` + // 返回探测结果
  `})()`; // 结束表达式
const ACCOUNT_EXPR = `(() => { // 定义通用登录账号探测表达式
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }; // 判断元素是否可见
  const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim(); // 清理文本空白
  const els = Array.from(document.querySelectorAll('[class*="user"],[class*="account"],[class*="profile"],[class*="avatar"],[id*="user"],[id*="account"],[id*="profile"]')).filter(vis); // 收集可能包含账号的元素
  for (const el of els) { // 逐个检查候选元素
    const text = clean(el.innerText || el.getAttribute('aria-label') || el.getAttribute('title')); // 提取账号文本
    if (text && text.length <= 30 && !/登录|注册|设置|退出|会员|帮助/.test(text)) return text; // 找到合法账号时返回
  } // 候选检查结束
  return ''; // 没有识别到账号时返回空字符串
})()`; // 账号表达式结束
// 数据目录固定为“程序根目录/data”（driver-core 位于 <root>/cjs/lib）
const BASE = path.join(__dirname, '..', '..', 'data');
// 由网关通过 config RPC 下发；不读取任何环境变量
let chromeOverride = '';
let proxyOverride = '';

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

function encodeFrame(payload, opcode = 0x1) {
  const len = payload.length;
  const mask = crypto.randomBytes(4);
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[1] = 0x80 | len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  header[0] = 0x80 | opcode;
  const body = Buffer.from(payload);
  for (let i = 0; i < body.length; i++) body[i] ^= mask[i % 4];
  return Buffer.concat([header, mask, body]);
}

function makeWs(socket, head) {
  let buf = head && head.length ? Buffer.from(head) : Buffer.alloc(0);
  let frags = [];
  const onMessage = [];
  const onClose = [];

  function dispatch(full) {
    const text = full.toString('utf8');
    for (const fn of onMessage) fn(text);
  }

  function feed() {
    for (;;) {
      if (buf.length < 2) return;
      const b0 = buf[0];
      const b1 = buf[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let off = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        len = Number(buf.readBigUInt64BE(2));
        off = 10;
      }
      const maskLen = masked ? 4 : 0;
      if (buf.length < off + maskLen + len) return;
      let payload = buf.subarray(off + maskLen, off + maskLen + len);
      if (masked) {
        const mask = buf.subarray(off, off + 4);
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
      }
      buf = buf.subarray(off + maskLen + len);
      if (opcode === 0x8) {
        try { socket.end(); } catch (e) { /* closed */ }
        for (const fn of onClose) fn();
        return;
      }
      if (opcode === 0x9) { socket.write(encodeFrame(payload, 0xA)); continue; }
      if (opcode === 0xA) continue;
      if (opcode === 0x0) {
        frags.push(payload);
        if (fin) { const full = Buffer.concat(frags); frags = []; dispatch(full); }
        continue;
      }
      frags = [payload];
      if (fin) { const full = Buffer.concat(frags); frags = []; dispatch(full); }
    }
  }

  socket.on('data', (chunk) => { buf = Buffer.concat([buf, chunk]); feed(); });
  socket.on('close', () => { for (const fn of onClose) fn(); });
  socket.on('error', () => { for (const fn of onClose) fn(); });

  return {
    send(text) { socket.write(encodeFrame(Buffer.from(text, 'utf8'))); },
    close() { try { socket.end(); } catch (e) { /* closed */ } },
    on(event, fn) { if (event === 'message') onMessage.push(fn); else if (event === 'close') onClose.push(fn); },
  };
}

function wsConnect(wsUrl, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const u = new URL(wsUrl);
    const req = http.request({
      host: u.hostname,
      port: u.port || 80,
      path: u.pathname + (u.search || ''),
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64'),
      },
    });
    const timer = setTimeout(() => { req.destroy(); reject(new Error('ws connect timeout')); }, timeoutMs);
    req.on('upgrade', (res, socket, head) => { clearTimeout(timer); resolve(makeWs(socket, head)); });
    req.on('error', (err) => { clearTimeout(timer); reject(err); });
    req.end();
  });
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.seq = 0;
    this.pending = new Map();
    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw); } catch (e) { return; }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || 'cdp error'));
        else resolve(msg.result);
      }
    });
    ws.on('close', () => {
      for (const { reject } of this.pending.values()) reject(new Error('cdp closed'));
      this.pending.clear();
    });
  }

  call(method, params, sessionId) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const msg = { id, method, params: params || {} };
      if (sessionId) msg.sessionId = sessionId;
      this.ws.send(JSON.stringify(msg));
    });
  }
}

function findChrome() {
  if (chromeOverride && fs.existsSync(chromeOverride)) return chromeOverride;
  const candidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ];
  if (process.env.LOCALAPPDATA) {
    candidates.push(path.join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe'));
    candidates.push(path.join(process.env.LOCALAPPDATA, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
  }
  candidates.push('/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  for (const p of candidates) { if (p && fs.existsSync(p)) return p; }
  throw new Error('Chrome/Edge not found; set ChromePath in config.json');
}

function createRuntime(siteConfig) { // 创建驱动运行时，siteConfig 会被用户覆盖配置增强
  const baseSiteConfig = siteConfig; // 保存原始站点配置 // 供热加载重新合并
  let site = mergeSiteOverrides(siteConfig); // 合并 site-overrides.json 中的用户覆盖项 // 可热更新
  const log = (...a) => console.error('[' + site.id + ']', ...a);
  const logErr = (...a) => console.error('[' + site.id + '][err]', ...a);
  let browser = null;
  const streams = new Map();
  let streamSeq = 0;
  const handlers = {};

  function send(obj) {
    try { process.stdout.write(JSON.stringify(obj) + '\n'); } catch (e) { logErr('stdout write failed', e.message); }
  }
  function respond(id, ok, result, error) {
    if (ok) send({ id, ok: true, result });
    else send({ id, ok: false, error: String((error && error.message) || error) });
  }
  function emit(name, payload) { send({ event: name, ...(payload || {}) }); }

  async function launch(profile, headless) {
    const dir = path.join(BASE, 'profiles', site.id + '-' + String(profile || 'default'));
    fs.mkdirSync(dir, { recursive: true });
    for (const f of ['DevToolsActivePort', 'SingletonLock', 'SingletonCookie', 'SingletonSocket']) {
      try { fs.rmSync(path.join(dir, f), { force: true, recursive: true }); } catch (e) { /* ignore */ }
    }
    // 启动前清掉上次运行留下的可再生遥测与着色器缓存，控制项目体积；
    // 只删缓存类文件，绝不碰 Cookie、Local Storage、IndexedDB 等登录态
    for (const f of ['BrowserMetrics-spare.pma', 'BrowserMetrics', 'Crashpad', 'ShaderCache', 'GrShaderCache', 'GPUPersistentCache']) {
      try { fs.rmSync(path.join(dir, f), { force: true, recursive: true }); } catch (e) { /* ignore */ }
    }
    const exe = findChrome();
    // 把 HTTP/媒体磁盘缓存挪出项目目录，落到系统临时区，避免每次运行都把项目撑大；
    // 登录态（Cookie、Local Storage、IndexedDB）仍留在 user-data-dir 内不受影响
    const cacheDir = path.join(require('os').tmpdir(), 'AIReverseProxy-cache', site.id + '-' + String(profile || 'default'));
    fs.mkdirSync(cacheDir, { recursive: true });
    const args = [
      `--user-data-dir=${dir}`,
      `--disk-cache-dir=${cacheDir}`,
      '--disk-cache-size=10485760',
      '--media-cache-size=10485760',
      '--remote-debugging-port=0',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-component-update',
      '--disable-background-networking',
      '--disable-blink-features=AutomationControlled',
      '--disable-gpu',
      '--no-sandbox',
      '--window-size=1280,900',
      'about:blank',
    ];
    if (proxyOverride) args.unshift('--proxy-server=' + proxyOverride);
    if (headless) args.unshift('--headless=new');
    log('launching', exe, 'headless=' + !!headless, 'profile=' + profile);
    // 用 Electron 兜底跑驱动时当前进程带着 ELECTRON_RUN_AS_NODE=1；
    // 这个变量绝不能漏给浏览器，否则某些 Chromium 变体会误判启动模式，先剔除再 spawn
    const childEnv = Object.assign({}, process.env);
    delete childEnv.ELECTRON_RUN_AS_NODE;
    const child = spawn(exe, args, { stdio: 'ignore', env: childEnv });
    child.on('exit', (code) => { log('browser exited', code); if (browser && browser.child === child) browser = null; });

    const portFile = path.join(dir, 'DevToolsActivePort');
    let port = 0;
    for (let i = 0; i < 125 && !port; i++) {
      try {
        if (fs.existsSync(portFile)) {
          const lines = fs.readFileSync(portFile, 'utf8').split(/\r?\n/);
          port = parseInt(lines[0], 10) || 0;
        }
      } catch (e) { /* retry */ }
      if (!port) await sleep(200);
    }
    if (!port) { try { child.kill(); } catch (e) { /* ignore */ } throw new Error('browser did not expose DevTools port'); }

    const version = await getJson(`http://127.0.0.1:${port}/json/version`);
    const ws = await wsConnect(version.webSocketDebuggerUrl);
    const cdp = new Cdp(ws);
    const target = await cdp.call('Target.createTarget', { url: 'about:blank' });
    const attached = await cdp.call('Target.attachToTarget', { targetId: target.targetId, flatten: true });
    const sessionId = attached.sessionId;
    await cdp.call('Page.enable', {}, sessionId);
    await cdp.call('Runtime.enable', {}, sessionId);
    browser = { child, cdp, sessionId, profile, headless: !!headless };
    log('cdp connected', version.Browser || '');
  }

  async function closeBrowser() {
    if (!browser) return;
    if (browser.attached) {
      try { browser.cdp.ws.close(); } catch (e) { /* ignore */ }
      browser = null;
      return;
    }
    const child = browser.child;
    try { await browser.cdp.call('Browser.close'); } catch (e) { /* ignore */ }
    await sleep(300);
    try { child.kill(); } catch (e) { /* ignore */ }
    browser = null;
  }

  async function ensureBrowser(profile, headless) {
    if (browser && browser.attached) return;
    if (browser && browser.profile === profile && browser.headless === !!headless) return;
    if (browser) await closeBrowser();
    await launch(profile, headless);
  }

  async function evalJs(expression) {
    if (!browser) throw new Error('browser not running');
    const r = await browser.cdp.call('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    }, browser.sessionId);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text || 'evaluate failed');
    return r.result ? r.result.value : undefined;
  }

  async function clickSelector(selector) { // 定义用 CDP 真实鼠标点击元素的方法，兼容只响应真实指针事件的站点控件
    if (!browser) throw new Error('browser not running'); // 浏览器未启动时直接报错
    const rect = await evalJs(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, width: r.width, height: r.height }; })()`); // 取得目标元素中心坐标
    if (!rect || !rect.width || !rect.height) return false; // 元素不可见时返回失败
    const opt = { x: rect.x, y: rect.y, button: 'left', clickCount: 1 }; // 构造鼠标点击参数
    await browser.cdp.call('Input.dispatchMouseEvent', { type: 'mousePressed', ...opt }, browser.sessionId); // 发送鼠标按下事件
    await browser.cdp.call('Input.dispatchMouseEvent', { type: 'mouseReleased', ...opt }, browser.sessionId); // 发送鼠标抬起事件
    return true; // 返回点击成功
  } // 真实点击方法结束

  async function navigate(url) {
    await browser.cdp.call('Page.navigate', { url }, browser.sessionId);
    const start = Date.now();
    while (Date.now() - start < 30000) {
      try { if ((await evalJs('document.readyState')) === 'complete') return; } catch (e) { /* loading */ }
      await sleep(300);
    }
  }

  async function ensurePage() {
    let href = '';
    try { href = await evalJs('location.href'); } catch (e) { /* blank page */ }
    if (!href.startsWith('http') || !href.includes(site.hostMatch)) await navigate(site.url);
  }

  let E = site.exprs; // 站点表达式集合 // 可热更新（let 以便重载后闭包同步）

  // 站点没配弹窗规则时的通用兜底：首次登录常见的协议/引导弹窗会盖住输入框和发送按钮，
  // 按钮文本只认白名单，避免误点“新建对话”之类真正有副作用的按钮。
  const GENERIC_MODAL_JS = `(() => {
    const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"],.t-dialog,.t-dialog__modal,[class*="modal"],[class*="dialog"]')).filter(vis);
    if (!dialogs.length) return false;
    const ok = /^(同意|同意并继续|我已阅读并同意|我知道了|知道了|知道了，开始|开始使用|开始对话|跳过|暂不|关闭|×|Close|Agree|Got it)$/;
    for (const d of dialogs) {
      const btns = Array.from(d.querySelectorAll('button,[role="button"],[class*="btn"]')).filter(vis);
      const hit = btns.find((b) => ok.test((b.innerText || b.getAttribute('aria-label') || '').trim()));
      if (hit) { hit.click(); return true; }
    }
    return false;
  })()`;
  let lastGenericModal = 0; // 记录上次通用清弹窗时间，避免同一轮里反复点击
  async function settleModal() {
    if (E.modal && E.dismiss) {
      const visible = await evalJs(E.modal).catch(() => false);
      if (visible) {
        await evalJs(E.dismiss).catch(() => false);
        await sleep(600);
        return true;
      }
    }
    if (Date.now() - lastGenericModal > 5000) {
      const closed = await evalJs(GENERIC_MODAL_JS).catch(() => false);
      if (closed) {
        lastGenericModal = Date.now();
        log('closed generic modal');
        await sleep(600);
        return true;
      }
    }
    return false;
  }

  async function waitInput(timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const st = await evalJs(E.state);
      if (st.needsLogin) throw new Error(site.loginError || 'login required: open /login and sign in');
      if (await settleModal()) continue;
      if (await evalJs(E.input)) return st;
      await sleep(500);
    }
    throw new Error(site.readyError || 'chat page not ready');
  }

  async function prepare() {
    const ctx = { evalJs, sleep, log, site, settleModal, navigate, clickSelector };
    if (site.prepare) return site.prepare(ctx);
    return waitInput(60000);
  }

  async function resetChat() {
    if (E.newChat) {
      const clicked = await evalJs(E.newChat).catch(() => false);
      if (clicked) { await sleep(1200); return; }
    }
    await navigate(site.url);
    await sleep(1200);
  }

  async function pressEnter() {
    if (!browser) return;
    const base = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
    for (const type of ['keyDown', 'char', 'keyUp']) {
      const ev = { ...base, type };
      if (type === 'char') ev.text = '\r';
      try { await browser.cdp.call('Input.dispatchKeyEvent', ev, browser.sessionId); } catch (e) { /* ignore */ }
    }
  }

  // 通用发送兜底：站点配置的 send 表达式失效时，按类名/aria-label 里带 send 语义的元素再找一遍，
  // 只点没有 disabled 痕迹的那一个，避免点到灰掉的按钮。
  const SEND_FALLBACK = `(() => {
    const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const cls = (e) => (typeof e.className === 'string' ? e.className : '');
    const cands = Array.from(document.querySelectorAll('button,[role="button"],[class*="send"],[class*="submit"],[aria-label*="发送"],[title*="发送"]')).filter(vis);
    const btn = cands.find((e) => {
      const meta = (e.id || '') + ' ' + cls(e) + ' ' + (e.getAttribute('aria-label') || '') + ' ' + (e.title || '') + ' ' + (e.innerText || '');
      if (!/send|submit|发送/i.test(meta)) return false;
      if (/disabled|--disabled|is-disabled/i.test(cls(e)) || e.disabled === true) return false;
      return true;
    });
    if (!btn) return false;
    btn.click();
    return true;
  })()`;
  // 读取“是否已发送”的三个信号：用户消息数、助手消息数、生成中标记。
  // 任一为新都能证明消息进了会话，避免只靠一个会随站点改版失效的选择器。
  async function readSendState() {
    const user = await evalJs(E.userCount).catch(() => 0);
    const assistant = E.assistantCount ? await evalJs(E.assistantCount).catch(() => 0) : 0;
    const generating = E.generating ? await evalJs(E.generating).catch(() => false) : false;
    return { user, assistant, generating };
  }
  async function sendQuestion(question) {
    const before = await evalJs(E.userCount);
    // 同时记录助手侧计数：部分站点改版后用户消息节点的类名会变，只看 userCount 会误判成“没发出去”从而重复发送
    const beforeAssistant = E.assistantCount ? await evalJs(E.assistantCount).catch(() => 0) : 0;
    log('send attempt baseline userCount=' + before + ' assistantCount=' + beforeAssistant);
    for (let i = 0; i < 3; i++) {
      await settleModal();
      let filled = false;
      if (site.cdpInput && E.focus) {
        const rect = E.rect ? await evalJs(E.rect).catch(() => null) : null;
        if (rect && rect.x && rect.y) {
          await browser.cdp.call('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 }, browser.sessionId);
          await browser.cdp.call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 }, browser.sessionId);
          await sleep(200);
        }
        filled = await evalJs(E.focus);
        await sleep(150);
        try {
          await browser.cdp.call('Input.insertText', { text: question }, browser.sessionId);
          filled = true;
        } catch (e) { filled = false; }
      }
      if (!filled && site.fillTemplate) { // 优先使用覆盖配置中的输入模板
        try { filled = await evalJs(site.fillTemplate.replace('__TEXT__', JSON.stringify(question))); } catch (e) { filled = false; } // 模板求值失败时继续兜底
      } // 输入模板结束
      if (!filled) filled = await evalJs(E.fill(question)); // 默认使用站点配置的填值函数
      await sleep(300);
      // 受控组件（如 TDesign）要等输入事件回流后才会移除按钮的 disabled 类，这里轮询最多 3 秒再点
      let sent = false;
      for (let w = 0; w < 12 && !sent; w++) {
        sent = await evalJs(E.send).catch(() => false);
        if (!sent) await sleep(250);
      }
      if (!sent) sent = await evalJs(SEND_FALLBACK).catch(() => false); // 站点表达式失效时用通用兜底
      await sleep(800);
      let state = await readSendState();
      const done = () => state.user > before || state.assistant > beforeAssistant || state.generating;
      if (!done()) {
        await pressEnter();
        await sleep(900);
        state = await readSendState();
      }
      if (await settleModal()) { await sleep(700); continue; }
      // 首次对话会从首页跳到会话地址，给最多 6 秒等信号出现，避免页面还没渲染就判失败
      for (let k = 0; k < 12 && !done(); k++) {
        await sleep(500);
        state = await readSendState();
      }
      log('send attempt ' + (i + 1) + ' filled=' + filled + ' clicked=' + sent + ' userCount=' + state.user + ' assistantCount=' + state.assistant + ' generating=' + state.generating);
      // 任一信号成立都算发出去：用户消息变多、助手回复变多、或页面已在生成中
      if (done()) return;
      if (E.sent) {
        for (let k = 0; k < 10; k++) {
          if (await evalJs(E.sent).catch(() => false)) {
            log('send attempt ' + (i + 1) + ' confirmed via sentinel');
            return;
          }
          await sleep(500);
        }
      }
      await sleep(500);
    }
    // 失败时把现场写进错误信息：用户截图这一行就能定位是没填进去、按钮点不动，还是登录态掉了
    const diag = {
      hasInput: await evalJs(E.input).catch(() => 'unknown'),
      url: await evalJs('location.href').catch(() => ''),
      text: await evalJs('(document.body && document.body.innerText || "").replace(/\\s+/g," ").slice(0,160)').catch(() => ''),
    };
    throw new Error('failed to send message [' + JSON.stringify(diag) + ']');
  }

  // 下载远程图片为 Buffer（支持 http/https），供多模态注入使用 // 下载说明
  function downloadBuffer(url) { // 定义下载函数 // 返回 Buffer
    return new Promise((resolve, reject) => { // 创建 Promise // 异步
      const mod = String(url).startsWith('https') ? https : http; // 按协议选模块 // http/https
      mod.get(url, (res) => { // 发起 GET // 取响应
        const chunks = []; // 数据块缓冲 // 收集
        res.on('data', (c) => chunks.push(c)); // 收集数据块 // 流式
        res.on('end', () => resolve(Buffer.concat(chunks))); // 结束拼接 // 返回
      }).on('error', reject); // 错误拒绝 // 容错
    }); // Promise 结束
  } // 下载函数结束

  // 多模态图片注入：把图片写入临时文件，经 CDP 文件通道塞进页面附件 input（尽力而为，站点相关） // 注入说明
  async function injectImages(images) { // 定义图片注入 // 无返回
    if (!Array.isArray(images) || !images.length || !browser) return; // 无图片或无浏览器跳过 // 防御
    for (const url of images) { // 遍历图片 // 逐张
      let tmp = ''; // 临时文件路径 // 占位
      try { // 尝试注入 // 容错
        let buf; // 图片字节 // 占位
        if (String(url).startsWith('data:')) { // base64 data URL // 分支
          buf = Buffer.from(String(url).split(',')[1] || '', 'base64'); // 解码 base64 // 取字节
        } else { // 远程链接 // 分支
          buf = await downloadBuffer(String(url)); // 下载图片 // 取字节
        } // 分支结束
        fs.mkdirSync(BASE, { recursive: true }); // 确保数据目录 // 存在
        tmp = path.join(BASE, 'tmp-img-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.png'); // 生成临时文件名 // 唯一
        fs.writeFileSync(tmp, buf); // 写入临时文件 // 落盘
        const doc = await browser.cdp.call('DOM.getDocument', {}, browser.sessionId); // 取文档根 // CDP
        const node = await browser.cdp.call('DOM.querySelector', { nodeId: doc.root.nodeId, selector: 'input[type="file"]' }, browser.sessionId); // 定位文件 input // CDP
        if (node && node.nodeId) { // 找到文件 input // 判断
          await browser.cdp.call('DOM.setFileInputFiles', { files: [tmp], nodeId: node.nodeId }, browser.sessionId); // 塞入文件 // 触发上传
          log('image injected via file input'); // 记录注入 // 日志
          await sleep(1800); // 等待上传完成 // 留时间
        } else { // 没有文件 input // 分支
          log('no file input found, image skipped'); // 记录跳过 // 日志
        } // 分支结束
      } catch (e) { log('image inject failed', e.message || e); } // 注入失败容错 // 不阻断
      finally { if (tmp) { try { fs.unlinkSync(tmp); } catch (e) { /* ignore */ } } } // 清理临时文件 // 防残留
    } // 遍历结束
  } // 图片注入结束

  function cleanText(text) {
    return String(text || '')
      .replace(/<think>[\s\S]*?<\/think>\n?/gi, '')
      .replace(/^Thinking[^\n]*\n?/gim, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function parseToolCalls(text, tools) {
    if (!Array.isArray(tools) || !tools.length) return [];
    const fenced = String(text).match(/```tool_call\s*([\s\S]*?)```/i);
    const bare = String(text).match(/^tool_call\s*\n([\s\S]+)$/i);
    const body = fenced ? fenced[1] : (bare ? bare[1] : '');
    if (!body.trim()) return [];
    try {
      const parsed = JSON.parse(body.trim());
      const name = parsed.name || parsed.tool || parsed.function;
      if (!name) return [];
      return [{ type: 'tool_call', name, args: parsed.args || parsed.arguments || {} }];
    } catch (e) {
      return [];
    }
  }

  // 自适应修复：通用输入框探测脚本，返回可见输入框与发送按钮的选择器线索 // 修复探测说明
  const REPAIR_SCAN_JS = `(() => { // 开始修复探测脚本
    const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }; // 可见性判断 // 过滤隐藏
    const inputs = Array.from(document.querySelectorAll('textarea,[contenteditable="true"],input[type="text"]')).filter(vis); // 收集可见输入框 // 候选
    const cls = (e) => (typeof e.className === 'string' ? e.className : ''); // 取类名字符串 // 兼容 SVG
    const btns = Array.from(document.querySelectorAll('button,[role="button"]')).filter(vis); // 收集可见按钮 // 候选
    const send = btns.find((b) => /send|submit|发送/i.test((b.id||'')+' '+cls(b)+' '+(b.getAttribute('aria-label')||'')+' '+(b.title||'')+' '+(b.innerText||'')) && !/disabled/i.test(cls(b)) && b.disabled !== true); // 找发送语义按钮 // 排除禁用
    return { hasInput: inputs.length > 0, inputTag: inputs.length ? inputs[inputs.length-1].tagName.toLowerCase() : '', hasSend: !!send }; // 返回探测线索 // 供写回
  })()`; // 修复探测脚本结束
  // 自适应修复：通用填值模板（__TEXT__ 占位），兼容 textarea/input 与 contenteditable // 填值模板说明
  const REPAIR_FILL_TEMPLATE = `(() => { // 开始通用填值脚本
    const el = document.querySelector('textarea,[contenteditable="true"],input[type="text"]'); // 定位输入框 // 通用选择
    if (!el) return false; // 无输入框返回失败 // 防御
    el.focus(); // 聚焦输入框 // 触发受控
    const text = __TEXT__; // 取占位文本 // 由网关替换
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') { // 原生输入控件 // 分支
      const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype; // 取对应原型 // value setter
      const setter = Object.getOwnPropertyDescriptor(proto, 'value'); // 取 value 描述符 // 绕过受控
      if (setter && setter.set) setter.set.call(el, text); else el.value = text; // 用原生 setter 写值 // 兜底直接赋值
      el.dispatchEvent(new Event('input', { bubbles: true })); // 派发 input 事件 // 触发框架更新
    } else { // contenteditable // 分支
      el.textContent = text; // 写入文本 // 富文本
      el.dispatchEvent(new InputEvent('input', { bubbles: true })); // 派发 input 事件 // 触发框架
    } // 分支结束
    return true; // 返回填值成功 // 完成
  })()`; // 通用填值模板结束

  handlers.ping = async () => ({ ok: true, version: VERSION, site: site.id }); // 连通性探测处理器
  handlers.quota = async () => { // 注册额度探测处理器
    if (!browser) return { site: site.id, limited: false, remaining: null, text: '浏览器未启动，额度未知' }; // 浏览器未启动时返回未知额度
    try { // 尝试执行额度探测脚本
      const expr = E.quota || QUOTA_EXPR; // 优先使用站点自定义表达式，否则用通用正则
      const info = await evalJs(expr); // 在页面中执行探测
      return { site: site.id, limited: !!(info && info.limited), remaining: info ? info.remaining : null, text: info && info.text ? String(info.text) : '' }; // 返回标准化额度信息
    } catch (err) { // 探测失败时返回错误文本
      return { site: site.id, limited: false, remaining: null, text: '额度探测失败：' + (err && err.message ? err.message : String(err)) }; // 返回错误信息
    } // 异常处理结束
  }; // 额度处理器结束
  handlers.health = async () => ({ ok: true });
  handlers.models = async () => ({ site: site.id, models: site.models || [] });

  // 网关启动后通过 RPC 下发浏览器路径/代理；不读取环境变量
  handlers.config = async (params) => {
    const cfg = (params && params.config) || params || {};
    if (cfg.chromePath !== undefined) chromeOverride = String(cfg.chromePath || '');
    if (cfg.proxy !== undefined) proxyOverride = String(cfg.proxy || '');
    return { ok: true, chromePath: chromeOverride, proxy: proxyOverride, baseDir: BASE };
  };

  // 选择器热加载：重新读取 site-overrides.json 并合并，无需重启浏览器 // 热加载说明
  handlers.reloadOverrides = async () => { // 注册热加载处理器
    site = mergeSiteOverrides(baseSiteConfig); // 重新合并覆盖配置 // 取最新
    E = site.exprs; // 同步表达式集合 // 闭包共享
    log('overrides reloaded'); // 记录热加载 // 日志
    return { ok: true, site: site.id, reloaded: true }; // 返回热加载结果 // 完成
  }; // 热加载处理器结束

  // 自适应修复：探测通用输入框，把通用填值模板写回 site-overrides.json 并热加载 // 修复说明
  handlers.repair = async () => { // 注册修复处理器
    await ensureBrowser('default', true); // 确保浏览器已启动 // 无头
    await ensurePage(); // 确保在站点页面 // 导航
    const found = await evalJs(REPAIR_SCAN_JS).catch(() => null); // 执行探测 // 容错
    if (!found || !found.hasInput) { // 没找到输入框 // 判断
      return { ok: false, repaired: false, found: found || {}, reason: '未探测到可见输入框，请先登录或打开聊天页' }; // 返回失败原因 // 提示
    } // 判断结束
    const all = readOverrides(); // 读取全部覆盖配置 // 基底
    const cur = all[site.id] || {}; // 取当前站点覆盖 // 不存在则空
    cur.exprs = Object.assign({}, cur.exprs || {}, { input: `!!document.querySelector('textarea,[contenteditable="true"],input[type="text"]')` }); // 写回通用输入存在表达式 // 覆盖
    cur.fillTemplate = REPAIR_FILL_TEMPLATE; // 写回通用填值模板 // 覆盖
    cur.cdpInput = false; // 改用模板填值 // 关闭 CDP 通道
    all[site.id] = cur; // 更新站点覆盖 // 装回
    try { fs.writeFileSync(OVERRIDE_FILE, JSON.stringify(all, null, 2) + '\\n'); } // 落盘覆盖配置 // 持久化
    catch (e) { return { ok: false, repaired: false, reason: '写回覆盖配置失败：' + (e.message || e) }; } // 写失败返回 // 容错
    site = mergeSiteOverrides(baseSiteConfig); // 重新合并 // 立即生效
    E = site.exprs; // 同步表达式 // 闭包共享
    log('selectors repaired and persisted'); // 记录修复 // 日志
    return { ok: true, repaired: true, found }; // 返回修复成功 // 完成
  }; // 修复处理器结束

  handlers.status = async () => {
    if (!browser) return { browser: { running: false }, site: site.id };
    let url = '';
    try { url = (await evalJs(E.state)).url; } catch (e) { /* ignore */ }
    return {
      browser: { running: true, profile: browser.profile, pages: 1, headless: browser.headless },
      site: site.id,
      url,
    };
  };

  handlers.inspect = async (params) => {
    await ensureBrowser((params && params.profile) || 'default', true);
    await ensurePage();
    try { return await evalJs(E.inspect); } catch (e) { return { error: String(e.message || e) }; }
  };

  handlers.eval = async (params) => {
    if (!browser) throw new Error('browser not running');
    return evalJs(params && params.expression);
  };

  handlers.login = async (params) => {
    const profile = (params && params.profile) || 'default';
    const timeout = Math.min(Number(params && params.timeoutMs) || 300000, 330000);
    await ensureBrowser(profile, false);
    await navigate(site.url);
    const start = Date.now();
    let last = {};
    while (Date.now() - start < timeout) {
      try {
        last = await evalJs(E.state);
        if (last.hasInput && !last.needsLogin) { // 登录成功时尝试提取当前账号
          let account = ''; // 初始化账号文本
          try { account = String(await evalJs(E.account || ACCOUNT_EXPR) || '').trim().slice(0, 80); } catch (e) { /* 账号探测失败时忽略 */ } // 探测账号异常处理
          return { ok: true, loggedIn: true, url: last.url, account: account }; // 返回登录结果与账号
        } // 登录成功处理结束
      } catch (e) { /* keep waiting */ }
      await sleep(1500);
    }
    return { ok: false, loggedIn: false, url: last.url || '', needsLogin: !!last.needsLogin };
  };

  handlers.streamAsk = async (params) => {
    const question = params && params.question;
    if (!question || !String(question).trim()) throw new Error('question required');
    const streamId = 's' + (++streamSeq);
    const state = { stopped: false };
    streams.set(streamId, state);

    (async () => {
      try {
        const profile = (params && params.profile) || 'default';
        const headless = params && params.headless !== undefined ? params.headless !== false : true;
        await ensureBrowser(profile, headless);
        await ensurePage();
        await prepare();

        if (params && params.reset === true) {
          await resetChat();
          await prepare();
        }

        if (params && params.model && site.applyModel) {
          log('switch model -> ' + params.model);
          await site.applyModel({ evalJs, sleep, log, navigate, clickSelector }, params.model);
          await sleep(500);
        }

        if (params && params.images) await injectImages(params.images); // 多模态：先注入图片附件 // 再发文本
        const preText = await evalJs(E.answer).catch(() => '') || ''; // 取发送前回复文本 // 增量基准
        const beforeCount = await evalJs(E.assistantCount);
        const payload = ((params.toolsText && String(params.toolsText).trim()) ? String(params.toolsText).trim() + '\n\n' : '') + String(question);
        log('sending question chars=' + payload.length);
        if (E.clearFailure) await evalJs(E.clearFailure).catch(() => {}); // 发送前清除旧的失败标记，避免上一次失败被误判到本次请求
        await sendQuestion(payload);

        const timeoutMs = Math.min(Number(params && params.timeoutMs) || 120000, 300000); // 计算超时毫秒 // 上限 300 秒
        const deadline = Date.now() + timeoutMs; // 计算截止时刻 // 轮询边界
        const trueStream = !!(params && params.trueStream) && !(params && params.tools && params.tools.length); // 真流式开关：有工具时退回假流式 // 避免流出半截 YAML
        let last = preText; // 上一次轮询文本 // 增量基准
        let lastChange = Date.now(); // 上一次文本变化时刻 // 静默判定
        while (Date.now() < deadline && !state.stopped) {
          let text = preText;
          let gen = true;
          let count = beforeCount;
          try { text = await evalJs(E.answer); } catch (e) { /* polling */ }
          try { gen = await evalJs(E.generating); } catch (e) { /* assume generating */ }
          try { count = await evalJs(E.assistantCount); } catch (e) { /* ignore */ }
          if (E.failure && await evalJs(E.failure).catch(() => false)) {
            throw new Error(site.failureError || 'upstream rejected the message');
          }
          if (text !== last) { // 文本发生变化时 // 增量触发
            last = text; lastChange = Date.now(); // 更新基准与变化时刻 // 记录
            const freshNow = count > beforeCount || text !== preText; // 判断是否本次新回复 // 排除旧答案
            if (trueStream && freshNow && text) emit('stream-chunk', { streamId, text }); // 真流式推送当前全文 // Rust 侧算增量
          } // 变化处理结束
          const fresh = count > beforeCount || text !== preText;
          if (fresh && last && !gen && Date.now() - lastChange >= 900) break;
          if (!gen && Date.now() - lastChange >= 20000) break;
          await sleep(350);
        }

        if (state.stopped) throw new Error('stopped');
        const result = cleanText(last);
        const toolCalls = parseToolCalls(result, params && params.tools);
        log('reply chars=' + result.length + ' toolCalls=' + toolCalls.length);
        emit('stream-end', { streamId, ok: true, result, ...(toolCalls.length ? { toolCalls } : {}) });
      } catch (err) {
        emit('stream-end', { streamId, ok: false, error: String((err && err.message) || err) });
      } finally {
        streams.delete(streamId);
      }
    })();

    return { streamId };
  };

  handlers.streamStop = async (params) => {
    const st = streams.get(params && params.streamId);
    if (st) st.stopped = true;
    return { stopped: !!st };
  };

  handlers.closeBrowser = async () => { // 注册关闭当前浏览器的处理器
    await closeBrowser(); // 关闭登录时打开的浏览器进程
    return { ok: true, closed: true }; // 返回关闭结果，不退出驱动进程
  }; // 关闭浏览器处理器结束
  handlers.shutdown = async () => {
    await closeBrowser();
    setTimeout(() => process.exit(0), 100);
    return { ok: true };
  };

  function start() {
    let stdinBuf = Buffer.alloc(0);
    process.stdin.on('data', (chunk) => {
      stdinBuf = Buffer.concat([stdinBuf, chunk]);
      for (;;) {
        const i = stdinBuf.indexOf('\n');
        if (i < 0) break;
        const line = stdinBuf.subarray(0, i).toString('utf8').trim();
        stdinBuf = stdinBuf.subarray(i + 1);
        if (!line) continue;
        let msg;
        try { msg = JSON.parse(line); } catch (e) { logErr('bad rpc line', e.message); continue; }
        if (msg && msg.id !== undefined && msg.method) {
          const h = handlers[msg.method];
          if (!h) { respond(msg.id, false, null, new Error('unknown method: ' + msg.method)); continue; }
          Promise.resolve()
            .then(() => h(msg.params || {}, msg))
            .then((res) => respond(msg.id, true, res === undefined ? null : res))
            .catch((err) => respond(msg.id, false, null, err));
        }
      }
    });

    process.stdin.on('end', async () => { await closeBrowser(); process.exit(0); });
    process.on('SIGINT', async () => { await closeBrowser(); process.exit(0); });
    process.on('SIGTERM', async () => { await closeBrowser(); process.exit(0); });
    process.on('uncaughtException', (e) => logErr('uncaught', e.stack || e.message));
    process.on('unhandledRejection', (e) => logErr('unhandled rejection', (e && (e.stack || e.message)) || e));

    log('driver ready ' + VERSION + ' site=' + site.id + ' base=' + BASE);
    emit('ready', { version: VERSION, site: site.id, baseDir: BASE, pid: process.pid });
  }

  return { start, evalJs, sleep, log };
}

module.exports = { createRuntime, VERSION }; // 导出运行时工厂与版本信息
