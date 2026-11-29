module.exports = { // 导出自动生成的站点驱动配置对象
id: "tencent", // 站点标识，需与 config.json 的 Site 保持一致
url: "https://aistudio.tencent.com/", // 登录后实际停留的聊天页面地址
hostMatch: "aistudio.tencent.com", // 用于判断当前页面是否仍在本站点
loginError: '未登录，请先访问 /login 完成人工登录', // 未登录时返回给客户端的提示
readyError: '聊天页面未就绪，请检查驱动选择器', // 等待输入框超时时的提示
exprs: { // 开始定义页面探测与操作表达式
state: "(() => { /* 开始探测表达式 */const url = location.href; /* 读取当前地址 */const body = (document.body && document.body.innerText || '').slice(0, 200); /* 截取页面文本 */const pass = !!document.querySelector('input[type=\"password\"]'); /* 检测密码输入框 */const btns = Array.from(document.querySelectorAll('button,a,[role=\"button\"]')); /* 收集按钮元素 */const login = btns.some((e) => /^(登录|登陆|sign in|log in)$/i.test((e.innerText || '').trim())); /* 检测登录按钮 */const reg = btns.some((e) => /^(注册|sign up)$/i.test((e.innerText || '').trim())); /* 检测注册按钮 */const needsLogin = /(\\/auth|\\/login|\\/signin)/i.test(url) || pass || login || reg; /* 综合判断是否需要登录，出现登录或注册按钮即视为未登录 */const inputs = Array.from(document.querySelectorAll('textarea,[contenteditable=\"true\"],input[type=\"text\"]')); /* 收集输入元素 */const hasInput = inputs.some((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }); /* 判断输入框是否可见 */return { url, needsLogin, hasInput, body }; /* 返回探测结果 */})()", // 探测当前地址、登录态和输入框是否可见
input: `(() => { const el = document.querySelector("textarea.t-textarea__inner.t-resize-none"); if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; })()`, // 判断输入框是否可见
fill: (text) => `(() => { const el = document.querySelector("textarea.t-textarea__inner.t-resize-none"); if (!el) return false; el.focus(); const tag = el.tagName.toLowerCase(); const proto = tag === 'textarea' ? HTMLTextAreaElement.prototype : tag === 'input' ? HTMLInputElement.prototype : null; const setter = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : null; if (setter && setter.set) setter.set.call(el, ${JSON.stringify(text)}); else if ('value' in el) el.value = ${JSON.stringify(text)}; if (el.isContentEditable) el.textContent = ${JSON.stringify(text)}; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`, // 把问题文本填入输入框并触发输入事件
send: `(() => { const input = document.querySelector("textarea.t-textarea__inner.t-resize-none"); const el = document.querySelector("div.hy-chat-input-send-btn.hy-chat-input-send-btn--disabled"); if (el && !el.disabled) { el.click(); return true; } if (!input) return false; input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true })); return true; })()`, // 点击发送按钮，按钮不可用时补发回车事件
userCount: `document.querySelectorAll("div.agent-chat__list__item.agent-chat__list__item--human.agent-chat__list__item--first").length`, // 统计已发送的用户消息数量
assistantCount: `document.querySelectorAll("div.hy-detail-block-header").length`, // 统计助手回复消息数量
generating: `(() => { const els = document.querySelectorAll("[class*=\"loading\"]"); for (const el of els) { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); if (r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0') return true; } return false; })()`, // 判断是否存在可见的生成中标记
answer: `(() => { const els = document.querySelectorAll("div.hy-detail-block-header"); const node = els[els.length - 1]; if (!node) return ''; const walk = (n, out) => { if (!n) return; if (n.nodeType === 3) { out.push(n.textContent); return; } if (n.nodeType !== 1) return; const tag = n.tagName.toLowerCase(); if (tag === 'pre') { out.push('\\n' + (n.textContent || '') + '\\n'); return; } for (const c of n.childNodes) walk(c, out); if (['p','div','li','br','h1','h2','h3'].includes(tag)) out.push('\\n'); }; const out = []; walk(node, out); return out.join('').trim(); })()`, // 提取最后一条助手回复的文本内容
input: "(() => { const el = document.querySelector(\"textarea.t-textarea__inner\"); if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; })()", // 来自站点适配规则库的已验证表达式
send: "(() => { const el = document.querySelector(\"div.hy-chat-input-send-btn\"); if (!el || el.classList.contains(\"hy-chat-input-send-btn--disabled\")) return false; el.click(); return true; })()", // 来自站点适配规则库的已验证表达式
generating: "(() => { const el=document.querySelector(\".agent-chat__list__content-loading\"); if(!el) return false; const r=el.getBoundingClientRect(); const s=getComputedStyle(el); return r.width>0&&r.height>0&&s.display!==\"none\"&&s.visibility!==\"hidden\"; })()", // 来自站点适配规则库的已验证表达式
userCount: "document.querySelectorAll(\".agent-chat__list__item--human\").length", // 来自站点适配规则库的已验证表达式
assistantCount: "document.querySelectorAll(\".agent-chat__list__item--ai\").length", // 来自站点适配规则库的已验证表达式
answer: "(() => { const els=document.querySelectorAll(\".agent-chat__list__item--ai .hyc-content-md\"); const node=els[els.length-1]; return node ? (node.innerText||\"\").trim() : \"\"; })()", // 来自站点适配规则库的已验证表达式
}, // 表达式对象结束
models: [{"id":"hy4-flash","name":"Hy4 flash"},{"id":"hy4","name":"Hy4"},{"id":"hy3","name":"Hy3"},{"id":"hunyuan-translation-pro-chat","name":"Hy-MT3-30B-A3B"},{"id":"hunyuan-mt-7b-chat","name":"Hy-MT3-7B"},{"id":"hunyuan-mt-1.8b-chat","name":"Hy-MT3-1.8B"}], // 对外暴露的模型列表
async applyModel(ctx, model) { // 定义站内模型切换方法
  const all = [{"id":"hy4-flash","name":"Hy4 flash"},{"id":"hy4","name":"Hy4"},{"id":"hy3","name":"Hy3"},{"id":"hunyuan-translation-pro-chat","name":"Hy-MT3-30B-A3B"},{"id":"hunyuan-mt-7b-chat","name":"Hy-MT3-7B"},{"id":"hunyuan-mt-1.8b-chat","name":"Hy-MT3-1.8B"}]; // 写入已验证模型列表
  const target = model === 'default' ? all[0] : (all.find((m) => m.id === model || m.name === model) || all[0]); // 解析目标模型
  if (!target) return; // 没有目标模型时直接返回
  const controls = [".home4-model-ctrl",".model-ctrl-bar__item--selection"]; // 写入首页与聊天页模型控件选择器
  for (const control of controls) { // 遍历所有模型控件
    if (await ctx.clickSelector(control)) { await ctx.sleep(300); break; } // 点击成功并等待菜单展开后结束遍历
  } // 控件遍历结束
  await ctx.evalJs(`(() => { const sels = [".home4-model-ctrl__popup .home4-model-ctrl__item",".model-selection-dialog__content-item"]; const items = sels.flatMap((s) => Array.from(document.querySelectorAll(s))); const el = items.find((x) => { const title = x.getAttribute('title') || (x.querySelector('[title]') && x.querySelector('[title]').getAttribute('title')) || ''; const text = (x.querySelector('[class*="option-title"]') && x.querySelector('[class*="option-title"]').innerText) || x.innerText || ''; return title === ${JSON.stringify(target.name)} || text.replace(/\s+New$/, '').trim() === ${JSON.stringify(target.name)} || text.trim() === ${JSON.stringify(target.name)}; }); if (!el) return false; el.click(); return true; })()`); // 在首页下拉或聊天弹窗中点击目标模型
  await ctx.evalJs(`(() => { const el = document.querySelector(".model-selection-dialog__btn--confirm"); if (!el) return false; el.click(); return true; })()`); // 点击模型弹窗确认按钮
  await ctx.sleep(300); // 等待切换生效
}, // 模型切换方法结束
}; // 配置对象结束
