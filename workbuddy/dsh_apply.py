# -*- coding: utf-8 -*-  # 声明源码编码为 UTF-8，保证中文注释可读
# dsh_apply.py：workbuddy 池模型写入 DeepSeek Harness 的专用逻辑（settings.yaml 与新版 Cordis 补丁双兼容）。
# 安全约定：只管理 wb2api provider 与 WB2API_ 前缀条目，写入前强制镜像备份，写后做内容一致性校验。

import json  # 导入 JSON 模块，用于序列化凭据标量
import os  # 导入操作系统模块，用于读取环境变量
import shutil  # 导入文件复制模块，用于创建镜像备份
from datetime import datetime  # 导入日期时间类，用于生成备份文件名
from pathlib import Path  # 导入路径类，用于跨平台拼接路径
import yaml  # 导入 PyYAML 模块，用于安全渲染与解析 DSH 的 YAML 文本

PREFIX = "WB2API_"  # 本脚本管理的模型 ID 前缀，用于精确识别自己的条目
DSH_PROVIDER_ID = "wb2api"  # DSH providers 字典里的路由键，必须小写连字符
DSH_CREDENTIAL_REF = "WB2API_GATEWAY_KEY"  # 写入 DSH 凭据文件 refs 的引用名
DSH_LLM_ENTRY_ID = "llm-pi-ai"  # 新版 Cordis 补丁里承载 providers 的条目 ID
DSH_LLM_ENTRY_NAME = "@deepseek-ai/dsh-llm-pi-ai"  # 新版 Cordis 补丁里该条目的包名
BACKUP_DIR = Path(os.environ.get("WB2API_BACKUP_DIR", r"D:\Programs\_backup"))  # 全局备份根目录，可用环境变量覆盖
LOCAL_BACKUP_DIR = Path(__file__).resolve().parent / "backups"  # 项目内备份目录，用于保留最近快照


def models_path():  # 定位 WorkBuddy 的 models.json 路径
    override = os.environ.get("WB2API_MODELS_JSON")  # 允许环境变量覆盖，便于测试
    if override:  # 覆盖值存在时
        return Path(override)  # 返回覆盖路径
    return Path(os.environ.get("USERPROFILE", Path.home())) / ".workbuddy" / "models.json"  # 默认返回用户目录下的 WorkBuddy 配置


def dsh_settings_path():  # 定位 DSH 当前配置：已导入 profile 时必须写 Cordis 补丁而非运行时导出
    override = os.environ.get("WB2API_DSH_SETTINGS")  # 允许环境变量覆盖，便于测试
    if override:  # 覆盖值存在时
        return Path(override)  # 返回覆盖路径
    home = Path.home()  # 取用户主目录
    legacy = home / ".dsh" / "settings.yaml"  # 旧版单文件配置路径
    imported = home / ".dsh" / "settings.yaml.imported"  # DSH 导入 profile 后留下的标记文件
    patch = home / ".dsh" / "profiles" / "desktop" / "cordis.patch.yml"  # 新版配置通过 profile 补丁持久化
    if imported.is_file() and patch.is_file():  # 已迁移到新版 profile 布局
        return patch  # 即使 settings.yaml 被 DSH 重新生成，也以补丁为准
    if legacy.is_file():  # 真正的旧版配置仍在用
        return legacy  # 返回旧版路径
    if patch.is_file():  # 新版补丁存在但没有导入标记
        return patch  # 返回新版路径
    return legacy  # 两者都缺失时返回旧版，保持原有错误提示


def dsh_credentials_path():  # 定位 DeepSeek Harness 的凭据文件路径
    override = os.environ.get("WB2API_DSH_CREDENTIALS")  # 允许环境变量覆盖，便于测试
    if override:  # 覆盖值存在时
        return Path(override)  # 返回覆盖路径
    return Path.home() / ".dsh" / ".credentials.yaml"  # 默认返回用户目录下的 DSH 凭据


def backup(path):  # 在改动配置前创建镜像备份，返回备份路径
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")  # 生成微秒级时间戳，避免同一秒内多次操作互相覆盖备份
    label = "models-json" if path.name == "models.json" else (path.name.lstrip(".").split(".")[0] or "config")  # 保留历史 models-json 前缀，凭据与设置各自独立命名
    GLOBAL = BACKUP_DIR  # 全局备份目录别名
    GLOBAL.mkdir(parents=True, exist_ok=True)  # 确保全局备份目录存在
    LOCAL_BACKUP_DIR.mkdir(parents=True, exist_ok=True)  # 确保项目内备份目录存在
    global_target = GLOBAL / (label + "-" + stamp + ".bak")  # 构造全局备份文件路径
    local_target = LOCAL_BACKUP_DIR / (label + "-" + stamp + ".bak")  # 构造项目内备份文件路径
    shutil.copy2(path, global_target)  # 复制到全局备份目录
    shutil.copy2(path, local_target)  # 复制到项目内备份目录
    print("已镜像备份：" + str(global_target))  # 输出全局备份位置
    print("已镜像备份：" + str(local_target))  # 输出项目内备份位置
    return global_target  # 返回全局备份路径


def dsh_provider_dict(cfg, entries):  # 构造新版补丁使用的 provider 映射
    port = int(cfg["listen"].rsplit(":", 1)[1])  # 从 listen 地址解析端口
    return {  # 返回 provider 配置字典
        "displayName": "WorkBuddy（本机网关）",  # 模型选择器分组名
        "apiKeyEnv": DSH_CREDENTIAL_REF,  # 凭据引用名，指向本机网关密钥
        "api": "openai-completions",  # 标准 OpenAI 对话协议
        "baseURL": "http://127.0.0.1:" + str(port) + "/v1",  # 本机网关基地址
        "models": entries,  # 白名单模型列表
    }  # 字典结束


def patch_entry_bounds(lines):  # 在补丁文本行里定位 llm-pi-ai 条目的起止下标
    start = next((i for i, line in enumerate(lines) if line.rstrip("\r\n") == "- id: " + DSH_LLM_ENTRY_ID), None)  # 找条目标题行
    if start is None:  # 未找到
        raise SystemExit("DSH profile 补丁里找不到 llm-pi-ai 条目，已拒绝写入")  # 拒绝继续
    end = len(lines)  # 默认到文件尾
    for j in range(start + 1, len(lines)):  # 向后扫下一个条目
        if lines[j].startswith("- id: "):  # 下一个条目的边界
            end = j  # 记录边界
            break  # 结束扫描
    return start, end  # 返回起止下标


def apply_dsh_patch(path, cfg, entries, uninstall):  # 把 provider 写入或移出新版 DSH 的 Cordis 补丁
    text = path.read_text(encoding="utf-8")  # 读取补丁原文
    data = yaml.safe_load(text)  # 解析为条目列表
    if not isinstance(data, list):  # 结构异常
        raise SystemExit("DSH profile 补丁顶层必须是数组，已停止以免破坏配置")  # 拒绝继续
    entry = next((e for e in data if isinstance(e, dict) and e.get("id") == DSH_LLM_ENTRY_ID), None)  # 查找 provider 条目
    if uninstall and entry is None:  # 卸载时本就未注册
        return  # 无需写文件
    if entry is None:  # 注册时条目不存在
        entry = {"id": DSH_LLM_ENTRY_ID, "name": DSH_LLM_ENTRY_NAME, "config": {"providers": {}}}  # 新建条目
        entry["config"]["providers"][DSH_PROVIDER_ID] = dsh_provider_dict(cfg, entries)  # 写入自己的 provider
        block = yaml.safe_dump([entry], allow_unicode=True, sort_keys=False, default_flow_style=False)  # 单独渲染新条目
        new_text = text.rstrip("\n") + "\n" + block  # 追加到原文末尾，保留原有注释
    else:  # 条目已存在
        config = entry.get("config")  # 取出条目配置
        if not isinstance(config, dict):  # 配置结构异常
            raise SystemExit("DSH profile 补丁的 llm-pi-ai.config 必须是映射，已停止以免破坏配置")  # 拒绝继续
        providers = config.get("providers")  # 取出 providers 映射
        if not isinstance(providers, dict):  # providers 结构异常
            raise SystemExit("DSH profile 补丁的 providers 必须是映射，已停止以免破坏配置")  # 拒绝继续
        if uninstall:  # 卸载模式
            providers.pop(DSH_PROVIDER_ID, None)  # 只删除自己的 provider，保留 llm-pi-ai 条目本身（条目可能由 DSH 自建，误删会破坏宿主配置）
            new_text = yaml.safe_dump(data, allow_unicode=True, sort_keys=False, default_flow_style=False)  # 整份重写保留条目；注释会丢，但数据安全优先于注释保留
        else:  # 注册模式
            only_own = set(entry.keys()) <= {"id", "name", "config"} and set(config.keys()) <= {"providers"} and set(providers.keys()) <= {DSH_PROVIDER_ID}  # 判断条目完全由本脚本管理
            if only_own:  # 自己的条目只替换对应块，重复注册也不破坏其它原文
                providers[DSH_PROVIDER_ID] = dsh_provider_dict(cfg, entries)  # 刷新自己的 provider
                block = yaml.safe_dump([entry], allow_unicode=True, sort_keys=False, default_flow_style=False)  # 单独渲染新块
                lines = text.splitlines(keepends=True)  # 保留换行拆分原文
                start, end = patch_entry_bounds(lines)  # 定位旧块
                new_text = "".join(lines[:start]) + block + "".join(lines[end:])  # 替换整块，保留其余原文与注释
            else:  # 条目含他人配置
                providers[DSH_PROVIDER_ID] = dsh_provider_dict(cfg, entries)  # 写入或刷新自己的 provider
                new_text = yaml.safe_dump(data, allow_unicode=True, sort_keys=False, default_flow_style=False)  # 整份补丁重写
    parsed = yaml.safe_load(new_text) or []  # 解析渲染后的文本做一致性校验；空文本（恰好删掉唯一条目）按空数组处理
    if not isinstance(parsed, list):  # 非法结果
        raise SystemExit("DSH profile 补丁渲染结果不是数组，已拒绝写入")  # 拒绝继续
    target = next((e for e in parsed if isinstance(e, dict) and e.get("id") == DSH_LLM_ENTRY_ID), None)  # 找到校验条目
    if uninstall:  # 卸载校验
        if target is not None and DSH_PROVIDER_ID in target.get("config", {}).get("providers", {}):  # provider 仍在
            raise SystemExit("DSH profile 补丁仍含 wb2api provider，已拒绝写入")  # 拒绝继续
    else:  # 注册校验
        providers = target.get("config", {}).get("providers", {}) if target else {}  # 取出待校验 provider
        if providers.get(DSH_PROVIDER_ID) != dsh_provider_dict(cfg, entries):  # 内容不一致
            raise SystemExit("DSH profile 补丁的 wb2api provider 校验失败，已拒绝写入")  # 拒绝继续
    if backup_enabled:  # 备份开关打开时镜像备份（调试模式可跳过）
        backup(path)  # 改动前镜像备份
    path.write_text(new_text, encoding="utf-8")  # 写回补丁


def upsert_credential_ref(text, ref, secret):  # 在凭据文件 refs 段插入或更新引用行
    lines = text.splitlines(keepends=True)  # 保留换行符拆分
    target = "  " + ref + ":"  # 目标键名
    value = json.dumps(secret, ensure_ascii=False)  # 用 JSON 字符串渲染为单行双引号标量，避免 PyYAML 给长密钥追加文档结束标记
    for i, line in enumerate(lines):  # 先找已有行
        stripped = line.rstrip("\r\n")  # 去掉行尾换行
        if stripped == target or stripped.startswith(target + " "):  # 匹配空值行或带值行，幂等更新
            lines[i] = target + " " + value + "\n"  # 更新值
            return "".join(lines)  # 返回
    for i, line in enumerate(lines):  # 没有则找 refs 键插入
        if line.rstrip("\r\n") == "refs:":  # 找到 refs 段
            lines.insert(i + 1, target + " " + value + "\n")  # 插到段首
            return "".join(lines)  # 返回
    raise SystemExit("凭据文件里找不到 refs 段，已停止以免破坏配置")  # 结构异常时中止


def parse_credentials_document(text):  # 解析凭据文件并确保只有一个映射文档，返回文档对象
    try:  # 捕获 PyYAML 的解析异常，统一转成中文错误
        docs = list(yaml.safe_load_all(text))  # 解析全部 YAML 文档，用于识别误插入的文档结束符
    except yaml.YAMLError:  # YAML 语法损坏时 PyYAML 抛出基类异常
        raise SystemExit("凭据文件 YAML 解析失败，请从 D:\\Programs\\_backup 的 credentials 备份还原后重试")  # 避免英文 traceback 直接透给用户
    if len(docs) != 1 or not isinstance(docs[0], dict):  # 只允许一个映射文档，多文档会让 DSH 凭据插件启动失败
        raise SystemExit("凭据文件校验失败：必须只有一个 YAML 文档，请从 D:\\Programs\\_backup 的 credentials 备份还原后重试")  # 中止操作，避免写出坏配置
    return docs[0]  # 返回唯一映射文档


def remove_credential_ref(text, ref):  # 删除指定引用行，返回 (新文本, 是否删除)
    lines = text.splitlines(keepends=True)  # 保留换行符拆分
    target = "  " + ref + ":"  # 目标键名
    for i, line in enumerate(lines):  # 查找
        stripped = line.rstrip("\r\n")  # 去掉行尾换行
        if stripped == target or stripped.startswith(target + " "):  # 匹配空值行或带值行
            del lines[i]  # 删除该行
            return "".join(lines), True  # 返回
    return text, False  # 未找到，原样返回


def apply_dsh(cfg, entries, uninstall=False, do_backup=True):  # 把条目写入或移除 DSH 配置，兼容旧 settings.yaml 与新 profile 补丁；参数名避开全局 backup 函数防止遮蔽
    global backup_enabled  # 声明使用模块级备份开关
    backup_enabled = do_backup  # 记录本次运行的备份开关
    settings = dsh_settings_path()  # 定位当前 DSH 配置
    creds = dsh_credentials_path()  # 定位凭据文件
    for p in (settings, creds):  # 两个文件都必须存在
        if not p.is_file():  # 缺失
            raise SystemExit("未找到 " + str(p) + "，请先确认 DeepSeek Harness 已生成该文件")  # 拒绝继续
    text = settings.read_text(encoding="utf-8")  # 读取配置原文
    creds_text = creds.read_text(encoding="utf-8")  # 读取凭据文件
    parse_credentials_document(creds_text)  # 注册与卸载都先确认凭据是单文档，旧版遗留的多文档直接拒绝并提示还原
    if uninstall:  # 卸载模式
        creds_text, _ = remove_credential_ref(creds_text, DSH_CREDENTIAL_REF)  # 删除引用行
    else:  # 注册模式
        creds_text = upsert_credential_ref(creds_text, DSH_CREDENTIAL_REF, cfg["api_key"])  # 写入密钥引用
        parse_credentials_document(creds_text)  # 写后校验仍是单文档
    if settings.name == "cordis.patch.yml":  # 新版 DSH 使用 profile 补丁持久化配置
        apply_dsh_patch(settings, cfg, entries, uninstall)  # 写入 provider 到补丁
    else:  # 旧版 DSH 仍读 settings.yaml
        if backup_enabled:  # 备份开关打开时
            backup(settings)  # 改动前强制镜像备份
        if uninstall:  # 卸载模式
            text, _ = remove_provider_block(text)  # 删除 provider 块
        else:  # 注册模式
            text = insert_provider_block(text, dsh_provider_block(cfg, entries))  # 插入 provider 块
        settings.write_text(text, encoding="utf-8")  # 写回 settings
    if backup_enabled:  # 备份开关打开时
        backup(creds)  # 凭据文件镜像备份
    creds.write_text(creds_text, encoding="utf-8")  # 写回凭据
    print("完成：DSH 配置已" + ("卸载，请重启 DSH 使配置生效" if uninstall else "注册，请在 DSH 模型选择器刷新后选择 WB2API_ 开头的模型"))  # 输出摘要


def dsh_provider_block(cfg, entries):  # 渲染整个 wb2api provider 的 YAML 文本块（旧版 settings.yaml 用）
    port = int(cfg["listen"].rsplit(":", 1)[1])  # 从 listen 地址解析端口
    lines = [  # provider 头部字段行
        "    " + DSH_PROVIDER_ID + ":",  # provider 路由键，4 空格缩进
        "      displayName: WorkBuddy（本机网关）",  # 模型选择器里的分组显示名
        "      apiKeyEnv: " + DSH_CREDENTIAL_REF,  # 凭据引用名，指向本机网关密钥
        "      api: openai-completions",  # 标准 OpenAI 对话协议
        "      baseURL: http://127.0.0.1:" + str(port) + "/v1",  # 本机网关基地址
        "      models:",  # 模型列表开始
    ]  # 头部行结束
    for entry in entries:  # 逐个模型追加条目文本
        dump = yaml.safe_dump(entry, allow_unicode=True, default_flow_style=False, sort_keys=False)  # 用 PyYAML 保证特殊字符正确引号
        lines.extend("        - " + ln if i == 0 else "          " + ln for i, ln in enumerate(dump.splitlines()))  # 追加缩进后的模型条目
    return "\n".join(lines)  # 合并为完整块文本


def insert_provider_block(text, block):  # 把 provider 块插入 settings.yaml 的 providers 区首位，已存在则先替换
    lines = text.splitlines(keepends=True)  # 保留换行符拆分
    for i, line in enumerate(lines):  # 先查旧块，幂等替换
        if line.rstrip("\r\n") == "    " + DSH_PROVIDER_ID + ":":  # 已注册过
            text, _ = remove_provider_block(text)  # 删除旧块再插入，避免重复
            break  # 替换完成，跳出查找
    lines = text.splitlines(keepends=True)  # 重新拆分待插入文本
    for i, line in enumerate(lines):  # 寻找 providers 键
        if line.rstrip("\r\n") == "  providers:":  # 找到 llm-pi-ai 下的 providers
            lines.insert(i + 1, block + "\n")  # 插到 providers 之后、首个 provider 之前
            return "".join(lines)  # 返回新文本
    raise SystemExit("settings.yaml 里找不到 llm-pi-ai.providers，已停止以免破坏配置")  # 结构异常时拒绝


def remove_provider_block(text):  # 删除整个 wb2api provider 块，返回 (新文本, 是否删除)
    lines = text.splitlines(keepends=True)  # 保留换行符拆分
    start = None  # 块起始行下标
    for i, line in enumerate(lines):  # 寻找 provider 键
        if line.rstrip("\r\n") == "    " + DSH_PROVIDER_ID + ":":  # 精确匹配 4 空格缩进的 provider id
            start = i  # 记录起始
            break  # 找到即停
    if start is None:  # 未注册
        return text, False  # 原样返回
    end = len(lines)  # 块结束默认到文件尾
    for j in range(start + 1, len(lines)):  # 向后找块边界
        stripped = lines[j].rstrip("\r\n")  # 去掉行尾换行
        if not stripped.strip():  # 空行不终止
            continue  # 继续向后
        indent = len(stripped) - len(stripped.lstrip())  # 计算缩进
        if indent < 6:  # 遇到缩进小于 6 的行即块结束（同级 provider 或顶层键）
            end = j  # 记录边界
            break  # 结束扫描
    del lines[start:end]  # 删除整块
    return "".join(lines), True  # 返回结果
