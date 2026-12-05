# -*- coding: utf-8 -*-  # 声明源码编码为 UTF-8，保证中文注释可读
# 离线自测：用本地假上游验证桥接、换 Key、协议转换与注册/卸载，全程不触碰真实天翼账号与额度。

import json  # 导入 JSON 模块，用于构造请求与解析响应
import os  # 导入操作系统模块，用于设置测试环境变量
import shutil  # 导入文件复制模块，用于临时目录清理
import sys  # 导入系统模块，用于设置退出码
import tempfile  # 导入临时目录模块，用于隔离测试文件
import threading  # 导入线程模块，用于在后台启动假上游
import time  # 导入时间模块，用于断言时间戳
import urllib.error  # 导入 HTTP 错误类，用于测试异常路径
import urllib.request  # 导入 HTTP 请求模块，用于调用桥接服务
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer  # 导入 HTTP 服务类，用于搭建假上游
from pathlib import Path  # 导入路径类，用于拼接测试文件

FAKE_PORT = 18796  # 假上游端口，避开 loomy 测试端口
BRIDGE_PORT = 18797  # 测试桥接端口，避开真实端口
SECRET = "test-secret-tianyi-0123456789"  # 测试用本地密钥
MODEL = "Xing4.1-Preview"  # 测试白名单模型
GOOD_KEY = "sk-good-0123456789abcdef"  # 假上游接受的 Key
BAD_KEY = "sk-bad-0123456789abcdef"  # 假上游拒绝的 Key
CALLS = []  # 记录假上游收到的 (Key, 模型名)
PASSED = []  # 记录通过的测试项
FAILED = []  # 记录失败的测试项


def check(name, condition):  # 断言辅助函数，收集测试结果而不中断整体测试
    if condition:  # 条件成立
        PASSED.append(name)  # 记录通过
        print("  [OK] " + name)  # 输出通过项
    else:  # 条件不成立
        FAILED.append(name)  # 记录失败
        print("  [FAIL] " + name)  # 输出失败项


class FakeUpstream(BaseHTTPRequestHandler):  # 假上游处理器，模拟天翼 OpenAI 兼容接口
    def log_message(self, fmt, *args):  # 静默默认访问日志
        pass  # 不输出任何日志

    def _json(self, status, payload):  # 返回 JSON 响应的辅助方法
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")  # 序列化响应体
        self.send_response(status)  # 发送状态码
        self.send_header("Content-Type", "application/json; charset=utf-8")  # 声明 JSON
        self.send_header("Content-Length", str(len(data)))  # 设置长度
        self.end_headers()  # 结束响应头
        self.wfile.write(data)  # 写入响应体

    def _key(self):  # 从请求头取出上游 Key
        return self.headers.get("Authorization", "")[7:]  # 去掉 Bearer 前缀

    def do_GET(self):  # 处理上游 GET 请求
        if self.path.startswith("/v1/models"):  # 模型目录
            self._json(200, {"object": "list", "data": [  # 返回目录响应
                {"id": "xing4.1-preview", "name": "小写拼写模型"},  # 故意用小写，验证规范大小写
                {"id": "other-model", "name": "白名单外模型"},  # 白名单外模型应被过滤
            ]})  # 响应结束
            return  # 结束处理
        self._json(404, {"error": "not found"})  # 其它路径返回 404

    def do_POST(self):  # 处理上游 POST 请求
        length = int(self.headers.get("Content-Length", "0"))  # 读取请求体长度
        body = json.loads(self.rfile.read(length).decode("utf-8"))  # 解析请求体
        key = self._key()  # 取出 Key
        CALLS.append((key, body.get("model", "")))  # 记录上游实际收到的 Key 与模型名
        if key != GOOD_KEY:  # 模拟鉴权失败
            self._json(401, {"code": "invalid_api_key", "message": "invalid api key"})  # 返回 401
            return  # 结束处理
        if body.get("stream"):  # 流式响应
            self.send_response(200)  # 发送 200
            self.send_header("Content-Type", "text/event-stream; charset=utf-8")  # 声明 SSE
            self.end_headers()  # 结束响应头
            chunk = {"object": "chat.completion.chunk", "model": body.get("model"), "choices": [{"index": 0, "delta": {"content": "OK"}, "finish_reason": None}]}  # 构造数据块
            self.wfile.write(b"data: " + json.dumps(chunk, ensure_ascii=False).encode("utf-8") + b"\n\n")  # 写入数据块
            tail = {"choices": [], "model": body.get("model"), "usage": {"prompt_tokens": 3, "completion_tokens": 1, "total_tokens": 4}}  # 构造用量块
            self.wfile.write(b"data: " + json.dumps(tail, ensure_ascii=False).encode("utf-8") + b"\n\n")  # 写入用量块
            self.wfile.write(b"data: [DONE]\n\n")  # 写入终止符
            self.wfile.flush()  # 立即刷新
            return  # 结束处理
        result = {"object": "chat.completion", "model": body.get("model"), "choices": [{"index": 0, "message": {"role": "assistant", "content": "OK"}, "finish_reason": "stop"}], "usage": {"prompt_tokens": 3, "completion_tokens": 1, "total_tokens": 4}}  # 构造非流式响应
        self._json(200, result)  # 返回结果


def call(path, body=None, secret=SECRET, host=None):  # 调用测试桥接服务的辅助函数
    url = "http://127.0.0.1:" + str(BRIDGE_PORT) + path  # 构造地址
    headers = {"Authorization": "Bearer " + secret, "Content-Type": "application/json"}  # 构造请求头
    if host:  # 需要伪造 Host 时
        headers["Host"] = host  # 覆盖 Host
    data = json.dumps(body).encode("utf-8") if body is not None else None  # 序列化请求体
    req = urllib.request.Request(url, data=data, headers=headers)  # 构造请求对象
    try:  # 捕获 HTTP 错误
        with urllib.request.urlopen(req, timeout=20) as resp:  # 发起请求
            return resp.status, resp.read().decode("utf-8", errors="replace"), dict(resp.headers)  # 返回状态、响应体与响应头
    except urllib.error.HTTPError as exc:  # HTTP 错误也视为响应
        return exc.code, exc.read().decode("utf-8", errors="replace"), dict(exc.headers)  # 返回错误状态与内容


def test_bridge(tmp):  # 测试桥接链路与 Key 池
    fake = ThreadingHTTPServer(("127.0.0.1", FAKE_PORT), FakeUpstream)  # 创建假上游
    threading.Thread(target=fake.serve_forever, daemon=True).start()  # 后台启动假上游
    sys.path.insert(0, str(Path(__file__).resolve().parent))  # 把模块目录加入导入路径
    import bridge  # 导入桥接模块
    import key_pool  # 导入 Key 池模块
    bridge.PROJECT_DIR = tmp  # 把审计日志目录指向临时目录
    bridge.CATALOG_CACHE_PATH = tmp / "catalog.cache.json"  # 模型目录缓存指向临时文件
    cfg = json.loads((Path(__file__).resolve().parent / "config.json").read_text(encoding="utf-8"))  # 读取真实配置作为模板
    cfg["listen_port"] = BRIDGE_PORT  # 覆盖端口
    cfg["upstream_base"] = "http://127.0.0.1:" + str(FAKE_PORT) + "/v1"  # 指向假上游
    cfg["local_secret"] = SECRET  # 覆盖本地密钥
    cfg["log_dir"] = "logs"  # 日志写到临时目录
    cfg["rate_limit_per_minute"] = 200  # 提高限流，避免测试被拦
    cfg["keys_file"] = str(tmp / "keys.json")  # Key 池文件指向临时目录
    cfg["model_whitelist"] = [m["id"] for m in bridge.BUILTIN_CATALOG]  # 使用桥接内置的 5 个已知模型白名单
    cfg["auto_disable_after"] = 1  # 降低自动停用阈值，便于一次失败就断言
    logger = bridge.AuditLogger(cfg)  # 创建审计日志器
    breaker = bridge.CircuitBreaker(cfg, lambda msg: logger.write("circuit", message=msg))  # 创建熔断器
    limiter = bridge.RateLimiter(cfg["rate_limit_per_minute"])  # 创建限流器
    pool = key_pool.KeyPool(cfg, logger=lambda msg: logger.write("keys", message=msg))  # 创建 Key 池
    pool.add_key("正常Key", GOOD_KEY)  # 添加可用 Key
    upstream = bridge.UpstreamClient(cfg, breaker, logger)  # 创建上游客户端
    check("模型未订阅不判为 Key 失效", upstream._classify(403, {"code": "10011053", "message": "NO_AUTH_ACCESS_MODEL"}) == "model_denied")  # 断言模型权限错误独立分类
    key = pool.acquire()  # 取一把 Key 拉目录
    catalog = bridge.refresh_catalog(cfg, upstream, key, logger)  # 刷新目录
    ctx = {"cfg": cfg, "logger": logger, "pool": pool, "breaker": breaker, "limiter": limiter, "upstream": upstream, "catalog": catalog}  # 组装上下文
    bridge.BridgeHandler.ctx = ctx  # 挂载上下文
    server = ThreadingHTTPServer(("127.0.0.1", BRIDGE_PORT), bridge.BridgeHandler)  # 创建测试桥接服务
    server.ctx = ctx  # 挂载上下文
    threading.Thread(target=server.serve_forever, daemon=True).start()  # 后台启动桥接服务
    try:  # 确保测试结束关闭服务
        status, body, _ = call("/health", secret="wrong")  # 健康检查免鉴权
        check("健康检查免鉴权", status == 200 and "ok" in body)  # 断言健康状态
        status, body, _ = call("/v1/chat/completions", {"model": MODEL, "messages": []}, secret="wrong")  # 错误密钥
        check("错误本地密钥被拒绝", status == 403)  # 断言拒绝
        status, body, _ = call("/v1/models", host="evil.example:1234")  # 伪造 Host
        check("非本机 Host 被拒绝", status == 403)  # 断言拒绝
        status, body, headers = call("/v1/models")  # 查询模型目录
        payload = json.loads(body)  # 解析目录
        ids = [m["id"] for m in payload["data"]]  # 提取目录模型 ID
        check("模型目录包含全部 5 个已知模型", status == 200 and len(ids) == 5 and ids[0] == MODEL)  # 断言上游已订阅模型在前且总数完整
        check("已订阅模型标记正确", payload["data"][0].get("subscribed") is True)  # 断言上游返回的模型标记已订阅
        check("未订阅模型带提示", any(m.get("subscribed") is False and "未订阅" in m["name"] for m in payload["data"]))  # 断言补齐的未订阅模型可见
        status, body, headers = call("/v1/chat/completions", {"model": "TIANYI_" + MODEL, "messages": [{"role": "user", "content": "hi"}], "stream": False})  # 带前缀非流式请求
        check("带前缀模型放行", status == 200)  # 断言 200
        check("上游收到剥离前缀后的模型名", CALLS[-1][1] == MODEL)  # 断言上游收到的模型名
        check("非流式无模型回落标记", headers.get("X-Tianyi-Model-Mismatch") == "0")  # 断言回落标记
        pool.add_key("第二把Key", GOOD_KEY)  # 再加一把启用 Key，验证总量随 Key 数放大
        status, body, _ = call("/v1/usage")  # 查询本地用量估算
        usage = json.loads(body)  # 解析用量响应
        check("用量端点公式与总量放大", status == 200 and usage["remaining_estimate"] == usage["package_total"] - usage["baseline_tokens"] - usage["local_tokens"] and usage["package_total"] == usage["package_per_account"] * 2 and usage["used_total"] > 0 and usage["used_today"] > 0 and usage["source"] == "baseline_plus_local_estimate")  # 断言公式一致且总量已按 2 把启用 Key 放大
        check("官方基线数值正确", usage["baseline_tokens"] == 38188500 and usage["requests"] >= 263 and usage["success_requests"] >= 235)  # 断言用户提供的控制台基线已生效
        status, body, _ = call("/v1/chat/completions", {"model": MODEL.lower(), "messages": [{"role": "user", "content": "hi"}], "stream": False})  # 小写模型名
        check("模型大小写自动规范", status == 200 and CALLS[-1][1] == MODEL)  # 断言上游收到规范拼写
        status, body, _ = call("/v1/chat/completions", {"model": MODEL, "messages": [{"role": "user", "content": "hi"}], "stream": True})  # 流式请求
        check("流式响应正常", status == 200 and "OK" in body)  # 断言流式内容
        status, body, _ = call("/v1/messages", {"model": "TIANYI_" + MODEL, "messages": [{"role": "user", "content": "hi"}], "max_tokens": 16, "stream": False})  # Anthropic 协议
        check("Anthropic 端点放行并剥离前缀", status == 200 and CALLS[-1][1] == MODEL and "content" in body)  # 断言协议转换与上游模型名
        before = len(CALLS)  # 记录换 Key 前调用次数
        pool.add_key("失效Key", BAD_KEY)  # 此时才加入失效 Key，避免干扰前面的常规请求
        pool._rr_index = 2  # 让下一次调度命中失效 Key（前面已加第二把启用 Key，候选列表为 3 个）
        breaker.mark_success()  # 清理前面测试留下的熔断计数
        status, body, _ = call("/v1/chat/completions", {"model": MODEL, "messages": [{"role": "user", "content": "hi"}], "stream": False})  # 触发鉴权失败换 Key
        used = [c[0] for c in CALLS[before:]]  # 本次请求使用的 Key 序列
        check("鉴权失败后自动换 Key", status == 200 and BAD_KEY in used and GOOD_KEY in used)  # 断言先坏后好
        check("失效 Key 被自动停用", pool.get("失效Key").enabled is False)  # 断言自动停用
        status, body, _ = call("/v1/admin/keys/add", {"name": "临时Key", "secret": "sk-temp-abcdef"})  # 新增 Key
        snap = json.loads(call("/v1/keys")[1])  # 查询脱敏 Key 列表
        check("Key 管理新增成功", status == 200 and any(k["name"] == "临时Key" for k in snap["keys"]))  # 断言新增
        check("Key 列表不泄露完整密钥", all("sk-" not in k["key"] for k in snap["keys"]))  # 断言脱敏
        status, body, _ = call("/v1/admin/keys/remove", {"name": "临时Key"})  # 删除 Key
        check("Key 管理删除成功", status == 200 and pool.get("临时Key") is None)  # 断言删除
    finally:  # 测试收尾
        server.shutdown()  # 停止测试桥接服务
        server.server_close()  # 释放端口
        fake.shutdown()  # 停止假上游
        fake.server_close()  # 释放假上游端口


def test_register(tmp):  # 测试注册与卸载的幂等性和逐字节还原
    os.environ["TIANYI_MODELS_JSON"] = str(tmp / "models.json")  # 覆盖 WorkBuddy 配置路径
    os.environ["TIANYI_DSH_SETTINGS"] = str(tmp / "cordis.patch.yml")  # 覆盖 DSH 补丁路径
    os.environ["TIANYI_DSH_CREDENTIALS"] = str(tmp / ".credentials.yaml")  # 覆盖 DSH 凭据路径
    os.environ["TIANYI_BACKUP_DIR"] = str(tmp / "backups")  # 覆盖备份目录，避免污染真实备份
    import register_models  # 导入注册模块，环境变量在导入时生效
    models_original = [{"id": "existing-model", "name": "用户已有模型"}]  # 模拟用户已有模型
    models_text = json.dumps(models_original, ensure_ascii=False, indent=2) + "\n"  # 固定格式便于逐字节比对
    register_models.models_path().write_text(models_text, encoding="utf-8")  # 写入模拟配置
    entries = [{  # 构造一条注册条目
        "id": register_models.PREFIX + MODEL,  # 带前缀的模型 ID
        "name": "天翼AI·" + MODEL,  # 显示名
        "vendor": "Custom",  # 自定义供应商
        "apiKey": "local-secret",  # 本地网关密钥
        "url": "http://127.0.0.1:17900/v1/chat/completions",  # 本机网关地址
        "maxInputTokens": 1000000,  # 上下文长度
        "maxOutputTokens": 65536,  # 输出长度
        "supportsToolCall": True,  # 支持工具调用
        "supportsImages": False,  # 不支持图片
        "supportsReasoning": True,  # 支持思考
        "useCustomProtocol": False,  # 标准协议
    }]  # 条目结束
    register_models.apply(entries)  # 注册到 WorkBuddy
    after = json.loads(register_models.models_path().read_text(encoding="utf-8"))  # 读取注册后配置
    check("WorkBuddy 注册只追加自己的模型", len(after) == 2 and after[0] == models_original[0])  # 断言保留他人配置
    register_models.apply([], uninstall=True)  # 卸载
    check("WorkBuddy 卸载逐字节还原", register_models.models_path().read_text(encoding="utf-8") == models_text)  # 断言还原
    patch_text = "- id: other-entry\n  name: 其他条目\n  config:\n    keep: true\n"  # 模拟 DSH 补丁里已有的其他条目
    creds_text = "refs:\n  EXISTING_KEY: \"existing-value\"\n"  # 模拟 DSH 凭据已有引用
    register_models.dsh_settings_path().write_text(patch_text, encoding="utf-8")  # 写入模拟补丁
    register_models.dsh_credentials_path().write_text(creds_text, encoding="utf-8")  # 写入模拟凭据
    dsh_entries = [{"id": register_models.PREFIX + MODEL, "name": "天翼AI·" + MODEL, "contextWindow": 1000000, "maxTokens": 65536, "input": ["text"]}]  # 构造 DSH 条目
    register_models.apply_dsh(dsh_entries)  # 注册到 DSH
    import yaml  # 导入 PyYAML，用于校验凭据单文档
    patch = yaml.safe_load(register_models.dsh_settings_path().read_text(encoding="utf-8"))  # 解析注册后补丁
    provider = next(e for e in patch if e.get("id") == "llm-pi-ai")["config"]["providers"][register_models.DSH_PROVIDER_ID]  # 取出自己的 provider
    check("DSH provider 写入成功", provider["api"] == "openai-completions" and provider["models"][0]["id"] == register_models.PREFIX + MODEL)  # 断言 provider 内容
    creds_after = register_models.dsh_credentials_path().read_text(encoding="utf-8")  # 读取注册后凭据
    check("DSH 凭据单文档且引用正确", len(list(yaml.safe_load_all(creds_after))) == 1 and register_models.DSH_CREDENTIAL_REF in creds_after)  # 断言单文档与引用名
    register_models.apply_dsh([], uninstall=True)  # 卸载
    check("DSH 补丁逐字节还原", register_models.dsh_settings_path().read_text(encoding="utf-8") == patch_text)  # 断言补丁还原
    check("DSH 凭据逐字节还原", register_models.dsh_credentials_path().read_text(encoding="utf-8") == creds_text)  # 断言凭据还原


def main():  # 测试入口
    tmp = Path(tempfile.mkdtemp(prefix="tianyi-test-"))  # 创建临时测试目录
    try:  # 确保临时目录最终清理
        print("=== 天翼 token 池离线自测 ===")  # 打印标题
        test_bridge(tmp)  # 执行桥接测试
        test_register(tmp)  # 执行注册测试
    finally:  # 无论成功失败
        shutil.rmtree(tmp, ignore_errors=True)  # 删除临时目录
    print("=== 结果：" + str(len(PASSED)) + " 项通过，" + str(len(FAILED)) + " 项失败 ===")  # 输出汇总
    if FAILED:  # 存在失败项
        sys.exit(1)  # 以非零退出码结束
    print("全部通过")  # 输出成功提示


if __name__ == "__main__":  # 仅作为脚本运行时执行
    main()  # 调用入口
