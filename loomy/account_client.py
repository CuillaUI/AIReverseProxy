# -*- coding: utf-8 -*-
# 账号模型与账号服务客户端：密码/短信登录、会话刷新、设备标识管理。
# 移植自 loomy2api/account.py，登录全程服务端完成，不依赖桌面客户端。

import json  # 导入 JSON 模块，用于解析账号服务响应
import time  # 导入时间模块，用于会话有效期计算
import uuid  # 导入 UUID 模块，用于生成设备标识与请求号
from dataclasses import dataclass, field  # 导入数据类装饰器与字段工具
from datetime import datetime  # 导入日期时间类，用于审计日志时间戳

from account_constants import (  # 导入账号服务常量
    CAMPUS_DEVICE_ID_PREFIX, CLIENT_UA, CLIENT_VERSION, DEVICE_ID,
    DEFAULT_ACCOUNT_APPID, SESSION_EXPIRE_SECONDS, WEB_MODEL_ID,
)
from account_crypto import rsa_encrypt  # 导入 RSA 加密函数
from account_signer import build_headers  # 导入账号服务签名头构造
import http.client  # 导入 HTTP 客户端模块，用于调用账号服务
import urllib.error  # 导入 HTTP 错误类（预导入，避免函数内重复导入）
from urllib.parse import urlsplit  # 导入 URL 解析函数，用于从基地址拆主机端口


class AccountError(RuntimeError):  # 账号服务业务错误，含错误码与是否可重试
    def __init__(self, message, code="", retryable=False):  # 构造函数
        super().__init__(message)  # 保存错误消息
        self.code = code  # 业务错误码
        self.retryable = retryable  # 是否可重试


# 设备标识字段：请求信封里宣告"这是哪台设备"的取值集合
IDENTITY_FIELDS = ("devid", "ua", "modelid", "version", "campus_device_id")  # 设备标识字段表


def new_identity(mode="per_account"):  # 为账号生成设备标识
    """mode: per_account=每账号独立 devid（默认）；client=完全镜像客户端（devid=web）。"""
    ident = {  # 构造标识字典
        "devid": DEVICE_ID if mode == "client" else "web-" + uuid.uuid4().hex[:16],  # 独立或默认设备 ID
        "ua": CLIENT_UA,  # 客户端 UA 保持真实值，编造 UA 更显眼
        "modelid": WEB_MODEL_ID,  # 请求信封 modelid
        "version": CLIENT_VERSION,  # 客户端版本
        "campus_device_id": f"{CAMPUS_DEVICE_ID_PREFIX}{uuid.uuid4()}",  # 推广设备 ID
        "created_at": int(time.time()),  # 标识创建时间
    }  # 标识构造结束
    if mode == "client":  # 镜像模式
        ident["campus_device_id"] = ""  # 客户端本身不带推广设备 ID
    return ident  # 返回标识


@dataclass
class Account:  # 单个账号：登录凭据、缓存会话、额度与运行时状态
    name: str  # 账号显示名，池内唯一
    loginid: str = ""  # 登录手机号
    password: str = ""  # 登录密码（仅存本机 accounts.json）
    enabled: bool = True  # 是否参与调度
    persist: bool = True  # 是否写回 accounts.json（客户端导入的账号为 False）
    session: str = ""  # 当前有效会话 token
    userid: str = ""  # 账号用户 ID
    expire_at: int = 0  # 会话到期时间（unix 秒）
    obtained_at: int = 0  # 会话签发时间
    identity: dict = field(default_factory=dict)  # 设备标识
    balance: object = None  # 总余额缓存
    daily_balance: object = None  # 每日额度缓存
    available: object = None  # 可用积分缓存
    quota_updated_at: int = 0  # 额度缓存更新时间
    cooldown_until: float = 0.0  # 冷却到期时间（运行时，不落盘）
    last_used: float = 0.0  # 最近使用时间
    requests: int = 0  # 累计请求数
    points_used: int = 0  # 累计消耗积分
    failures: int = 0  # 累计失败数
    last_error: str = ""  # 最近错误说明
    source: str = "config"  # 来源：config（配置文件）或 client（桌面客户端导入）

    @property
    def session_valid(self):  # 会话是否仍然有效
        return bool(self.session) and (self.expire_at == 0 or self.expire_at > time.time())  # 有会话且未过期

    @property
    def days_left(self):  # 会话剩余天数，未知返回 None
        if not self.expire_at:  # 无到期时间
            return None  # 未知
        return (self.expire_at - time.time()) / 86400  # 返回剩余天数

    @property
    def in_cooldown(self):  # 是否处于冷却期
        return self.cooldown_until > time.time()  # 冷却时间未到即冷却中

    def cooldown(self, seconds, reason=""):  # 进入冷却期并记录失败
        self.cooldown_until = time.time() + max(1.0, float(seconds))  # 设置冷却到期
        self.failures += 1  # 失败计数加一
        if reason:  # 有原因说明
            self.last_error = reason  # 记录最近错误


@classmethod
def _from_dict(cls, raw, index=0):  # 从 accounts.json 的字典恢复账号对象
    name = str(raw.get("name") or raw.get("loginid") or f"account{index + 1}")  # 账号名缺省按序号
    identity = raw.get("identity")  # 设备标识
    return cls(  # 恢复账号对象
        name=name,  # 账号名
        loginid=str(raw.get("loginid") or raw.get("phone") or ""),  # 登录手机号
        password=str(raw.get("password") or ""),  # 登录密码
        enabled=raw.get("enabled", True) is not False,  # 启用状态
        session=str(raw.get("session") or ""),  # 已有会话
        userid=str(raw.get("userid") or ""),  # 用户 ID
        expire_at=int(raw.get("expireAt") or raw.get("expire_at") or 0),  # 会话到期
        obtained_at=int(raw.get("obtainedAt") or raw.get("obtained_at") or 0),  # 签发时间
        identity=dict(identity) if isinstance(identity, dict) else {},  # 设备标识
    )  # 恢复结束


Account.from_dict = _from_dict  # 挂回类方法（保持模块级定义的清晰）


def _to_dict(account):  # 序列化账号为 accounts.json 条目（保留密码供自动续期）
    out = {"name": account.name, "enabled": account.enabled}  # 基础字段
    if account.loginid:  # 有手机号
        out["loginid"] = account.loginid  # 保留
    if account.password:  # 有密码
        out["password"] = account.password  # 保留（仅存本机）
    if account.session:  # 有会话
        out["session"] = account.session  # 保留
    if account.userid:  # 有用户 ID
        out["userid"] = account.userid  # 保留
    if account.expire_at:  # 有到期时间
        out["expireAt"] = account.expire_at  # 保留
    if account.obtained_at:  # 有签发时间
        out["obtainedAt"] = account.obtained_at  # 保留
    if account.identity:  # 有设备标识
        out["identity"] = account.identity  # 保留
    return out  # 序列化结束


def _identity_view(account):  # 设备标识的公开视图（截断长值，无敏感内容）
    ident = account.identity or {}  # 取标识
    campus = ident.get("campus_device_id") or ""  # 推广设备 ID
    return {  # 公开视图
        "devid": ident.get("devid", ""),  # 设备 ID
        "ua": ident.get("ua", ""),  # UA
        "modelid": ident.get("modelid", ""),  # modelid
        "version": ident.get("version", ""),  # 版本
        "campus_device_id": (campus[:32] + "…") if len(campus) > 32 else campus,  # 截断显示
        "created_at": ident.get("created_at", 0),  # 创建时间
        "bound": bool(ident),  # 是否已绑定标识
    }  # 视图结束


def public_dict(account):  # 账号状态公开视图，绝不包含密码与会话本体
    return {  # 公开字段
        "name": account.name,  # 账号名
        "loginid": account.loginid,  # 手机号
        "userid": account.userid,  # 用户 ID
        "enabled": account.enabled,  # 启用状态
        "has_password": bool(account.password),  # 是否配置了密码（不回传密码）
        "session": (account.session[:8] + "…") if account.session else "",  # 会话掩码
        "session_days_left": (round(account.days_left, 2) if account.days_left is not None else None),  # 剩余天数
        "expire_at": account.expire_at,  # 到期时间
        "balance": account.balance,  # 总余额
        "daily_balance": account.daily_balance,  # 每日额度
        "available": account.available,  # 可用积分
        "quota_updated_at": account.quota_updated_at,  # 额度更新时间
        "requests": account.requests,  # 请求数
        "points_used": account.points_used,  # 消耗积分
        "failures": account.failures,  # 失败数
        "in_cooldown": account.in_cooldown,  # 冷却中
        "cooldown_seconds_left": (round(account.cooldown_until - time.time(), 1) if account.in_cooldown else 0),  # 冷却剩余
        "source": account.source,  # 来源
        "last_error": account.last_error,  # 最近错误
        "identity": _identity_view(account),  # 设备标识视图
    }  # 公开视图结束


class AccountClient:  # 账号服务客户端：登录、用户信息、设备标识
    def __init__(self, cfg):  # 构造函数接收配置字典
        self.cfg = cfg  # 保存配置
        self.account_base = str(cfg.get("account_base") or "https://account.xfinfr.com").rstrip("/")  # 账号服务基地址
        self.ak_id = str(cfg.get("access_key_id") or "")  # 签名 key id（空则用内置常量）
        self.ak_secret = str(cfg.get("access_key_secret") or "")  # 签名 key secret

    def _base(self, identity=None):  # 构造请求信封的公共字段
        from account_constants import DEFAULT_ACCESS_KEY_ID, DEFAULT_ACCESS_KEY_SECRET  # 延迟导入默认密钥
        if not self.ak_id:  # 未配置则用客户端内置常量
            self.ak_id = DEFAULT_ACCESS_KEY_ID  # 内置 key id
        if not self.ak_secret:  # 未配置则用客户端内置常量
            self.ak_secret = DEFAULT_ACCESS_KEY_SECRET  # 内置 key secret
        ident = dict(identity or {}) or new_identity(str(self.cfg.get("identity_mode") or "per_account"))  # 取或生成标识
        return {  # 请求信封
            "appid": str(self.cfg.get("account_appid") or DEFAULT_ACCOUNT_APPID),  # appid
            "modelid": str(ident.get("modelid") or WEB_MODEL_ID),  # 设备 modelid
            "version": str(ident.get("version") or CLIENT_VERSION),  # 设备版本
            "devid": str(ident.get("devid") or DEVICE_ID),  # 设备 ID
            "ua": str(ident.get("ua") or CLIENT_UA),  # UA
            "traceid": uuid.uuid4().hex,  # 真实客户端每请求重新生成 traceid
        }  # 信封结束

    def call(self, path, body=None, *, identity=None, timeout=30):  # 调用账号服务并返回解析后的 JSON
        body_str = json.dumps(body, ensure_ascii=False) if body else ""  # 序列化请求体
        headers = build_headers(self.ak_id, self.ak_secret, method="POST", path=path, body=body_str)  # 签名头
        parsed = urlsplit(self.account_base)  # 从配置基地址解析主机与端口
        host = parsed.hostname or "account.xfinfr.com"  # 主机缺失时用默认
        port = parsed.port or (443 if parsed.scheme == "https" else 80)  # 端口缺省按协议
        conn = http.client.HTTPSConnection(host, port, timeout=timeout) if parsed.scheme == "https" else http.client.HTTPConnection(host, port, timeout=timeout)  # 按协议建连（本地测试可走 HTTP）
        try:  # 确保连接关闭
            conn.request("POST", path, body=body_str.encode("utf-8") if body_str else None, headers=headers)  # 发送请求
            resp = conn.getresponse()  # 获取响应
            raw = resp.read()  # 读取响应体
        finally:  # 无论成败
            conn.close()  # 关闭连接
        try:  # 解析 JSON
            payload = json.loads(raw.decode("utf-8", errors="replace"))  # 按 UTF-8 解析
        except (ValueError, UnicodeDecodeError):  # 非 JSON 响应
            raise AccountError(f"账号服务返回 HTTP {resp.status}：{raw[:200].decode('utf-8', 'replace')}",  # 保留片段
                              code=f"HTTP_{resp.status}", retryable=resp.status >= 500)  # 5xx 可重试
        code = str(payload.get("code") or payload.get("errorCode") or "")  # 业务码
        if code and code != "000000":  # 业务错误
            msg = payload.get("desc") or payload.get("message") or code  # 错误说明
            raise AccountError(f"{path} 失败：{msg}", code=code, retryable=code in ("100001", "100002"))  # 100001/100002 可重试
        if resp.status >= 400 and "message" in payload:  # HTTP 错误且带说明
            raise AccountError(f"{path} HTTP {resp.status}：{payload['message']}",  # 保留消息
                              code=f"HTTP_{resp.status}", retryable=resp.status >= 500)  # 5xx 可重试
        return payload  # 返回解析结果

    def ensure_identity(self, account):  # 为账号补建设备标识（首次登录时绑定）
        if not account.identity:  # 没有标识
            account.identity = new_identity(str(self.cfg.get("identity_mode") or "per_account"))  # 生成
        return account.identity  # 返回标识

    def rebind_identity(self, account):  # 重新生成设备标识（换"设备"）
        account.identity = new_identity(str(self.cfg.get("identity_mode") or "per_account"))  # 生成全新标识
        return account.identity  # 返回新标识

    def get_public_key(self, identity=None):  # 获取 RSA 公钥与 rcode 预登录探测
        payload = self.call("/login/account/getPuKey", {"base": self._base(identity)})  # 请求公钥
        data = payload.get("data") or {}  # 数据体
        pukey, rcode = data.get("pukey") or "", data.get("rcode") or ""  # 公钥与 nonce
        if not pukey:  # 没拿到公钥
            raise AccountError("getPuKey 未返回公钥", code="NO_PUKEY")  # 拒绝
        return pukey, rcode  # 返回 (公钥, rcode)

    def login_by_password(self, loginid, password, identity=None):  # 密码登录：RSA 加密密码后提交
        pukey, rcode = self.get_public_key(identity)  # 取公钥与 rcode
        encrypted = rsa_encrypt(pukey, password)  # RSA/PKCS#1 v1.5 加密密码
        payload = self.call("/login/account/byPwd", {  # 提交登录
            "base": self._base(identity),  # 请求信封
            "param": {  # 登录参数
                "loginid": loginid,  # 手机号
                "password": encrypted,  # 加密后的密码
                "rcode": rcode,  # 服务端 nonce
                "type": 1,  # 登录类型
                "expire": SESSION_EXPIRE_SECONDS,  # 会话有效期 14 天
            },  # 参数结束
        })  # 请求结束
        return _extract_session(payload)  # 提取会话

    def send_sms_code(self, phone, identity=None):  # 发送短信验证码
        return self.call("/login/phone/sendMsgCode", {  # 请求发码
            "base": self._base(identity),  # 请求信封
            "param": {"ccode": "86", "phone": phone, "expire": 300},  # 中国区号 + 5 分钟有效
        })  # 请求结束

    def login_by_sms(self, phone, code, msgid, identity=None):  # 短信验证码登录
        payload = self.call("/login/phone/checkCode", {  # 提交验证码
            "base": self._base(identity),  # 请求信封
            "param": {"ccode": "86", "phone": phone, "mcode": code, "msgid": msgid,  # 验证参数
                      "expire": SESSION_EXPIRE_SECONDS},  # 会话有效期
        })  # 请求结束
        return _extract_session(payload)  # 提取会话

    def fill(self, account):  # 用密码登录并刷新账号的会话字段，同时绑定设备标识
        if not account.loginid or not account.password:  # 缺凭据
            raise AccountError(f"账号 {account.name} 缺少 loginid/password", code="NO_CREDENTIALS")  # 拒绝
        identity = self.ensure_identity(account)  # 绑定（或沿用）设备标识
        got = self.login_by_password(account.loginid, account.password, identity)  # 密码登录
        account.session = got["session"]  # 保存会话
        account.userid = got.get("userid", "")  # 保存用户 ID
        account.obtained_at = int(time.time())  # 记录签发时间
        account.expire_at = account.obtained_at + SESSION_EXPIRE_SECONDS  # 14 天后到期
        return account  # 返回账号


def _extract_session(payload):  # 从登录响应提取 session/userid/phone
    node = payload.get("data") if isinstance(payload.get("data"), dict) else payload  # 数据节点
    if not isinstance(node, dict):  # 结构异常
        raise AccountError(f"登录响应结构异常：{payload}")  # 拒绝
    session = str(node.get("session") or "")  # 会话
    if not session:  # 没有会话
        raise AccountError("登录成功但未返回 session")  # 拒绝
    return {  # 返回登录结果
        "session": session,  # 会话 token
        "userid": str(node.get("userid") or node.get("userId") or ""),  # 用户 ID
        "phone": str(node.get("phone") or node.get("loginid") or ""),  # 手机号
    }  # 结果结束
