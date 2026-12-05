# -*- coding: utf-8 -*-
# 账号服务常量：登录端点、签名密钥、会话有效期、设备标识默认值。
# 移植自 loomy2api/constants.py，仅保留账号池与代登录所需部分。

# 模型网关基地址（OpenAI 兼容接口），与 bridge.py 的 upstream_base 保持一致
DEFAULT_MODEL_BASE = "https://loomyad.xunfei.cn/api/v1"  # 模型网关默认基地址

# 讯飞账号服务基地址：密码/短信登录、用户信息都走这里
DEFAULT_ACCOUNT_BASE = "https://account.xfinfr.com"  # 账号服务默认基地址

# 账号服务 appid，客户端内置常量
DEFAULT_ACCOUNT_APPID = "GM3LOOMY"  # 账号服务 appid

# 账号服务签名密钥对：客户端内置常量，用于 HMAC-SHA1 签名账号请求
DEFAULT_ACCESS_KEY_ID = "2thryby66wxi53sk"  # 账号服务 access key id
DEFAULT_ACCESS_KEY_SECRET = "zsak6eadrbawz683wf5r3m2snrwj868r"  # 账号服务 access key secret

# 随请求发送的 loomy-version 头取值，网关只检查存在性
DEFAULT_LOOMY_VERSION = "0.9.38"  # 客户端版本头默认值

# 桌面客户端数据根目录（Windows），登录态在其下 <sha256(用户名)前12位>/userData/
CLIENT_PUBLIC_ROOT = r"C:\\Users\\Public\\Loomy"  # 客户端数据根目录

# 会话有效期：账号服务签发 14 天 session，无 refresh token，到期需重新登录
SESSION_EXPIRE_SECONDS = 14 * 24 * 3600  # 会话有效期秒数（14 天）

# 设备标识默认值：真实客户端的 devid 是 "web"，per_account 模式会为每个账号生成独立 devid
DEVICE_ID = "web"  # 客户端默认设备 ID
WEB_MODEL_ID = "Web"  # 客户端请求信封里的 modelid 取值
CLIENT_VERSION = "1.0.0"  # 客户端版本标识
CLIENT_UA = "Loomy|Desktop|Electron|macOS"  # 客户端 User-Agent

# 推广设备 ID 前缀：客户端由机器指纹派生，仅随激活/首登请求发送
CAMPUS_DEVICE_ID_PREFIX = "loomy-campus-"  # 推广设备 ID 前缀
