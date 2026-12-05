# -*- coding: utf-8 -*-
# 离线自测：用本地假上游验证桥接链路，全程不触碰真实 Loomy 账号，不消耗任何积分。

import json  # 导入 JSON 模块，用于构造请求与解析响应
import os  # 导入操作系统模块，用于读取环境变量
import sys  # 导入系统模块，用于设置测试退出码
import threading  # 导入线程模块，用于在后台运行假上游
import time  # 导入时间模块，用于等待服务就绪
import urllib.error  # 导入 HTTP 错误类，用于断言异常路径
import urllib.request  # 导入 HTTP 请求模块，用于调用桥接服务
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer  # 导入 HTTP 服务类，用于搭建假上游
from pathlib import Path  # 导入路径类，用于把登录态路径转换成 Path 对象

FAKE_PORT = 18791  # 假上游监听端口，避开真实端口
BRIDGE_PORT = 18792  # 桥接服务测试端口，避开真实端口
SECRET = "test-secret-0123456789abcdef"  # 测试用本地密钥
CALLS = {"models": 0, "chat": 0, "points": 0, "last_model": None}  # 记录假上游调用次数与最近一次收到的模型名


class FakeUpstream(BaseHTTPRequestHandler):  # 假上游处理器，模拟 Loomy 网关的必要行为
    def log_message(self, fmt, *args):  # 静默默认日志，避免干扰测试输出
        pass  # 不输出任何访问日志

    def _json(self, status, payload):  # 返回 JSON 响应的辅助方法
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")  # 序列化响应体
        self.send_response(status)  # 发送状态码
        self.send_header("Content-Type", "application/json; charset=utf-8")  # 声明 JSON 类型
        self.send_header("Content-Length", str(len(data)))  # 设置长度
        self.end_headers()  # 结束响应头
        self.wfile.write(data)  # 写入响应体

    def do_GET(self):  # 处理假上游的 GET 请求
        if self.path.startswith("/v1/models"):  # 模型目录请求
            CALLS["models"] += 1  # 计数加一
            self._json(200, {"object": "list", "data": [  # 返回两个测试模型
                {"id": "spark-x2.6", "name": "Spark(x0.0)", "type": "chat", "context_length": 1048576, "max_output_tokens": 65536, "capabilities": {"reasoning": True, "vision": False, "function_calling": True}},  # 测试模型一
                {"id": "auto", "name": "auto", "type": "chat"},  # 应被排除的自动路由行
                {"id": "qwen3.8-max", "name": "expensive(x12)", "type": "chat", "context_length": 131072, "capabilities": {}},  # 不在白名单的高倍率模型
            ]})  # 模型列表结束
        elif self.path.startswith("/v1/points"):  # 积分面板请求
            CALLS["points"] += 1  # 计数加一
            self._json(200, {"code": "000000", "data": {"availableBalance": 4200, "balance": 5000, "dailyBalance": 5000, "dailyCycleDate": "2026-12-03", "list": []}})  # 返回测试积分
        else:  # 其它路径
            self._json(200, {"code": "000000", "data": {}})  # 返回空成功响应

    def do_POST(self):  # 处理假上游的 POST 请求
        length = int(self.headers.get("Content-Length", "0"))  # 读取请求体长度
        body = json.loads(self.rfile.read(length).decode("utf-8"))  # 解析请求体
        assert self.headers.get("traceparent"), "缺少 traceparent 头"  # 断言追踪头存在
        assert self.headers.get("token"), "缺少 token 头"  # 断言第二重鉴权头存在
        assert self.headers.get("Authorization", "").startswith("Bearer "), "缺少 Bearer 头"  # 断言标准鉴权头存在
        CALLS["chat"] += 1  # 计数加一
        model = body.get("model")  # 取出请求模型
        CALLS["last_model"] = model  # 记录上游实际收到的模型名，供前缀剥离断言
        bearer = self.headers.get("Authorization", "")[7:]  # Bearer 后的会话
        if bearer == "sess-bad":  # 模拟该账号会话被上游拒绝
            self._json(401, {"code": "100002", "desc": "session expired"})  # 登录失效业务码
            return  # 处理结束
        if self.path.startswith("/v1/embeddings"):  # 向量嵌入端点
            self._json(200, {"object": "list", "data": [{"object": "embedding", "index": 0, "embedding": [0.1, 0.2, 0.3]}], "model": model, "usage": {"prompt_tokens": 3, "total_tokens": 3}})  # 返回假向量
            return  # 处理结束
        if self.path.startswith("/v1/images/generations"):  # 生图端点
            self._json(200, {"created": 0, "data": [{"url": "https://example.com/fake.png"}], "model": model})  # 返回假图片地址
            return  # 处理结束
        if body.get("stream"):  # 流式响应
            self.send_response(200)  # 发送 200
            self.send_header("Content-Type", "text/event-stream; charset=utf-8")  # 声明 SSE
            self.end_headers()  # 结束响应头
            chunk = {"object": "chat.completion.chunk", "model": model, "choices": [{"index": 0, "delta": {"content": "OK"}, "finish_reason": None}]}  # 构造数据块
            self.wfile.write(b"data: " + json.dumps(chunk, ensure_ascii=False).encode("utf-8") + b"\n\n")  # 写入数据块
            usage = {"choices": [], "model": model, "usage": {"prompt_tokens": 5, "completion_tokens": 1, "points_consumed": 0}}  # 构造 usage 块
            self.wfile.write(b"data: " + json.dumps(usage, ensure_ascii=False).encode("utf-8") + b"\n\n")  # 写入 usage 块
            self.wfile.write(b"data: [DONE]\n\n")  # 写入终止符
            self.wfile.flush()  # 立即刷新
        else:  # 非流式响应
            self._json(200, {"object": "chat.completion", "model": model, "choices": [{"index": 0, "message": {"role": "assistant", "content": "OK"}, "finish_reason": "stop"}], "usage": {"points_consumed": 0}})  # 返回 JSON 响应


def call_bridge(path, body=None, secret=SECRET, host_header=None):  # 调用测试桥接服务的辅助函数
    url = f"http://127.0.0.1:{BRIDGE_PORT}{path}"  # 构造本机地址
    headers = {"Authorization": "Bearer " + secret, "Content-Type": "application/json"}  # 构造请求头
    if host_header:  # 需要测试伪造 Host 时
        headers["Host"] = host_header  # 覆盖 Host 头
    data = json.dumps(body).encode("utf-8") if body is not None else None  # 序列化请求体
    req = urllib.request.Request(url, data=data, headers=headers)  # 构造请求对象
    try:  # 捕获 HTTP 错误
        with urllib.request.urlopen(req, timeout=20) as resp:  # 发起请求
            return resp.status, resp.read().decode("utf-8", errors="replace"), dict(resp.headers)  # 返回状态、响应体与响应头
    except urllib.error.HTTPError as exc:  # HTTP 错误也视为有效响应
        return exc.code, exc.read().decode("utf-8", errors="replace"), dict(exc.headers)  # 返回错误状态与内容


def main():  # 测试入口
    fake = ThreadingHTTPServer(("127.0.0.1", FAKE_PORT), FakeUpstream)  # 创建假上游服务器
    threading.Thread(target=fake.serve_forever, daemon=True).start()  # 在后台线程启动假上游
    import bridge  # 导入桥接模块以便复用其类
    cfg = json.loads((os.path.join(os.path.dirname(__file__), "config.json") and open(os.path.join(os.path.dirname(__file__), "config.json"), encoding="utf-8")).read())  # 读取测试配置
    cfg["listen_port"] = BRIDGE_PORT  # 覆盖为测试端口
    cfg["upstream_base"] = f"http://127.0.0.1:{FAKE_PORT}/v1"  # 指向假上游
    cfg["local_secret"] = SECRET  # 覆盖为测试密钥
    cfg["log_dir"] = "logs/test"  # 测试日志单独目录
    cfg["rate_limit_per_minute"] = 100  # 提高限流避免测试被拦
    cfg["model_whitelist"] = ["spark-x2.6"]  # 缩小白名单便于断言
    cfg["min_available_balance"] = 100  # 降低熔断阈值
    logger = bridge.AuditLogger(cfg)  # 创建测试日志器
    cfg["sessions_from_client"] = False  # 测试不导入真实桌面客户端登录态
    cfg["accounts_file"] = os.path.join(os.path.dirname(__file__), "test-accounts.json")  # 测试账号文件独立
    pool = bridge.AccountPool(cfg, logger=lambda msg: logger.write("pool", message=msg))  # 创建测试账号池
    from account_client import Account  # 导入账号模型
    pool._accounts = [Account(name="test", session="fake-session-token",  # 注入假账号，token 与假上游匹配
                              userid="test", expire_at=int(time.time()) + 10 * 86400, source="config")]  # 10 天后到期，避免触发临期续期
    breaker = bridge.CircuitBreaker(cfg, lambda msg: logger.write("circuit", message=msg))  # 创建熔断器
    limiter = bridge.RateLimiter(cfg["rate_limit_per_minute"])  # 创建限流器
    upstream = bridge.UpstreamClient(cfg, pool, breaker, logger)  # 创建上游客户端（池为会话来源）
    pool.quota_fn = lambda session: {"balance": 5000, "daily_balance": 5000, "available": 4200}  # 注入假额度回调
    ctx = {"cfg": cfg, "logger": logger, "pool": pool, "breaker": breaker, "limiter": limiter, "upstream": upstream, "catalog": bridge.refresh_catalog(cfg, upstream, logger, pool)}  # 组装上下文
    bridge.BridgeHandler.ctx = ctx  # 挂载上下文
    server = bridge.ThreadingHTTPServer(("127.0.0.1", BRIDGE_PORT), bridge.BridgeHandler)  # 创建测试桥接服务器
    server.ctx = ctx  # 挂载上下文
    threading.Thread(target=server.serve_forever, daemon=True).start()  # 后台启动桥接服务
    time.sleep(0.4)  # 等待服务就绪

    failures = []  # 收集失败断言

    def check(name, cond):  # 断言辅助函数
        print(("  PASS " if cond else "  FAIL ") + name)  # 输出检查结果
        if not cond:  # 失败时记录
            failures.append(name)  # 加入失败列表

    print("=== 离线自测开始（不触碰真实账号）===")  # 打印标题
    status, body, _ = call_bridge("/health", secret=SECRET)  # 健康检查
    check("健康检查返回 200", status == 200)  # 断言状态码
    status, body, _ = call_bridge("/health", secret="wrong-secret")  # 错误密钥
    check("健康检查无需鉴权", status == 200)  # 断言无需鉴权

    status, body, _ = call_bridge("/v1/models")  # 拉取模型目录
    data = json.loads(body).get("data", [])  # 解析模型列表
    ids = [m["id"] for m in data]  # 提取模型 ID
    check("模型目录仅含白名单模型", ids == ["spark-x2.6"])  # 断言白名单过滤生效
    check("模型目录调用计数正确", CALLS["models"] == 1)  # 断言假上游被调用一次

    status, body, _ = call_bridge("/v1/models", secret="wrong-secret")  # 错误密钥访问目录
    check("错误密钥被拒绝", status == 403)  # 断言拒绝
    status, body, _ = call_bridge("/v1/models", host_header="evil.example.com")  # 伪造 Host
    check("伪造 Host 被拒绝", status == 403)  # 断言拒绝

    status, body, _ = call_bridge("/v1/points")  # 查询积分面板
    points = json.loads(body)  # 解析面板数据
    check("积分面板返回数字", points.get("availableBalance") == 4200)  # 断言余额正确

    chat_body = {"model": "spark-x2.6", "messages": [{"role": "user", "content": "hi"}], "stream": False}  # 非流式请求体
    status, body, headers = call_bridge("/v1/chat/completions", chat_body)  # 发起非流式对话
    check("非流式对话返回 200", status == 200)  # 断言状态码
    check("非流式回包含 OK", "OK" in body)  # 断言内容透传
    check("模型回落标记为 0", headers.get("X-Loomy-Model-Mismatch") == "0")  # 断言未发生静默回落

    status, body, _ = call_bridge("/v1/chat/completions", {"model": "qwen3.8-max", "messages": []})  # 白名单外模型
    check("白名单外模型被拒绝", status == 400)  # 断言拒绝

    status, body, headers = call_bridge("/v1/chat/completions", {"model": "LOOMYBRIDGE_spark-x2.6", "messages": [{"role": "user", "content": "hi"}], "stream": False})  # 带注册前缀的模型
    check("前缀模型被放行", status == 200)  # 白名单校验使用剥离后的 ID
    check("前缀模型转发时已剥离", CALLS.get("last_model") == "spark-x2.6")  # 上游收到真实模型 ID
    check("前缀模型无回落标记", headers.get("X-Loomy-Model-Mismatch") == "0")  # 回包模型名与剥离后 ID 一致

    chat_body["model"] = "spark-x2.6"  # 恢复合法模型
    chat_body["stream"] = True  # 切换为流式
    status, body, headers = call_bridge("/v1/chat/completions", chat_body)  # 发起流式对话
    check("流式对话返回 200", status == 200)  # 断言状态码
    check("流式响应含 DONE 终止符", "[DONE]" in body)  # 断言终止符透传
    check("流式响应含 usage 块", "points_consumed" in body)  # 断言 usage 透传

    cfg["strategy"] = "round_robin"  # 轮询策略便于断言换号
    pool.add_account("rotate-good", loginid="x", session="good-session-2", userid="u2")  # 新增健康账号
    pool.accounts[0].session = "sess-bad"  # 把原测试账号会话置为假上游拒绝的会话
    pool.accounts[0].expire_at = int(time.time()) + 10 * 86400  # 保持远期到期，避免触发临期续期
    status, body, _ = call_bridge("/v1/chat/completions", chat_body)  # 发起对话（首个账号会 401）
    check("鉴权失败自动换号重试", status == 200 and "OK" in body)  # 断言自动换到健康账号成功
    check("失败账号进入冷却", pool.accounts[0].in_cooldown)  # 断言失败账号被冷却
    pool.accounts[0].session = "fake-session-token"  # 还原会话
    pool.accounts[0].expire_at = int(time.time()) + 30 * 86400  # 还原远期到期，避免触发临期续期
    pool.remove_account("rotate-good")  # 清理测试账号

    status, body, _ = call_bridge("/v1/account")  # 查询账号池状态端点
    account = json.loads(body)  # 解析账号池视图
    check("账户端点返回池视图", account.get("mode") == "pool" and account.get("count") == 1)  # 断言池结构
    check("账户端点不泄露 token", "fake-session-token" not in body)  # 断言无 token 泄露

    status, body, _ = call_bridge("/v1/embeddings", {"model": "spark-x2.6", "input": ["hello"]})  # 向量嵌入
    emb = json.loads(body)  # 解析响应
    check("embeddings 端点透传成功", status == 200 and emb.get("object") == "list")  # 断言向量返回
    status, body, _ = call_bridge("/v1/embeddings", {"model": "LOOMYBRIDGE_spark-x2.6", "input": ["hello"]})  # 透传端点带前缀模型
    check("透传端点前缀已剥离", status == 200 and CALLS.get("last_model") == "spark-x2.6")  # 断言上游收到真实 ID

    status, body, _ = call_bridge("/v1/images/generations", {"model": "spark-x2.6", "prompt": "a cat"})  # 生图默认关闭
    check("生图端点默认拒绝", status == 403)  # 断言默认拒绝

    anthropic_body = {"model": "spark-x2.6", "messages": [{"role": "user", "content": "hi"}], "max_tokens": 16}  # Anthropic 非流式请求
    status, body, headers = call_bridge("/v1/messages", anthropic_body)  # 调用 Anthropic 端点
    msg = json.loads(body)  # 解析响应
    check("Anthropic 非流式返回 200", status == 200)  # 断言状态码
    check("Anthropic 响应格式正确", msg.get("type") == "message" and msg.get("role") == "assistant")  # 断言 Anthropic 结构
    check("Anthropic 正文转换正确", any(b.get("type") == "text" and b.get("text") == "OK" for b in msg.get("content", [])))  # 断言文本转换
    status, body, headers = call_bridge("/v1/messages", {"model": "LOOMYBRIDGE_spark-x2.6", "messages": [{"role": "user", "content": "hi"}], "max_tokens": 16})  # Anthropic 带前缀模型
    check("Anthropic 前缀模型被放行", status == 200 and CALLS.get("last_model") == "spark-x2.6")  # 断言转换后请求已剥离前缀

    anthropic_body["stream"] = True  # 切换流式
    status, body, headers = call_bridge("/v1/messages", anthropic_body)  # 调用 Anthropic 流式
    check("Anthropic 流式返回 200", status == 200)  # 断言状态码
    check("Anthropic 流式含 message_start", "message_start" in body)  # 断言开始事件
    check("Anthropic 流式含 message_stop", "message_stop" in body)  # 断言结束事件
    check("Anthropic 流式含 text_delta", "text_delta" in body)  # 断言文本增量事件

    breaker.set_balance(50, 5000)  # 人为把余额压到测试阈值 100 以下
    ok_low, reason_low = breaker.check()  # 直接验证：压低余额后熔断器的判定结果
    check("低余额触发熔断判定", not ok_low and "余额" in reason_low)  # 断言熔断判定生效
    breaker.set_balance(4200, 5000)  # 恢复余额，避免影响后续断言
    ok_high, _ = breaker.check()  # 恢复后再次判定
    check("余额恢复后放行", ok_high)  # 断言恢复放行

    log_file = os.path.join(os.path.dirname(__file__), "logs", "test", "audit-" + time.strftime("%Y%m%d") + ".jsonl")  # 构造测试日志路径
    with open(log_file, encoding="utf-8") as fp:  # 读取审计日志
        log_text = fp.read()  # 读取全部内容
    check("日志未泄露 session token", "fake-session-token" not in log_text)  # 断言 token 未写入
    check("日志未泄露消息正文", '"hi"' not in log_text)  # 断言消息正文未写入
    check("日志记录 usage 字段", "prompt_tokens" in log_text and "points_consumed" in log_text)  # 断言用量审计落地

    server.shutdown()  # 关闭测试桥接服务
    fake.shutdown()  # 关闭假上游
    try:  # 尝试清理测试账号文件，避免假会话留在项目中
        os.remove(os.path.join(os.path.dirname(__file__), "test-accounts.json"))  # 删除测试账号文件
    except OSError:  # 文件不存在或删除失败时忽略
        pass  # 不影响测试结果
    print("=== 自测结束：" + ("全部通过" if not failures else f"{len(failures)} 项失败：{failures}") + " ===")  # 输出总结
    sys.exit(0 if not failures else 1)  # 按结果设置退出码


if __name__ == "__main__":  # 仅当作为脚本运行时执行
    main()  # 调用测试入口
