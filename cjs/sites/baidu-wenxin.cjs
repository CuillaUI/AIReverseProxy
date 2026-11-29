module.exports = { // 导出文心一言站点配置
id: "baidu-wenxin", // 站点标识，需与 config.json 的 Site 保持一致
url: "https://wenxin.baidu.com/", // 登录后实际停留的聊天页面地址
hostMatch: "wenxin.baidu.com", // 用于判断当前页面是否仍在本站点
loginError: '未登录，请先访问 /login 完成人工登录', // 未登录时返回给客户端的提示
readyError: '文心聊天页面未就绪，请检查登录态或选择器', // 等待输入框超时时的提示
exprs: { // 开始定义页面探测与操作表达式
state: "(() => { const url = location.href; const body = (document.body && document.body.innerText || '').slice(0, 200); const loginBtn = Array.from(document.querySelectorAll('button,a,[role=\"button\"]')).some((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && /^(登录|登陆)$/.test((e.innerText || '').trim()); }); const needsLogin = /请登录/.test(body) || loginBtn; const inputs = Array.from(document.querySelectorAll('textarea,[contenteditable=\"true\"]')); const hasInput = inputs.some((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }); return { url, needsLogin, hasInput, body }; })()", // 探测当前地址、登录态和输入框是否可见
input: `(() => { const el = document.querySelector("#chat-textarea"); if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; })()`, // 判断输入框是否可见
fill: (text) => `(() => { const el = document.querySelector("#chat-textarea"); if (!el) return false; el.focus(); const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; const setter = Object.getOwnPropertyDescriptor(proto, 'value'); if (setter && setter.set) setter.set.call(el, ${JSON.stringify(text)}); else { el.value = ${JSON.stringify(text)}; } if (el.isContentEditable) el.textContent = ${JSON.stringify(text)}; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`, // 把问题文本填入输入框并触发输入事件
send: `(() => { const input = document.querySelector("#chat-textarea"); if (!input) return false; const btn = document.querySelector(".ci-submit-button"); if (btn) btn.click(); input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true })); return true; })()`, // 点击发送按钮并补发回车事件，兼容文心的输入组件
userCount: `document.querySelectorAll(".cs-question-bubble").length`, // 统计已发送的用户消息数量
assistantCount: `document.querySelectorAll(".conversation-flow-answer-container").length`, // 统计助手回复消息数量
generating: `(() => { const el = document.querySelector(".capsule-loading"); if (!el) return false; const cs = getComputedStyle(el); return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0'; })()`, // 判断模型是否仍在生成回复
answer: `(() => { const els = document.querySelectorAll(".chat-search-answer-generate, .answer-container"); const node = els[els.length - 1]; if (!node) return ''; const walk = (n, out) => { if (!n) return; if (n.nodeType === 3) { out.push(n.textContent); return; } if (n.nodeType !== 1) return; const tag = n.tagName.toLowerCase(); if (tag === 'pre') { out.push('\n' + (n.textContent || '') + '\n'); return; } for (const c of n.childNodes) walk(c, out); if (['p','div','li','br','h1','h2','h3'].includes(tag)) out.push('\n'); }; const out = []; walk(node, out); return out.join('').trim(); })()`, // 提取最后一条助手回复的文本内容
newChat: `(() => { const els = Array.from(document.querySelectorAll('button,a,[role="button"],div')); const el = els.find((e) => (e.innerText || '').trim() === '新对话' && e.getBoundingClientRect().width > 0); if (!el) return false; el.click(); return true; })()`, // 点击侧边栏的新对话按钮
}, // 表达式对象结束
models: [{ id: "default", name: '默认模型' }], // 对外暴露的默认模型列表
}; // 配置对象结束
