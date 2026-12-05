# -*- coding: utf-8 -*-
# 账号服务请求签名：HMAC-SHA1，移植自 loomy2api/signer.js 的 sign.js 逻辑。
# 账号服务的每个请求都要带 Authorization: account <ak_id>:<签名>，否则拒绝。

import base64  # 导入 base64 模块，用于签名与内容 MD5 的编码
import hashlib  # 导入哈希模块，用于 MD5 与 HMAC-SHA1
import hmac  # 导入 HMAC 模块，用于账号服务签名
import time  # 导入时间模块，用于生成 Date 头
import uuid  # 导入 UUID 模块，用于生成请求 Nonce
from urllib.parse import quote  # 导入 URL 转义函数，用于路径与查询串签名


# urllib 的 quote 会保留但服务器会转义的 sub-delims 字符，需手工补转义
_EXTRA_ESCAPES = {"!": "%21", "'": "%27", "(": "%28", ")": "%29", "*": "%2A"}  # 需补转义的特殊字符表


def _escape(value):  # 按账号服务规则转义字符串：保留 -_.~，其余按 RFC3986 转义
    out = quote(str(value), safe="-_.~")  # 标准 RFC3986 转义
    for raw, enc in _EXTRA_ESCAPES.items():  # 补上服务器额外转义的字符
        out = out.replace(raw, enc)  # 逐个替换
    return out  # 返回转义结果


def content_md5(body):  # 计算请求体 MD5 的 base64，空请求体返回空串
    if not body:  # 空请求体
        return ""  # 空串占位
    return base64.b64encode(hashlib.md5(body.encode("utf-8")).digest()).decode()  # 返回 MD5 base64


def _escaped_path(path):  # 转义请求路径：每段独立转义，去掉尾部斜杠
    p = path if path.startswith("/") else "/" + path  # 保证以斜杠开头
    if len(p) > 1 and p.endswith("/"):  # 尾部斜杠需去掉
        p = p[:-1]  # 去掉尾部斜杠
    return "/".join(_escape(seg) if seg else "" for seg in p.split("/"))  # 逐段转义后拼回


def _escaped_query(params):  # 转义查询串：k=v 用 & 连接，空参数返回空串
    if not params:  # 无查询参数
        return ""  # 空串占位
    return "&".join(  # 拼接所有参数对
        f"{_escape(k)}={_escape('' if v is None else v)}" for k, v in params.items())  # 单参数转义


def _canonicalized(headers, prefix="x-"):  # 提取并排序 x- 开头的自定义头，返回 (分号列表, 规范化文本)
    picked = {k.lower(): str(v).strip() for k, v in headers.items() if k.lower().startswith(prefix)}  # 只挑 x- 头
    if not picked:  # 没有自定义头
        return "", ""  # 两个空串占位
    keys = sorted(picked)  # 按字典序排序
    canonical = "".join(f"{k}:{picked[k]}\n" for k in keys)  # 拼成 k:v\n 形式
    return ";".join(keys), canonical  # 返回头名列表与规范化文本


def string_to_sign(*, method, path, query=None, body="", content_type="application/json",
                   date, nonce, custom_headers=None):  # 构造待签名的 9 行字符串
    signed_headers, canonical = _canonicalized(custom_headers or {})  # 提取自定义头
    return "\n".join([  # 9 个字段用换行连接，最后一行去掉尾部换行
        method.upper(),  # HTTP 方法大写
        _escaped_path(path),  # 转义后的路径
        _escaped_query(query or {}),  # 转义后的查询串
        content_md5(body),  # 请求体 MD5
        content_type,  # 内容类型
        date,  # GMT 时间串
        nonce,  # 请求唯一号
        signed_headers,  # 参与签名的头名
        canonical.rstrip("\n"),  # 规范化头文本
    ])  # 待签名字符串构造结束


def sign(*, secret, **kwargs):  # 用账号密钥对字符串做 HMAC-SHA1 并返回 base64
    digest = hmac.new(secret.encode("utf-8"),  # 以密钥为 HMAC 密钥
                      string_to_sign(**kwargs).encode("utf-8"),  # 待签名字符串
                      hashlib.sha1).digest()  # SHA1 算法
    return base64.b64encode(digest).decode()  # 返回 base64 签名


def build_headers(access_key_id, access_key_secret, *, method, path, body="",
                  query=None, content_type="application/json", custom_headers=None):  # 构造账号服务完整请求头
    date = time.strftime("%a, %d %b %Y %H:%M:%S GMT", time.gmtime())  # GMT 时间串
    nonce = str(uuid.uuid4())  # 请求唯一号
    signature = sign(secret=access_key_secret, method=method, path=path, query=query,  # 计算签名
                    body=body, content_type=content_type, date=date, nonce=nonce,  # 传入签名要素
                    custom_headers=custom_headers)  # 自定义头参与签名
    headers = {  # 基础请求头
        "Authorization": f"account {access_key_id}:{signature}",  # 账号服务鉴权头
        "Date": date,  # GMT 时间头
        "Nonce": nonce,  # 请求唯一号头
        "Content-Type": content_type,  # 内容类型头
    }  # 基础头构造结束
    md5 = content_md5(body)  # 计算请求体 MD5
    if md5:  # 有请求体时附加
        headers["Content-MD5"] = md5  # 请求体校验头
    for key, value in (custom_headers or {}).items():  # 透传自定义头
        headers[key] = str(value)  # 逐个加入
    return headers  # 返回完整请求头
