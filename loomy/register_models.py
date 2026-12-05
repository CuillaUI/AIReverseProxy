# -*- coding: utf-8 -*-
# 模型注册脚本：把受控网关里的白名单模型写入 WorkBuddy 的 models.json，并支持一键卸载。
# 安全约定：只管理带 LOOMYBRIDGE_ 前缀的条目，绝不改动用户已有的任何模型配置；写入前强制镜像备份。

import argparse  # 导入命令行参数解析模块，用于解析注册与卸载子命令
import json  # 导入 JSON 模块，用于读写配置文件
import os  # 导入操作系统模块，用于读取环境变量
import shutil  # 导入文件复制模块，用于创建镜像备份
import urllib.error  # 导入 HTTP 错误类，用于处理网关不可达
import urllib.request  # 导入 HTTP 请求模块，用于调用本机网关目录接口
import yaml  # 导入 PyYAML 模块，用于安全渲染 DSH 的 YAML 文本
from datetime import datetime  # 导入日期时间类，用于生成备份文件名
from pathlib import Path  # 导入路径类，用于跨平台拼接路径

PREFIX = "LOOMYBRIDGE_"  # 本脚本管理的模型 ID 前缀，用于精确识别自己的条目
DSH_PROVIDER_ID = "loomy"  # DSH providers 字典里的路由键，必须小写连字符
DSH_CREDENTIAL_REF = "LOOMYBRIDGE_GATEWAY_KEY"  # 写入 DSH 凭据文件 refs 的引用名
DSH_LLM_ENTRY_ID = "llm-pi-ai"  # 新版 Cordis 补丁里承载 providers 的条目 ID
DSH_LLM_ENTRY_NAME = "@deepseek-ai/dsh-llm-pi-ai"  # 新版 Cordis 补丁里该条目的包名
PROJECT_DIR = Path(__file__).resolve().parent  # 项目根目录
CONFIG_PATH = PROJECT_DIR / "config.json"  # 本地网关配置文件路径
BACKUP_DIR = Path(os.environ.get("LOOMYBRIDGE_BACKUP_DIR", r"D:\Programs\_backup"))  # 全局备份根目录，可用环境变量覆盖
GLOBAL_BACKUP_DIR = BACKUP_DIR  # 全局备份目录别名，保持命名清晰
LOCAL_BACKUP_DIR = PROJECT_DIR / "backups"  # 项目内备份目录，用于保留最近快照


def load_config():  # 读取本地网关配置
    with CONFIG_PATH.open("r", encoding="utf-8") as fp:  # 以 UTF-8 打开配置文件
        return json.load(fp)  # 返回配置字典


def models_path():  # 定位 WorkBuddy 的 models.json 路径
    override = os.environ.get("LOOMYBRIDGE_MODELS_JSON")  # 允许环境变量覆盖，便于测试
    if override:  # 覆盖值存在时
        return Path(override)  # 返回覆盖路径
    return Path(os.environ.get("USERPROFILE", Path.home())) / ".workbuddy" / "models.json"  # 默认返回用户目录下的 WorkBuddy 配置


def dsh_settings_path():  # 定位 DSH 当前配置：新版已导入 profile 时，settings.yaml 只是运行时导出，必须写 Cordis 补丁
    override = os.environ.get("LOOMYBRIDGE_DSH_SETTINGS")  # 允许环境变量覆盖，便于测试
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
    override = os.environ.get("LOOMYBRIDGE_DSH_CREDENTIALS")  # 允许环境变量覆盖，便于测试
    if override:  # 覆盖值存在时
        return Path(override)  # 返回覆盖路径
    return Path.home() / ".dsh" / ".credentials.yaml"  # 默认返回用户目录下的 DSH 凭据


def backup(path):  # 在改动配置前创建镜像备份，返回备份路径
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")  # 生成微秒级时间戳，避免同一秒内多次操作互相覆盖备份
    label = "models-json" if path.name == "models.json" else (path.name.lstrip(".").split(".")[0] or "config")  # 保留历史 models-json 前缀，凭据与设置各自独立命名
    GLOBAL_BACKUP_DIR.mkdir(parents=True, exist_ok=True)  # 确保全局备份目录存在
    LOCAL_BACKUP_DIR.mkdir(parents=True, exist_ok=True)  # 确保项目内备份目录存在
    global_target = GLOBAL_BACKUP_DIR / (label + "-" + stamp + ".bak")  # 构造全局备份文件路径
    local_target = LOCAL_BACKUP_DIR / (label + "-" + stamp + ".bak")  # 构造项目内备份文件路径
    shutil.copy2(path, global_target)  # 复制到全局备份目录
    shutil.copy2(path, local_target)  # 复制到项目内备份目录
    print("已镜像备份：" + str(global_target))  # 输出全局备份位置
    print("已镜像备份：" + str(local_target))  # 输出项目内备份位置
    return global_target  # 返回全局备份路径


def fetch_catalog(cfg):  # 从本机网关拉取白名单模型目录，网关不可达时回落上次缓存
    port = int(cfg["listen_port"])  # 读取网关监听端口
    url = f"http://127.0.0.1:{port}/v1/models"  # 构造本机模型目录接口地址
    req = urllib.request.Request(url, headers={"Authorization": "Bearer " + cfg["local_secret"]})  # 构造带本地密钥的请求
    try:  # 优先读取实时目录
        with urllib.request.urlopen(req, timeout=10) as resp:  # 发起请求并读取响应
            payload = json.loads(resp.read().decode("utf-8"))  # 解析返回的模型目录
        return payload.get("data", [])  # 返回模型数据列表
    except (urllib.error.URLError, OSError):  # 网关未启动或本机连接失败
        cache = PROJECT_DIR / "catalog.cache.json"  # 定位上次成功拉取的目录缓存
        if not cache.is_file():  # 缓存不存在
            raise SystemExit("网关未运行且没有目录缓存，请先启动 loomy-bridge")  # 明确提示
        print("网关未运行，改用上次缓存的模型目录")  # 输出回落说明
        return json.loads(cache.read_text(encoding="utf-8"))  # 返回缓存列表


def build_entries(cfg, catalog):  # 根据目录与配置生成本脚本管理的模型条目
    port = int(cfg["listen_port"])  # 读取网关监听端口
    entries = []  # 初始化条目列表
    for model in catalog:  # 遍历模型目录
        mid = model.get("id", "")  # 取出模型 ID
        if not mid or mid not in cfg["model_whitelist"]:  # 跳过空 ID 与非白名单模型
            continue  # 继续下一个模型
        ctx = int(model.get("context_length", 131072))  # 读取上下文长度
        maxout = int(model.get("max_output_tokens", 65536))  # 读取最大输出长度
        caps = model.get("capabilities", {}) if isinstance(model.get("capabilities"), dict) else {}  # 安全取出能力标记
        entries.append({  # 构造一条 WorkBuddy 自定义模型配置
            "id": PREFIX + mid,  # 加前缀的路由 ID，用于识别归属
            "name": "Loomy·" + model.get("name", mid),  # 下拉框显示名，带倍率信息
            "vendor": "Custom",  # 供应商标记为自定义
            "apiKey": cfg["local_secret"],  # 本地网关密钥，仅存本机
            "url": f"http://127.0.0.1:{port}/v1/chat/completions",  # 指向本机网关的完整接口地址
            "maxInputTokens": ctx,  # 输入上下文长度
            "maxOutputTokens": maxout,  # 输出长度上限
            "supportsToolCall": bool(caps.get("function_calling", True)),  # 是否支持工具调用
            "supportsImages": bool(caps.get("vision", False)),  # 是否支持图片输入
            "supportsReasoning": bool(caps.get("reasoning", False)),  # 是否支持思考模式
            "useCustomProtocol": False,  # 使用标准 OpenAI 兼容协议
        })  # 单条配置构造结束
    return entries  # 返回生成的条目列表


def build_dsh_entries(cfg, catalog):  # 根据目录与配置生成 DSH 的模型条目，格式与 WorkBuddy 对称
    entries = []  # 初始化条目列表
    for model in catalog:  # 遍历模型目录
        mid = model.get("id", "")  # 取出模型 ID
        if not mid or mid not in cfg["model_whitelist"]:  # 跳过空 ID 与非白名单模型
            continue  # 继续下一个模型
        ctx = int(model.get("context_length", 131072))  # 读取上下文长度
        maxout = int(model.get("max_output_tokens", 65536))  # 读取最大输出长度
        caps = model.get("capabilities", {}) if isinstance(model.get("capabilities"), dict) else {}  # 安全取出能力标记
        inputs = ["text"]  # DSH 模型默认支持文本
        if caps.get("vision", False):  # 支持视觉时追加图片输入
            inputs.append("image")  # 加入图片模态
        entry = {  # 构造一条 DSH 自定义 provider 模型配置
            "id": PREFIX + mid,  # 加前缀的模型 ID，用于识别归属
            "name": "Loomy·" + model.get("name", mid),  # 模型选择器显示名
            "contextWindow": ctx,  # 输入上下文长度
            "maxTokens": maxout,  # 输出长度上限
            "input": inputs,  # 支持的输入模态
        }  # 单条配置构造结束
        if caps.get("reasoning", False):  # 支持思考模式时声明推理档位
            entry["reasoningEfforts"] = {"high": "high"}  # 仅声明 high 档，避免档位与网关能力不符
        entries.append(entry)  # 加入结果列表
    return entries  # 返回生成的条目列表


def dsh_model_lines(entry):  # 把一条模型条目渲染成 settings.yaml 里缩进正确的文本
    dump = yaml.safe_dump(entry, allow_unicode=True, default_flow_style=False, sort_keys=False)  # 用 PyYAML 保证特殊字符正确引号
    lines = dump.splitlines()  # 按行拆分
    lines[0] = "        - " + lines[0]  # 列表项行加 8 空格缩进与短横线
    rest = "\n".join("          " + ln for ln in lines[1:])  # 其余字段统一加 10 空格缩进
    return lines[0] + "\n" + rest  # 返回完整条目文本（含 id 行）


def dsh_provider_block(cfg, entries):  # 渲染整个 loomy provider 的 YAML 文本块
    port = int(cfg["listen_port"])  # 读取网关监听端口
    lines = [  # provider 头部字段行
        "    " + DSH_PROVIDER_ID + ":",  # provider 路由键，4 空格缩进
        "      displayName: Loomy（本机网关）",  # 模型选择器里的分组显示名
        "      apiKeyEnv: " + DSH_CREDENTIAL_REF,  # 凭据引用名，指向本机网关密钥
        "      api: openai-completions",  # 标准 OpenAI 对话协议
        "      baseURL: http://127.0.0.1:" + str(port) + "/v1",  # 本机网关基地址
        "      models:",  # 模型列表开始
    ]  # 头部行结束
    for entry in entries:  # 逐个模型追加条目文本
        lines.append(dsh_model_lines(entry))  # 追加缩进后的模型条目
    return "\n".join(lines)  # 合并为完整块文本


def apply(entries, uninstall=False):  # 把条目合并进 models.json，uninstall 为真时只删除自己的条目
    path = models_path()  # 定位配置文件
    if not path.is_file():  # 配置文件不存在
        raise SystemExit("未找到 WorkBuddy 的 models.json，请先确认客户端已生成该文件")  # 直接退出并提示
    with path.open("r", encoding="utf-8") as fp:  # 读取现有配置
        current = json.load(fp)  # 解析为列表
    if not isinstance(current, list):  # 配置结构异常
        raise SystemExit("models.json 顶层必须是数组，已停止以免破坏配置")  # 拒绝继续
    backup(path)  # 改动前强制镜像备份
    kept = [m for m in current if not (isinstance(m, dict) and str(m.get("id", "")).startswith(PREFIX))]  # 过滤掉所有本脚本管理的旧条目
    final = kept if uninstall else kept + entries  # 卸载时只保留他人条目，注册时追加新条目
    tmp = path.with_suffix(".json.tmp")  # 使用临时文件避免写坏原文件
    with tmp.open("w", encoding="utf-8") as fp:  # 写入临时文件
        json.dump(final, fp, ensure_ascii=False, indent=2)  # 以缩进格式写入 JSON
        fp.write("\n")  # 末尾补换行
    os.replace(tmp, path)  # 原子替换原文件
    print(f"完成：共 {len(final)} 条模型，本次{'卸载' if uninstall else '注册'} {len(entries) if not uninstall else len(current) - len(kept)} 条")  # 输出结果摘要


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


def remove_provider_block(text):  # 删除整个 loomy provider 块，返回 (新文本, 是否删除)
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


def upsert_credential_ref(text, ref, secret):  # 在凭据文件 refs 段插入或更新引用行
    lines = text.splitlines(keepends=True)  # 保留换行符拆分
    target = "  " + ref + ":"  # 目标键名
    value = json.dumps(secret, ensure_ascii=False)  # 用 JSON 字符串渲染为单行双引号标量，避免 PyYAML 给长密钥追加 ... 文档结束标记
    for i, line in enumerate(lines):  # 先找已有行
        stripped = line.rstrip("\r\n")  # 去掉行尾换行
        if stripped == target or stripped.startswith(target + " "):  # 匹配空值行或带值行，幂等更新
            lines[i] = target + " " + value + "\n"  # 更新值
            return "".join(lines)  # 返回
    for i, line in enumerate(lines):  # 没有则找 refs 键插入
        if line.rstrip("\r\n") == "refs:":  # 找到 refs 段
            lines.insert(i + 1, target + " " + value + "\n")  # 插到段首
            return "".join(lines)  # 返回
    raise SystemExit("凭据文件里找不到 refs 段，已停止以免破坏配置")  # 结构异常时拒绝


def parse_credentials_document(text):  # 解析凭据文件并确保只有一个映射文档，返回文档对象
    try:  # 捕获 PyYAML 的解析异常，统一转成中文错误
        docs = list(yaml.safe_load_all(text))  # 解析全部 YAML 文档，用于识别误插入的文档结束符
    except yaml.YAMLError:  # YAML 语法损坏时 PyYAML 抛出基类异常
        raise SystemExit("凭据文件 YAML 解析失败，请从 D:\\Programs\\_backup 的 credentials 备份还原后重试")  # 避免英文 traceback 直接透给用户
    if len(docs) != 1 or not isinstance(docs[0], dict):  # 只允许一个映射文档，多文档会让 DSH 凭据插件启动失败
        raise SystemExit("凭据文件校验失败：必须只有一个 YAML 文档，请从 D:\\Programs\\_backup 的 credentials 备份还原后重试")  # 中止操作，避免写出坏配置
    return docs[0]  # 返回唯一映射文档


def validate_credentials_document(text, ref, secret):  # 落盘前校验凭据文件仍是单文档且引用值正确
    refs = parse_credentials_document(text).get("refs")  # 先做单文档校验，再取出 refs 映射
    if not isinstance(refs, dict) or refs.get(ref) != secret:  # 引用缺失或值与本地密钥不一致
        raise SystemExit("凭据文件校验失败：refs 中缺少正确的 " + ref + "，已拒绝写入")  # 中止注册，避免写出无效引用


def remove_credential_ref(text, ref):  # 删除指定引用行，返回 (新文本, 是否删除)
    lines = text.splitlines(keepends=True)  # 保留换行符拆分
    target = "  " + ref + ":"  # 目标键名
    for i, line in enumerate(lines):  # 查找
        stripped = line.rstrip("\r\n")  # 去掉行尾换行
        if stripped == target or stripped.startswith(target + " "):  # 匹配空值行或带值行
            del lines[i]  # 删除该行
            return "".join(lines), True  # 返回
    return text, False  # 未找到，原样返回


def dsh_provider_dict(cfg, entries):  # 构造新版补丁使用的 provider 映射
    port = int(cfg["listen_port"])  # 读取网关监听端口
    return {  # 返回 provider 配置字典
        "displayName": "Loomy（本机网关）",  # 模型选择器分组名
        "apiKeyEnv": DSH_CREDENTIAL_REF,  # 凭据引用名
        "api": "openai-completions",  # OpenAI 兼容协议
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
            providers.pop(DSH_PROVIDER_ID, None)  # 只删除自己的 provider
            only_own = not providers and set(entry.keys()) <= {"id", "name", "config"} and set(config.keys()) <= {"providers"}  # 判断是否只剩自己创建的空条目
            if only_own:  # 条目由本脚本创建，整块删除以还原注册前文本
                lines = text.splitlines(keepends=True)  # 保留换行拆分原文
                start, end = patch_entry_bounds(lines)  # 定位自己的条目块
                new_text = "".join(lines[:start] + lines[end:])  # 删除整块，保留其余原文与注释
            else:  # 条目还有其他内容
                new_text = yaml.safe_dump(data, allow_unicode=True, sort_keys=False, default_flow_style=False)  # 重写补丁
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
    parsed = yaml.safe_load(new_text)  # 解析渲染后的文本做一致性校验
    if not isinstance(parsed, list):  # 非法结果
        raise SystemExit("DSH profile 补丁渲染结果不是数组，已拒绝写入")  # 拒绝继续
    target = next((e for e in parsed if isinstance(e, dict) and e.get("id") == DSH_LLM_ENTRY_ID), None)  # 找到校验条目
    if uninstall:  # 卸载校验
        if target is not None and DSH_PROVIDER_ID in target.get("config", {}).get("providers", {}):  # provider 仍在
            raise SystemExit("DSH profile 补丁仍含 loomy provider，已拒绝写入")  # 拒绝继续
    else:  # 注册校验
        providers = target.get("config", {}).get("providers", {}) if target else {}  # 取出待校验 provider
        if providers.get(DSH_PROVIDER_ID) != dsh_provider_dict(cfg, entries):  # 内容不一致
            raise SystemExit("DSH profile 补丁的 loomy provider 校验失败，已拒绝写入")  # 拒绝继续
    backup(path)  # 改动前镜像备份
    path.write_text(new_text, encoding="utf-8")  # 写回补丁


def apply_dsh(entries, uninstall=False):  # 把条目写入或移除 DSH 配置，兼容旧 settings.yaml 与新 profile 补丁
    settings = dsh_settings_path()  # 定位当前 DSH 配置
    creds = dsh_credentials_path()  # 定位凭据文件
    for p in (settings, creds):  # 两个文件都必须存在
        if not p.is_file():  # 缺失
            raise SystemExit("未找到 " + str(p) + "，请先确认 DeepSeek Harness 已生成该文件")  # 拒绝继续
    text = settings.read_text(encoding="utf-8")  # 读取配置原文
    creds_text = creds.read_text(encoding="utf-8")  # 读取凭据文件
    cfg = load_config()  # 读取本地网关配置（端口与密钥）
    parse_credentials_document(creds_text)  # 注册与卸载都先确认凭据是单文档，旧版遗留的多文档直接拒绝并提示还原
    if uninstall:  # 卸载模式
        creds_text, _ = remove_credential_ref(creds_text, DSH_CREDENTIAL_REF)  # 删除引用行
    else:  # 注册模式
        creds_text = upsert_credential_ref(creds_text, DSH_CREDENTIAL_REF, cfg["local_secret"])  # 写入密钥引用
        validate_credentials_document(creds_text, DSH_CREDENTIAL_REF, cfg["local_secret"])  # 校验单文档与密钥一致性
    if settings.name == "cordis.patch.yml":  # 新版 DSH 使用 profile 补丁持久化配置
        apply_dsh_patch(settings, cfg, entries, uninstall)  # 写入 provider 到补丁
    else:  # 旧版 DSH 仍读 settings.yaml
        backup(settings)  # 改动前强制镜像备份
        if uninstall:  # 卸载模式
            text, _ = remove_provider_block(text)  # 删除 provider 块
        else:  # 注册模式
            text = insert_provider_block(text, dsh_provider_block(cfg, entries))  # 插入 provider 块
        settings.write_text(text, encoding="utf-8")  # 写回 settings
    backup(creds)  # 凭据文件镜像备份
    creds.write_text(creds_text, encoding="utf-8")  # 写回凭据
    print("完成：DSH 配置已" + ("卸载" if uninstall else "注册") + "，请在 DSH 模型选择器刷新后选择 Loomy 开头的模型")  # 输出摘要


def main():  # 程序入口
    parser = argparse.ArgumentParser(description="注册或卸载 loomy-bridge 管理的自定义模型")  # 创建参数解析器
    parser.add_argument("action", choices=["register", "uninstall", "list"], help="register 注册, uninstall 卸载, list 仅预览")  # 添加操作参数
    parser.add_argument("--target", choices=["workbuddy", "dsh"], default="workbuddy", help="注册目标：workbuddy 或 dsh（DeepSeek Harness）")  # 添加目标参数，默认保持旧行为
    args = parser.parse_args()  # 解析命令行参数
    cfg = load_config()  # 读取本地网关配置
    target = args.target  # 读取注册目标
    if args.action == "list":  # 仅预览模式
        catalog = fetch_catalog(cfg)  # 拉取网关模型目录
        entries = build_dsh_entries(cfg, catalog) if target == "dsh" else build_entries(cfg, catalog)  # 按目标生成条目
        for entry in entries:  # 遍历将要生成的条目
            ctx = entry.get("contextWindow", entry.get("maxInputTokens"))  # 兼容两种目标的上下文字段名
            print(f"{entry['id']} -> {entry['name']} | 上下文 {ctx}")  # 打印条目摘要
        return  # 处理结束
    if args.action == "uninstall":  # 卸载模式
        if target == "dsh":  # DSH 卸载
            apply_dsh([], uninstall=True)  # 删除自己的 provider 与引用
        else:  # WorkBuddy 卸载
            apply([], uninstall=True)  # 删除所有本脚本管理的条目
        return  # 处理结束
    catalog = fetch_catalog(cfg)  # 注册模式先拉取目录
    if not catalog:  # 目录为空说明网关不可用或白名单不匹配
        raise SystemExit("网关未返回模型，请确认 bridge.py 正在运行且白名单与上游模型 ID 一致")  # 退出提示
    if target == "dsh":  # DSH 注册
        apply_dsh(build_dsh_entries(cfg, catalog))  # 执行注册
    else:  # WorkBuddy 注册
        apply(build_entries(cfg, catalog))  # 执行注册
        print("请重启 WorkBuddy 或在模型下拉框刷新后选择 Loomy 开头的模型")  # 提示用户后续操作


if __name__ == "__main__":  # 仅当作为脚本运行时执行
    main()  # 调用入口函数
