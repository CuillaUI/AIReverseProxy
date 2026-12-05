# -*- coding: utf-8 -*-
# RSA 加密工具：纯标准库实现 RSA/PKCS#1 v1.5，用于加密账号密码。
# 移植自 loomy2api/crypto.py，仅保留登录所需的 rsa_encrypt 部分。

import base64  # 导入 base64 模块，用于公钥与密文的编码
import os  # 导入操作系统模块，用于生成随机填充字节


def _read_der(buf, pos):  # 读取 DER 编码的 (tag, 内容起始, 内容长度) 三元组
    tag = buf[pos]  # 读取标签字节
    pos += 1  # 前进到长度字节
    if pos >= len(buf):  # 截断的 DER 数据
        raise ValueError("DER 数据被截断")  # 拒绝
    length = buf[pos]  # 读取长度字节
    pos += 1  # 前进到内容
    if length & 0x80:  # 长形式长度（高位为 1）
        n = length & 0x7F  # 取出长度字节数
        if n == 0 or n > 4:  # 非法长度形式
            raise ValueError("不支持的 DER 长度形式")  # 拒绝
        length = int.from_bytes(buf[pos:pos + n], "big")  # 读取多字节长度
        pos += n  # 前进到内容
    return tag, pos, length  # 返回标签、内容起始与长度


def der_to_numbers(der):  # 从 DER SubjectPublicKeyInfo 提取 (模数, 指数)
    tag, pos, _ = _read_der(der, 0)  # 外层 SEQUENCE
    if tag != 0x30:  # 必须是 SEQUENCE
        raise ValueError("不是 DER SEQUENCE")  # 拒绝
    tag, pos, alg_len = _read_der(der, pos)  # AlgorithmIdentifier SEQUENCE
    if tag != 0x30:  # 必须是 SEQUENCE
        raise ValueError("缺少 AlgorithmIdentifier")  # 拒绝
    pos += alg_len  # 跳过算法标识（OID 与参数）
    tag, body, length = _read_der(der, pos)  # BIT STRING
    if tag != 0x03:  # 必须是 BIT STRING
        raise ValueError("缺少 BIT STRING")  # 拒绝
    if der[body] != 0x00:  # 未用的位必须为 0
        raise ValueError("BIT STRING 未用位异常")  # 拒绝
    pos = body + 1  # 跳过未用位字节
    tag, pos, _ = _read_der(der, pos)  # 内层 RSAPublicKey SEQUENCE
    if tag != 0x30:  # 必须是 SEQUENCE
        raise ValueError("缺少 RSAPublicKey")  # 拒绝
    vals = []  # 存放模数与指数
    for _ in range(2):  # 读取两个 INTEGER：模数与指数
        tag, body, length = _read_der(der, pos)  # 读取 INTEGER
        if tag != 0x02:  # 必须是 INTEGER
            raise ValueError("期望 INTEGER")  # 拒绝
        vals.append(int.from_bytes(der[body:body + length], "big"))  # 转成大整数
        pos = body + length  # 前进
    return vals[0], vals[1]  # 返回 (模数, 指数)


def rsa_encrypt(pubkey_der_b64, plaintext, rng=None):  # RSA/PKCS#1 v1.5 加密，返回 base64 密文
    der = base64.b64decode(pubkey_der_b64 + "=" * (-len(pubkey_der_b64) % 4))  # 补齐 padding 后解码公钥
    n, e = der_to_numbers(der)  # 提取模数与指数
    k = (n.bit_length() + 7) // 8  # 密文块长度（字节）
    msg = plaintext.encode("utf-8")  # 明文按 UTF-8 编码
    if len(msg) > k - 11:  # 超过 RSA 块容量
        raise ValueError(f"明文过长，超出 RSA-{k * 8} 容量")  # 拒绝
    ps_len = k - len(msg) - 3  # 随机填充长度
    while True:  # 生成不含 0 的随机填充
        ps = rng if rng is not None else os.urandom(ps_len)  # 随机字节或测试注入
        if len(ps) != ps_len:  # 长度不符
            raise ValueError("随机源长度错误")  # 拒绝
        if 0 not in ps:  # PKCS#1 要求填充非 0
            break  # 满足要求即停
    block = b"\x00\x02" + ps + b"\x00" + msg  # 拼 PKCS#1 v1.5 块：00 02 填充 00 明文
    c = pow(int.from_bytes(block, "big"), e, n)  # 模幂运算得密文整数
    return base64.b64encode(c.to_bytes(k, "big")).decode()  # 返回 base64 密文
