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
  gatewayStart: () => ipcRenderer.invoke('gateway:start'), // 启动本地网关（登录时自动调用，退出软件时自动停止）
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
  openExternal: (url) => ipcRenderer.invoke('open:external', url), // 用系统浏览器打开外部链接
  // 三个模型转发网关桥接的统一 API：模块名参数决定操作哪一个网关
  relayStart: (module, gwId) => ipcRenderer.invoke('relay:start', module, gwId), // 启动指定网关进程，gwId 为本地模型的 strata/maya
  relayStop: (module, gwId) => ipcRenderer.invoke('relay:stop', module, gwId), // 停止指定网关进程，gwId 为本地模型的 strata/maya
  relayStatus: (module, gwId) => ipcRenderer.invoke('relay:status', module, gwId), // 查询指定网关状态，gwId 为本地模型的 strata/maya
  relayRegister: (module, action, target) => ipcRenderer.invoke('relay:register', module, action, target), // 注册/卸载模型到 DSH 或 WorkBuddy
  relayOpenDashboard: (module) => ipcRenderer.invoke('relay:openDashboard', module), // 打开网关设置网址（单独按钮）
  relayModels: (module) => ipcRenderer.invoke('relay:models', module), // 列出指定模块各网关的模型目录，供本地模型板块渲染
  localConfig: () => ipcRenderer.invoke('local:config'), // 读取本地模型模块的脱敏配置视图（不回传密钥本体）
  tianyiStart: () => ipcRenderer.invoke('tianyi:start'), // 启动天翼 token 池网关
  tianyiStop: () => ipcRenderer.invoke('tianyi:stop'), // 停止天翼 token 池网关
  tianyiStatus: () => ipcRenderer.invoke('tianyi:status'), // 查询天翼综合状态（进程、健康、Key 配置）
  tianyiQuery: (route, body) => ipcRenderer.invoke('tianyi:query', route, body), // 调用天翼只读端点（模型、Key 池脱敏视图）
  tianyiAdmin: (route, body) => ipcRenderer.invoke('tianyi:admin', route, body), // 调用天翼 Key 池管理端点（增删改与启停）
  tianyiConfigGet: () => ipcRenderer.invoke('tianyi:config:get'), // 读取天翼网关配置（主进程已剔除密钥）
  tianyiConfigSave: (cfg) => ipcRenderer.invoke('tianyi:config:save', cfg), // 保存天翼网关配置（安全字段锁定）
  tianyiRegister: (action, target) => ipcRenderer.invoke('tianyi:register', action, target), // 注册或卸载天翼桥接模型到 WorkBuddy / DSH
  tianyiLogs: (limit) => ipcRenderer.invoke('tianyi:logs', limit), // 读取天翼脱敏审计日志
  tianyiProbe: () => ipcRenderer.invoke('tianyi:probe'), // 发起一次最小化真实探测（消耗少量 token）
  tianyiDoctor: () => ipcRenderer.invoke('tianyi:doctor'), // 运行天翼只读诊断脚本
  tianyiKeysList: () => ipcRenderer.invoke('tianyi:keys:list'), // 本地读取 keys.json 的脱敏 Key 列表，无需网关
  tianyiKeysAdd: (input) => ipcRenderer.invoke('tianyi:keys:add', input), // 本地新增 Key，无需网关
  tianyiKeysUpdate: (input) => ipcRenderer.invoke('tianyi:keys:update', input), // 本地修改 Key 或启停状态，无需网关
  tianyiKeysRemove: (input) => ipcRenderer.invoke('tianyi:keys:remove', input), // 本地删除 Key，无需网关
  wb2apiStart: () => ipcRenderer.invoke('wb2api:start'), // 启动 WorkBuddy 池 Go 网关
  wb2apiStop: () => ipcRenderer.invoke('wb2api:stop'), // 停止 WorkBuddy 池网关
  wb2apiStatus: () => ipcRenderer.invoke('wb2api:status'), // 查询 WorkBuddy 综合状态（进程、健康、账号数）
  wb2apiQuery: (route, body) => ipcRenderer.invoke('wb2api:query', route, body), // 调用 WorkBuddy 只读端点（模型、账号概览）
  wb2apiAction: (route, body) => ipcRenderer.invoke('wb2api:action', route, body), // 调用 WorkBuddy 管理端点（账号重载等）
  wb2apiConfigGet: () => ipcRenderer.invoke('wb2api:config:get'), // 读取 WorkBuddy 网关配置（主进程已剔除密钥）
  wb2apiConfigSave: (cfg) => ipcRenderer.invoke('wb2api:config:save', cfg), // 保存 WorkBuddy 网关配置（安全字段锁定）
  wb2apiRegister: (action, target) => ipcRenderer.invoke('wb2api:register', action, target), // 注册或卸载 WorkBuddy 桥接模型到 WorkBuddy / DSH
  wb2apiLogs: (limit) => ipcRenderer.invoke('wb2api:logs', limit), // 读取 WorkBuddy 面板运行日志
  wb2apiDoctor: () => ipcRenderer.invoke('wb2api:doctor'), // 运行 WorkBuddy 只读诊断脚本
  wb2apiOpenPanel: () => ipcRenderer.invoke('wb2api:openPanel'), // 控制台内打开内置面板并自动注入密钥
  bridgeModels: () => ipcRenderer.invoke('bridge:models'), // 列出当前已启用桥接服务的模型，供对话下拉框合并
  bridgeChat: (body) => ipcRenderer.invoke('bridge:chat', body), // 按模型前缀路由的非流式桥接对话
  bridgeStream: (body) => ipcRenderer.invoke('bridge:stream', body), // 按模型前缀路由的流式桥接对话
  tianyiConn: () => ipcRenderer.invoke('tianyi:conn'), // 读取天翼网关连接信息（Base URL + 本地密钥），供连接信息卡片复制
  wb2apiConn: () => ipcRenderer.invoke('wb2api:conn'), // 读取 WorkBuddy 网关连接信息（Base URL + 本机密钥），供连接信息卡片复制
  relayConn: (module, gwId) => ipcRenderer.invoke('relay:conn', module, gwId), // 读取指定转发网关连接信息（Base URL + 本地密钥），gwId 用于本地模型双网关
  clipboardWrite: (text) => ipcRenderer.invoke('clipboard:write', text) // 经主进程写系统剪贴板，不依赖页面用户手势
}); // API 暴露结束
