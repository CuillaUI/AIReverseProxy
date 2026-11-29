const { launch } = require('./scan-site.cjs'); // 引入扫描脚本导出的浏览器启动函数
const url = process.argv[2] || 'https://wenxin.baidu.com/'; // 读取要探测的网址，默认文心一言
const wait = Number(process.argv[3]) || 120; // 读取等待登录秒数，默认一百二十秒
const profileDir = process.argv[4] && process.argv[4] !== 'no-send' ? process.argv[4] : ''; // 读取可选浏览器 profile 目录
const noSend = process.argv.includes('no-send'); // 判断是否跳过校准消息
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); // 定义毫秒级延时函数
const LOGIN_JS = `(() => { // 定义登录态判断表达式
  const text = document.body.innerText || ''; // 读取页面文本
  const loginBtn = Array.from(document.querySelectorAll('button,a,[role="button"]')).some((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && /^(登录|登陆)$/.test((e.innerText || '').trim()); }); // 检测可见登录按钮
  return !/请登录/.test(text) && !loginBtn; // 没有请登录文本和登录按钮时认为已登录
})()`; // 登录态表达式结束
async function waitLogged(cdp, waitSec) { // 定义等待真正登录的函数
  for (let i = 0; i < waitSec * 2; i++) { // 按半秒间隔轮询
    if (await cdp.eval(LOGIN_JS)) return true; // 已登录时返回成功
    await sleep(500); // 未登录时继续等待
  } // 轮询结束
  return false; // 超时返回失败
} // 等待登录函数结束
const SEND_JS = `(() => { // 定义发送校准消息的表达式
  const input = document.querySelector('#hero-q') || document.querySelector('#chat-textarea') || document.querySelector('textarea,input[type="text"],[contenteditable="true"]'); // 查找输入框，兼容首页与聊天页
  if (!input) return false; // 找不到输入框时返回失败
  input.focus(); // 聚焦输入框
  const proto = input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; // 取得原型链
  const setter = Object.getOwnPropertyDescriptor(proto, 'value'); // 取得原生值设置器
  if (setter && setter.set) setter.set.call(input, '你好'); // 用原生方式写入测试文本
  else input.value = '你好'; // 兜底直接赋值
  input.dispatchEvent(new Event('input', { bubbles: true })); // 触发输入事件
  const btn = document.querySelector('button.send-btn') || document.querySelector('.ci-submit-button') || document.querySelector('button[type="submit"],button,[role="button"]'); // 查找发送按钮
  if (!btn) return false; // 找不到发送按钮时返回失败
  btn.click(); // 点击发送按钮
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true })); // 补充回车事件，兼容只监听 Enter 的站点
  return true; // 返回发送成功
})()`; // 发送表达式结束
const PROBE_JS = `(() => { // 定义页面探测表达式
  const visible = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }; // 定义可见元素判断函数
  const desc = (e) => ({ tag: e.tagName.toLowerCase(), id: e.id || '', cls: (typeof e.className === 'string' ? e.className : '').slice(0, 160), text: (e.innerText || e.value || '').trim().slice(0, 100), html: e.outerHTML.slice(0, 400) }); // 定义元素摘要函数
  const inputs = Array.from(document.querySelectorAll('textarea,input,[contenteditable="true"]')).filter(visible).map(desc); // 收集可见输入框
  const buttons = Array.from(document.querySelectorAll('button,[role="button"],[class*="send"],[class*="submit"]')).filter(visible).map(desc).slice(0, 60); // 收集可见按钮
  const messages = Array.from(document.querySelectorAll('[class*="message"],[class*="msg"],[class*="chat"],[data-testid]')).filter(visible).map(desc).slice(0, 100); // 收集可能的消息容器
  const body = (document.body.innerText || '').slice(0, 600); // 截取页面文本用于确认登录与回复
  const flow = document.querySelector('#conversation-flow-content'); // 查找文心对话流容器
  const flowHtml = flow ? flow.outerHTML.slice(0, 8000) : ''; // 截取文心对话流 HTML
  const main = document.querySelector('main') || document.querySelector('[class*="chat-log"],[class*="messages"],[class*="thread"]') || document.body; // 查找通用主对话区域
  const mainHtml = main ? main.outerHTML.slice(0, 12000) : ''; // 截取通用对话区域 HTML 用于精细定位
  const modelBtn = document.querySelector('#cg-model, .cg-w-model'); // 查找模型切换按钮
  if (modelBtn) modelBtn.click(); // 打开模型菜单
  const menu = document.querySelector('[role="menu"],[class*="menu"]'); // 查找可见菜单
  const modelHtml = menu ? menu.outerHTML.slice(0, 4000) : ''; // 截取菜单 HTML 用于模型切换
  return { url: location.href, title: document.title, body, flowHtml, mainHtml, modelHtml, inputs, buttons, messages }; // 返回探测结果
})()`; // 探测表达式结束
(async () => { // 定义主流程
  const launched = await launch(url, wait, profileDir); // 启动浏览器并使用指定或扫描 profile
  try { // 开始探测
    const logged = await waitLogged(launched.cdp, wait); // 等待用户真正完成登录
    if (!logged) throw new Error('等待登录超时，请重试并在弹出的浏览器中登录'); // 未登录时终止探测
    console.log('已检测到登录完成'); // 输出登录确认
    if (!noSend) { // 需要发送校准消息时执行
      const sent = await launched.cdp.eval(SEND_JS); // 填入并发送测试消息
      console.log('校准消息发送：' + sent); // 输出发送结果
      await sleep(12000); // 等待页面生成回复
    } // 校准结束
    const data = await launched.cdp.eval(PROBE_JS); // 执行页面 DOM 探测
    console.log(JSON.stringify(data, null, 2)); // 输出格式化探测结果
  } finally { // 无论成功失败都关闭浏览器
    if (launched.proc) { try { launched.proc.kill(); } catch (e) {} } // 终止探测用浏览器进程
  } // 清理结束
})().catch((e) => { console.error('探测失败: ' + e.message); process.exitCode = 1; }); // 统一处理顶层错误
