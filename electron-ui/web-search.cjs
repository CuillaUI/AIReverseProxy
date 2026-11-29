const https = require('https'); // 引入 HTTPS 模块，用于请求搜索引擎
const http = require('http'); // 引入 HTTP 模块，用于处理跳转后的普通链接
function decode(text) { // 定义 HTML 实体解码函数
  return String(text || '') // 转为字符串兜底
    .replace(/&amp;/g, '&') // 还原与号
    .replace(/&quot;/g, '"') // 还原双引号
    .replace(/&#39;/g, "'") // 还原单引号
    .replace(/&lt;/g, '<') // 还原小于号
    .replace(/&gt;/g, '>') // 还原大于号
    .replace(/&nbsp;/g, ' ') // 还原空格
    .replace(/&#(\d+);/g, (m, n) => String.fromCharCode(Number(n))) // 还原数字实体
    .replace(/<[^>]+>/g, '') // 去除残留 HTML 标签
    .trim(); // 去除首尾空白
} // 解码函数结束
function fetchText(url, depth) { // 定义抓取网页文本的函数
  const level = depth || 0; // 保存跳转层级
  if (level > 3) return Promise.reject(new Error('跳转次数过多')); // 防止无限跳转
  return new Promise((resolve, reject) => { // 创建 Promise
    const lib = url.startsWith('https:') ? https : http; // 按协议选择请求模块
    const req = lib.get(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36', 'Accept-Language': 'zh-CN,zh;q=0.9' } }, (res) => { // 发起 GET 请求
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) { // 遇到跳转时处理
        res.resume(); // 丢弃响应内容
        const next = new URL(res.headers.location, url).toString(); // 解析绝对跳转地址
        fetchText(next, level + 1).then(resolve, reject); // 递归抓取新地址
        return; // 结束本次回调
      } // 跳转处理结束
      if (res.statusCode !== 200) { // 状态码异常时返回错误
        res.resume(); // 丢弃响应内容
        reject(new Error('搜索请求失败，状态码 ' + res.statusCode)); // 抛出状态码错误
        return; // 结束本次回调
      } // 状态码处理结束
      let html = ''; // 初始化 HTML 缓冲区
      res.setEncoding('utf8'); // 按 UTF-8 解码
      res.on('data', (chunk) => { html += chunk; }); // 累积响应内容
      res.on('end', () => resolve(html)); // 响应结束时返回 HTML
    }); // 请求回调结束
    req.setTimeout(15000, () => req.destroy(new Error('搜索请求超时'))); // 设置十五秒超时
    req.on('error', reject); // 网络错误时拒绝 Promise
  }); // Promise 结束
} // 抓取函数结束
async function searchWeb(query) { // 定义网络搜索函数
  const q = String(query || '').trim(); // 清理搜索关键词
  if (!q) return []; // 空关键词返回空列表
  const url = 'https://www.bing.com/search?q=' + encodeURIComponent(q) + '&setlang=zh-cn'; // 拼接必应搜索地址
  const html = await fetchText(url); // 抓取搜索结果页
  const results = []; // 初始化结果列表
  const seen = new Set(); // 用集合去重
  const blocks = html.match(/<li class="b_algo"[\s\S]*?<\/li>/g) || []; // 提取必应结果块
  for (const block of blocks) { // 遍历结果块
    const m = block.match(/<h2[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i); // 匹配标题与链接
    if (!m) continue; // 匹配失败时跳过
    const link = decode(m[1]); // 解码链接
    const title = decode(m[2]); // 解码标题
    if (!/^https?:\/\//i.test(link) || seen.has(link)) continue; // 过滤非法链接与重复链接
    if (/bing\.com|microsoft\.com/i.test(new URL(link).hostname)) continue; // 排除搜索引擎自身域名
    seen.add(link); // 记录已添加链接
    results.push({ title: title, url: link }); // 追加搜索结果
  } // 遍历结束
  if (results.length === 0) { // 必应结构变化时用通用链接兜底
    const re = /<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/g; // 定义通用链接正则
    let match; // 保存匹配结果
    while ((match = re.exec(html)) && results.length < 10) { // 逐个匹配链接
      const link = decode(match[1]); // 解码链接
      const title = decode(match[2]); // 解码标题
      if (!link || seen.has(link)) continue; // 跳过空链接与重复链接
      if (/bing\.com|microsoft\.com/i.test(new URL(link).hostname)) continue; // 排除搜索引擎自身域名
      seen.add(link); // 记录已添加链接
      results.push({ title: title, url: link }); // 追加搜索结果
    } // 兜底匹配结束
  } // 兜底处理结束
  return results.slice(0, 10); // 最多返回十条结果
} // 搜索函数结束
module.exports = { searchWeb }; // 导出搜索函数
