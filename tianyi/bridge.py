# -*- coding: utf-8 -*-  # 声明源码编码为 UTF-8，保证中文注释可读
# 天翼 AI 开放平台 token 池本地桥接网关：把 sk- API Key 池封装为本机 OpenAI 兼容接口。
# 安全约定：只绑 127.0.0.1、本地密钥常量时间校验、模型白名单、限流熔断、脱敏审计；上游 Key 绝不写入日志。

import collections  # 导入集合工具，用于滑动窗口限流
import hmac  # 导入常量时间比较模块，用于防止本地密钥时序侧信道
import http.client  # 导入 HTTP 客户端，用于连接天翼上游（HTTPS 或测试用 HTTP）
import json  # 导入 JSON 模块，用于解析配置、请求体与响应
import secrets  # 导入安全随机模块，用于生成请求追踪标识
import threading  # 导入线程模块，用于保护限流、熔断与日志的共享状态
import time  # 导入时间模块，用于计时与冷却判断
from datetime import datetime  # 导入日期时间类，用于审计日志时间戳
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer  # 导入 HTTP 服务类
from pathlib import Path  # 导入路径类，用于定位配置与缓存文件
from urllib.parse import urlsplit  # 导入 URL 解析函数，用于校验上游地址

from key_pool import KeyPool, PoolError, mask_key  # 导入天翼 API Key 池与脱敏函数

PROJECT_DIR = Path(__file__).resolve().parent  # 本模块根目录
CONFIG_PATH = PROJECT_DIR / "config.json"  # 本地网关配置文件路径
CATALOG_CACHE_PATH = PROJECT_DIR / "catalog.cache.json"  # 模型目录缓存路径
REGISTERED_PREFIX = "TIANYI_"  # 注册到宿主时加的路由前缀，转发上游前必须剥离
SERVICE_VERSION = "0.07"  # 桥接模块运行版本号，需与 version.json 同步

BUILTIN_CATALOG = [  # 天翼文档公开的全部已知文本模型清单：上游只返回已订阅模型，这里用于补齐未订阅项
    {"id": "Xing4.1-Preview", "name": "天翼 Xing4.1-Preview（10 亿 Token 活动模型）", "context_length": 1000000, "max_output_tokens": 131072, "capabilities": {"reasoning": True, "vision": False, "function_calling": True}, "subscribed": False},  # 活动专用模型，约 100 万上下文
    {"id": "Xing4.0-29B-A4B", "name": "天翼 Xing4.0-29B-A4B", "context_length": 262144, "max_output_tokens": 65536, "capabilities": {"reasoning": True, "vision": False, "function_calling": True}, "subscribed": False},  # 通用标准模型，256K 上下文
    {"id": "Xing4.0-29B-Intent", "name": "天翼 Xing4.0-29B-Intent（意图理解）", "context_length": 262144, "max_output_tokens": 65536, "capabilities": {"reasoning": False, "vision": False, "function_calling": True}, "subscribed": False},  # 垂类意图模型，思考内容在 reasoning 字段返回
    {"id": "TeleChat3-438B-A24B", "name": "天翼 TeleChat3-438B-A24B", "context_length": 262144, "max_output_tokens": 65536, "capabilities": {"reasoning": True, "vision": False, "function_calling": True}, "subscribed": False},  # 通用大模型，256K 上下文
    {"id": "Xing4.0-29B-A4B-Intent", "name": "天翼 Xing4.0-29B-A4B-Intent（意图理解别名）", "context_length": 262144, "max_output_tokens": 65536, "capabilities": {"reasoning": False, "vision": False, "function_calling": True}, "subscribed": False},  # 部分官方文档出现的别名，待控制台确认
]  # 内置清单结束

SENSITIVE_KEYS = {"secret", "token", "apiKey", "api_key", "authorization", "body", "content", "messages"}  # 审计日志禁止记录的字段名


def load_config():  # 读取并校验配置，返回配置字典
    with CONFIG_PATH.open("r", encoding="utf-8") as fp:  # 以 UTF-8 打开配置文件
        cfg = json.load(fp)  # 解析 JSON
    if cfg.get("listen_host") != "127.0.0.1":  # 强制只允许本机回环监听
        raise ValueError("安全红线：listen_host 只能是 127.0.0.1，禁止暴露到局域网")  # 非法地址直接拒绝
    if not cfg.get("local_secret") or len(cfg["local_secret"]) < 16:  # 校验本地密钥存在且足够长
        raise ValueError("local_secret 缺失或过短，请配置至少 16 位随机串")  # 密钥不合格直接拒绝
    return cfg  # 返回通过校验的配置


def upstream_parts(base):  # 把上游基地址拆成协议、主机、端口与路径前缀
    parsed = urlsplit(base)  # 解析上游 URL
    if parsed.scheme not in ("http", "https"):  # 只允许 HTTP 与 HTTPS
        raise ValueError("upstream_base 必须使用 http 或 https 协议")  # 非法协议拒绝
    port = parsed.port or (443 if parsed.scheme == "https" else 80)  # 未写端口时按协议取默认端口
    return parsed.scheme, parsed.hostname, port, parsed.path.rstrip("/")  # 返回四元组


def upstream_model(model):  # 把宿主侧带注册前缀的模型名还原为上游真实 ID
    name = str(model or "")  # 统一转成字符串
    if name.startswith(REGISTERED_PREFIX):  # 命中本模块的路由前缀
        return name[len(REGISTERED_PREFIX):]  # 剥离前缀后返回
    return name  # 本来就是真实 ID 时原样返回


def canonical_model(model, whitelist):  # 按白名单修正模型大小写，天翼模型 ID 大小写敏感
    name = upstream_model(model)  # 先剥离注册前缀
    for allowed in whitelist or []:  # 遍历白名单寻找大小写等价项
        if name.lower() == str(allowed).lower():  # 忽略大小写比较命中
            return str(allowed)  # 返回白名单里的规范拼写
    return name  # 未命中时返回原名，由后续白名单校验决定是否拒绝


def normalize_model_field(req, whitelist):  # 就地改写请求体里的模型 ID，返回规范模型名
    name = canonical_model(req.get("model", ""), whitelist)  # 计算规范模型名
    if name:  # 请求含模型字段
        req["model"] = name  # 写回请求体，确保上游收到规范 ID
    return name  # 返回模型名供校验


def make_trace_headers():  # 生成本网关的追踪头，便于用户在上游侧定位请求
    return {  # 返回追踪头字典
        "X-Tianyi-Bridge": "tianyi-bridge/" + SERVICE_VERSION,  # 标明请求来自本桥接
        "X-Request-Id": "req-" + secrets.token_hex(12),  # 每次请求生成唯一标识
    }  # 字典结束


class RateLimiter:  # 滑动窗口限流器，防止脚本狂刷烧穿 token 额度
    def __init__(self, max_per_minute):  # 构造函数接收每分钟请求上限
        self.limit = int(max_per_minute)  # 保存限流阈值
        self.events = collections.deque()  # 用双端队列保存最近请求时间戳
        self._lock = threading.Lock()  # 延迟导入线程锁保护队列

    def allow(self):  # 判断本次请求是否允许通过
        now = time.monotonic()  # 取单调时钟时间
        with self._lock:  # 加锁保护共享队列
            while self.events and now - self.events[0] > 60.0:  # 移除超过 60 秒的旧记录
                self.events.popleft()  # 弹出队首
            if len(self.events) >= self.limit:  # 已达上限
                return False  # 拒绝
            self.events.append(now)  # 记录本次请求
            return True  # 放行

    def remaining(self):  # 返回当前窗口剩余额度
        now = time.monotonic()  # 取单调时钟时间
        with self._lock:  # 加锁
            while self.events and now - self.events[0] > 60.0:  # 清理过期记录
                self.events.popleft()  # 弹出队首
            return max(0, self.limit - len(self.events))  # 剩余额度不小于零


class CircuitBreaker:  # 熔断器，连续鉴权失败或连续上游错误时暂停转发
    def __init__(self, cfg, notifier):  # 构造函数接收配置与告警回调
        self.auth_limit = int(cfg.get("max_consecutive_auth_failures", 3))  # 鉴权失败熔断阈值
        self.error_limit = int(cfg.get("max_consecutive_upstream_errors", 5))  # 上游错误熔断阈值
        self.notifier = notifier  # 保存告警回调
        self.auth_fails = 0  # 连续鉴权失败计数
        self.upstream_fails = 0  # 连续上游错误计数
        self._lock = threading.Lock()  # 延迟导入线程锁保护计数

    def mark_auth_failure(self):  # 记录一次鉴权失败
        with self._lock:  # 加锁
            self.auth_fails += 1  # 失败计数加一
            if self.auth_fails >= self.auth_limit:  # 达到阈值时告警
                self.notifier("连续鉴权失败，请检查天翼 API Key 是否有效")  # 写入审计告警

    def mark_upstream_error(self):  # 记录一次上游服务端错误
        with self._lock:  # 加锁
            self.upstream_fails += 1  # 错误计数加一
            if self.upstream_fails >= self.error_limit:  # 达到阈值时告警
                self.notifier("上游连续错误，已暂停转发请稍后重试")  # 写入审计告警

    def mark_success(self):  # 请求成功后清零连续失败计数
        with self._lock:  # 加锁
            self.auth_fails = 0  # 清零鉴权失败
            self.upstream_fails = 0  # 清零上游错误

    def check(self):  # 转发前统一熔断检查，返回 (是否放行, 原因)
        with self._lock:  # 加锁读取状态
            if self.auth_fails >= self.auth_limit:  # 鉴权熔断
                return False, "鉴权熔断：API Key 连续失效，请在天翼控制台检查 Key"  # 拒绝并说明
            if self.upstream_fails >= self.error_limit:  # 上游熔断
                return False, "上游熔断：连续错误，请稍后重试"  # 拒绝并说明
        return True, ""  # 未触发熔断时放行


class AuditLogger:  # 脱敏审计日志器，只写元数据，绝不记录 Key、请求体与回复内容
    def __init__(self, cfg):  # 构造函数接收配置
        self.dir = PROJECT_DIR / cfg.get("log_dir", "logs")  # 计算日志目录
        self.dir.mkdir(parents=True, exist_ok=True)  # 确保目录存在
        self.path = self.dir / ("audit-" + datetime.now().strftime("%Y%m%d") + ".jsonl")  # 按天命名日志文件
        self._lock = threading.Lock()  # 延迟导入线程锁保护写入

    def write(self, event, **fields):  # 写入一条脱敏审计记录
        record = {"ts": datetime.now().isoformat(timespec="seconds"), "event": event}  # 构造基础字段
        record.update(fields)  # 合并附加字段
        safe = {k: v for k, v in record.items() if k not in SENSITIVE_KEYS}  # 过滤敏感字段名
        line = json.dumps(safe, ensure_ascii=False)  # 序列化成 JSON 行
        with self._lock:  # 加锁避免多行交叉
            with self.path.open("a", encoding="utf-8") as fp:  # 追加写入当天日志
                fp.write(line + "\n")  # 写入一行
        print("[审计] " + line, flush=True)  # 同步输出到控制台便于观察


class UpstreamAuthFault(Exception):  # 上游鉴权失败异常，供换 Key 重试捕获
    def __init__(self, status, payload):  # 构造函数接收状态码与响应体
        super().__init__("天翼上游鉴权失败 HTTP " + str(status))  # 设置异常消息
        self.status = status  # 保存状态码
        self.payload = payload  # 保存响应体


class UpstreamClient:  # 天翼上游客户端，负责鉴权头、模型目录与对话转发
    def __init__(self, cfg, breaker, logger):  # 构造函数接收配置、熔断器与日志器
        self.scheme, self.host, self.port, self.prefix = upstream_parts(cfg.get("upstream_base", ""))  # 拆分上游地址
        self.timeout = float(cfg.get("request_timeout_seconds", 300))  # 保存请求超时秒数
        self.breaker = breaker  # 保存熔断器引用
        self.logger = logger  # 保存日志器引用

    def _connect(self):  # 建立上游连接，生产用 HTTPS，本地测试可用 HTTP
        if self.scheme == "https":  # HTTPS 协议
            return http.client.HTTPSConnection(self.host, self.port, timeout=self.timeout)  # 返回 HTTPS 连接
        return http.client.HTTPConnection(self.host, self.port, timeout=self.timeout)  # 返回 HTTP 连接

    def _headers(self, key, json_body=False):  # 构造上游请求头，key 为选中的 ApiKey
        headers = {  # 构造基础请求头
            "Authorization": "Bearer " + key.secret,  # 天翼标准 Bearer 鉴权
            "Accept": "application/json, text/event-stream",  # 接受 JSON 与 SSE 两种响应
            "User-Agent": "tianyi-bridge/" + SERVICE_VERSION,  # 标识本桥接版本
        }  # 基础请求头结束
        headers.update(make_trace_headers())  # 附加本网关追踪头
        if json_body:  # 需要发送 JSON 请求体时
            headers["Content-Type"] = "application/json"  # 声明内容类型
        return headers  # 返回完整请求头

    def _classify(self, status, payload):  # 根据状态与业务码分类上游响应
        try:  # 尝试解析业务错误码与消息
            code = str(payload.get("code", "")).lower()  # 取出并规范化业务码
            message = str(payload.get("message", "")).lower()  # 取出并规范化错误描述
        except (AttributeError, TypeError):  # 非字典响应体
            code = ""  # 业务码置空
            message = ""  # 错误描述置空
        denied_codes = ("10011053", "10011029", "10011047")  # 无模型访问权限 / 套餐不含该模型 / 需套餐入口
        if code in denied_codes or "no_auth_access_model" in message or "model_not_in_plan" in message:  # 模型未订阅或无权访问
            return "model_denied"  # 返回模型权限类别，不能当作 Key 失效去换 Key
        if status in (401, 403):  # HTTP 鉴权失败
            return "auth"  # 返回鉴权类别
        if code in ("401", "403", "invalid_api_key", "invalidapikey"):  # 业务码也表示鉴权失败
            return "auth"  # 返回鉴权类别
        if status >= 500:  # 服务端错误
            return "error"  # 返回上游错误类别
        return "ok"  # 其它状态视为正常结果

    def get_json(self, path, key):  # 发起 GET 请求并返回 (状态码, JSON)，鉴权失败抛异常
        conn = self._connect()  # 建立连接
        try:  # 确保连接最终关闭
            conn.request("GET", self.prefix + path, headers=self._headers(key))  # 发送 GET
            resp = conn.getresponse()  # 获取响应
            status = resp.status  # 保存状态码
            raw = resp.read()  # 读取响应体
            try:  # 尝试解析 JSON
                payload = json.loads(raw.decode("utf-8", errors="replace"))  # 解码并解析
            except (ValueError, UnicodeDecodeError):  # 非法 JSON
                payload = {"desc": raw[:200].decode("utf-8", errors="replace")}  # 保留文本片段
        finally:  # 无论成功失败
            conn.close()  # 关闭连接
        category = self._classify(status, payload)  # 分类结果
        if category == "auth":  # 鉴权失败
            self.breaker.mark_auth_failure()  # 通知熔断器
            raise UpstreamAuthFault(status, payload)  # 抛给换 Key 逻辑
        if category == "error":  # 上游错误
            self.breaker.mark_upstream_error()  # 通知熔断器
        elif category == "model_denied":  # 模型未订阅，既不是 Key 失效也不是上游故障
            self.logger.write("model_access_denied", status=status)  # 记录模型权限告警，不换 Key
        else:  # 成功
            self.breaker.mark_success()  # 清零失败计数
        return status, payload  # 返回结果

    def stream_chat(self, body, key, on_model, on_usage=None):  # 转发对话请求并逐行产出 SSE
        conn = self._connect()  # 建立连接
        resp = None  # 初始化响应对象占位
        try:  # 确保连接最终关闭
            conn.request("POST", self.prefix + "/chat/completions", body=body, headers=self._headers(key, True))  # 发送对话请求
            resp = conn.getresponse()  # 获取响应
            status = resp.status  # 保存状态码
            if status != 200:  # 上游返回错误
                err = resp.read()  # 读取错误体
                try:  # 尝试解析 JSON
                    payload = json.loads(err.decode("utf-8", errors="replace"))  # 解析错误
                except (ValueError, UnicodeDecodeError):  # 非 JSON
                    payload = {"desc": err[:200].decode("utf-8", errors="replace")}  # 保留文本片段
                category = self._classify(status, payload)  # 分类错误
                if category == "auth":  # 鉴权失败
                    self.breaker.mark_auth_failure()  # 通知熔断器
                    raise UpstreamAuthFault(status, payload)  # 抛给换 Key 逻辑
                if category == "error":  # 上游错误
                    self.breaker.mark_upstream_error()  # 通知熔断器
                if category == "model_denied":  # 模型未订阅或无访问权限
                    self.logger.write("model_access_denied", status=status)  # 记录告警，不触发换 Key
                    hint = {"error": "当前 API Key 未订阅该模型，请到天翼控制台「开通管理」订阅后再调用", "upstream": payload}  # 构造中文提示
                    yield status, b"", json.dumps(hint, ensure_ascii=False).encode("utf-8")  # 产出带指引的错误
                    return  # 结束生成器
                yield status, b"", json.dumps(payload, ensure_ascii=False).encode("utf-8")  # 产出其它错误
                return  # 结束生成器
            self.breaker.mark_success()  # 成功时清零连续失败计数
            while True:  # 循环读取响应流
                line = resp.readline()  # 按行读取（SSE 为行协议，非流式响应一次读完）
                if not line:  # 流结束
                    break  # 退出循环
                if line.startswith(b"data: {"):  # 命中 SSE 数据事件
                    try:  # 尝试解析事件
                        event = json.loads(line[6:].decode("utf-8", errors="replace"))  # 去掉前缀解析
                        if "model" in event:  # 回包含模型名
                            on_model(event.get("model", ""))  # 交给回调校验
                        usage = event.get("usage")  # 取出用量对象
                        if isinstance(usage, dict) and on_usage:  # 用量有效且有回调
                            on_usage(usage)  # 交给回调统计
                    except (ValueError, UnicodeDecodeError):  # 事件解析失败
                        pass  # 不中断流
                yield status, line, b""  # 产出状态码与原始字节行
        finally:  # 无论成功失败
            if resp is not None:  # 响应对象存在
                resp.close()  # 关闭响应流
            conn.close()  # 关闭连接


class BridgeHandler(BaseHTTPRequestHandler):  # 本机 HTTP 请求处理器
    server_version = "tianyi-bridge/" + SERVICE_VERSION  # 服务端标识版本

    def log_message(self, fmt, *args):  # 重写默认访问日志，避免泄露请求细节
        pass  # 静默处理，审计由专门日志器负责

    def _ctx(self):  # 取出服务器共享上下文
        return self.server.ctx  # 返回上下文字典

    def _reply(self, status, payload):  # 返回统一 JSON 响应
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")  # 序列化响应体
        self.send_response(status)  # 发送状态码
        self.send_header("Content-Type", "application/json; charset=utf-8")  # 声明 JSON
        self.send_header("Content-Length", str(len(data)))  # 设置长度
        self.send_header("X-Content-Type-Options", "nosniff")  # 禁止 MIME 嗅探
        self.end_headers()  # 结束响应头
        self.wfile.write(data)  # 写入响应体

    def _authorized(self):  # 校验本机来源与本地密钥
        host = self.headers.get("Host", "")  # 读取 Host 头
        port = str(self.server.server_address[1])  # 取本机监听端口
        if host not in ("127.0.0.1:" + port, "localhost:" + port):  # Host 必须是本机回环
            return False, "拒绝非本机 Host 访问"  # 拒绝
        origin = self.headers.get("Origin", "")  # 读取 Origin 头
        if origin and not origin.startswith(("http://127.0.0.1", "http://localhost")):  # 跨站 Origin 拒绝
            return False, "拒绝跨站 Origin 访问"  # 拒绝
        supplied = self.headers.get("Authorization", "")  # 读取鉴权头
        if supplied.startswith("Bearer "):  # 标准 Bearer 形式
            supplied = supplied[7:]  # 去掉前缀取密钥
        else:  # 兼容自定义头
            supplied = self.headers.get("X-Local-Secret", "")  # 从自定义头读密钥
        expected = self._ctx()["cfg"]["local_secret"]  # 取配置中的本地密钥
        if not hmac.compare_digest(supplied, expected):  # 常量时间比较
            return False, "本地密钥校验失败"  # 拒绝
        return True, ""  # 校验通过

    def _guard(self):  # 统一前置校验：来源、密钥、限流、熔断
        ok, reason = self._authorized()  # 来源与密钥校验
        if not ok:  # 校验失败
            self._reply(403, {"error": reason})  # 回复 403
            return False  # 终止处理
        ctx = self._ctx()  # 取出上下文
        if not ctx["limiter"].allow():  # 限流拒绝
            self._reply(429, {"error": "本机请求过于频繁，请稍后再试"})  # 回复 429
            return False  # 终止处理
        ok, reason = ctx["breaker"].check()  # 熔断检查
        if not ok:  # 熔断拒绝
            self._reply(503, {"error": reason})  # 回复 503
            return False  # 终止处理
        return True  # 全部通过

    def do_GET(self):  # 处理 GET 请求
        path = urlsplit(self.path).path  # 解析纯路径
        if path == "/health":  # 健康检查不需要鉴权
            ctx = self._ctx()  # 取出上下文
            ok, reason = ctx["breaker"].check()  # 检查熔断
            self._reply(200, {"status": "ok" if ok else "blocked", "reason": reason, "service": "tianyi-bridge " + SERVICE_VERSION, "keys": ctx["pool"].snapshot()["count"]})  # 返回健康状态
            return  # 结束
        if not self._guard():  # 其它端点统一校验
            return  # 校验失败已回复
        if path == "/v1/models":  # 模型目录
            self._serve_models()  # 调用目录处理
        elif path in ("/v1/keys", "/v1/admin/keys"):  # 只读 Key 池视图
            ctx = self._ctx()  # 取出上下文
            ctx["logger"].write("keys_viewed")  # 记录审计
            self._reply(200, ctx["pool"].snapshot())  # 返回脱敏快照
        elif path == "/v1/usage":  # 本地 token 用量与额度估算
            self._serve_usage()  # 调用用量处理
        else:  # 未知路径
            self._reply(404, {"error": "未知端点"})  # 回复 404

    def do_POST(self):  # 处理 POST 请求
        path = urlsplit(self.path).path  # 解析纯路径
        if not self._guard():  # 统一前置校验
            return  # 校验失败已回复
        if path == "/v1/chat/completions":  # OpenAI 对话端点
            self._serve_chat()  # 调用对话处理
        elif path == "/v1/messages":  # Anthropic Messages 端点
            self._serve_messages()  # 调用协议转换处理
        elif path == "/v1/admin/keys/add":  # 新增 Key
            self._admin_key("add")  # 调用管理处理
        elif path == "/v1/admin/keys/update":  # 修改 Key
            self._admin_key("update")  # 调用管理处理
        elif path == "/v1/admin/keys/remove":  # 删除 Key
            self._admin_key("remove")  # 调用管理处理
        else:  # 未知路径
            self._reply(404, {"error": "未知端点"})  # 回复 404

    def _read_body(self):  # 读取并校验请求体
        length = int(self.headers.get("Content-Length", "0"))  # 读取长度
        limit = int(self._ctx()["cfg"].get("max_body_bytes", 67108864))  # 读取上限
        if length <= 0:  # 空请求体
            return False, b"", "请求体为空"  # 返回失败
        if length > limit:  # 超过上限
            return False, b"", "请求体超过 " + str(limit) + " 字节上限"  # 返回失败
        return True, self.rfile.read(length), ""  # 返回读取结果

    def _admin_key(self, action):  # 处理 Key 池管理请求
        ctx = self._ctx()  # 取出上下文
        ok, body, err = self._read_body()  # 读取请求体
        if not ok:  # 读取失败
            self._reply(400, {"error": err})  # 回复 400
            return  # 结束
        try:  # 解析 JSON
            req = json.loads(body.decode("utf-8"))  # 解析请求体
        except (ValueError, UnicodeDecodeError):  # 非法 JSON
            self._reply(400, {"error": "请求体不是合法 JSON"})  # 回复 400
            return  # 结束
        name = str(req.get("name") or "").strip()  # 取出 Key 名称
        try:  # 捕获池操作错误
            if action == "add":  # 新增模式
                key = ctx["pool"].add_key(name, req.get("secret", ""), req.get("enabled", True))  # 新增 Key
            elif action == "update":  # 修改模式
                key = ctx["pool"].update_key(name, req.get("secret"), req.get("enabled"))  # 修改 Key
            else:  # 删除模式
                removed = ctx["pool"].remove_key(name)  # 删除 Key
                if not removed:  # 名称不存在
                    self._reply(400, {"error": "没有名为 " + name + " 的 Key"})  # 回复错误
                    return  # 结束
                key = None  # 删除操作无返回对象
        except PoolError as exc:  # 池业务错误
            self._reply(400, {"error": str(exc)})  # 回复中文错误
            return  # 结束
        ctx["logger"].write("key_" + action, name=name)  # 记录审计日志，不含密钥
        self._reply(200, {"ok": True, "key": key.public_dict() if key else None})  # 返回脱敏结果

    def _serve_models(self):  # 返回白名单过滤后的 OpenAI 标准模型目录
        ctx = self._ctx()  # 取出上下文
        catalog = ctx["catalog"]  # 取当前目录
        data = [  # 构造模型对象列表
            {  # 单个模型对象
                "id": m["id"],  # 模型 ID
                "object": "model",  # 固定类型
                "created": 0,  # 创建时间占位
                "owned_by": "tianyi-bridge",  # 所属网关
                "name": m.get("name", m["id"]),  # 显示名，未订阅模型已带提示后缀
                "subscribed": bool(m.get("subscribed", True)),  # 是否已订阅，供界面显示状态
                "context_length": m.get("context_length", 1000000),  # 上下文长度
                "max_output_tokens": m.get("max_output_tokens", 65536),  # 最大输出长度
            }  # 对象结束
            for m in catalog  # 遍历目录
            if m["id"] in ctx["cfg"]["model_whitelist"] and m["id"] not in ctx["cfg"].get("exclude_model_ids", [])  # 仅白名单且未排除
        ]  # 列表结束
        ctx["logger"].write("models_listed", count=len(data))  # 记录审计
        self._reply(200, {"object": "list", "data": data})  # 返回目录

    def _serve_usage(self):  # 返回本地 token 用量与剩余额度估算，明确标注不是官方余额
        ctx = self._ctx()  # 取出上下文
        used = ctx["pool"].usage_total()  # 汇总所有 Key 的本地用量
        cfg = ctx["cfg"]  # 取出配置
        enabled_count = len([k for k in ctx["pool"].keys if k.enabled])  # 统计启用中的 Key 数量，资源包按账号计
        per_account = int(cfg.get("package_total_tokens", 1000000000))  # 读取配置的单账号资源包总量
        total = per_account * max(enabled_count, 1)  # 总量随启用 Key 数放大，每账号一份资源包
        baseline = int(cfg.get("usage_baseline_tokens", 0))  # 读取官方控制台抄来的 token 基线
        baseline_requests = int(cfg.get("usage_baseline_requests", 0))  # 读取官方调用总量基线
        baseline_success = int(cfg.get("usage_baseline_success_requests", 0))  # 读取官方成功次数基线
        combined_total = baseline + used["tokens_total"]  # 累计已用 = 官方基线 + 本地桥接统计
        remaining = max(0, total - combined_total)  # 估算剩余额度，不小于零
        ctx["logger"].write("usage_viewed", baseline=baseline, local=used["tokens_total"], remaining=remaining, accounts=enabled_count)  # 记录审计
        self._reply(200, {  # 返回统一 JSON
            "package_total": total,  # 资源包总量 = 单账号总量 × 启用 Key 数，来自本地配置
            "package_per_account": per_account,  # 单账号资源包总量，用于核对
            "baseline_tokens": baseline,  # 官方控制台基线 token
            "local_tokens": used["tokens_total"],  # 本地桥接累计 token
            "used_total": combined_total,  # 含基线的累计已用 token
            "used_today": used["tokens_today"],  # 本地今日已用 token，基线是总量不按日分摊
            "requests": baseline_requests + used["requests"],  # 含基线的调用总量
            "requests_today": used["requests_today"],  # 今日成功请求数
            "success_requests": baseline_success + used["requests"],  # 含基线的成功次数
            "prompt_tokens": used["prompt_tokens"],  # 本地累计输入 token
            "completion_tokens": used["completion_tokens"],  # 本地累计输出 token
            "remaining_estimate": remaining,  # 剩余额度估算值
            "source": "baseline_plus_local_estimate",  # 数据来源标记，提示不是官方接口
            "note": "累计已用 = 天翼控制台抄录基线 + 本地桥接按 usage 累计；资源包按账号计，总量随启用 Key 数放大（每账号一份）；仅统计经过本桥接的请求，控制台约 15 分钟延迟，准确余额以控制台为准",  # 口径说明
        })  # 响应结束

    def _rotate_stream(self, body, on_model, on_usage, usage_box):  # 换 Key 重试流式请求，结束时把 usage 交给 Key 池统计
        ctx = self._ctx()  # 取出上下文
        tried = set()  # 已尝试的 Key 名称
        retries = int(ctx["cfg"].get("max_retries", 2))  # 最大换 Key 次数
        for _ in range(retries + 1):  # 最多尝试 retries+1 把 Key
            try:  # 取 Key 可能失败
                key = ctx["pool"].acquire(exclude=tried)  # 取未尝试过的 Key
            except PoolError as exc:  # 池不可用
                payload = json.dumps({"error": str(exc)}, ensure_ascii=False).encode("utf-8")  # 构造错误体
                yield 503, b"", payload  # 产出错误
                return  # 结束
            tried.add(key.name)  # 登记已尝试
            gen = ctx["upstream"].stream_chat(body, key, on_model, on_usage)  # 建立上游流
            try:  # 预读首块判断鉴权
                status, line, err = next(gen)  # 取第一块
            except UpstreamAuthFault as exc:  # 首块鉴权失败
                ctx["pool"].report_failure(key, exc.status, str(exc.payload)[:120])  # 上报并冷却
                ctx["logger"].write("key_auth_failed", name=key.name, status=exc.status)  # 记录审计
                continue  # 换下一把 Key
            except StopIteration:  # 流意外为空
                return  # 结束
            if status != 200:  # 非鉴权错误不换 Key
                yield status, line, err  # 产出错误
                return  # 结束
            yield status, line, err  # 产出首块
            for item in gen:  # 继续逐块输出
                yield item  # 透传
            ctx["pool"].report_success(key, usage_box[0])  # 流完整结束后把用量计入该 Key
            return  # 结束
        payload = json.dumps({"error": "所有 Key 均鉴权失败，请检查天翼 API Key"}, ensure_ascii=False).encode("utf-8")  # 构造最终错误
        yield 503, b"", payload  # 产出错误

    def _serve_chat(self):  # 转发 OpenAI 对话请求，支持非流式与 SSE 流式
        ctx = self._ctx()  # 取出上下文
        ok, body, err = self._read_body()  # 读取请求体
        if not ok:  # 读取失败
            self._reply(400, {"error": err})  # 回复 400
            return  # 结束
        try:  # 解析 JSON
            req = json.loads(body.decode("utf-8"))  # 解析请求体
        except (ValueError, UnicodeDecodeError):  # 非法 JSON
            self._reply(400, {"error": "请求体不是合法 JSON"})  # 回复 400
            return  # 结束
        whitelist = ctx["cfg"]["model_whitelist"]  # 读取白名单
        model = normalize_model_field(req, whitelist)  # 先剥离前缀并规范大小写
        if model not in whitelist:  # 白名单校验
            self._reply(400, {"error": "模型 " + model + " 不在白名单内，允许的模型：" + ", ".join(whitelist)})  # 拒绝
            return  # 结束
        upstream_body = json.dumps(req, ensure_ascii=False).encode("utf-8")  # 用改写后的请求体转发上游
        stream = bool(req.get("stream", False))  # 判断是否流式
        seen_model = [None]  # 记录回包模型名
        mismatch = [False]  # 记录模型静默回落
        usage_box = [{}]  # 记录用量

        def on_model(returned):  # 回包模型校验回调
            seen_model[0] = returned  # 保存回包模型
            if returned and returned.lower() != model.lower():  # 与请求模型不一致
                mismatch[0] = True  # 标记回落
                ctx["logger"].write("model_mismatch", requested=model, returned=returned)  # 记录告警

        def on_usage(usage):  # 用量回调
            usage_box[0] = usage  # 覆盖保存用量

        def usage_fields():  # 提取审计所需用量字段
            u = usage_box[0]  # 取出用量对象
            detail = u.get("completion_tokens_details") or {}  # 取出输出明细
            return {  # 返回字段字典
                "prompt_tokens": u.get("prompt_tokens", 0),  # 输入 token
                "completion_tokens": u.get("completion_tokens", 0),  # 输出 token
                "total_tokens": u.get("total_tokens", 0),  # 总 token
                "reasoning_tokens": detail.get("reasoning_tokens", 0),  # 思考 token
            }  # 字典结束

        started_at = time.monotonic()  # 记录开始时间
        if not stream:  # 非流式：缓冲完整响应
            final_status = 500  # 初始化状态码
            chunks = []  # 响应块列表
            error_bytes = b""  # 错误体
            for status, line, err_bytes in self._rotate_stream(upstream_body, on_model, on_usage, usage_box):  # 换 Key 读取上游
                final_status = status  # 更新状态码
                if err_bytes:  # 错误体
                    error_bytes = err_bytes  # 保存
                elif line:  # 正常块
                    chunks.append(line)  # 收集
                    try:  # 从非流式 JSON 中提取用量
                        payload = json.loads(line.decode("utf-8", errors="replace"))  # 解析响应
                        if isinstance(payload.get("usage"), dict):  # 含用量
                            on_usage(payload["usage"])  # 记录
                    except (ValueError, UnicodeDecodeError):  # 解析失败
                        pass  # 忽略
            elapsed = round(time.monotonic() - started_at, 3)  # 计算耗时
            ctx["logger"].write("chat_nonstream", model=model, status=final_status, seconds=elapsed, mismatch=mismatch[0], **usage_fields())  # 记录审计
            payload = b"".join(chunks) or error_bytes  # 取响应体或错误体
            self.send_response(final_status)  # 发送状态码
            self.send_header("Content-Type", "application/json; charset=utf-8")  # 声明 JSON
            self.send_header("Content-Length", str(len(payload)))  # 设置长度
            self.send_header("X-Tianyi-Model-Mismatch", "1" if mismatch[0] else "0")  # 暴露回落标记
            self.end_headers()  # 结束响应头
            self.wfile.write(payload)  # 写入响应
            return  # 结束
        self.send_response(200)  # 流式先发 200
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")  # 声明 SSE
        self.send_header("Cache-Control", "no-cache")  # 禁止缓存
        self.send_header("Connection", "close")  # 流结束关闭连接
        self.send_header("X-Tianyi-Model-Mismatch", "pending")  # 回落状态未知
        self.end_headers()  # 结束响应头
        try:  # 捕获客户端断开
            for status, line, err_bytes in self._rotate_stream(upstream_body, on_model, on_usage, usage_box):  # 换 Key 逐块读取
                if line:  # 正常块
                    self.wfile.write(line)  # 输出
                    self.wfile.flush()  # 立即刷新
                elif err_bytes:  # 错误体
                    self.wfile.write(b": upstream error " + err_bytes[:300] + b"\n\n")  # SSE 注释形式输出
                    self.wfile.flush()  # 立即刷新
            elapsed = round(time.monotonic() - started_at, 3)  # 计算耗时
            ctx["logger"].write("chat_stream_end", model=model, seconds=elapsed, mismatch=mismatch[0], returned=seen_model[0], **usage_fields())  # 记录审计
        except (BrokenPipeError, ConnectionResetError):  # 客户端主动断开
            ctx["logger"].write("chat_client_disconnect", model=model)  # 记录断开

    def _serve_messages(self):  # Anthropic Messages 协议：转换为 OpenAI 请求后转发
        ctx = self._ctx()  # 取出上下文
        ok, body, err = self._read_body()  # 读取请求体
        if not ok:  # 读取失败
            self._reply(400, {"error": err})  # 回复 400
            return  # 结束
        try:  # 解析 JSON
            req = json.loads(body.decode("utf-8"))  # 解析请求体
        except (ValueError, UnicodeDecodeError):  # 非法 JSON
            self._reply(400, {"error": "请求体不是合法 JSON"})  # 回复 400
            return  # 结束
        from anthropic_adapter import StreamTranslator, to_openai  # 延迟导入协议转换器
        openai_req, valid = to_openai(req)  # 转换为 OpenAI 请求
        if not valid:  # 格式不合法
            self._reply(400, {"error": "请求体不是合法的 Anthropic Messages 格式"})  # 回复 400
            return  # 结束
        whitelist = ctx["cfg"]["model_whitelist"]  # 读取白名单
        model = normalize_model_field(openai_req, whitelist)  # 剥离前缀并规范大小写
        if model not in whitelist:  # 白名单校验
            self._reply(400, {"error": "模型 " + model + " 不在白名单内，允许的模型：" + ", ".join(whitelist)})  # 拒绝
            return  # 结束
        upstream_body = json.dumps(openai_req, ensure_ascii=False).encode("utf-8")  # 序列化转换后的请求
        mismatch = [False]  # 回落标记
        usage_box = [{}]  # 用量容器

        def on_model(returned):  # 回包模型校验回调
            if returned and returned.lower() != model.lower():  # 不一致
                mismatch[0] = True  # 标记回落
                ctx["logger"].write("model_mismatch", requested=model, returned=returned)  # 记录告警

        def on_usage(usage):  # 用量回调
            usage_box[0] = usage  # 保存用量

        stream = bool(openai_req.get("stream", False))  # 判断流式
        started_at = time.monotonic()  # 记录开始时间
        if not stream:  # 非流式：收集完整响应后转换
            final_status = 500  # 初始化状态码
            chunks = []  # 收集块
            err_bytes = b""  # 错误体
            for status, line, err in self._rotate_stream(upstream_body, on_model, on_usage, usage_box):  # 换 Key 读取上游
                final_status = status  # 更新状态码
                if err:  # 错误体
                    err_bytes = err  # 保存
                elif line:  # 正常块
                    chunks.append(line)  # 收集
            if err_bytes:  # 上游错误
                self.send_response(final_status)  # 发送错误状态
                self.send_header("Content-Type", "application/json; charset=utf-8")  # 声明 JSON
                self.end_headers()  # 结束响应头
                self.wfile.write(err_bytes)  # 写入错误体
                return  # 结束
            try:  # 解析并转换响应
                obj = json.loads(b"".join(chunks).decode("utf-8", errors="replace"))  # 解析 OpenAI 响应
                result = StreamTranslator(model).to_nonstream(obj)  # 转换为 Anthropic 响应
            except (ValueError, UnicodeDecodeError):  # 转换失败
                self._reply(502, {"error": "上游响应转换失败"})  # 回复 502
                return  # 结束
            data = json.dumps(result, ensure_ascii=False).encode("utf-8")  # 序列化
            ctx["logger"].write("messages_nonstream", model=model, status=final_status, seconds=round(time.monotonic() - started_at, 3), mismatch=mismatch[0])  # 记录审计
            self.send_response(final_status)  # 发送状态码
            self.send_header("Content-Type", "application/json; charset=utf-8")  # 声明 JSON
            self.send_header("Content-Length", str(len(data)))  # 设置长度
            self.send_header("X-Tianyi-Model-Mismatch", "1" if mismatch[0] else "0")  # 回落标记
            self.end_headers()  # 结束响应头
            self.wfile.write(data)  # 写入响应
            return  # 结束
        translator = StreamTranslator(model)  # 创建流转换器
        self.send_response(200)  # 发送 200
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")  # 声明 SSE
        self.send_header("Cache-Control", "no-cache")  # 禁止缓存
        self.send_header("Connection", "close")  # 流结束关闭
        self.send_header("X-Tianyi-Model-Mismatch", "pending")  # 回落状态未知
        self.end_headers()  # 结束响应头
        try:  # 捕获客户端断开
            self.wfile.write(translator.start().encode("utf-8"))  # 写入开始事件
            self.wfile.flush()  # 立即刷新
            for status, line, err in self._rotate_stream(upstream_body, on_model, on_usage, usage_box):  # 换 Key 逐块读取
                if line.startswith(b"data: {"):  # SSE 数据事件
                    try:  # 解析并转换
                        event = json.loads(line[6:].decode("utf-8", errors="replace"))  # 解析事件
                        text = translator.feed(event)  # 转换为 Anthropic 事件
                        if text:  # 有输出
                            self.wfile.write(text.encode("utf-8"))  # 写入
                            self.wfile.flush()  # 刷新
                    except (ValueError, UnicodeDecodeError):  # 解析失败
                        pass  # 忽略
                elif err:  # 上游错误
                    self.wfile.write(b": upstream error " + err[:300] + b"\n\n")  # SSE 注释形式输出
                    self.wfile.flush()  # 刷新
            self.wfile.write(translator.finish().encode("utf-8"))  # 写入结束事件
            self.wfile.flush()  # 刷新
            ctx["logger"].write("messages_stream_end", model=model, seconds=round(time.monotonic() - started_at, 3), mismatch=mismatch[0])  # 记录审计
        except (BrokenPipeError, ConnectionResetError):  # 客户端断开
            ctx["logger"].write("messages_client_disconnect", model=model)  # 记录断开


def refresh_catalog(cfg, upstream, key, logger):  # 刷新模型目录，失败时回落缓存再回落内置清单
    if key is not None:  # 有可用 Key 时才尝试上游目录
        try:  # 捕获上游异常
            status, payload = upstream.get_json("/models", key)  # 请求天翼模型目录
            rows = payload.get("data", []) if isinstance(payload, dict) else []  # 安全取出数据行
            whitelist = cfg["model_whitelist"]  # 读取白名单
            normalized = []  # 规范化后的目录
            for row in rows:  # 遍历上游模型
                if not isinstance(row, dict):  # 非字典跳过
                    continue  # 下一个
                mid = canonical_model(row.get("id", ""), whitelist)  # 规范大小写
                if mid not in whitelist:  # 白名单外的模型不纳入目录
                    continue  # 下一个
                item = dict(row)  # 复制原始行
                item["id"] = mid  # 写回规范 ID
                normalized.append(item)  # 加入目录
            if normalized:  # 上游返回了有效模型
                subscribed_ids = {m["id"] for m in normalized}  # 记录已订阅模型 ID 集合
                for m in normalized:  # 补齐上游行缺失的字段并标记已订阅
                    m["subscribed"] = True  # 上游能返回的模型即已订阅
                    m.setdefault("capabilities", {})  # 能力标记缺省为空
                    m.setdefault("context_length", 262144)  # 上下文长度缺省按 256K
                    m.setdefault("max_output_tokens", 65536)  # 输出上限缺省按 64K
                for builtin in BUILTIN_CATALOG:  # 补齐未订阅模型，并用内置目录纠正上游缺失的上下文长度
                    if builtin["id"] not in whitelist:  # 非白名单模型不处理
                        continue  # 下一个
                    match = next((m for m in normalized if m["id"] == builtin["id"]), None)  # 找上游已返回的同名模型
                    if match is None:  # 上游未返回说明未订阅，走补录路径
                        item = dict(builtin)  # 复制内置条目，避免修改全局常量
                        item["name"] = item["name"] + "（未订阅）"  # 显示名追加未订阅提示
                        normalized.append(item)  # 加入目录
                    elif match.get("context_length") == 262144 and builtin.get("context_length") != 262144:  # 上游缺省 256K 且内置目录有更准确值
                        match["context_length"] = builtin["context_length"]  # 用内置值覆盖，如 Xing4.1-Preview 的 1M
                CATALOG_CACHE_PATH.write_text(json.dumps(normalized, ensure_ascii=False, indent=2), encoding="utf-8")  # 写缓存
                logger.write("catalog_refreshed", source="upstream", count=len(normalized), subscribed=len(subscribed_ids))  # 记录审计
                return normalized  # 返回合并后的完整目录
        except (UpstreamAuthFault, OSError, ValueError) as exc:  # 上游不可达或鉴权失败
            logger.write("catalog_refresh_error", error=type(exc).__name__)  # 记录异常类型
    if CATALOG_CACHE_PATH.is_file():  # 上游失败时读缓存
        try:  # 捕获缓存解析异常
            rows = json.loads(CATALOG_CACHE_PATH.read_text(encoding="utf-8"))  # 读取缓存
            if isinstance(rows, list) and rows:  # 缓存有效
                rows = [dict(r) for r in rows if isinstance(r, dict) and r.get("id") in cfg["model_whitelist"]]  # 过滤白名单并复制
                for r in rows:  # 兼容旧缓存没有订阅标记
                    r.setdefault("subscribed", True)  # 旧缓存默认视为已订阅
                    if not r.get("subscribed") and "未订阅" not in str(r.get("name", "")):  # 未订阅但没有提示
                        r["name"] = str(r.get("name", "")) + "（未订阅）"  # 补充提示
                if rows:  # 过滤后仍有模型
                    logger.write("catalog_fallback", source="cache", count=len(rows))  # 记录审计
                    return rows  # 返回缓存
        except (ValueError, OSError):  # 缓存损坏
            pass  # 继续回落内置清单
    fallback = []  # 初始化内置回落目录
    for builtin in BUILTIN_CATALOG:  # 遍历内置清单
        if builtin["id"] not in cfg["model_whitelist"]:  # 非白名单模型不进入目录
            continue  # 下一个
        item = dict(builtin)  # 复制条目
        item["name"] = item["name"] + "（未订阅）"  # 离线回落时统一标注未订阅
        fallback.append(item)  # 加入回落目录
    logger.write("catalog_fallback", source="builtin", count=len(fallback))  # 记录内置回落
    return fallback  # 返回内置清单


def main():  # 程序入口：装配组件并启动本机服务
    cfg = load_config()  # 加载并校验配置
    logger = AuditLogger(cfg)  # 创建审计日志器
    breaker = CircuitBreaker(cfg, lambda msg: logger.write("circuit", message=msg))  # 创建熔断器
    limiter = RateLimiter(cfg.get("rate_limit_per_minute", 20))  # 创建限流器
    pool = KeyPool(cfg, logger=lambda msg: logger.write("keys", message=msg))  # 创建 Key 池
    upstream = UpstreamClient(cfg, breaker, logger)  # 创建上游客户端
    try:  # 取一把 Key 用于拉目录
        first_key = pool.acquire()  # 按策略取 Key
    except PoolError:  # 池为空
        first_key = None  # 回落内置目录
        logger.write("catalog_no_key", message="未配置 Key，先使用内置模型目录")  # 记录提示
    catalog = refresh_catalog(cfg, upstream, first_key, logger)  # 刷新模型目录
    ctx = {"cfg": cfg, "logger": logger, "pool": pool, "breaker": breaker, "limiter": limiter, "upstream": upstream, "catalog": catalog}  # 组装上下文
    BridgeHandler.ctx = ctx  # 挂载到处理器类
    host = cfg["listen_host"]  # 读取监听地址
    port = int(cfg["listen_port"])  # 读取端口
    server = ThreadingHTTPServer((host, port), BridgeHandler)  # 创建多线程服务
    server.ctx = ctx  # 挂载上下文到服务器
    logger.write("service_started", host=host, port=port, models=len(catalog), keys=len(pool.keys))  # 记录启动审计
    print("tianyi-bridge " + SERVICE_VERSION + " 已启动：http://" + host + ":" + str(port) + "（仅本机可访问，Key 池 " + str(len(pool.keys)) + " 把）", flush=True)  # 输出启动提示
    print("按 Ctrl+C 停止服务", flush=True)  # 提示停止方式
    try:  # 捕获键盘中断
        server.serve_forever()  # 进入请求循环
    except KeyboardInterrupt:  # 用户停止
        logger.write("service_stopped", reason="keyboard_interrupt")  # 记录停止
    finally:  # 无论何种退出
        pool.flush()  # 落盘待写统计
        server.server_close()  # 关闭服务器释放端口


if __name__ == "__main__":  # 仅作为脚本运行时执行
    main()  # 调用入口
