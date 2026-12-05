# -*- coding: utf-8 -*-  # 声明源码编码为 UTF-8，保证中文注释可读
# 天翼 token 池：管理多个天翼 AI 开放平台 sk- API Key，负责调度、冷却与脱敏视图。
# 与 loomy 不同，天翼上游是标准 OpenAI 接口，不需要桌面登录态、密码登录或签名续期。

import json  # 导入 JSON 模块，用于读写 keys.json
import os  # 导入操作系统模块，用于原子替换文件
import threading  # 导入线程模块，用于保护并发读写的锁
import time  # 导入时间模块，用于冷却计时与调度统计
from datetime import datetime  # 导入日期时间类，用于按本地自然日重置每日统计
from pathlib import Path  # 导入路径类，用于拼接密钥池文件路径


class PoolError(RuntimeError):  # 密钥池操作失败异常，供网关转换为中文 HTTP 错误
    pass  # 异常类本身无需额外实现


def mask_key(secret):  # 把 API Key 转成脱敏视图，只允许展示后四位
    text = str(secret or "")  # 统一转成字符串，空值视为空串
    if len(text) <= 4:  # 太短的密钥不足以安全脱敏
        return "*" * len(text)  # 全部打码返回
    return "*" * (len(text) - 4) + text[-4:]  # 保留后四位便于用户辨认是哪把 Key


def today_stamp():  # 返回本地自然日标识，用于每日统计重置
    return datetime.now().strftime("%Y-%m-%d")  # 按本机时区返回 YYYY-MM-DD 字符串


class ApiKey:  # 单把 API Key 的运行时状态
    def __init__(self, name, secret, enabled=True):  # 构造函数接收名称、密钥与启用状态
        self.name = str(name or "").strip()  # 保存去掉首尾空格的 Key 名称
        self.secret = str(secret or "").strip()  # 保存密钥本体，仅驻留本机内存
        self.enabled = bool(enabled)  # 保存启用标记
        self.requests = 0  # 累计成功请求数
        self.requests_today = 0  # 今日成功请求数
        self.failures = 0  # 累计失败次数
        self.auth_failures = 0  # 连续鉴权失败次数，用于自动停用
        self.tokens = 0  # 兼容旧字段：累计消耗 token（输入 + 输出）
        self.tokens_total = 0  # 累计消耗 token 总数，按上游 usage 统计
        self.tokens_today = 0  # 今日消耗 token 数
        self.prompt_tokens = 0  # 累计输入 token 数
        self.completion_tokens = 0  # 累计输出 token 数，含思考 token
        self.cached_tokens = 0  # 累计缓存命中 token 数，已包含在输入 token 内
        self.day_stamp = today_stamp()  # 当前统计所属自然日
        self.last_used = 0.0  # 最近一次调度时间戳
        self.cooldown_until = 0.0  # 冷却截止时间戳
        self.last_error = ""  # 最近一次错误摘要，不含密钥与响应正文

    def reset_if_new_day(self):  # 自然日变化时重置今日统计
        stamp = today_stamp()  # 取当前日期
        if self.day_stamp != stamp:  # 日期变了
            self.day_stamp = stamp  # 更新统计日期
            self.requests_today = 0  # 今日请求数清零
            self.tokens_today = 0  # 今日 token 清零
        # 日期未变时不做处理

    @property  # 定义为只读属性，供外部直接判断冷却状态
    def in_cooldown(self):  # 判断当前是否处于冷却期
        return time.time() < self.cooldown_until  # 当前时间早于冷却截止即视为冷却中

    def public_dict(self):  # 构造不含密钥本体的公开视图
        return {  # 返回公开字段字典
            "name": self.name,  # Key 名称
            "key": mask_key(self.secret),  # 脱敏后的 Key
            "enabled": self.enabled,  # 是否启用
            "requests": self.requests,  # 累计成功请求数
            "requests_today": self.requests_today,  # 今日成功请求数
            "failures": self.failures,  # 失败次数
            "tokens": self.tokens_total,  # 兼容旧字段：累计消耗 token
            "tokens_total": self.tokens_total,  # 累计消耗 token（输入 + 输出）
            "tokens_today": self.tokens_today,  # 今日消耗 token
            "prompt_tokens": self.prompt_tokens,  # 累计输入 token
            "completion_tokens": self.completion_tokens,  # 累计输出 token
            "last_used": int(self.last_used),  # 最近调度时间（秒级时间戳）
            "cooldown": max(0, int(self.cooldown_until - time.time())),  # 剩余冷却秒数
            "last_error": self.last_error,  # 最近错误摘要
        }  # 字典结束

    def to_dict(self):  # 构造落盘所需的字典，包含用户可编辑字段与本地用量统计
        stats = {  # 用量统计字典
            "day_stamp": self.day_stamp,  # 统计所属自然日
            "requests": self.requests,  # 累计成功请求数
            "requests_today": self.requests_today,  # 今日成功请求数
            "tokens_total": self.tokens_total,  # 累计消耗 token
            "tokens_today": self.tokens_today,  # 今日消耗 token
            "prompt_tokens": self.prompt_tokens,  # 累计输入 token
            "completion_tokens": self.completion_tokens,  # 累计输出 token
            "cached_tokens": self.cached_tokens,  # 累计缓存命中 token
        }  # 统计字典结束
        return {"name": self.name, "secret": self.secret, "enabled": self.enabled, "stats": stats}  # 返回完整字典

    @classmethod  # 定义为类方法，便于直接从字典构造 Key
    def from_dict(cls, item):  # 从 keys.json 的条目恢复运行时对象
        if not isinstance(item, dict):  # 条目类型异常
            raise PoolError("keys.json 中每项必须是对象")  # 拒绝继续
        key = cls(item.get("name", ""), item.get("secret", ""), item.get("enabled", True))  # 恢复对象
        stats = item.get("stats")  # 取出旧统计
        if isinstance(stats, dict):  # 统计结构合法
            for attr in ("day_stamp", "requests", "requests_today", "tokens_total", "tokens_today", "prompt_tokens", "completion_tokens", "cached_tokens"):  # 遍历统计字段
                value = stats.get(attr)  # 取出字段值
                if attr == "day_stamp":  # 日期字段
                    if isinstance(value, str) and value:  # 合法日期串
                        key.day_stamp = value  # 恢复日期
                elif isinstance(value, (int, float)):  # 数字字段
                    setattr(key, attr, int(value))  # 恢复计数
            key.tokens = key.tokens_total  # 同步兼容字段
        return key  # 返回恢复后的对象


class KeyPool:  # 多 Key 调度池
    def __init__(self, cfg, logger=None):  # 构造函数接收配置与日志回调
        self.cfg = cfg  # 保存配置字典
        self.log = logger or (lambda msg: None)  # 日志回调，缺省时静默
        self._lock = threading.RLock()  # 保护 Key 列表与统计的递归锁
        self._rr_index = 0  # 轮询调度指针
        self._keys = []  # 运行时 Key 列表
        self._last_save = 0.0  # 上次落盘时间，用于节流
        self._dirty = False  # 是否存在待落盘的统计变更
        raw_file = cfg.get("keys_file") or "keys.json"  # 读取配置中的密钥池文件名
        self.file = Path(raw_file)  # 构造路径对象
        if not self.file.is_absolute():  # 相对路径相对于本模块目录
            self.file = Path(__file__).resolve().parent / self.file  # 拼接绝对路径
        self.load()  # 启动时载入已有 Key

    def load(self):  # 从 keys.json 载入密钥列表
        if not self.file.is_file():  # 文件不存在说明尚未配置 Key
            self._keys = []  # 初始化空池
            self.log("keys.json 不存在，等待添加天翼 API Key")  # 记录提示
            return  # 结束载入
        try:  # 捕获解析异常
            raw = json.loads(self.file.read_text(encoding="utf-8"))  # 读取并解析 JSON
        except (OSError, ValueError) as exc:  # 文件损坏或不可读
            raise PoolError("keys.json 解析失败：" + type(exc).__name__) from exc  # 拒绝启动以免误用
        items = raw.get("keys") if isinstance(raw, dict) else raw  # 兼容裸数组格式
        if not isinstance(items, list):  # 顶层结构异常
            raise PoolError("keys.json 顶层必须是对象且 keys 为数组")  # 拒绝继续
        keys = []  # 初始化恢复列表
        for item in items:  # 遍历每条记录
            key = ApiKey.from_dict(item)  # 恢复 Key 对象
            if key.secret:  # 忽略空密钥条目
                keys.append(key)  # 加入列表
        with self._lock:  # 加锁替换列表
            previous = {k.name: k for k in self._keys}  # 按名称索引旧对象
            for key in keys:  # 遍历新对象
                old = previous.get(key.name)  # 查找同名旧对象
                if old is not None:  # 同名时保留运行时统计
                    for attr in ("requests", "requests_today", "failures", "tokens", "tokens_total", "tokens_today", "prompt_tokens", "completion_tokens", "cached_tokens", "day_stamp"):  # 遍历统计字段
                        setattr(key, attr, getattr(old, attr))  # 从旧对象复制统计
                    key.last_used, key.last_error = old.last_used, old.last_error  # 保留状态
                    key.cooldown_until = old.cooldown_until  # 保留冷却状态
            self._keys = keys  # 替换运行时列表
        self.log("密钥池载入 " + str(len(keys)) + " 把 Key")  # 记录载入结果

    def save(self, force=False):  # 节流落盘，force 为真时立即写入
        now = time.time()  # 取当前时间戳
        with self._lock:  # 加锁读取待写数据
            if not force and (now - self._last_save) < 5:  # 5 秒内重复调用只做标记
                self._dirty = True  # 标记后续需要落盘
                return  # 跳过本次写入
            self._dirty = False  # 清除待写标记
            self._last_save = now  # 更新最近写入时间
            payload = {"keys": [k.to_dict() for k in self._keys]}  # 构造落盘内容
        self.file.parent.mkdir(parents=True, exist_ok=True)  # 确保父目录存在
        tmp = self.file.with_suffix(".json.tmp")  # 构造临时文件路径
        tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")  # 写入临时文件
        os.replace(tmp, self.file)  # 原子替换原文件，避免写坏密钥池

    def flush(self):  # 强制写入被节流的统计变更
        if self._dirty:  # 存在待写变更
            self.save(force=True)  # 立即落盘

    @property  # 定义为只读属性，返回 Key 列表副本
    def keys(self):  # 返回 Key 列表副本
        with self._lock:  # 加锁
            return list(self._keys)  # 返回副本

    def get(self, name):  # 按名称查找 Key
        for key in self.keys:  # 遍历列表
            if key.name == name:  # 名称命中
                return key  # 返回对象
        return None  # 未找到返回空

    def usable(self, exclude=()):  # 返回可参与的 Key：启用且未冷却且未在排除集合
        return [k for k in self.keys if k.enabled and not k.in_cooldown and k.name not in exclude]  # 过滤列表

    def acquire(self, exclude=()):  # 按配置策略取下一把可用 Key
        candidates = self.usable(exclude)  # 取候选集合
        if not candidates:  # 无可用 Key
            enabled = [k for k in self.keys if k.enabled and k.name not in exclude]  # 放宽到启用但未排除的 Key
            if not enabled:  # 一把都没有
                raise PoolError("密钥池为空或全部禁用，请先添加天翼 API Key")  # 明确提示
            if all(k.in_cooldown for k in enabled):  # 全部冷却中
                raise PoolError("所有 Key 均在冷却期，请稍后重试或检查凭据")  # 明确提示
            raise PoolError("没有可调度的 Key，请检查 Key 状态")  # 其它情况拒绝
        strategy = str(self.cfg.get("strategy") or "round_robin").lower()  # 读取调度策略
        if strategy == "least_used":  # 最少使用优先
            key = min(candidates, key=lambda k: (k.requests, k.last_used))  # 取请求数最少者
        elif strategy == "lru":  # 最久未用优先
            key = min(candidates, key=lambda k: k.last_used)  # 取最近调度时间最早者
        else:  # 默认轮询
            with self._lock:  # 加锁保护指针
                key = candidates[self._rr_index % len(candidates)]  # 取当前指针指向的 Key
                self._rr_index = (self._rr_index + 1) % max(1, len(candidates))  # 指针前移
        key.last_used = time.time()  # 更新最近调度时间
        return key  # 返回选中的 Key

    def report_success(self, key, usage=None):  # Key 调用成功时累计请求与 token 用量
        key.reset_if_new_day()  # 跨自然日先重置今日统计
        key.requests += 1  # 累计成功请求数加一
        key.requests_today += 1  # 今日成功请求数加一
        key.auth_failures = 0  # 连续鉴权失败计数清零
        key.last_error = ""  # 清空最近错误
        if isinstance(usage, (int, float)):  # 兼容旧调用：数字视为输出 token
            usage = {"completion_tokens": int(usage)}  # 转成 usage 字典
        if not isinstance(usage, dict):  # 无有效用量
            usage = {}  # 按空字典处理
        prompt = int(usage.get("prompt_tokens") or 0)  # 取出输入 token
        completion = int(usage.get("completion_tokens") or 0)  # 取出输出 token（含思考）
        detail = usage.get("prompt_tokens_details")  # 取出输入明细
        cached = int((detail or {}).get("cached_tokens") or 0) if isinstance(detail, dict) else 0  # 缓存命中 token 已含在输入内
        total = prompt + completion  # 资源包按输入 + 输出总量扣减
        key.prompt_tokens += prompt  # 累计输入 token
        key.completion_tokens += completion  # 累计输出 token
        key.cached_tokens += cached  # 累计缓存命中 token，仅提示不重复计数
        key.tokens_total += total  # 累计消耗 token
        key.tokens_today += total  # 今日消耗 token
        key.tokens = key.tokens_total  # 同步兼容字段
        self.save()  # 节流落盘，确保重启后估算不丢

    def report_failure(self, key, status, reason=""):  # Key 调用失败时记录错误并进入冷却
        key.failures += 1  # 失败次数加一
        key.last_error = str(reason)[:120] or ("HTTP " + str(status))  # 保存截断后的错误摘要
        if status in (401, 403):  # 鉴权失败需要更严格处理
            key.auth_failures += 1  # 连续鉴权失败加一
            limit = int(self.cfg.get("auto_disable_after", 3))  # 读取自动停用阈值
            if key.auth_failures >= limit:  # 多次鉴权失败说明 Key 已失效
                key.enabled = False  # 自动停用这把 Key
                self.log("Key " + key.name + " 连续鉴权失败，已自动停用")  # 记录停用
        cooldown = float(self.cfg.get("cooldown_seconds") or 60)  # 读取冷却秒数
        key.cooldown_until = time.time() + cooldown  # 设置冷却截止时间
        self.log("Key " + key.name + " 失败 HTTP " + str(status) + "，冷却 " + str(int(cooldown)) + " 秒")  # 记录失败
        self.save(force=True)  # 失败状态需要立即落盘，重启后仍生效

    def add_key(self, name, secret, enabled=True):  # 新增一把 Key
        name = str(name or "").strip()  # 规范名称
        secret = str(secret or "").strip()  # 规范密钥
        if not name:  # 名称不能为空
            raise PoolError("Key 名称不能为空")  # 拒绝
        if not secret:  # 密钥不能为空
            raise PoolError("API Key 不能为空")  # 拒绝
        if self.get(name):  # 名称重复
            raise PoolError("名为 " + name + " 的 Key 已存在")  # 拒绝
        key = ApiKey(name, secret, enabled)  # 构造新 Key
        with self._lock:  # 加锁追加
            self._keys.append(key)  # 加入池
        self.save(force=True)  # 立即落盘
        return key  # 返回新 Key

    def update_key(self, name, secret=None, enabled=None):  # 修改密钥或启用状态
        key = self.get(name)  # 查找 Key
        if key is None:  # 不存在
            raise PoolError("没有名为 " + name + " 的 Key")  # 拒绝
        if secret is not None:  # 提供了新密钥
            new_secret = str(secret).strip()  # 规范密钥
            if not new_secret:  # 密钥不能为空
                raise PoolError("API Key 不能为空")  # 拒绝
            if new_secret != key.secret:  # 密钥真的变化时
                key.secret = new_secret  # 更新密钥
                key.auth_failures = 0  # 换新 Key 后重置连续失败计数
                key.last_error = ""  # 清空错误
        if enabled is not None:  # 提供了启用开关
            key.enabled = bool(enabled)  # 更新开关
            if key.enabled:  # 重新启用时
                key.cooldown_until = 0.0  # 清除冷却以便立即使用
                key.auth_failures = 0  # 重置连续失败计数
        self.save(force=True)  # 立即落盘
        return key  # 返回更新后的 Key

    def remove_key(self, name):  # 删除一把 Key
        with self._lock:  # 加锁
            before = len(self._keys)  # 记录删除前数量
            self._keys = [k for k in self._keys if k.name != name]  # 过滤掉目标
            removed = len(self._keys) != before  # 判断是否真的删除
        if removed:  # 删除成功
            self.save(force=True)  # 立即落盘
        return removed  # 返回结果

    def usage_total(self):  # 汇总所有 Key 的本地 token 用量，供额度估算端点使用
        keys = self.keys  # 取 Key 列表副本
        for key in keys:  # 遍历检查自然日切换
            key.reset_if_new_day()  # 跨天时重置今日统计
        return {  # 返回汇总字典
            "requests": sum(k.requests for k in keys),  # 累计成功请求数
            "requests_today": sum(k.requests_today for k in keys),  # 今日成功请求数
            "tokens_total": sum(k.tokens_total for k in keys),  # 累计消耗 token
            "tokens_today": sum(k.tokens_today for k in keys),  # 今日消耗 token
            "prompt_tokens": sum(k.prompt_tokens for k in keys),  # 累计输入 token
            "completion_tokens": sum(k.completion_tokens for k in keys),  # 累计输出 token
        }  # 汇总结束

    def snapshot(self):  # 构造池状态快照，供只读管理端点使用
        return {  # 返回快照字典
            "strategy": self.cfg.get("strategy"),  # 当前调度策略
            "count": len(self.keys),  # Key 总数
            "usable": len(self.usable()),  # 当前可用数量
            "keys": [k.public_dict() for k in self.keys],  # 脱敏后的 Key 列表
        }  # 字典结束
