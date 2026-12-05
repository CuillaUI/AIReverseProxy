# -*- coding: utf-8 -*-
# 多账号池：会话生命周期、额度跟踪、换号调度与自动续期守护线程。
# 移植自 loomy2api/pool.py；额度查询通过回调注入，避免与 bridge.py 循环依赖。

import glob  # 导入文件匹配模块，用于发现桌面客户端登录态
import json  # 导入 JSON 模块，用于读写 accounts.json
import os  # 导入操作系统模块，用于原子替换
import threading  # 导入线程模块，守护线程与锁
import time  # 导入时间模块，冷却与调度计时

from account_client import Account, AccountClient, AccountError, new_identity, public_dict, _to_dict  # 导入账号组件


class PoolError(RuntimeError):  # 账号池操作错误
    pass  # 简单异常类型


class AccountPool:  # 多账号池：管理账号生命周期与请求调度
    def __init__(self, cfg, logger=None, quota_fn=None):  # 构造函数
        self.cfg = cfg  # 保存配置
        self.log = logger or (lambda msg: None)  # 日志回调，缺省静默
        self.client = AccountClient(cfg)  # 账号服务客户端
        self.quota_fn = quota_fn or (lambda session: {})  # 额度查询回调（由 bridge.py 注入）
        self._lock = threading.RLock()  # 保护账号列表的递归锁
        self._accounts = []  # 账号列表
        self._rr_index = 0  # 轮询调度指针
        self._rr_lock = threading.Lock()  # 轮询指针锁
        self._stop = threading.Event()  # 守护线程停止信号
        self._thread = None  # 守护线程引用
        self._last_save = 0.0  # 上次落盘时间（节流写入）
        self._dirty = False  # 是否有待落盘的变更
        self._file = cfg.get("accounts_file") or "accounts.json"  # 账号文件路径（相对项目根）
        if not os.path.isabs(self._file):  # 相对路径
            from pathlib import Path  # 导入路径类
            self._file = str(Path(__file__).resolve().parent / self._file)  # 拼到项目根
        self.load()  # 载入已有账号

    # ------------------------------------------------------------ 存储

    def load(self):  # 从 accounts.json 载入账号，并导入桌面客户端登录态
        raw = {}  # 占位
        if os.path.isfile(self._file):  # 文件存在
            try:  # 尝试解析
                raw = json.loads(open(self._file, encoding="utf-8").read())  # 读取解析
            except Exception as exc:  # 解析失败
                raise PoolError(f"{self._file} 解析失败：{exc}") from exc  # 拒绝启动
        items = raw.get("accounts") if isinstance(raw, dict) else raw  # 兼容裸数组格式
        accounts = []  # 账号列表
        for idx, item in enumerate(items or []):  # 逐个恢复
            if isinstance(item, dict):  # 合法条目
                accounts.append(Account.from_dict(item, idx))  # 恢复账号
        if self.cfg.get("sessions_from_client", True):  # 允许导入桌面客户端登录态
            accounts.extend(self._client_accounts(existing=accounts))  # 追加客户端账号
        with self._lock:  # 加锁更新
            previous = {a.name: a for a in self._accounts}  # 旧列表按名索引
            for acc in accounts:  # 保留同名账号的运行时统计
                old = previous.get(acc.name)
                if old is not None:  # 之前存在
                    acc.requests, acc.points_used, acc.failures = old.requests, old.points_used, old.failures  # 保留统计
                    acc.last_used, acc.last_error = old.last_used, old.last_error  # 保留最近状态
                    if acc.expire_at == 0 and old.expire_at:  # 新条目无到期时间但旧的有时
                        acc.session, acc.expire_at, acc.userid = old.session, old.expire_at, old.userid  # 沿用旧会话
            self._accounts = accounts  # 替换列表
        self.log(f"账号池载入 {len(accounts)} 个账号")  # 记录载入

    def _client_accounts(self, existing):  # 只读导入桌面客户端登录态，不写回 accounts.json
        import hashlib  # 导入哈希模块
        import getpass  # 导入用户名模块
        root = self.cfg.get("client_root") or r"C:\Users\Public\Loomy"  # 客户端数据根目录
        username = getpass.getuser()  # 当前用户名
        digest = hashlib.sha256(username.encode("utf-8")).hexdigest()[:12]  # 客户端目录哈希
        pattern = os.path.join(root, digest, "userData", "auth-session.json")  # 登录态路径模式
        found = []  # 发现的客户端账号
        known_sessions = {a.session for a in existing if a.session}  # 已有会话集合
        known_names = {a.name for a in existing}  # 已有账号名集合
        known_users = {a.userid for a in existing if a.userid}  # 已有用户 ID 集合
        for path in glob.glob(pattern):  # 匹配登录态文件
            try:  # 解析登录态
                data = json.loads(open(path, encoding="utf-8").read())  # 读取解析
            except Exception:  # 损坏文件跳过
                continue  # 下一个
            session = str(data.get("session") or "")  # 会话
            userid = str(data.get("userid") or "")  # 用户 ID
            if not session or session in known_sessions:  # 无会话或重复
                continue  # 跳过
            if userid and userid in known_users:  # 同一账号两个会话只留一个
                continue  # 跳过
            name = f"desktop-{str(data.get('phone') or 'unknown')[-4:]}"  # 按手机号尾号命名
            if name in known_names:  # 重名
                continue  # 跳过
            created = int(data.get("updatedAt") or 0)  # 客户端时间戳为毫秒
            expire = (created // 1000 + 14 * 24 * 3600) if created else 0  # 会话 14 天有效
            found.append(Account(  # 构造客户端导入账号
                name=name,  # 账号名
                loginid=str(data.get("phone") or ""),  # 手机号
                session=session, userid=userid,  # 会话与用户 ID
                expire_at=expire, obtained_at=created // 1000,  # 到期与签发
                source="client", persist=False,  # 只读导入，不写回
            ))  # 账号构造结束
            known_sessions.add(session)  # 登记会话
            known_names.add(name)  # 登记名字
            if userid:  # 有用户 ID
                known_users.add(userid)  # 登记
            self.log(f"发现桌面客户端登录态：{path}")  # 记录发现
        return found  # 返回导入列表

    def save(self, force=False):  # 节流落盘 accounts.json，force 立即写
        now = time.time()  # 当前时间
        with self._lock:  # 加锁
            if not force and (now - self._last_save) < 5:  # 5 秒内重复写只做标记
                self._dirty = True  # 标记待写
                return  # 跳过本次写盘
            self._dirty = False  # 清除待写标记
            self._last_save = now  # 记录写盘时间
            payload = {"accounts": [_to_dict(a) for a in self._accounts if a.persist]}  # 只写回可持久账号
        tmp = self._file + ".tmp"  # 临时文件
        with open(tmp, "w", encoding="utf-8") as fp:  # 写入临时文件
            json.dump(payload, fp, ensure_ascii=False, indent=2)  # 缩进格式
            fp.write("\n")  # 末尾换行
        os.replace(tmp, self._file)  # 原子替换，避免写坏原文件

    def flush(self):  # 强制落盘待写变更
        if self._dirty:  # 有待写
            self.save(force=True)  # 立即写

    # ------------------------------------------------------------ 访问

    @property
    def accounts(self):  # 账号列表快照
        with self._lock:  # 加锁
            return list(self._accounts)  # 返回副本

    def get(self, name):  # 按名查找账号
        for acc in self.accounts:  # 遍历
            if acc.name == name:  # 命中
                return acc  # 返回账号
        return None  # 未找到

    def add_account(self, name, loginid="", password="", session="", userid=""):  # 新增账号并绑定设备标识
        if self.get(name):  # 已存在
            raise PoolError(f"账号 {name} 已存在")  # 拒绝
        acc = Account(name=name, loginid=loginid, password=password, session=session, userid=userid)  # 构造账号
        acc.identity = self.client.ensure_identity(acc)  # 创建时即绑定设备标识
        if session and not acc.expire_at:  # 手工粘贴的会话需推算到期
            acc.obtained_at = int(time.time())  # 签发时间
            acc.expire_at = acc.obtained_at + 14 * 24 * 3600  # 14 天有效
        with self._lock:  # 加锁追加
            self._accounts.append(acc)  # 加入列表
        self.save(force=True)  # 立即落盘
        return acc  # 返回账号

    def update_account(self, name, **fields):  # 修改账号字段（loginid/password/enabled）
        acc = self.get(name)  # 查找
        if acc is None:  # 不存在
            raise PoolError(f"没有名为 {name} 的账号")  # 拒绝
        for key in ("loginid", "password"):  # 凭据字段
            if key in fields and fields[key] is not None:  # 提供了新值
                setattr(acc, key, str(fields[key]))  # 更新
                if key == "password":  # 改密码意味着旧会话属于旧凭据
                    acc.session, acc.expire_at = "", 0  # 清空会话强制重新登录
        if "enabled" in fields and fields["enabled"] is not None:  # 启用开关
            acc.enabled = bool(fields["enabled"])  # 更新
        self.save(force=True)  # 立即落盘
        return acc  # 返回账号

    def rebind_identity(self, name):  # 重绑设备标识并强制重新登录
        acc = self.get(name)  # 查找
        if acc is None:  # 不存在
            raise PoolError(f"没有名为 {name} 的账号")  # 拒绝
        self.client.rebind_identity(acc)  # 生成全新设备标识
        if acc.loginid and acc.password:  # 有凭据才能重登
            self.ensure_session(acc, force=True)  # 强制重新登录
        self.save(force=True)  # 落盘
        return acc  # 返回账号

    def remove_account(self, name):  # 删除账号
        with self._lock:  # 加锁
            before = len(self._accounts)  # 删除前数量
            self._accounts = [a for a in self._accounts if a.name != name]  # 过滤
            removed = len(self._accounts) != before  # 是否删掉了
        if removed:  # 确实删除
            self.save(force=True)  # 落盘
        return removed  # 返回结果

    # ------------------------------------------------------ 会话续期

    def ensure_session(self, acc, force=False):  # 需要时（过期或临期）自动重新登录
        renew_days = float(self.cfg.get("session_renew_before_days") or 3)  # 提前续期天数
        needs = force or not acc.session_valid  # 强制或会话无效
        if not needs and acc.days_left is not None and acc.days_left < renew_days:  # 临期
            needs = True  # 需要续期
            self.log(f"账号 {acc.name} 会话剩余 {acc.days_left:.1f} 天，提前续期")  # 记录
        if not needs:  # 会话健康
            return acc  # 无需操作
        if not (acc.loginid and acc.password):  # 无凭据无法自动重登
            raise PoolError(f"账号 {acc.name} 会话不可用且无账号密码，无法自动重登（请补 loginid/password 或用短信登录）")  # 明确提示
        self.client.fill(acc)  # 密码登录刷新会话
        self.save()  # 落盘新会话
        self.log(f"账号 {acc.name} 登录成功 userid={acc.userid} 剩余 {(acc.days_left or 0):.1f} 天")  # 记录
        return acc  # 返回账号

    def refresh_quota(self, acc):  # 刷新单账号额度，失败降级为"额度未知"不抛异常
        if not acc.session:  # 无会话
            return acc  # 跳过
        try:  # 查询额度
            quota = self.quota_fn(acc.session)  # 经回调查询
        except Exception as exc:  # 网络或上游异常
            if "401" in str(exc) or "403" in str(exc):  # 会话被上游拒绝
                acc.session, acc.expire_at = "", 0  # 清空会话
                self.log(f"账号 {acc.name} 会话被上游拒绝：{exc}")  # 记录
            else:  # 其它失败
                acc.last_error = f"额度查询失败：{exc}"  # 记录最近错误
                self.log(f"账号 {acc.name} 额度查询失败：{exc}")  # 记录
            return acc  # 降级返回
        acc.balance = quota.get("balance")  # 总余额
        acc.daily_balance = quota.get("daily_balance")  # 每日额度
        acc.available = quota.get("available")  # 可用积分
        acc.quota_updated_at = int(time.time())  # 更新时间
        return acc  # 返回账号

    # ------------------------------------------------------------ 调度

    def usable(self, exclude=()):  # 可用账号：启用、未冷却、未排除、会话有效
        return [a for a in self.accounts  # 过滤
                if a.enabled and not a.in_cooldown and a.name not in exclude
                and a.session_valid and a.available != 0]  # 额度耗尽的账号跳过

    def acquire(self, exclude=()):  # 按策略取下一个可用账号，并保证会话有效
        candidates = self.usable(exclude)  # 候选
        if not candidates:  # 没有健康账号
            all_enabled = [a for a in self.accounts if a.enabled and a.name not in exclude]  # 放宽到全部启用账号
            if not all_enabled:  # 一个都没有
                raise PoolError("账号池没有可用账号（accounts.json 为空或全部禁用）")  # 拒绝
            candidates = all_enabled  # 放宽候选
            self.log("没有健康账号，尝试对现有账号续期/重登")  # 记录
        strategy = str(self.cfg.get("strategy") or "balance").lower()  # 调度策略
        if strategy == "round_robin":  # 轮询
            with self._rr_lock:  # 指针锁
                acc = candidates[self._rr_index % len(candidates)]  # 取当前指针
                self._rr_index = (self._rr_index + 1) % max(1, len(candidates))  # 前进
        elif strategy == "lru":  # 最久未用
            acc = min(candidates, key=lambda a: a.last_used or 0)  # 取最旧
        else:  # balance：优先额度最多，其次最久未用
            acc = max(candidates, key=lambda a: (a.available if a.available is not None else 10**9, -a.last_used))  # 取最优
        self.ensure_session(acc)  # 确保会话有效（可能触发自动登录）
        acc.last_used = time.time()  # 记录使用时间
        return acc  # 返回账号

    def report_success(self, acc, usage=None):  # 请求成功：累计请求与积分消耗
        acc.requests += 1  # 请求数加一
        points = (usage or {}).get("points_consumed")  # 本次扣分
        if isinstance(points, (int, float)):  # 有扣分数据
            acc.points_used += int(points)  # 累计扣分
            if acc.available is not None:  # 额度缓存已知
                acc.available = max(0, int(acc.available) - int(points))  # 扣减缓存
        acc.last_error = ""  # 清空最近错误
        self.save()  # 节流落盘

    def report_failure(self, acc, status, reason=""):  # 请求失败：401/403 清会话，其余进冷却
        acc.failures += 1  # 失败计数
        acc.last_error = reason or f"HTTP {status}"  # 记录原因
        if status in (401, 403):  # 会话失效
            acc.session, acc.expire_at = "", 0  # 清空会话待续期
        cooldown = float(self.cfg.get("cooldown_seconds") or 300)  # 冷却秒数
        acc.cooldown(cooldown, acc.last_error)  # 进入冷却
        self.log(f"账号 {acc.name} 失败 HTTP {status} → 冷却 {cooldown:.0f}s（{acc.last_error}）")  # 记录
        self.save()  # 落盘

    def snapshot(self):  # 池状态快照（供管理接口与面板使用，不含秘密）
        return {  # 快照
            "strategy": self.cfg.get("strategy"),  # 调度策略
            "count": len(self.accounts),  # 账号总数
            "usable": len(self.usable()),  # 可用账号数
            "accounts": [public_dict(a) for a in self.accounts],  # 公开视图列表
        }  # 快照结束

    # --------------------------------------------------------- 守护线程

    def start(self):  # 启动账号守护线程：续期 + 额度刷新
        if self._thread and self._thread.is_alive():  # 已运行
            return  # 直接返回
        self._stop.clear()  # 清除停止信号
        self._thread = threading.Thread(target=self._loop, name="account-keeper", daemon=True)  # 守护线程
        self._thread.start()  # 启动
        self.log("账号守护线程已启动（续期 + 额度刷新）")  # 记录

    def stop(self):  # 停止守护线程
        self._stop.set()  # 置停止信号

    def _loop(self):  # 守护循环：按间隔执行维护
        interval = max(60, int(float(self.cfg.get("quota_refresh_minutes") or 30) * 60))  # 维护间隔，至少 60 秒
        while not self._stop.is_set():  # 未停止
            if self._stop.wait(interval):  # 等待间隔（可被停止打断）
                break  # 停止信号
            try:  # 单次维护异常不影响循环
                self.tick()  # 执行维护
            except Exception as exc:  # 维护异常
                self.log(f"账号守护线程异常：{exc}")  # 记录

    def tick(self):  # 一次维护：逐账号续期会话 + 刷新额度
        for acc in self.accounts:  # 遍历账号
            if not acc.enabled:  # 禁用账号跳过
                continue  # 下一个
            try:  # 单账号失败不影响其它
                self.ensure_session(acc)  # 续期会话
                self.refresh_quota(acc)  # 刷新额度
            except (AccountError, PoolError) as exc:  # 业务错误
                self.log(f"账号 {acc.name} 维护失败：{exc}")  # 记录
            except Exception as exc:  # 其它异常
                self.log(f"账号 {acc.name} 维护异常：{exc}")  # 记录
        self.save()  # 维护后落盘

    def bootstrap(self):  # 启动登录：给所有无有效会话的账号补登录
        for acc in self.accounts:  # 遍历
            if acc.enabled and not acc.session_valid:  # 启用且无会话
                try:  # 登录失败不影响其它账号
                    self.ensure_session(acc)  # 登录
                except Exception as exc:  # 登录失败
                    self.log(f"账号 {acc.name} 启动登录失败：{exc}")  # 记录
        self.save()  # 落盘
