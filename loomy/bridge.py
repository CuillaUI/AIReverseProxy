# -*- coding: utf-8 -*-
# 受控版本地网关：把 Loomy 积分额度封装成本机 OpenAI 兼容接口，支持多账号池调度。
# 安全约定：只绑回环、白名单、回包校验、限流熔断、脱敏日志；账号密码仅存本机 accounts.json，绝不外发。
# 0.09 起移植 loomy2api 能力：多账号池与换号重试、密码/短信代登录与自动续期、设备标识重绑。

import collections  # 导入集合工具，用于实现滑动窗口限流计数器
import getpass  # 导入用户名获取模块，用于推导 Loomy 配置目录哈希
import hashlib  # 导入哈希模块，用于计算用户名哈希与 traceparent 随机段
import hmac  # 导入常量时间比较模块，用于安全校验本地密钥防止时序侧信道
import http.client  # 导入 HTTP 客户端模块，用于向上游网关发起 HTTPS 请求
import ssl  # 导入 SSL 模块，用于捕获上游 TLS 层错误
import json  # 导入 JSON 模块，用于解析配置、请求体与上游响应
import os  # 导入操作系统模块，用于读取环境变量与路径拼接
import secrets  # 导入安全随机模块，用于生成请求追踪 ID 与随机串
import sys  # 导入系统模块，用于读取命令行参数与退出码
import threading  # 导入线程模块，用于保护共享状态的锁
import time  # 导入时间模块，用于计时、限流与缓存过期判断
from datetime import datetime  # 导入日期时间类，用于生成审计日志时间戳
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer  # 导入 HTTP 服务基类与多线程服务器
from pathlib import Path  # 导入路径类，用于跨平台安全地拼接文件路径
from urllib.parse import urlsplit  # 导入 URL 解析函数，用于校验上游地址合法性

from account_client import public_dict  # 导入账号公开视图函数（脱敏）
from account_pool import AccountPool, PoolError  # 导入多账号池，用于账号调度与自动续期

PROJECT_DIR = Path(__file__).resolve().parent  # 项目根目录，即本文件所在目录
CONFIG_PATH = PROJECT_DIR / "config.json"  # 配置文件路径
CATALOG_CACHE_PATH = PROJECT_DIR / "catalog.cache.json"  # 模型目录缓存文件路径，上游不可达时回落
REGISTERED_PREFIX = "LOOMYBRIDGE_"  # 注册到宿主时加的路由前缀，转发上游前必须剥离


def upstream_model(model):  # 把宿主侧带注册前缀的模型名还原为上游真实模型 ID
    name = str(model or "")  # 统一转成字符串，空值保持空串
    if name.startswith(REGISTERED_PREFIX):  # 命中本桥接注册时的路由前缀
        return name[len(REGISTERED_PREFIX):]  # 去掉前缀返回上游 ID
    return name  # 本来就是上游 ID 时原样返回


def normalize_model_field(req):  # 就地还原请求体里的模型 ID，返回还原后的模型名
    name = upstream_model(req.get("model", ""))  # 取还原后的模型名
    if name:  # 有模型字段
        req["model"] = name  # 同步写回请求体，确保转发上游的是真实 ID
    return name  # 返回模型名供白名单校验


BUILTIN_CATALOG = [  # 内置兜底模型清单，来自 2026-11-14 实测，仅在缓存与上游都不可达时使用
    {"id": "spark-x2.6", "name": "Spark-X2.6 正式版(限时免费)(x0.0)", "context_length": 1048576, "max_output_tokens": 65536, "capabilities": {"reasoning": True, "vision": False, "function_calling": True}},  # 兜底模型：限免旗舰，1M 上下文
    {"id": "DeepSeek-V4.1-Flash", "name": "DeepSeek V4.1 Flash(x2.0)", "context_length": 131072, "max_output_tokens": 65536, "capabilities": {"reasoning": True, "vision": True, "function_calling": True}},  # 兜底模型：深度求索视觉版
    {"id": "deepseek-v4-flash-1017", "name": "DeepSeek V4 Flash 1017(x2.0)", "context_length": 1048576, "max_output_tokens": 65536, "capabilities": {"reasoning": True, "vision": True, "function_calling": True}},  # 兜底模型：长上下文深度求索
    {"id": "GLM-5.3-Flash", "name": "GLM 5.3 Flash(x0.8)", "context_length": 131072, "max_output_tokens": 65536, "capabilities": {"reasoning": True, "vision": True, "function_calling": True}},  # 兜底模型：智谱低倍率档
    {"id": "qwen3.8-flash", "name": "Qwen 3.8 Flash(x0.8)", "context_length": 131072, "max_output_tokens": 65536, "capabilities": {"reasoning": True, "vision": True, "function_calling": True}},  # 兜底模型：通义低倍率档
    {"id": "mimo-v2.5", "name": "MiMo V2.5(x3.3)", "context_length": 131072, "max_output_tokens": 65536, "capabilities": {"reasoning": True, "vision": True, "function_calling": True}},  # 兜底模型：全模态档，倍率较高
]  # 内置清单定义结束

HOP_BY_HOP_HEADERS = {"connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade", "content-length"}  # 逐跳响应头集合，转发时必须剔除以免破坏本机连接


def load_config():  # 读取配置文件并校验关键字段，返回配置字典
    with CONFIG_PATH.open("r", encoding="utf-8") as fp:  # 以 UTF-8 编码打开配置文件
        cfg = json.load(fp)  # 解析 JSON 内容为字典
    if cfg.get("listen_host") != "127.0.0.1":  # 强制检查监听地址必须是本机回环
        raise ValueError("安全红线：listen_host 只能是 127.0.0.1，禁止暴露到局域网")  # 非法地址直接拒绝启动
    if not cfg.get("local_secret") or len(cfg["local_secret"]) < 16:  # 检查本地密钥是否存在且足够长
        raise ValueError("local_secret 缺失或过短，请在 config.json 中配置至少 16 位随机串")  # 密钥过短直接拒绝启动
    return cfg  # 返回校验后的配置字典


def upstream_parts(base):  # 把上游基地址拆成协议、主机名、端口、路径前缀四元组
    parsed = urlsplit(base)  # 解析上游 URL
    if parsed.scheme not in ("http", "https"):  # 只允许 http 与 https 协议
        raise ValueError("upstream_base 必须使用 http 或 https 协议")  # 非法协议直接拒绝
    port = parsed.port or (443 if parsed.scheme == "https" else 80)  # 未显式写端口时按协议取默认端口
    return parsed.scheme, parsed.hostname, port, parsed.path.rstrip("/")  # 返回协议、主机名、端口与去掉尾部斜杠的路径前缀


def make_trace_headers():  # 生成上游必需的追踪头，缺失 traceparent 会导致请求挂死
    trace_id = secrets.token_hex(16)  # 生成 32 位十六进制 trace id
    span_id = secrets.token_hex(8)  # 生成 16 位十六进制 span id
    call_id = "chat-" + secrets.token_hex(12)  # 生成本次对话的 ChatId
    msg_id = "msg-" + secrets.token_hex(12)  # 生成本次消息的 MsgId
    return {  # 返回追踪头字典
        "traceparent": f"00-{trace_id}-{span_id}-01",  # W3C 追踪头，上游强制要求
        "ChatId": call_id,  # 对话标识头
        "MsgId": msg_id,  # 消息标识头
        "X-Loomy-Request-Purpose": "chat.message",  # 请求用途头，取自客户端实测协议值
        "InvokeOrigin": "user",  # 调用来源头，标明是用户发起
    }  # 追踪头字典构造结束


class SessionStore:  # 登录态只读读取器，按 TTL 跟随 Loomy 客户端自己的续期
    def __init__(self, cfg):  # 构造函数接收配置字典
        username = getpass.getuser()  # 获取当前 Windows 用户名
        digest = hashlib.sha256(username.encode("utf-8")).hexdigest()[:12]  # 按客户端算法取用户名哈希前 12 位
        self.path = Path(os.environ.get("PUBLIC", r"C:\Users\Public")) / "Loomy" / digest / "userData" / "auth-session.json"  # 拼接登录态文件绝对路径
        self.ttl = float(cfg.get("session_ttl_seconds", 10))  # 读取缓存有效期秒数
        self._cached = ""  # 缓存的 session token 字符串
        self._expires = 0.0  # 缓存过期时间戳
        self._lock = threading.Lock()  # 保护缓存读写的互斥锁

    def get(self):  # 返回当前有效的 session token，失败时抛出带说明的异常
        now = time.monotonic()  # 取单调时钟时间用于 TTL 判断
        with self._lock:  # 加锁避免并发请求同时读文件
            if self._cached and now < self._expires:  # 缓存仍有效时直接返回
                return self._cached  # 返回缓存的 token
            if not self.path.is_file():  # 登录态文件不存在说明客户端未登录
                raise RuntimeError("未找到 Loomy 登录态：请先在 Loomy 桌面端登录，本网关不代登录")  # 抛出明确错误
            with self.path.open("r", encoding="utf-8") as fp:  # 以只读方式打开登录态文件
                data = json.load(fp)  # 解析登录态 JSON
            token = str(data.get("session", ""))  # 取出 session 字段并转成字符串
            if not token:  # 检查 token 是否为空
                raise RuntimeError("Loomy 登录态中 session 为空：请在客户端重新登录后再试")  # 空 token 拒绝服务
            self._cached = token  # 写入缓存
            self._expires = now + self.ttl  # 设置缓存过期时间
            return token  # 返回 token

    def invalidate(self):  # 鉴权失败时主动清空缓存，强制下次重读客户端登录态
        with self._lock:  # 加锁保护缓存写入
            self._cached = ""  # 清空 token 缓存
            self._expires = 0.0  # 重置过期时间


class RateLimiter:  # 滑动窗口限流器，防止误用或脚本狂刷烧穿积分
    def __init__(self, max_per_minute):  # 构造函数接收每分钟最大请求数
        self.limit = int(max_per_minute)  # 保存限流阈值
        self.events = collections.deque()  # 用双端队列保存最近请求时间戳
        self._lock = threading.Lock()  # 保护队列的互斥锁

    def allow(self):  # 判断本次请求是否允许通过，允许则返回 True
        now = time.monotonic()  # 取单调时钟时间
        with self._lock:  # 加锁保护共享队列
            while self.events and now - self.events[0] > 60.0:  # 弹出超过 60 秒的旧时间戳
                self.events.popleft()  # 从队首移除过期记录
            if len(self.events) >= self.limit:  # 当前窗口内请求数已达上限
                return False  # 拒绝本次请求
            self.events.append(now)  # 记录本次请求时间
            return True  # 允许本次请求

    def remaining(self):  # 返回当前窗口内剩余可用请求数，供面板展示
        now = time.monotonic()  # 取单调时钟时间
        with self._lock:  # 加锁保护共享队列
            while self.events and now - self.events[0] > 60.0:  # 弹出超过 60 秒的旧时间戳
                self.events.popleft()  # 从队首移除过期记录
            return max(0, self.limit - len(self.events))  # 返回剩余额度且不小于零


class CircuitBreaker:  # 熔断器，余额过低或连续失败时拒绝转发，保护账号与积分
    def __init__(self, cfg, notifier):  # 构造函数接收配置与日志回调
        self.min_balance = float(cfg.get("min_available_balance", 500))  # 触发熔断的积分下限
        self.auth_limit = int(cfg.get("max_consecutive_auth_failures", 3))  # 连续鉴权失败熔断阈值
        self.error_limit = int(cfg.get("max_consecutive_upstream_errors", 5))  # 连续上游错误熔断阈值
        self.notifier = notifier  # 保存日志回调函数
        self.auth_fails = 0  # 当前连续鉴权失败计数
        self.upstream_fails = 0  # 当前连续上游错误计数
        self.balance = None  # 最近一次查询到的可用积分，None 表示尚未查询
        self.daily = None  # 最近一次查询到的每日额度
        self.balance_at = 0.0  # 余额缓存的写入时间戳
        self.cache_ttl = float(cfg.get("balance_cache_seconds", 30))  # 余额缓存有效期秒数
        self._lock = threading.Lock()  # 保护共享状态的互斥锁

    def mark_auth_failure(self):  # 记录一次鉴权失败并在达到阈值时熔断说明
        with self._lock:  # 加锁保护计数
            self.auth_fails += 1  # 鉴权失败计数加一
            if self.auth_fails >= self.auth_limit:  # 判断是否达到熔断阈值
                self.notifier("熔断：连续鉴权失败，请在 Loomy 桌面端重新登录")  # 写入审计告警

    def mark_upstream_error(self):  # 记录一次上游 5xx 错误并在达到阈值时熔断说明
        with self._lock:  # 加锁保护计数
            self.upstream_fails += 1  # 上游错误计数加一
            if self.upstream_fails >= self.error_limit:  # 判断是否达到熔断阈值
                self.notifier("熔断：上游连续错误，暂停转发请稍后重试")  # 写入审计告警

    def mark_success(self):  # 请求成功后清零连续失败计数
        with self._lock:  # 加锁保护计数
            self.auth_fails = 0  # 清零鉴权失败计数
            self.upstream_fails = 0  # 清零上游错误计数

    def set_balance(self, available, daily):  # 更新余额缓存
        with self._lock:  # 加锁保护共享状态
            self.balance = float(available)  # 保存可用积分
            self.daily = float(daily)  # 保存每日额度
            self.balance_at = time.monotonic()  # 记录缓存写入时间

    def balance_fresh(self):  # 判断余额缓存是否仍然有效
        return self.balance is not None and time.monotonic() - self.balance_at < self.cache_ttl  # 缓存存在且未过期则返回真

    def check(self):  # 转发前的统一熔断检查，返回 (是否放行, 拒绝原因)
        with self._lock:  # 加锁读取共享状态
            if self.auth_fails >= self.auth_limit:  # 鉴权失败已触发熔断
                return False, "鉴权熔断：请在 Loomy 桌面端重新登录后重试"  # 拒绝并说明原因
            if self.upstream_fails >= self.error_limit:  # 上游错误已触发熔断
                return False, "上游熔断：连续错误，请稍后重试"  # 拒绝并说明原因
            if self.balance is not None and self.balance < self.min_balance:  # 余额低于设定下限
                return False, f"余额熔断：可用积分 {int(self.balance)} 低于阈值 {int(self.min_balance)}"  # 拒绝并说明原因
        return True, ""  # 未触发任何熔断规则时放行


class AuditLogger:  # 脱敏审计日志器，只记录元数据，绝不记录 token、请求体与回复内容
    def __init__(self, cfg):  # 构造函数接收配置字典
        self.dir = PROJECT_DIR / cfg.get("log_dir", "logs")  # 计算日志目录路径
        self.dir.mkdir(parents=True, exist_ok=True)  # 确保日志目录存在
        self.path = self.dir / ("audit-" + datetime.now().strftime("%Y%m%d") + ".jsonl")  # 按天生成日志文件名
        self._lock = threading.Lock()  # 保护文件写入的互斥锁

    def write(self, event, **fields):  # 写入一条脱敏日志，event 为事件类型，fields 为附加元数据
        record = {"ts": datetime.now().isoformat(timespec="seconds"), "event": event}  # 构造日志记录基础字段
        record.update(fields)  # 合并附加元数据字段
        safe = {k: v for k, v in record.items() if k not in ("token", "session", "body", "content", "messages", "apiKey")}  # 过滤掉任何疑似敏感的键
        line = json.dumps(safe, ensure_ascii=False)  # 序列化为 JSON 行，保留中文
        with self._lock:  # 加锁保证多行写入不交叉
            with self.path.open("a", encoding="utf-8") as fp:  # 以追加模式打开当天日志文件
                fp.write(line + "\n")  # 写入一行日志
        print("[审计] " + line, flush=True)  # 同步输出到控制台便于观察


class UpstreamAuthFault(Exception):  # 上游鉴权失败异常，携带状态码与响应体，供换号重试捕获
    def __init__(self, status, payload):  # 构造函数
        super().__init__(f"上游鉴权失败 HTTP {status}")  # 错误消息
        self.status = status  # HTTP 状态码
        self.payload = payload  # 上游返回的响应体


class UpstreamClient:  # 上游网关客户端，负责构造鉴权头、调用接口与解析响应
    def __init__(self, cfg, sessions, breaker, logger):  # 构造函数接收配置、会话来源（单账号读取器或多账号池）、熔断器与日志器
        self.scheme, self.host, self.port, self.prefix = upstream_parts(cfg.get("upstream_base", ""))  # 拆分上游地址
        self.timeout = float(cfg.get("request_timeout_seconds", 300))  # 保存常规读超时（块间空闲）
        self.first_timeout = float(cfg.get("first_chunk_timeout_seconds", 180))  # 首块等待超时，独立放宽避免误杀思考较慢的 reasoning 模型
        self.version = str(cfg.get("loomy_version", "0.9.39"))  # 保存客户端版本头取值
        self.sessions = sessions  # 保存会话来源引用（AccountPool 或 SessionStore）
        self.breaker = breaker  # 保存熔断器引用
        self.logger = logger  # 保存日志器引用

    def _headers(self, session=None, need_trace=True):  # 构造带双头鉴权的请求头，session 为空时回落到会话来源
        token = session if session is not None else self.sessions.get()  # 优先用调用方传入的账号会话
        headers = {  # 构造基础请求头
            "Authorization": "Bearer " + token,  # 标准 bearer 鉴权头
            "token": token,  # Loomy 客户端实测要求的第二重 token 头
            "Accept": "application/json, text/event-stream",  # 声明可接受 JSON 与 SSE 两种响应
            "loomy-version": self.version,  # 客户端版本头
            "User-Agent": "loomy-bridge/0.17",  # 本网关标识
        }  # 基础请求头构造结束
        if need_trace:  # 需要追踪头时合并进去
            headers.update(make_trace_headers())  # 加入 traceparent 等必需追踪头
        return headers  # 返回构造好的请求头字典

    def _connect(self, timeout=None):  # 建立到上游的连接，可传入独立超时（首块等待用），缺省用常规超时
        if self.scheme == "https":  # 生产环境使用 HTTPS
            return http.client.HTTPSConnection(self.host, self.port, timeout=timeout or self.timeout)  # 返回 HTTPS 连接对象
        return http.client.HTTPConnection(self.host, self.port, timeout=timeout or self.timeout)  # 本地测试使用 HTTP 连接对象

    def _classify(self, status, payload):  # 根据 HTTP 状态与业务码分类上游结果，返回类别字符串
        if status in (401, 403):  # HTTP 鉴权失败
            return "auth"  # 返回鉴权失败类别
        try:  # 尝试解析业务码
            code = str(payload.get("code", ""))  # 取出业务码字段
        except (AttributeError, TypeError):  # 响应体不是字典时按无业务码处理
            code = ""  # 业务码置空
        if code in ("100002", "020002"):  # Loomy 登录失效业务码族
            return "auth"  # 返回鉴权失败类别
        if status >= 500:  # 服务端错误
            return "error"  # 返回上游错误类别
        return "ok"  # 其它情况视为成功

    def get_json(self, path, need_trace=False, session=None):  # 发起上游 GET 请求并返回 (状态码, 解析后的 JSON)，鉴权失败抛异常
        conn = self._connect()  # 建立连接
        try:  # 确保连接最终被关闭
            conn.request("GET", self.prefix + path, headers=self._headers(session, need_trace))  # 发送 GET 请求
            resp = conn.getresponse()  # 获取响应对象
            raw = resp.read()  # 读取完整响应体
            try:  # 尝试解析 JSON
                payload = json.loads(raw.decode("utf-8", errors="replace"))  # 按 UTF-8 解码并解析
            except (ValueError, UnicodeDecodeError):  # 响应体不是合法 JSON
                payload = {"desc": raw[:200].decode("utf-8", errors="replace")}  # 保留前 200 字符便于排错
            status = resp.status  # 保存 HTTP 状态码
        finally:  # 无论成功失败
            conn.close()  # 关闭连接释放资源
        category = self._classify(status, payload)  # 对结果进行分类
        if category == "auth":  # 鉴权失败
            self.breaker.mark_auth_failure()  # 通知熔断器记录失败
            raise UpstreamAuthFault(status, payload)  # 抛异常供换号重试
        if category == "error":  # 上游错误
            self.breaker.mark_upstream_error()  # 通知熔断器记录错误
        else:  # 成功
            self.breaker.mark_success()  # 清零连续失败计数
        return status, payload  # 返回状态码与解析结果

    def get_json_post(self, path, payload, session=None):  # 向上游发起非流式 POST 请求，用于 embeddings 与生图
        conn = self._connect()  # 建立连接
        try:  # 确保连接最终关闭
            headers = self._headers(session, need_trace=True)  # 构造带追踪头的鉴权头
            headers["Content-Type"] = "application/json"  # 声明 JSON 请求体
            raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")  # 序列化请求体
            conn.request("POST", self.prefix + path, body=raw, headers=headers)  # 发送 POST
            resp = conn.getresponse()  # 获取响应
            status = resp.status  # 保存状态码
            data = resp.read()  # 读取完整响应体
            try:  # 尝试解析 JSON
                result = json.loads(data.decode("utf-8", errors="replace"))  # 解码并解析
            except (ValueError, UnicodeDecodeError):  # 非 JSON 响应
                result = {"desc": data[:300].decode("utf-8", errors="replace")}  # 保留文本片段
        finally:  # 无论成功失败
            conn.close()  # 关闭连接
        category = self._classify(status, result)  # 分类结果
        if category == "auth":  # 鉴权失败
            self.breaker.mark_auth_failure()  # 记录鉴权失败
            raise UpstreamAuthFault(status, result)  # 抛异常供换号重试
        if category == "error":  # 上游错误
            self.breaker.mark_upstream_error()  # 记录上游错误
        else:  # 成功
            self.breaker.mark_success()  # 清零失败计数
        return status, result  # 返回状态码与结果

    def stream_chat(self, body, on_model, on_usage=None, session=None):  # 转发对话请求，边读上游 SSE 边回调产出字节块
        conn = self._connect(self.first_timeout)  # 连接用首块超时建立，等待响应头与首块期间放宽
        resp = None  # 初始化响应对象占位
        try:  # 确保连接最终被关闭
            headers = self._headers(session, need_trace=True)  # 构造带追踪头的请求头
            headers["Content-Type"] = "application/json"  # 声明请求体为 JSON
            conn.request("POST", self.prefix + "/chat/completions", body=body, headers=headers)  # 发送 POST 请求
            resp = conn.getresponse()  # 获取流式响应对象
            status = resp.status  # 保存 HTTP 状态码
            if status != 200:  # 上游返回非成功状态
                err = resp.read()  # 读取错误响应体
                try:  # 尝试解析错误 JSON
                    payload = json.loads(err.decode("utf-8", errors="replace"))  # 解码并解析
                except (ValueError, UnicodeDecodeError):  # 解析失败
                    payload = {"desc": err[:200].decode("utf-8", errors="replace")}  # 保留错误文本片段
                category = self._classify(status, payload)  # 对错误分类
                if category == "auth":  # 鉴权失败
                    self.breaker.mark_auth_failure()  # 记录鉴权失败
                    raise UpstreamAuthFault(status, payload)  # 抛异常供换号重试
                if category == "error":  # 上游错误
                    self.breaker.mark_upstream_error()  # 记录上游错误
                yield status, b"", json.dumps(payload, ensure_ascii=False).encode("utf-8")  # 产出错误状态与错误体
                return  # 结束生成器
            self.breaker.mark_success()  # 请求成功则清零连续失败计数
            first_read = True  # 标记是否为首块读取，首块到达后切换为常规空闲超时
            while True:  # 循环读取 SSE 流直到结束
                line = resp.readline()  # 按行读取上游响应（SSE 为行协议）
                if not line:  # 读到文件末尾说明流结束
                    break  # 退出循环
                if first_read:  # 首块已到达（含空行），后续读改用常规空闲超时
                    conn.settimeout(self.timeout)  # 切换超时，避免误杀首块较慢的 reasoning 模型
                    first_read = False  # 标记已切换
                if line.startswith(b'data: {'):  # 检测到 SSE 数据事件
                    try:  # 尝试解析该事件
                        event = json.loads(line[6:].decode("utf-8", errors="replace"))  # 去掉 data: 前缀后解析
                        if "model" in event:  # 事件含模型字段
                            on_model(event.get("model", ""))  # 把回包模型名交给回调做校验
                        usage = event.get("usage")  # 取出 usage 对象（通常在最后一个 chunk）
                        if isinstance(usage, dict) and on_usage:  # usage 有效且提供了回调
                            on_usage(usage)  # 把用量信息交给回调记录审计
                    except (ValueError, UnicodeDecodeError):  # 解析失败不中断流
                        pass  # 忽略该事件的解析错误
                yield status, line, b""  # 产出状态码与原始字节行
        finally:  # 无论成功失败
            if resp is not None:  # 响应对象存在时
                resp.close()  # 关闭响应流
            conn.close()  # 关闭连接


class BridgeHandler(BaseHTTPRequestHandler):  # 本机 HTTP 请求处理器，实现所有对外端点
    server_version = "loomy-bridge/0.17"  # 服务端标识版本

    def log_message(self, fmt, *args):  # 重写默认日志方法，避免原始请求信息泄露到控制台
        pass  # 不输出默认访问日志，改由审计日志器统一脱敏记录

    def _ctx(self):  # 从服务器共享上下文中取出各组件引用
        return self.server.ctx  # 返回服务器对象上挂载的上下文字典

    def _reply(self, status, payload):  # 返回 JSON 响应的统一方法
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")  # 序列化响应体为 UTF-8 字节
        self.send_response(status)  # 发送 HTTP 状态码
        self.send_header("Content-Type", "application/json; charset=utf-8")  # 声明 JSON 响应类型
        self.send_header("Content-Length", str(len(data)))  # 设置响应体长度
        self.send_header("X-Content-Type-Options", "nosniff")  # 禁止 MIME 嗅探
        self.end_headers()  # 结束响应头发送
        self.wfile.write(data)  # 写入响应体

    def _authorized(self):  # 校验本机来源与本地密钥，返回 (是否通过, 拒绝原因)
        host = self.headers.get("Host", "")  # 读取 Host 头
        port = str(self.server.server_address[1])  # 取本机监听端口
        if host not in ("127.0.0.1:" + port, "localhost:" + port):  # Host 必须是本机回环地址
            return False, "拒绝非本机 Host 访问"  # 拒绝跨主机访问
        origin = self.headers.get("Origin", "")  # 读取 Origin 头
        if origin and not origin.startswith(("http://127.0.0.1", "http://localhost")):  # Origin 存在时必须同源
            return False, "拒绝跨站 Origin 访问"  # 拒绝跨站请求
        supplied = self.headers.get("Authorization", "")  # 读取鉴权头
        if supplied.startswith("Bearer "):  # 支持标准 Bearer 形式
            supplied = supplied[7:]  # 去掉 Bearer 前缀取密钥本体
        else:  # 也支持自定义头
            supplied = self.headers.get("X-Local-Secret", "")  # 从自定义头取密钥
        expected = self._ctx()["cfg"]["local_secret"]  # 取出配置中的本地密钥
        if not hmac.compare_digest(supplied, expected):  # 用常量时间比较防止时序侧信道
            return False, "本地密钥校验失败"  # 密钥不匹配则拒绝
        return True, ""  # 校验通过

    def _guard(self):  # 统一前置校验：来源、密钥、限流、熔断
        ok, reason = self._authorized()  # 执行来源与密钥校验
        if not ok:  # 校验失败
            self._reply(403, {"error": reason})  # 返回 403 并说明原因
            return False  # 告知调用方终止处理
        ctx = self._ctx()  # 取出上下文
        if not ctx["limiter"].allow():  # 限流器拒绝本次请求
            self._reply(429, {"error": "本机请求过于频繁，请稍后再试"})  # 返回 429 限流响应
            return False  # 告知调用方终止处理
        ok, reason = ctx["breaker"].check()  # 执行熔断检查
        if not ok:  # 熔断拒绝
            self._reply(503, {"error": reason})  # 返回 503 并说明熔断原因
            return False  # 告知调用方终止处理
        return True  # 全部校验通过

    def do_GET(self):  # 处理 GET 请求：健康检查、模型目录、积分面板、账号池管理
        path = urlsplit(self.path).path  # 解析出纯路径部分，忽略查询串
        if path == "/health":  # 健康检查端点，不需要鉴权
            ctx = self._ctx()  # 取出上下文
            ok, reason = ctx["breaker"].check()  # 检查熔断状态
            self._reply(200, {"status": "ok" if ok else "blocked", "reason": reason, "service": "loomy-bridge 0.17"})  # 返回健康状态
            return  # 处理结束
        if not self._guard():  # 其它端点执行统一前置校验
            return  # 校验失败已回复
        if path == "/v1/models":  # 模型目录端点
            self._serve_models()  # 调用模型目录处理函数
        elif path == "/v1/points":  # 只读积分面板端点
            self._serve_points()  # 调用积分面板处理函数
        elif path == "/v1/account":  # 账号池状态端点
            self._serve_account()  # 调用账号池视图处理函数
        elif path == "/v1/admin/accounts":  # 账号池管理列表端点
            self._serve_admin_accounts()  # 调用账号池列表处理函数
        else:  # 未知路径
            self._reply(404, {"error": "未知端点"})  # 返回 404

    def do_POST(self):  # 处理 POST 请求：对话补全、刷新余额、账号池管理
        path = urlsplit(self.path).path  # 解析出纯路径部分
        if not self._guard():  # 执行统一前置校验
            return  # 校验失败已回复
        if path == "/v1/chat/completions":  # 对话补全端点
            self._serve_chat()  # 调用对话转发处理函数
        elif path == "/v1/messages":  # Anthropic Messages 端点
            self._serve_messages()  # 调用 Anthropic 转换处理函数
        elif path == "/v1/embeddings":  # 向量嵌入端点
            self._passthrough("embeddings")  # 原样透传到上游
        elif path == "/v1/images/generations":  # 生图端点
            self._passthrough("images/generations")  # 原样透传到上游
        elif path == "/v1/points/refresh":  # 刷新余额缓存端点，不消耗额度
            self._ctx()["breaker"].balance_at = 0.0  # 将余额缓存标记为过期
            self._refresh_balance()  # 立即重新查询余额
            self._reply(200, {"ok": True})  # 返回刷新成功
        elif path == "/v1/admin/accounts":  # 新增账号
            self._admin_add_account()  # 调用新增处理函数
        elif path == "/v1/admin/accounts/update":  # 修改账号
            self._admin_update_account()  # 调用修改处理函数
        elif path == "/v1/admin/accounts/remove":  # 删除账号
            self._admin_remove_account()  # 调用删除处理函数
        elif path == "/v1/admin/accounts/renew":  # 强制重新登录
            self._admin_renew_account()  # 调用续期处理函数
        elif path == "/v1/admin/accounts/identity":  # 查看或重绑设备标识
            self._admin_identity()  # 调用设备标识处理函数
        elif path == "/v1/admin/accounts/sms/send":  # 发送短信验证码
            self._admin_sms_send()  # 调用发码处理函数
        elif path == "/v1/admin/accounts/sms/check":  # 短信验证码登录
            self._admin_sms_check()  # 调用验证码校验处理函数
        else:  # 未知路径
            self._reply(404, {"error": "未知端点"})  # 返回 404

    def _read_body(self):  # 读取并校验请求体，返回 (是否成功, 字节体, 错误消息)
        length = int(self.headers.get("Content-Length", "0"))  # 读取请求体长度
        limit = int(self._ctx()["cfg"].get("max_body_bytes", 67108864))  # 读取配置中的体积上限
        if length <= 0:  # 空请求体
            return False, b"", "请求体为空"  # 返回失败
        if length > limit:  # 请求体超过上限
            return False, b"", f"请求体超过 {limit} 字节上限"  # 返回失败
        return True, self.rfile.read(length), ""  # 读取请求体并返回

    def _passthrough(self, suffix):  # 把请求原样透传到上游指定端点，用于 embeddings / images 等无需协议转换的接口
        ctx = self._ctx()  # 取出上下文
        if suffix.startswith("images/") and not ctx["cfg"].get("allow_image_models", False):  # 生图未显式开启
            self._reply(403, {"error": "生图端点默认关闭，如需启用请在 config.json 设置 allow_image_models 并加入模型白名单"})  # 拒绝并说明
            return  # 处理结束
        ok, body, err = self._read_body()  # 读取请求体
        if not ok:  # 读取失败
            self._reply(400, {"error": err})  # 返回 400
            return  # 处理结束
        try:  # 解析请求体提取模型名用于白名单检查
            req = json.loads(body.decode("utf-8"))  # 解析 JSON
        except (ValueError, UnicodeDecodeError):  # 非法 JSON
            self._reply(400, {"error": "请求体不是合法 JSON"})  # 返回 400
            return  # 处理结束
        model = normalize_model_field(req)  # 还原注册前缀并同步改写请求体
        if model and model not in ctx["cfg"]["model_whitelist"]:  # 还原后的模型不在白名单
            self._reply(400, {"error": f"模型 {model} 不在白名单内"})  # 拒绝
            return  # 处理结束
        result = self._rotate_call(lambda session: ctx["upstream"].get_json_post("/" + suffix, req, session=session))  # 换号重试调用上游
        if result is None:  # 所有账号均失败已回复
            return  # 处理结束
        status, payload, acc = result  # 解包结果
        ctx["pool"].report_success(acc)  # 上报账号成功
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")  # 序列化响应
        ctx["logger"].write("passthrough", endpoint=suffix, model=model, status=status)  # 记录审计日志
        self.send_response(status)  # 发送状态码
        self.send_header("Content-Type", "application/json; charset=utf-8")  # 声明 JSON
        self.send_header("Content-Length", str(len(data)))  # 设置长度
        self.end_headers()  # 结束响应头
        self.wfile.write(data)  # 写入响应

    def _serve_account(self):  # 返回账号池视图：调度策略、各账号状态（脱敏），不含密码与会话本体
        ctx = self._ctx()  # 取出上下文
        acc = self._pool_session()  # 取一个账号用于余额刷新
        if acc is not None and not ctx["breaker"].balance_fresh():  # 池可用且余额缓存过期
            self._refresh_balance(acc)  # 刷新余额
        ok, reason = ctx["breaker"].check()  # 查询熔断状态
        view = {  # 构造账号池视图
            "mode": "pool",  # 多账号池模式
            "strategy": ctx["cfg"].get("strategy", "balance"),  # 调度策略
            "count": len(ctx["pool"].accounts),  # 账号总数
            "usable": len(ctx["pool"].usable()),  # 可用账号数
            "available_balance": ctx["breaker"].balance,  # 当前转发账号可用积分
            "daily_balance": ctx["breaker"].daily,  # 每日额度
            "min_balance_threshold": ctx["breaker"].min_balance,  # 熔断阈值
            "healthy": ok,  # 是否健康
            "block_reason": reason,  # 熔断原因
            "rate_limit_per_minute": ctx["limiter"].limit,  # 每分钟限流
            "rate_remaining": ctx["limiter"].remaining(),  # 当前窗口剩余额度
            "whitelist": ctx["cfg"]["model_whitelist"],  # 白名单模型
            "auth_failures": ctx["breaker"].auth_fails,  # 连续鉴权失败数
            "upstream_failures": ctx["breaker"].upstream_fails,  # 连续上游错误数
            "accounts": [public_dict(a) for a in ctx["pool"].accounts],  # 各账号公开状态
        }  # 视图构造结束
        ctx["logger"].write("account_viewed", healthy=ok)  # 记录审计日志
        self._reply(200, view)  # 返回视图

    def _rotate_call(self, fn):  # 非流式换号重试：鉴权失败换下一个账号，返回 (状态, 响应, 账号) 或 None（已回复错误）
        ctx = self._ctx()  # 取出上下文
        tried = set()  # 已尝试过的账号名
        retries = int(ctx["cfg"].get("max_retries", 2))  # 最大换号次数
        for _ in range(retries + 1):  # 最多尝试 retries+1 个账号
            try:  # 取号失败（如池为空）
                acc = ctx["pool"].acquire(exclude=tried)  # 按策略取未尝试过的账号
            except Exception as exc:  # 池不可用
                self._reply(503, {"error": f"账号池不可用：{exc}"})  # 回复并终止
                return None  # 告知调用方已处理
            tried.add(acc.name)  # 登记已尝试
            try:  # 调用上游
                status, payload = fn(acc.session)  # 用该账号会话调用
            except UpstreamAuthFault as exc:  # 鉴权失败：换号重试
                ctx["pool"].report_failure(acc, exc.status, str(exc.payload)[:200])  # 上报失败并冷却
                continue  # 尝试下一个账号
            except (TimeoutError, ConnectionError, ssl.SSLError) as exc:  # 上游读超时、断连或 TLS 层错误：不换号直接报错
                self._reply(504, {"error": f"上游无响应（{type(exc).__name__}），请稍后重试"})  # 回复超时错误并结束
                return None  # 告知调用方已处理
            return status, payload, acc  # 返回成功结果
        self._reply(503, {"error": "所有账号均鉴权失败，请检查账号凭据后重试"})  # 全部失败
        return None  # 告知调用方已处理

    def _rotate_stream(self, body, on_model, on_usage, on_success):  # 流式换号重试：首块鉴权失败才换号，成功后回调上报
        ctx = self._ctx()  # 取出上下文
        tried = set()  # 已尝试过的账号名
        retries = int(ctx["cfg"].get("max_retries", 2))  # 最大换号次数
        for _ in range(retries + 1):  # 最多尝试 retries+1 个账号
            try:  # 取号失败
                acc = ctx["pool"].acquire(exclude=tried)  # 按策略取未尝试过的账号
            except Exception as exc:  # 池不可用
                yield 503, b"", json.dumps({"error": f"账号池不可用：{exc}"}, ensure_ascii=False).encode("utf-8")  # 产出错误
                return  # 结束
            tried.add(acc.name)  # 登记已尝试
            gen = ctx["upstream"].stream_chat(body, on_model, on_usage, session=acc.session)  # 用该账号会话建立上游流
            try:  # 预读首块判断账号是否可用
                status, line, err = next(gen)  # 取第一个产出
            except UpstreamAuthFault as exc:  # 首块即鉴权失败：换号重试
                ctx["pool"].report_failure(acc, exc.status, str(exc.payload)[:200])  # 上报失败并冷却
                continue  # 尝试下一个账号
            except StopIteration:  # 流意外结束
                return  # 结束
            except (TimeoutError, ConnectionError, ssl.SSLError) as exc:  # 首块前上游读超时、断连或 TLS 层错误（上游静默挂起）
                ctx["logger"].write("chat_upstream_timeout", error=type(exc).__name__)  # 记录超时审计日志
                yield 504, b"", json.dumps({"error": f"上游无响应（{type(exc).__name__}），请稍后重试"}, ensure_ascii=False).encode("utf-8")  # 产出超时错误块
                return  # 结束
            if status != 200:  # 非鉴权类错误：不换号，直接交给调用方
                yield status, line, err  # 产出错误块
                return  # 结束
            yield status, line, err  # 首块正常，先产出
            try:  # 逐块产出期间上游超时或断连在此兜底
                for item in gen:  # 继续逐块产出
                    yield item  # 透传
            except (TimeoutError, ConnectionError, ssl.SSLError) as exc:  # 流中途上游无响应、断连或 TLS 层错误
                ctx["logger"].write("chat_upstream_timeout", error=type(exc).__name__)  # 记录中断审计日志
                yield 504, b"", json.dumps({"error": f"上游流中断（{type(exc).__name__}）"}, ensure_ascii=False).encode("utf-8")  # 产出中断错误块
            else:  # 流完整结束才视为该账号成功
                on_success(acc)  # 流成功结束后上报账号
            return  # 结束
        yield 503, b"", json.dumps({"error": "所有账号均鉴权失败，请检查账号凭据后重试"}, ensure_ascii=False).encode("utf-8")  # 全部失败

    def _serve_admin_accounts(self):  # 账号池列表：返回脱敏快照
        ctx = self._ctx()  # 取出上下文
        ctx["logger"].write("admin_accounts_listed")  # 记录审计日志
        self._reply(200, ctx["pool"].snapshot())  # 返回池快照

    def _admin_add_account(self):  # 新增账号：可带密码立即登录，或直接粘贴会话
        ctx = self._ctx()  # 取出上下文
        ok, body, err = self._read_body()  # 读取请求体
        if not ok:  # 读取失败
            self._reply(400, {"error": err})  # 返回 400
            return  # 处理结束
        try:  # 解析请求体
            req = json.loads(body.decode("utf-8"))  # 解析 JSON
        except (ValueError, UnicodeDecodeError):  # 非法 JSON
            self._reply(400, {"error": "请求体不是合法 JSON"})  # 返回 400
            return  # 处理结束
        name = str(req.get("name") or "").strip()  # 账号名
        if not name:  # 缺账号名
            self._reply(400, {"error": "账号名不能为空"})  # 拒绝
            return  # 处理结束
        try:  # 新增可能失败（重名等）
            acc = ctx["pool"].add_account(  # 新增账号并绑定设备标识
                name,  # 账号名
                loginid=str(req.get("loginid") or ""),  # 手机号
                password=str(req.get("password") or ""),  # 密码（仅存本机）
                session=str(req.get("session") or ""),  # 可选：直接粘贴会话
                userid=str(req.get("userid") or ""),  # 可选：用户 ID
            )  # 新增结束
        except PoolError as exc:  # 重名等池错误
            self._reply(400, {"error": str(exc)})  # 回复错误
            return  # 处理结束
        if req.get("login") and acc.loginid and acc.password:  # 要求立即登录且带密码
            try:  # 登录失败不阻断新增
                ctx["pool"].ensure_session(acc, force=True)  # 立即密码登录
            except Exception as exc:  # 登录失败
                ctx["logger"].write("account_login_failed", account=name, error=str(exc)[:200])  # 记录审计
        ctx["logger"].write("account_added", account=name)  # 记录审计日志（不含密码）
        self._reply(200, {"ok": True, "account": public_dict(acc)})  # 返回脱敏视图

    def _admin_update_account(self):  # 修改账号：loginid / password / enabled
        ctx = self._ctx()  # 取出上下文
        ok, body, err = self._read_body()  # 读取请求体
        if not ok:  # 读取失败
            self._reply(400, {"error": err})  # 返回 400
            return  # 处理结束
        try:  # 解析请求体
            req = json.loads(body.decode("utf-8"))  # 解析 JSON
        except (ValueError, UnicodeDecodeError):  # 非法 JSON
            self._reply(400, {"error": "请求体不是合法 JSON"})  # 返回 400
            return  # 处理结束
        name = str(req.get("name") or "").strip()  # 账号名
        if not name:  # 缺账号名
            self._reply(400, {"error": "账号名不能为空"})  # 拒绝
            return  # 处理结束
        try:  # 修改可能失败（账号不存在）
            acc = ctx["pool"].update_account(  # 修改字段
                name,  # 账号名
                loginid=req.get("loginid"),  # 新手机号（可选）
                password=req.get("password"),  # 新密码（可选，改密码会清空旧会话）
                enabled=req.get("enabled"),  # 启用开关（可选）
            )  # 修改结束
        except PoolError as exc:  # 账号不存在
            self._reply(400, {"error": str(exc)})  # 回复错误
            return  # 处理结束
        ctx["logger"].write("account_updated", account=name)  # 记录审计日志
        self._reply(200, {"ok": True, "account": public_dict(acc)})  # 返回脱敏视图

    def _admin_remove_account(self):  # 删除账号
        ctx = self._ctx()  # 取出上下文
        ok, body, err = self._read_body()  # 读取请求体
        if not ok:  # 读取失败
            self._reply(400, {"error": err})  # 返回 400
            return  # 处理结束
        try:  # 解析请求体
            req = json.loads(body.decode("utf-8"))  # 解析 JSON
        except (ValueError, UnicodeDecodeError):  # 非法 JSON
            self._reply(400, {"error": "请求体不是合法 JSON"})  # 返回 400
            return  # 处理结束
        name = str(req.get("name") or "").strip()  # 账号名
        removed = ctx["pool"].remove_account(name)  # 删除
        if not removed:  # 删除失败
            self._reply(400, {"error": f"没有名为 {name} 的账号"})  # 回复错误
            return  # 处理结束
        ctx["logger"].write("account_removed", account=name)  # 记录审计日志
        self._reply(200, {"ok": True, "removed": name})  # 返回结果

    def _admin_renew_account(self):  # 强制重新登录并刷新额度
        ctx = self._ctx()  # 取出上下文
        ok, body, err = self._read_body()  # 读取请求体
        if not ok:  # 读取失败
            self._reply(400, {"error": err})  # 返回 400
            return  # 处理结束
        try:  # 解析请求体
            req = json.loads(body.decode("utf-8"))  # 解析 JSON
        except (ValueError, UnicodeDecodeError):  # 非法 JSON
            self._reply(400, {"error": "请求体不是合法 JSON"})  # 返回 400
            return  # 处理结束
        name = str(req.get("name") or "").strip()  # 账号名
        try:  # 续期可能失败（无凭据等）
            ctx["pool"].ensure_session(ctx["pool"].get(name), force=True)  # 强制重新登录
            ctx["pool"].refresh_quota(ctx["pool"].get(name))  # 刷新额度
        except PoolError as exc:  # 账号不存在
            self._reply(400, {"error": str(exc)})  # 回复错误
            return  # 处理结束
        except Exception as exc:  # 登录失败等
            self._reply(400, {"error": str(exc)[:200]})  # 回复错误
            return  # 处理结束
        ctx["logger"].write("account_renewed", account=name)  # 记录审计日志
        self._reply(200, {"ok": True, "account": public_dict(ctx["pool"].get(name))})  # 返回脱敏视图

    def _admin_identity(self):  # 查看或重绑设备标识：regenerate=true 时换全新设备并强制重登
        ctx = self._ctx()  # 取出上下文
        ok, body, err = self._read_body()  # 读取请求体
        if not ok:  # 读取失败
            self._reply(400, {"error": err})  # 返回 400
            return  # 处理结束
        try:  # 解析请求体
            req = json.loads(body.decode("utf-8"))  # 解析 JSON
        except (ValueError, UnicodeDecodeError):  # 非法 JSON
            self._reply(400, {"error": "请求体不是合法 JSON"})  # 返回 400
            return  # 处理结束
        name = str(req.get("name") or "").strip()  # 账号名
        regenerate = bool(req.get("regenerate"))  # 是否重绑
        acc = ctx["pool"].get(name)  # 查找账号
        if acc is None:  # 不存在
            self._reply(400, {"error": f"没有名为 {name} 的账号"})  # 回复错误
            return  # 处理结束
        if regenerate:  # 重绑模式
            try:  # 重绑并强制重登
                acc = ctx["pool"].rebind_identity(name)  # 生成新设备标识并重新登录
            except Exception as exc:  # 重绑失败
                self._reply(400, {"error": str(exc)[:200]})  # 回复错误
                return  # 处理结束
            ctx["logger"].write("identity_rebound", account=name)  # 记录审计日志
            self._reply(200, {"ok": True, "account": public_dict(acc)})  # 返回脱敏视图
            return  # 处理结束
        ctx["logger"].write("identity_viewed", account=name)  # 记录审计日志
        self._reply(200, {"ok": True, "identity": acc.identity_view()})  # 返回标识视图

    def _admin_sms_send(self):  # 向账号绑定的手机号发送短信验证码
        ctx = self._ctx()  # 取出上下文
        ok, body, err = self._read_body()  # 读取请求体
        if not ok:  # 读取失败
            self._reply(400, {"error": err})  # 返回 400
            return  # 处理结束
        try:  # 解析请求体
            req = json.loads(body.decode("utf-8"))  # 解析 JSON
        except (ValueError, UnicodeDecodeError):  # 非法 JSON
            self._reply(400, {"error": "请求体不是合法 JSON"})  # 返回 400
            return  # 处理结束
        name = str(req.get("name") or "").strip()  # 账号名
        acc = ctx["pool"].get(name)  # 查找账号
        if acc is None:  # 不存在
            self._reply(400, {"error": f"没有名为 {name} 的账号"})  # 回复错误
            return  # 处理结束
        phone = str(req.get("phone") or acc.loginid or "").strip()  # 缺省用账号绑定手机号
        if not phone:  # 没有手机号
            self._reply(400, {"error": "缺少手机号：请先在账号中填写 loginid 或在请求体提供 phone"})  # 拒绝
            return  # 处理结束
        try:  # 发码可能失败
            ctx["pool"].client.ensure_identity(acc)  # 确保账号有设备标识
            payload = ctx["pool"].client.send_sms_code(phone, acc.identity)  # 请求发送验证码
        except Exception as exc:  # 发码失败
            self._reply(400, {"error": str(exc)[:200]})  # 回复错误
            return  # 处理结束
        msgid = str((payload.get("data") or {}).get("msgid") or "")  # 取出 msgid
        if not msgid:  # 没拿到 msgid
            self._reply(502, {"error": "发码成功但未返回 msgid"})  # 回复错误
            return  # 处理结束
        ctx["logger"].write("sms_code_sent", account=name)  # 记录审计日志
        self._reply(200, {"ok": True, "msgid": msgid})  # 返回 msgid 供随后校验

    def _admin_sms_check(self):  # 校验短信验证码并登录，session 写入账号
        ctx = self._ctx()  # 取出上下文
        ok, body, err = self._read_body()  # 读取请求体
        if not ok:  # 读取失败
            self._reply(400, {"error": err})  # 返回 400
            return  # 处理结束
        try:  # 解析请求体
            req = json.loads(body.decode("utf-8"))  # 解析 JSON
        except (ValueError, UnicodeDecodeError):  # 非法 JSON
            self._reply(400, {"error": "请求体不是合法 JSON"})  # 返回 400
            return  # 处理结束
        name = str(req.get("name") or "").strip()  # 账号名
        code = str(req.get("code") or "").strip()  # 用户输入的验证码
        msgid = str(req.get("msgid") or "").strip()  # 发码时返回的 msgid
        if not (name and code and msgid):  # 三要素缺一
            self._reply(400, {"error": "name / code / msgid 三者缺一"})  # 拒绝
            return  # 处理结束
        acc = ctx["pool"].get(name)  # 查找账号
        if acc is None:  # 不存在
            self._reply(400, {"error": f"没有名为 {name} 的账号"})  # 回复错误
            return  # 处理结束
        try:  # 校验登录
            ctx["pool"].client.ensure_identity(acc)  # 确保设备标识
            got = ctx["pool"].client.login_by_sms(acc.loginid or "", code, msgid, acc.identity)  # 验证码登录
        except Exception as exc:  # 验证失败
            self._reply(400, {"error": str(exc)[:200]})  # 回复错误
            return  # 处理结束
        acc.session = got["session"]  # 写入会话
        acc.userid = got.get("userid", "")  # 写入用户 ID
        acc.obtained_at = int(time.time())  # 签发时间
        acc.expire_at = acc.obtained_at + 14 * 24 * 3600  # 14 天有效
        acc.last_error = ""  # 清空最近错误
        ctx["pool"].save()  # 落盘会话
        ctx["logger"].write("sms_login_ok", account=name)  # 记录审计日志
        self._reply(200, {"ok": True, "account": public_dict(acc)})  # 返回脱敏视图

    def _serve_messages(self):  # Anthropic Messages 协议端点：转换请求→换号调用上游→转换响应
        ctx = self._ctx()  # 取出上下文
        ok, body, err = self._read_body()  # 读取请求体
        if not ok:  # 读取失败
            self._reply(400, {"error": err})  # 返回 400
            return  # 处理结束
        try:  # 解析请求
            req = json.loads(body.decode("utf-8"))  # 解析 JSON
        except (ValueError, UnicodeDecodeError):  # 非法 JSON
            self._reply(400, {"error": "请求体不是合法 JSON"})  # 返回 400
            return  # 处理结束
        from anthropic_adapter import StreamTranslator, to_openai  # 延迟导入转换器，避免影响主链路
        openai_req, valid = to_openai(req)  # 转换 Anthropic 请求为 OpenAI 请求
        if not valid:  # 转换失败
            self._reply(400, {"error": "请求体不是合法的 Anthropic Messages 格式"})  # 返回 400
            return  # 处理结束
        model = normalize_model_field(openai_req)  # 还原注册前缀并同步改写转换后的请求体
        if model not in ctx["cfg"]["model_whitelist"]:  # 还原后的模型不在白名单
            self._reply(400, {"error": f"模型 {model} 不在白名单内，允许的模型：{', '.join(ctx['cfg']['model_whitelist'])}"})  # 拒绝
            return  # 处理结束
        upstream_body = json.dumps(openai_req, ensure_ascii=False).encode("utf-8")  # 序列化转换后的请求
        translated_body = body  # 保存原始请求体备用（非流式需要）
        mismatch = [False]  # 回落标记
        usage_box = [{}]  # 用量容器

        def on_model(returned):  # 回包模型校验回调
            if returned and returned.lower() != model.lower():  # 不一致
                mismatch[0] = True  # 标记回落
                ctx["logger"].write("model_mismatch", requested=model, returned=returned, protocol="anthropic")  # 审计告警

        def on_usage(usage):  # 用量回调
            usage_box[0] = usage  # 保存用量

        stream = bool(openai_req.get("stream", False))  # 是否流式
        started_at = time.monotonic()  # 记录开始时间
        if not stream:  # 非流式：收集完整响应后转换
            final_status = 500  # 初始化状态码
            chunks = []  # 响应块列表
            err_bytes = b""  # 错误体
            for status, line, err in self._rotate_stream(upstream_body, on_model, on_usage, lambda acc: ctx["pool"].report_success(acc)):  # 换号重试读取上游
                final_status = status  # 更新状态码
                if err:  # 错误
                    err_bytes = err  # 保存
                elif line:  # 正常
                    chunks.append(line)  # 收集
            elapsed = round(time.monotonic() - started_at, 3)  # 耗时
            if err_bytes:  # 上游错误
                self.send_response(final_status)  # 发送错误状态
                self.send_header("Content-Type", "application/json; charset=utf-8")  # 声明 JSON
                self.end_headers()  # 结束响应头
                self.wfile.write(err_bytes)  # 写入错误体
                return  # 处理结束
            try:  # 解析并转换响应
                obj = json.loads(b"".join(chunks).decode("utf-8", errors="replace"))  # 解析 OpenAI 响应
                result = StreamTranslator(model).to_nonstream(obj)  # 转换为 Anthropic 响应
            except (ValueError, UnicodeDecodeError):  # 转换失败
                self._reply(502, {"error": "上游响应转换失败"})  # 返回 502
                return  # 处理结束
            data = json.dumps(result, ensure_ascii=False).encode("utf-8")  # 序列化
            ctx["logger"].write("messages_nonstream", model=model, status=final_status, seconds=elapsed, mismatch=mismatch[0], points_consumed=usage_box[0].get("points_consumed", 0))  # 审计日志
            self.send_response(final_status)  # 发送状态码
            self.send_header("Content-Type", "application/json; charset=utf-8")  # 声明 JSON
            self.send_header("Content-Length", str(len(data)))  # 设置长度
            self.send_header("X-Loomy-Model-Mismatch", "1" if mismatch[0] else "0")  # 回落标记
            self.end_headers()  # 结束响应头
            self.wfile.write(data)  # 写入响应
            return  # 处理结束
        translator = StreamTranslator(model)  # 创建流转换器
        self.send_response(200)  # 发送 200
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")  # 声明 SSE
        self.send_header("Cache-Control", "no-cache")  # 禁止缓存
        self.send_header("Connection", "close")  # 流结束关闭
        self.send_header("X-Loomy-Model-Mismatch", "pending")  # 回落状态未知
        self.end_headers()  # 结束响应头
        try:  # 写入开始事件
            self.wfile.write(translator.start().encode("utf-8"))  # 写入 Anthropic 流开始事件
            self.wfile.flush()  # 立即刷新
            for status, line, err in self._rotate_stream(upstream_body, on_model, on_usage, lambda acc: ctx["pool"].report_success(acc)):  # 换号重试逐块读取上游
                if line.startswith(b'data: {'):  # SSE 数据事件
                    try:  # 解析事件
                        event = json.loads(line[6:].decode("utf-8", errors="replace"))  # 解析 JSON
                        text = translator.feed(event)  # 转换成 Anthropic 事件
                        if text:  # 有转换结果
                            self.wfile.write(text.encode("utf-8"))  # 写入
                            self.wfile.flush()  # 刷新
                    except (ValueError, UnicodeDecodeError):  # 解析失败忽略
                        pass  # 继续
                elif err:  # 上游错误
                    self.wfile.write(b": upstream error " + err[:300] + b"\n\n")  # SSE 注释形式写出
                    self.wfile.flush()  # 刷新
            self.wfile.write(translator.finish().encode("utf-8"))  # 写入结束事件
            self.wfile.flush()  # 刷新
            elapsed = round(time.monotonic() - started_at, 3)  # 耗时
            ctx["logger"].write("messages_stream_end", model=model, seconds=elapsed, mismatch=mismatch[0], points_consumed=usage_box[0].get("points_consumed", 0))  # 审计日志
        except (BrokenPipeError, ConnectionResetError):  # 客户端断开
            ctx["logger"].write("messages_client_disconnect", model=model)  # 审计日志

    def _serve_models(self):  # 返回白名单过滤后的模型目录，格式为 OpenAI 标准
        ctx = self._ctx()  # 取出上下文
        catalog = ctx["catalog"]  # 取出当前模型目录
        data = [  # 按白名单过滤并转换成 OpenAI 模型对象
            {  # 单个模型对象
                "id": m["id"],  # 模型 ID，直接作为路由凭据
                "object": "model",  # 固定为 model
                "created": 0,  # 创建时间用 0 占位
                "owned_by": "loomy-bridge",  # 标注所属为本网关
                "name": m.get("name", m["id"]),  # 显示名，含倍率信息
                "context_length": m.get("context_length", 131072),  # 上下文长度
                "max_output_tokens": m.get("max_output_tokens", 65536),  # 最大输出长度
            }  # 单个模型对象结束
            for m in catalog  # 遍历模型目录
            if m["id"] in ctx["cfg"]["model_whitelist"] and m["id"] not in ctx["cfg"].get("exclude_model_ids", [])  # 只保留白名单且未被排除的模型
        ]  # 模型对象列表构造结束
        ctx["logger"].write("models_listed", count=len(data))  # 记录一次目录查询审计日志
        self._reply(200, {"object": "list", "data": data})  # 返回 OpenAI 标准目录响应

    def _pool_session(self):  # 取一个可用账号用于只读查询，池不可用时返回 None（由调用方决定如何回复）
        ctx = self._ctx()  # 取出上下文
        try:  # 取号失败（池为空等）
            acc = ctx["pool"].acquire()  # 按策略取一个账号
        except Exception:  # 池不可用
            return None  # 告知调用方无可用账号
        return acc  # 返回账号

    def _refresh_balance(self, acc):  # 调用上游积分接口刷新熔断器的余额缓存，acc 为执行查询的账号
        ctx = self._ctx()  # 取出上下文
        try:  # 查询失败（含鉴权失败）时不抛出
            status, payload = ctx["upstream"].get_json("/points/records?pageNo=1&pageSize=1&recordType=all", session=acc.session)  # 查询积分流水首条
        except UpstreamAuthFault as exc:  # 会话失效
            ctx["pool"].report_failure(acc, exc.status, "余额查询鉴权失败")  # 上报并冷却
            return  # 终止刷新
        if status == 200 and isinstance(payload.get("data"), dict):  # 上游返回成功且数据结构正确
            data = payload["data"]  # 取出数据体
            available = data.get("availableBalance", data.get("balance", 0))  # 取可用积分，缺失时回落总余额
            daily = data.get("dailyBalance", 0)  # 取每日额度
            ctx["breaker"].set_balance(available, daily)  # 写入熔断器缓存
            ctx["logger"].write("balance_refreshed", status=status)  # 记录刷新成功审计日志
        else:  # 上游查询失败
            ctx["logger"].write("balance_refresh_failed", status=status)  # 记录刷新失败审计日志
        ctx["pool"].report_success(acc)  # 查询完成上报账号成功

    def _serve_points(self):  # 返回只读积分面板数据，不含任何请求体或会话信息
        ctx = self._ctx()  # 取出上下文
        acc = self._pool_session()  # 取一个账号执行只读查询
        if acc is None:  # 池里没有可用账号
            self._reply(503, {"error": "账号池没有可用账号，请先添加账号或启动 Loomy 桌面端"})  # 回复错误
            return  # 处理结束
        if not ctx["breaker"].balance_fresh():  # 余额缓存过期时先刷新
            self._refresh_balance(acc)  # 用该账号刷新余额
        try:  # 查询流水失败不中断面板
            status, payload = ctx["upstream"].get_json("/points/records?pageNo=1&pageSize=8&recordType=all", session=acc.session)  # 查询最近 8 条积分流水
        except UpstreamAuthFault as exc:  # 会话失效
            ctx["pool"].report_failure(acc, exc.status, "流水查询鉴权失败")  # 上报并冷却
            self._reply(503, {"error": "账号会话失效，请稍后重试"})  # 回复错误
            return  # 处理结束
        ctx["pool"].report_success(acc)  # 查询完成上报成功
        data = payload.get("data", {}) if isinstance(payload, dict) else {}  # 安全取出数据体
        view = {  # 构造只含数字的面板视图，防止上游文本字段夹带敏感信息
            "availableBalance": data.get("availableBalance"),  # 可用积分
            "balance": data.get("balance"),  # 总余额
            "dailyBalance": data.get("dailyBalance"),  # 每日额度
            "dailyCycleDate": data.get("dailyCycleDate"),  # 业务日标识
            "records": [  # 最近流水摘要
                {  # 单条流水
                    "modelName": r.get("modelName"),  # 模型名
                    "direction": r.get("direction"),  # 收支方向
                    "pointsActual": r.get("pointsActual"),  # 实际积分变动
                    "createdAt": r.get("createdAt"),  # 发生时间
                }  # 单条流水结束
                for r in data.get("list", [])[:8] if isinstance(r, dict)  # 只取前 8 条且类型为字典
            ],  # 流水摘要结束
        }  # 面板视图构造结束
        ctx["logger"].write("points_viewed", status=status)  # 记录面板查询审计日志
        self._reply(200, view)  # 返回面板数据

    def _serve_chat(self):  # 转发对话请求，SSE 流式透传并做回包模型校验
        ctx = self._ctx()  # 取出上下文
        ok, body, err = self._read_body()  # 读取请求体
        if not ok:  # 读取失败
            self._reply(400, {"error": err})  # 返回 400 并说明原因
            return  # 处理结束
        try:  # 尝试解析请求 JSON 以提取模型名
            req = json.loads(body.decode("utf-8"))  # 解析请求体
        except (ValueError, UnicodeDecodeError):  # 请求体不是合法 JSON
            self._reply(400, {"error": "请求体不是合法 JSON"})  # 返回 400
            return  # 处理结束
        model = normalize_model_field(req)  # 还原注册前缀并同步改写请求体
        whitelist = ctx["cfg"]["model_whitelist"]  # 读取模型白名单
        if model not in whitelist:  # 还原后的模型不在白名单内
            self._reply(400, {"error": f"模型 {model} 不在白名单内，允许的模型：{', '.join(whitelist)}"})  # 拒绝并列出可用模型
            return  # 处理结束
        upstream_body = json.dumps(req, ensure_ascii=False).encode("utf-8")  # 用还原后的请求体转发上游
        stream = bool(req.get("stream", False))  # 判断客户端是否要求流式响应
        started = [False]  # 用列表包装标志以便在回调中修改
        seen_model = [None]  # 记录回包中出现的模型名
        mismatch = [False]  # 记录是否检测到模型静默回落
        usage_box = [{}]  # 记录上游返回的用量信息（tokens 与扣分）

        def on_model(returned):  # 内部回调：校验回包模型名是否与请求一致
            seen_model[0] = returned  # 保存回包模型名
            if returned and returned.lower() != model.lower():  # 回包模型与请求模型不一致
                mismatch[0] = True  # 标记发生静默回落
                if ctx["cfg"].get("verify_response_model", True):  # 配置要求校验时记录告警
                    ctx["logger"].write("model_mismatch", requested=model, returned=returned)  # 写入回落告警审计日志

        def on_usage(usage):  # 内部回调：保存上游用量信息用于审计
            usage_box[0] = usage  # 覆盖保存最新的用量对象

        def usage_fields():  # 从用量对象中提取审计字段
            u = usage_box[0]  # 取出用量对象
            detail = u.get("completion_tokens_details") or {}  # 取出完成 token 明细
            return {  # 返回审计字段字典
                "prompt_tokens": u.get("prompt_tokens", 0),  # 输入 token 数
                "completion_tokens": u.get("completion_tokens", 0),  # 输出 token 数
                "total_tokens": u.get("total_tokens", 0),  # 总 token 数
                "reasoning_tokens": detail.get("reasoning_tokens", 0),  # 思考 token 数
                "points_consumed": u.get("points_consumed", 0),  # 本次扣除积分
            }  # 字段字典结束

        started_at = time.monotonic()  # 记录请求开始时间用于耗时统计
        if not stream:  # 非流式请求：缓冲完整响应后一次性返回
            final_status = 500  # 初始化最终状态码
            error_bytes = b""  # 初始化错误响应体
            chunks = []  # 初始化响应块列表
            for status, line, err_bytes in self._rotate_stream(upstream_body, on_model, on_usage, lambda acc: ctx["pool"].report_success(acc)):  # 换号重试逐块读取上游响应
                final_status = status  # 更新状态码
                if err_bytes:  # 出现错误响应
                    error_bytes = err_bytes  # 保存错误体
                elif line:  # 正常响应块
                    chunks.append(line)  # 收集响应块
                    try:  # 非流式响应是一次性 JSON，直接解析 usage
                        payload = json.loads(line.decode("utf-8", errors="replace"))  # 解析响应 JSON
                        if isinstance(payload.get("usage"), dict):  # usage 存在
                            on_usage(payload["usage"])  # 记录用量
                    except (ValueError, UnicodeDecodeError):  # 解析失败忽略
                        pass  # 不影响响应
            elapsed = round(time.monotonic() - started_at, 3)  # 计算耗时
            ctx["logger"].write("chat_nonstream", model=model, status=final_status, seconds=elapsed, mismatch=mismatch[0], **usage_fields())  # 记录非流式请求审计日志（含用量）
            payload = b"".join(chunks) or error_bytes  # 合并响应块，为空时取错误体
            self.send_response(final_status)  # 发送状态码
            self.send_header("Content-Type", "application/json; charset=utf-8")  # 声明 JSON 响应
            self.send_header("Content-Length", str(len(payload)))  # 设置响应体长度
            self.send_header("X-Loomy-Model-Mismatch", "1" if mismatch[0] else "0")  # 通过响应头暴露回落检测结果
            self.end_headers()  # 结束响应头
            self.wfile.write(payload)  # 写入响应体
            return  # 处理结束
        self.send_response(200)  # 流式请求先发送 200 状态码
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")  # 声明 SSE 响应类型
        self.send_header("Cache-Control", "no-cache")  # 禁止缓存
        self.send_header("X-Loomy-Model-Mismatch", "pending")  # 流式开始时回落状态未知
        self.send_header("Connection", "close")  # 流结束后关闭连接
        self.end_headers()  # 结束响应头发送
        try:  # 捕获客户端提前断开的情况
            for status, line, err_bytes in self._rotate_stream(upstream_body, on_model, on_usage, lambda acc: ctx["pool"].report_success(acc)):  # 换号重试逐块读取上游 SSE
                if not started[0]:  # 首块到达时记录日志
                    started[0] = True  # 标记已开始输出
                    ctx["logger"].write("chat_stream_start", model=model, status=status)  # 记录流开始审计日志
                if line:  # 正常数据块
                    self.wfile.write(line)  # 写入本机连接
                    self.wfile.flush()  # 立即刷新保证低延迟
                elif err_bytes:  # 上游错误体以 SSE 注释形式返回
                    self.wfile.write(b": upstream error " + err_bytes[:300] + b"\n\n")  # 以 SSE 注释写出错误片段
                    self.wfile.flush()  # 立即刷新
            elapsed = round(time.monotonic() - started_at, 3)  # 计算总耗时
            ctx["logger"].write("chat_stream_end", model=model, seconds=elapsed, mismatch=mismatch[0], returned=seen_model[0], **usage_fields())  # 记录流结束审计日志（含用量）
        except (BrokenPipeError, ConnectionResetError):  # 客户端主动断开连接
            ctx["logger"].write("chat_client_disconnect", model=model)  # 记录断开审计日志


def _quota_of(upstream, session):  # 查询单账号额度视图，供账号池守护线程刷新使用
    status, payload = upstream.get_json("/points/records?pageNo=1&pageSize=1&recordType=all", session=session)  # 查询积分流水首条
    data = payload.get("data") if isinstance(payload, dict) else {}  # 安全取出数据体
    return {  # 返回额度三要素
        "balance": data.get("balance"),  # 总余额
        "daily_balance": data.get("dailyBalance"),  # 每日额度
        "available": data.get("availableBalance", data.get("balance")),  # 可用积分，缺失回落总余额
    }  # 额度视图结束


def refresh_catalog(cfg, upstream, logger, pool=None):  # 启动时刷新模型目录，失败时回落缓存再回落内置清单
    session = None  # 默认不使用特定账号会话
    if pool is not None:  # 有账号池时优先用池内账号拉目录
        try:  # 取号失败回落无会话模式
            session = pool.acquire().session  # 取一个账号的会话
        except Exception:  # 池不可用
            logger.write("catalog_acquire_failed", error="pool unavailable")  # 记录后继续
    try:  # 尝试从上游拉取最新目录
        status, payload = upstream.get_json("/models", need_trace=False, session=session)  # 调用上游模型列表接口
        rows = payload.get("data", []) if isinstance(payload, dict) else []  # 安全取出数据行
        chat_rows = [  # 过滤出对话模型行
            r for r in rows  # 遍历所有行
            if isinstance(r, dict) and r.get("type", "chat") == "chat" and r.get("id") not in cfg.get("exclude_model_ids", [])  # 排除非对话与排除项
        ]  # 对话模型过滤结束
        if cfg.get("allow_image_models", False):  # 配置允许生图模型时
            chat_rows += [r for r in rows if isinstance(r, dict) and r.get("type") == "image" and r.get("id") not in cfg.get("exclude_model_ids", [])]  # 追加生图模型
        if chat_rows:  # 拉取到有效模型行
            CATALOG_CACHE_PATH.write_text(json.dumps(chat_rows, ensure_ascii=False, indent=2), encoding="utf-8")  # 写入缓存文件
            logger.write("catalog_refreshed", source="upstream", count=len(chat_rows))  # 记录刷新成功审计日志
            return chat_rows  # 返回上游目录
    except Exception as exc:  # 上游不可达或解析异常
        logger.write("catalog_refresh_error", error=type(exc).__name__)  # 记录异常类型，不记录异常详情
    if CATALOG_CACHE_PATH.is_file():  # 上游失败时尝试读取本地缓存
        try:  # 尝试解析缓存
            rows = json.loads(CATALOG_CACHE_PATH.read_text(encoding="utf-8"))  # 读取并解析缓存
            if isinstance(rows, list) and rows:  # 缓存有效
                logger.write("catalog_fallback", source="cache", count=len(rows))  # 记录使用缓存审计日志
                return rows  # 返回缓存目录
        except (ValueError, OSError):  # 缓存损坏
            pass  # 忽略损坏的缓存继续回落
    logger.write("catalog_fallback", source="builtin", count=len(BUILTIN_CATALOG))  # 记录使用内置清单审计日志
    return BUILTIN_CATALOG  # 返回内置兜底清单


def main():  # 程序入口：装配所有组件并启动本机 HTTP 服务
    cfg = load_config()  # 加载并校验配置
    logger = AuditLogger(cfg)  # 创建脱敏审计日志器
    breaker = CircuitBreaker(cfg, lambda msg: logger.write("circuit", message=msg))  # 创建熔断器并绑定告警回调
    limiter = RateLimiter(cfg.get("rate_limit_per_minute", 20))  # 创建限流器
    pool = AccountPool(cfg, logger=lambda msg: logger.write("pool", message=msg))  # 创建多账号池（额度回调稍后注入）
    upstream = UpstreamClient(cfg, pool, breaker, logger)  # 上游客户端以账号池为会话来源
    pool.quota_fn = lambda session: _quota_of(upstream, session)  # 注入额度查询回调，打破循环依赖
    catalog = refresh_catalog(cfg, upstream, logger, pool)  # 启动时刷新模型目录
    ctx = {"cfg": cfg, "logger": logger, "pool": pool, "breaker": breaker, "limiter": limiter, "upstream": upstream, "catalog": catalog}  # 组装共享上下文
    BridgeHandler.ctx = ctx  # 把上下文挂到处理器类上便于各实例访问
    host = cfg["listen_host"]  # 读取监听地址
    port = int(cfg["listen_port"])  # 读取监听端口
    server = ThreadingHTTPServer((host, port), BridgeHandler)  # 创建多线程 HTTP 服务器
    server.ctx = ctx  # 把上下文挂到服务器对象上
    try:  # 启动维护流程失败不应阻断服务
        pool.bootstrap()  # 给无会话的配置账号补登录
        pool.start()  # 启动账号守护线程（自动续期 + 额度刷新）
    except Exception as exc:  # 维护启动失败
        logger.write("pool_keeper_failed", error=str(exc)[:200])  # 记录审计日志
    logger.write("service_started", host=host, port=port, models=len(catalog), accounts=len(pool.accounts))  # 记录服务启动审计日志
    print(f"loomy-bridge 0.17 已启动：http://{host}:{port}（仅本机可访问，账号池 {len(pool.accounts)} 个）", flush=True)  # 向控制台输出启动提示
    print("按 Ctrl+C 停止服务", flush=True)  # 提示停止方式
    try:  # 捕获键盘中断
        server.serve_forever()  # 进入请求循环
    except KeyboardInterrupt:  # 用户按下 Ctrl+C
        logger.write("service_stopped", reason="keyboard_interrupt")  # 记录停止审计日志
    finally:  # 无论何种退出方式
        pool.stop()  # 停止账号守护线程
        server.server_close()  # 关闭服务器释放端口


if __name__ == "__main__":  # 仅当本文件作为脚本直接运行时执行
    main()  # 调用程序入口函数
