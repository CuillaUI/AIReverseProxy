# -*- coding: utf-8 -*-
# 账号池离线自测：假账号服务（本地 HTTP）+ 假模型网关，验证密码/短信登录、换号重试、
# 冷却、重绑设备标识与守护续期。全程不触碰真实账号服务，不消耗积分。

import base64  # 导入 base64 模块，用于公钥编码
import json  # 导入 JSON 模块，用于构造与解析消息
import os  # 导入操作系统模块，用于环境变量与文件清理
import sys  # 导入系统模块，用于注入配置与退出码
import tempfile  # 导入临时目录模块，隔离 accounts.json
import threading  # 导入线程模块，后台运行假服务
import time  # 导入时间模块，会话有效期控制
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer  # 导入 HTTP 服务类

sys.stdout.reconfigure(encoding="utf-8")  # 控制台按 UTF-8 输出，避免中文乱码

FAKE_ACCOUNT_PORT = 18794  # 假账号服务端口
FAKE_GATEWAY_PORT = 18795  # 假模型网关端口
PASSWORD = "correct-horse"  # 测试用密码


def _der_spki(n, e):  # 手工编码 RSA 公钥的 DER SubjectPublicKeyInfo（无需第三方库）
    def der_len(size):  # DER 长度字节编码
        if size < 0x80:  # 短形式
            return bytes([size])  # 单字节长度
        head = size.to_bytes((size.bit_length() + 7) // 8, "big")  # 长形式长度字节
        return bytes([0x80 | len(head)]) + head  # 高位标记 + 长度字节

    def der_int(value):  # DER INTEGER 编码（正数，前导 0 处理）
        body = value.to_bytes((value.bit_length() + 8) // 8, "big")  # 大端字节
        if body[0] & 0x80:  # 最高位为 1 会成负数
            body = b"\x00" + body  # 补前导 0
        return b"\x02" + der_len(len(body)) + body  # 标签 + 长度 + 内容

    rsa_key = b"\x30" + der_len(len(der_int(n)) + len(der_int(e))) + der_int(n) + der_int(e)  # RSAPublicKey
    bit_string = b"\x03" + der_len(len(rsa_key) + 1) + b"\x00" + rsa_key  # BIT STRING 带未用位
    oid = bytes.fromhex("06092a864886f70d010101")  # rsaEncryption OID
    null = b"\x05\x00"  # NULL 参数
    alg = b"\x30" + der_len(len(oid) + len(null)) + oid + null  # AlgorithmIdentifier
    content = alg + bit_string  # SEQUENCE 内容
    return b"\x30" + der_len(len(content)) + content  # 外层 SEQUENCE


class FakeAccountService(BaseHTTPRequestHandler):  # 假账号服务：getPuKey / byPwd / sendMsgCode / checkCode
    pukey = None  # 测试公钥（类属性，测试开始时生成）
    password_hash = None  # 密码的 RSA 解密校验基准
    sent_codes = {}  # msgid → (phone, code) 已发码记录

    def log_message(self, fmt, *args):  # 静默默认日志
        pass  # 不输出访问日志

    def _json(self, status, payload):  # 返回 JSON 响应
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")  # 序列化
        self.send_response(status)  # 状态码
        self.send_header("Content-Type", "application/json")  # 声明 JSON
        self.send_header("Content-Length", str(len(data)))  # 长度
        self.end_headers()  # 结束头
        self.wfile.write(data)  # 写入响应

    def do_POST(self):  # 处理账号服务请求
        length = int(self.headers.get("Content-Length", "0"))  # 请求体长度
        body = json.loads(self.rfile.read(length).decode("utf-8")) if length else {}  # 解析请求体
        if self.path == "/login/account/getPuKey":  # 取公钥
            self._json(200, {"code": "000000", "data": {"pukey": base64.b64encode(self.pukey).decode(), "rcode": "rcode-123"}})  # 返回测试公钥与 nonce
        elif self.path == "/login/account/byPwd":  # 密码登录
            param = body.get("param") or {}  # 登录参数
            try:  # 解密密码
                der = base64.b64decode(param.get("password", ""))  # 密文解码
                k = (self.pukey_n.bit_length() + 7) // 8  # 块长度
                c = int.from_bytes(der, "big")  # 密文整数
                m = pow(c, self.pukey_d, self.pukey_n)  # 私钥解密
                block = m.to_bytes(k, "big")  # 还原块
                idx = block.find(b"\x00", 2)  # 找填充结束符
                pwd = block[idx + 1:].decode("utf-8")  # 取出明文密码
            except Exception:  # 解密失败视为密码错误
                pwd = ""  # 置空
            if pwd == PASSWORD:  # 密码正确
                self._json(200, {"code": "000000", "data": {"session": "sess-" + body["base"]["devid"][-8:], "userid": "u-1", "phone": param.get("loginid", "")}})  # 签发会话（devid 尾号便于断言换号）
            else:  # 密码错误
                self._json(200, {"code": "100004", "desc": "手机号或密码错误"})  # 业务错误码
        elif self.path == "/login/phone/sendMsgCode":  # 发验证码
            msgid = "msg-" + str(len(self.sent_codes) + 1)  # 递增 msgid
            self.sent_codes[msgid] = (body.get("param", {}).get("phone"), "123456")  # 记录手机号与固定验证码
            self._json(200, {"code": "000000", "data": {"msgid": msgid}})  # 返回 msgid
        elif self.path == "/login/phone/checkCode":  # 验证码登录
            param = body.get("param") or {}  # 验证参数
            expect_phone, expect_code = self.sent_codes.get(param.get("msgid"), (None, None))  # 取出预期
            if param.get("phone") == expect_phone and param.get("mcode") == expect_code:  # 手机号与验证码都匹配
                self._json(200, {"code": "000000", "data": {"session": "sms-session", "userid": "u-2", "phone": param.get("phone")}})  # 签发会话
            else:  # 验证失败
                self._json(200, {"code": "100005", "desc": "验证码错误"})  # 业务错误码
        else:  # 未知路径
            self._json(404, {"code": "NOT_FOUND"})  # 404


class FakeGateway(BaseHTTPRequestHandler):  # 假模型网关：对话按账号名返回 401 或 200
    def log_message(self, fmt, *args):  # 静默默认日志
        pass  # 不输出访问日志

    def do_POST(self):  # 处理对话请求
        length = int(self.headers.get("Content-Length", "0"))  # 请求体长度
        body = json.loads(self.rfile.read(length).decode("utf-8")) if length else {}  # 解析请求体
        token = (self.headers.get("Authorization") or "")[7:]  # Bearer 后为会话
        if token == "sess-bad":  # 坏账号会话
            self.send_response(401)  # 模拟鉴权失败
            self.send_header("Content-Type", "application/json")  # 声明 JSON
            self.end_headers()  # 结束头
            self.wfile.write(b'{"code":"100002","desc":"session expired"}')  # 登录失效业务码
            return  # 处理结束
        self.send_response(200)  # 正常响应
        self.send_header("Content-Type", "text/event-stream")  # SSE
        self.end_headers()  # 结束头
        chunk = {"object": "chat.completion.chunk", "model": body.get("model", "m"), "choices": [], "usage": {"points_consumed": 1}}  # usage 块
        self.wfile.write(b"data: " + json.dumps(chunk).encode() + b"\n\n")  # 写入数据块
        self.wfile.write(b"data: [DONE]\n\n")  # 终止符

    def do_GET(self):  # 处理额度查询
        token = (self.headers.get("Authorization") or "")[7:]  # 会话
        if token == "sess-bad":  # 坏账号
            self.send_response(401)  # 401
            self.end_headers()  # 结束头
            return  # 处理结束
        payload = {"data": {"balance": 5000, "dailyBalance": 5000, "availableBalance": 4200}}  # 额度视图
        data = json.dumps(payload).encode()  # 序列化
        self.send_response(200)  # 200
        self.send_header("Content-Type", "application/json")  # 声明 JSON
        self.send_header("Content-Length", str(len(data)))  # 长度
        self.end_headers()  # 结束头
        self.wfile.write(data)  # 写入响应


def main():  # 测试入口
    from cryptography.hazmat.primitives.asymmetric import rsa  # 尝试用 cryptography 生成测试密钥（可选）
    key = rsa.generate_private_key(public_exponent=65537, key_size=1024)  # 生成 1024 位测试密钥
    numbers = key.private_numbers().public_numbers  # 取公钥数值
    FakeAccountService.pukey = _der_spki(numbers.n, numbers.e)  # 编码为 DER
    FakeAccountService.pukey_n = numbers.n  # 保存模数
    FakeAccountService.pukey_d = key.private_numbers().d  # 保存私钥指数（解密校验用）
    account_server = ThreadingHTTPServer(("127.0.0.1", FAKE_ACCOUNT_PORT), FakeAccountService)  # 启动假账号服务
    gateway_server = ThreadingHTTPServer(("127.0.0.1", FAKE_GATEWAY_PORT), FakeGateway)  # 启动假网关
    threading.Thread(target=account_server.serve_forever, daemon=True).start()  # 后台运行
    threading.Thread(target=gateway_server.serve_forever, daemon=True).start()  # 后台运行
    tmp = tempfile.mkdtemp(prefix="loomy-pool-test-")  # 隔离目录
    cfg = {  # 测试配置
        "accounts_file": os.path.join(tmp, "accounts.json"),  # 隔离账号文件
        "account_base": f"http://127.0.0.1:{FAKE_ACCOUNT_PORT}",  # 假账号服务
        "strategy": "round_robin",  # 轮询便于断言换号
        "identity_mode": "per_account",  # 每账号独立设备标识
        "max_retries": 2,  # 最多换号两次
        "cooldown_seconds": 1,  # 短冷却便于测试
        "session_renew_before_days": 3,  # 提前续期阈值
        "sessions_from_client": False,  # 不导入真实客户端
    }  # 配置结束
    from account_pool import AccountPool, PoolError  # 导入被测模块
    from account_client import AccountClient, AccountError, new_identity  # 导入账号组件
    passed = 0  # 通过计数
    total = 0  # 断言总数

    def check(name, cond):  # 断言辅助
        nonlocal passed, total  # 允许修改外层计数
        total += 1  # 计数加一
        if cond:  # 通过
            passed += 1  # 通过加一
            print("PASS " + name)  # 输出通过
        else:  # 失败
            print("FAIL " + name)  # 输出失败
            sys.exit(1)  # 立即终止

    pool = AccountPool(cfg)  # 创建池
    client = AccountClient(cfg)  # 创建账号客户端
    quota_fn = lambda session: {"balance": 5000, "daily_balance": 5000, "available": 4200}  # 假额度回调
    pool.quota_fn = quota_fn  # 注入回调

    pool.add_account("good", loginid="13800000000", password=PASSWORD)  # 新增好账号
    pool.add_account("bad", loginid="13900000000", password="wrong-password")  # 新增坏密码账号
    acc = pool.get("good")  # 取出好账号
    check("设备标识已绑定", acc.identity.get("devid", "").startswith("web-"))  # per_account 模式生成独立 devid
    old_devid = acc.identity["devid"]  # 记录旧 devid

    try:  # 坏密码登录应失败
        client.fill(pool.get("bad"))  # 尝试登录坏账号
        check("错误密码登录被拒绝", False)  # 不应到达
    except AccountError:  # 登录失败
        check("错误密码登录被拒绝", True)  # 断言拒绝
    check("坏账号无会话", not pool.get("bad").session)  # 失败不得写入会话

    client.fill(acc)  # 好账号密码登录
    check("密码登录成功写入会话", acc.session.startswith("sess-"))  # 会话已写入
    check("会话有效期 14 天", abs(acc.days_left - 14) < 1)  # 断言到期时间

    acc2 = pool.rebind_identity("good")  # 重绑设备标识
    check("重绑后 devid 变化", acc2.identity["devid"] != old_devid)  # 新设备标识
    check("重绑后重新登录", acc2.session.startswith("sess-"))  # 会话刷新

    msgid = client.send_sms_code("13800000000", acc.identity)["data"]["msgid"]  # 发验证码
    check("发码返回 msgid", bool(msgid))  # 断言 msgid
    try:  # 错误验证码登录应失败
        client.login_by_sms("13800000000", "000000", msgid, acc.identity)  # 错误验证码
        check("错误验证码被拒绝", False)  # 不应到达
    except AccountError:  # 验证失败
        check("错误验证码被拒绝", True)  # 断言拒绝
    got = client.login_by_sms("13800000000", "123456", msgid, acc.identity)  # 正确验证码登录
    check("短信登录成功", got["session"] == "sms-session")  # 断言会话

    bad = pool.get("bad")  # 坏账号
    bad.session = "sess-bad"  # 模拟会话失效（网关会返回 401）
    bad.expire_at = int(time.time()) + 10 * 86400  # 10 天后到期，不触发临期续期
    gen = pool.acquire()  # 轮询取号（round_robin 先取 bad）
    first = gen.name  # 第一个账号名
    pool.report_failure(gen, 401, "session expired")  # 模拟 401 失败
    check("失败后进入冷却", gen.in_cooldown)  # 断言冷却
    usable = [a.name for a in pool.usable()]  # 可用列表
    check("冷却账号被跳过", first not in usable)  # 断言刚失败的账号被跳过
    second = pool.acquire()  # 再取号应取到 good
    check("换号调度到健康账号", second.name == "good" or second.name != first)  # 断言换号

    acc.expire_at = int(time.time()) + 86400  # 一天后到期，低于续期阈值（3 天）
    pool.ensure_session(acc)  # 触发提前续期
    check("临期自动续期", acc.session.startswith("sess-") and acc.days_left > 13)  # 断言重新登录

    pool.update_account("bad", password=PASSWORD)  # 修正坏账号密码
    pool.ensure_session(pool.get("bad"), force=True)  # 强制重登
    check("改密码后可重新登录", bool(pool.get("bad").session))  # 断言会话写入

    removed = pool.remove_account("bad")  # 删除账号
    check("删除账号成功", removed and pool.get("bad") is None)  # 断言删除
    snap = pool.snapshot()  # 快照
    check("快照不含密码", all("password" not in a and a["has_password"] is True for a in snap["accounts"]))  # 断言脱敏
    check("快照含设备标识", snap["accounts"][0]["identity"]["bound"])  # 断言标识可见

    account_server.shutdown()  # 关闭假账号服务
    gateway_server.shutdown()  # 关闭假网关
    print(f"通过 {passed}/{total}")  # 输出汇总
    if passed != total:  # 有失败
        sys.exit(1)  # 非零退出
    print("账号池离线自测全部通过")  # 成功提示


if __name__ == "__main__":  # 仅当作为脚本运行时执行
    main()  # 调用入口
