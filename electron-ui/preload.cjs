const { contextBridge, ipcRenderer } = require('electron'); // 引入 Electron 上下文桥接模块，用于安全暴露主进程能力
contextBridge.exposeInMainWorld('api', { // 向渲染进程暴露受控 API 对象
  webSearch: (query) => ipcRenderer.invoke('web:search', query), // 搜索候选聊天网址
  searchList: () => ipcRenderer.invoke('search:list'), // 读取已保存搜索记录
  searchSave: (results) => ipcRenderer.invoke('search:save', results), // 保存搜索结果
  searchDelete: (id) => ipcRenderer.invoke('search:delete', id), // 删除单条搜索记录
  searchClear: () => ipcRenderer.invoke('search:clear'), // 清空搜索记录
  scan: (params) => ipcRenderer.invoke('scan:start', params), // 启动站点扫描并返回结果
  onScanLog: (cb) => ipcRenderer.on('scan:log', (event, text) => cb(text)), // 订阅扫描日志事件
  onScanDone: (cb) => ipcRenderer.on('scan:done', (event, text) => cb(text)), // 订阅扫描完成事件
  gatewayStart: () => ipcRenderer.invoke('gateway:start'), // 启动本地网关
  gatewayStop: () => ipcRenderer.invoke('gateway:stop'), // 停止本地网关
  request: (opt) => ipcRenderer.invoke('gateway:request', opt), // 调用网关普通 HTTP 接口
  gatewayStream: (body) => ipcRenderer.invoke('gateway:stream', body), // 调用网关流式对话接口
  onGatewayLog: (cb) => ipcRenderer.on('gateway:log', (event, text) => cb(text)), // 订阅网关进程日志
  onStreamChunk: (cb) => ipcRenderer.on('gateway:stream:chunk', (event, text) => cb(text)), // 订阅流式响应数据块
  configGet: () => ipcRenderer.invoke('config:get'), // 读取网关配置
  configSave: (cfg) => ipcRenderer.invoke('config:save', cfg), // 保存网关配置
  cliInit: (force) => ipcRenderer.invoke('cli:init', force), // 执行配置初始化命令
  cliClean: (opt) => ipcRenderer.invoke('cli:clean', opt), // 执行数据清理命令
  onCliLog: (cb) => ipcRenderer.on('cli:log', (event, text) => cb(text)), // 订阅命令行执行日志
  sitesList: () => ipcRenderer.invoke('sites:list'), // 列出可用站点，用于下拉框
  siteSwitch: (site) => ipcRenderer.invoke('site:switch', site), // 切换当前站点并重启网关
  siteAdd: (site) => ipcRenderer.invoke('site:add', site), // 添加扫描生成的站点并设为当前
  siteDelete: (site) => ipcRenderer.invoke('site:delete', site), // 删除自定义站点文件
  overridesGet: (site) => ipcRenderer.invoke('overrides:get', site), // 读取站点选择器覆盖
  overridesSave: (site, override) => ipcRenderer.invoke('overrides:save', site, override), // 保存站点选择器覆盖
  overridesDelete: (site) => ipcRenderer.invoke('overrides:delete', site), // 删除站点选择器覆盖
  selectorsTest: (body) => ipcRenderer.invoke('selectors:test', body), // 测试选择器在当前页面的匹配情况
  loginStateGet: (site, profile) => ipcRenderer.invoke('loginState:get', site, profile), // 读取已保存登录状态
  loginStateSave: (site, profile, url, account) => ipcRenderer.invoke('loginState:save', site, profile, url, account), // 保存登录状态，一并记录真实账号名
  loginStateDelete: (site, profile) => ipcRenderer.invoke('loginState:delete', site, profile), // 删除登录状态
  loginStateVerify: (site, profile) => ipcRenderer.invoke('loginState:verify', site, profile), // 核验登录标记与浏览器 Cookie 是否真的存在
  profileCopy: (site, from, to) => ipcRenderer.invoke('profile:copy', site, from, to), // 复制浏览器 profile 保留登录态
  siteStatus: (site) => ipcRenderer.invoke('site:status', site), // 查询站点扫描验证状态
  builtinSites: () => ipcRenderer.invoke('sites:builtin'), // 读取固定预设站点白名单
  profilesAnalyze: () => ipcRenderer.invoke('profiles:analyze'), // 分析各站点 profile 体积与缓存占比
  profilesClean: (names) => ipcRenderer.invoke('profiles:clean', names), // 清理指定 profile 的可再生缓存
  logsList: () => ipcRenderer.invoke('logs:list'), // 列出日志文件
  logsRead: (name) => ipcRenderer.invoke('logs:read', name), // 读取指定日志文件
  appVersion: () => ipcRenderer.invoke('app:version'), // 读取版本号与版权信息
  historySessions: () => ipcRenderer.invoke('history:sessions'), // 列出历史会话摘要
  historyMessages: (id) => ipcRenderer.invoke('history:messages', id), // 读取指定会话消息
  historyDownload: (id) => ipcRenderer.invoke('history:download', id), // 下载指定聊天记录
  historyDelete: (id) => ipcRenderer.invoke('history:delete', id), // 删除指定聊天记录
  handoff: (opt) => ipcRenderer.invoke('handoff', opt), // 压缩当前会话并续接到新站点
  buildDist: () => ipcRenderer.invoke('build:dist'), // 编译并同步 dist
  buildRelease: () => ipcRenderer.invoke('build:release'), // 打包 release 压缩包
  onBuildLog: (cb) => ipcRenderer.on('build:log', (event, text) => cb(text)), // 订阅编译打包日志
  openExternal: (url) => ipcRenderer.invoke('open:external', url) // 用系统浏览器打开外部链接
}); // API 暴露结束
