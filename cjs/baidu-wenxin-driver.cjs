const { createRuntime } = require('./lib/driver-core.cjs'); // 引入公共运行时，复用 CDP 与 JSON-RPC 逻辑
createRuntime(require('./sites/baidu-wenxin.cjs')).start(); // 加载生成的站点配置并启动驱动
