# -*- coding: utf-8 -*-  # 声明 UTF-8 编码，保证中文注释与显示名可读
# 通用网关模型注册引擎：把任意 OpenAI 兼容本机网关的模型注册到 WorkBuddy 与 DSH。
# 从 tianyi/register_models.py 提炼，参数化端口/前缀/provider id/密钥，三个桥接模块共用。
# 安全约定：只管理带自己前缀的条目，绝不改动他人配置；写前强制镜像备份；幂等；原子替换。

import argparse  # 命令行参数解析
import json  # JSON 读写
import os  # 读取环境变量
import shutil  # 镜像备份
import urllib.error  # HTTP 错误处理
import urllib.request  # HTTP 请求
from datetime import datetime  # 备份时间戳
from pathlib import Path  # 跨平台路径

import yaml  # DSH 的 YAML 配置解析与渲染


# 加载桥接模块的 config.json：返回参数化配置字典
def load_config(module_dir):
    cfg_path = Path(module_dir) / "config.json"
    with cfg_path.open("r", encoding="utf-8") as fp:
        return json.load(fp)


# 读取可用模型白名单：config 里 usable_file 存在时，只注册该文件列出的模型
# （文件为 JSON 字符串数组，由可用性测试脚本生成）；文件缺失时不做白名单限制
def filter_by_usable(cfg, models, module_dir):
    usable_file = cfg.get("usable_file")
    if not usable_file:
        return models  # 未配置白名单：全部注册
    path = Path(module_dir) / usable_file  # 白名单文件在模块目录内
    if not path.is_file():
        print("警告：usable_file 不存在，忽略白名单：" + str(usable_file))
        return models
    usable = set(json.loads(path.read_text(encoding="utf-8")))
    kept = [m for m in models if str(m.get("id", "")) in usable]
    print("白名单过滤：" + str(len(models)) + " -> " + str(len(kept)) + " 个模型")
    return kept


# 定位 WorkBuddy 的 models.json：允许环境变量覆盖便于测试
def models_path(cfg):
    override = os.environ.get("RELAY_MODELS_JSON")
    if override:
        return Path(override)
    return Path(os.environ.get("USERPROFILE", Path.home())) / ".workbuddy" / "models.json"


# 定位 DSH 的持久化配置：新版 profile 补丁优先，兼容旧版 settings.yaml
def dsh_settings_path():
    override = os.environ.get("RELAY_DSH_SETTINGS")
    if override:
        return Path(override)
    home = Path.home()
    legacy = home / ".dsh" / "settings.yaml"
    imported = home / ".dsh" / "settings.yaml.imported"
    patch = home / ".dsh" / "profiles" / "desktop" / "cordis.patch.yml"
    if imported.is_file() and patch.is_file():
        return patch
    if legacy.is_file():
        return legacy
    if patch.is_file():
        return patch
    return legacy


# 定位 DSH 凭据文件
def dsh_credentials_path():
    override = os.environ.get("RELAY_DSH_CREDENTIALS")
    if override:
        return Path(override)
    return Path.home() / ".dsh" / ".credentials.yaml"


# 备份根目录：项目铁律指定 D:\Programs\_backup
def backup_root():
    return Path(os.environ.get("RELAY_BACKUP_DIR", r"D:\Programs\_backup"))


# 改动前镜像备份，同时落到全局备份与桥接模块内的 backups
def backup(path, module_dir):
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    label = ("models-json" if path.name == "models.json" else path.name.split(".")[0]) or "config"
    for parent in (backup_root(), Path(module_dir) / "backups"):
        parent.mkdir(parents=True, exist_ok=True)
        target = parent / (label + "-" + stamp + ".bak")
        shutil.copy2(path, target)
        print("已镜像备份：" + str(target))


# 可用性过滤：网关标记 available=false（如 freellmapi 的 no_key 模型）时剔除，
# 避免把没有上游密钥的模型注册进宿主、让 DSH 测速报"未配密钥"。
def filter_available(models):
    result = []
    for model in models:
        available = model.get("available")
        if available is False:  # 明确标记不可用才剔除；字段缺失按可用处理
            continue
        result.append(model)
    return result


# 从网关 /v1/models 拉模型目录；网关离线时回退模块内的缓存文件
# 多网关模块（config 的 gateways 数组）用各自 cfg["cache_file"]，单网关沿用 catalog.cache.json
def fetch_catalog(cfg, module_dir):
    url = "http://127.0.0.1:" + str(cfg["port"]) + "/v1/models"
    headers = {"Authorization": "Bearer " + cfg.get("local_secret", "")}
    req = urllib.request.Request(url, headers=headers)
    cache = Path(module_dir) / cfg.get("cache_file", "catalog.cache.json")  # 缓存文件按网关隔离，互不覆盖
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        data = filter_available(payload.get("data", []))
        # 拉取成功且目录非空才刷新缓存：空目录（如 Strata 未 Load 模型）不覆盖可用的旧缓存
        if data:
            cache.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        return data
    except (urllib.error.URLError, OSError):
        if not cache.is_file():
            raise SystemExit("网关未运行且没有目录缓存，请先启动网关或检查端口 " + str(cfg["port"]))
        print("网关未运行，改用上次缓存的模型目录：" + cache.name)
        return filter_available(json.loads(cache.read_text(encoding="utf-8")))


# 从模型条目里取上下文长度：兼容 context_length / context_window / max_context_window
def model_context(model):
    for key in ("context_length", "context_window", "max_context_window"):
        value = model.get(key)
        if isinstance(value, (int, float)) and value > 0:
            return int(value)
    return 131072


# 从模型条目里取最大输出长度，缺省 32768
def model_max_output(model):
    for key in ("max_output_tokens", "max_tokens", "max_completion_tokens"):
        value = model.get(key)
        if isinstance(value, (int, float)) and value > 0:
            return int(value)
    return 32768


# 生成 WorkBuddy 的 models.json 条目列表；use_prefix=false 时用网关原始模型名
def build_workbuddy_entries(cfg, catalog):
    prefix = cfg["prefix"] if cfg.get("use_prefix", True) else ""
    display = cfg["display_name"]
    entries = []
    for model in catalog:
        mid = model.get("id", "")
        if not mid:
            continue
        entries.append({
            "id": prefix + mid,
            "name": display + "·" + str(model.get("name", mid)),
            "vendor": "Custom",
            "apiKey": cfg.get("local_secret", ""),
            "url": "http://127.0.0.1:" + str(cfg["port"]) + "/v1/chat/completions",
            "maxInputTokens": model_context(model),
            "maxOutputTokens": model_max_output(model),
            "supportsToolCall": True,
            "supportsImages": False,
            "supportsReasoning": False,
            "useCustomProtocol": False,
        })
    return entries


# 生成 DSH 的模型条目列表；use_prefix=false 时用网关原始模型名（DSH 按 provider 路由，无需前缀区分）
def build_dsh_entries(cfg, catalog):
    prefix = cfg["prefix"] if cfg.get("use_prefix", True) else ""
    display = cfg["display_name"]
    entries = []
    for model in catalog:
        mid = model.get("id", "")
        if not mid:
            continue
        entries.append({
            "id": prefix + mid,
            "name": display + "·" + str(model.get("name", mid)),
            "contextWindow": model_context(model),
            "maxTokens": model_max_output(model),
            "input": ["text"],
        })
    return entries


# 应用 WorkBuddy 配置：注册时替换自己的条目，卸载时只删除自己的条目
# 归属判据：id 带注册前缀（旧条目）或显示名以「来源·」开头（新条目与历史条目通用）
def apply_workbuddy(cfg, module_dir, entries, uninstall=False):
    path = models_path(cfg)
    if not path.is_file():
        raise SystemExit("未找到 WorkBuddy 的 models.json，请先确认客户端已生成该文件")
    with path.open("r", encoding="utf-8") as fp:
        current = json.load(fp)
    if not isinstance(current, list):
        raise SystemExit("models.json 顶层必须是数组，已停止以免破坏配置")
    backup(path, module_dir)
    prefix = cfg["prefix"]
    name_marker = cfg["display_name"] + "·"  # 显示名标记：注册条目都以「来源·模型名」命名
    def is_own(m):
        return isinstance(m, dict) and (str(m.get("id", "")).startswith(prefix) or str(m.get("name", "")).startswith(name_marker))
    kept = [m for m in current if not is_own(m)]
    final = kept if uninstall else kept + entries
    tmp = path.with_suffix(".json.tmp")
    with tmp.open("w", encoding="utf-8") as fp:
        json.dump(final, fp, ensure_ascii=False, indent=2)
        fp.write("\n")
    # 客户端运行时会周期性持有 models.json，Windows 下 os.replace 可能瞬时被拒：短重试几次
    import time  # 重试等待用
    for attempt in range(3):  # 最多重试 3 次
        try:
            os.replace(tmp, path)  # 原子替换，失败不损坏原文件
            break
        except PermissionError:  # 文件被占用：等 1 秒再试
            if attempt < 2:
                time.sleep(1)
            else:
                tmp.unlink(missing_ok=True)  # 重试耗尽时清理临时文件，避免残留
                raise SystemExit("models.json 被 WorkBuddy 客户端占用写入失败：请退出 WorkBuddy 客户端后重试，或等其下一次重载配置")
    print("完成：共 " + str(len(final)) + " 条模型，本次" + ("卸载" if uninstall else "注册"))


# 构造 DSH provider 字典（新版 cordis.patch.yml 用）
def dsh_provider_dict(cfg, entries):
    result = {"displayName": cfg["display_name"] + "（本机网关）"}  # 先放显示名，保持字段顺序稳定
    # 只有配置了非空密钥才声明凭据引用：空引用会让 DSH 启动失败或请求报 MISSING_CREDENTIAL
    if cfg.get("local_secret"):  # 有密钥才写 apiKeyEnv
        result["apiKeyEnv"] = cfg["credential_ref"]  # 声明引用的凭据键名
    result["api"] = "openai-completions"  # 走 OpenAI 兼容协议
    result["baseURL"] = "http://127.0.0.1:" + str(cfg["port"]) + "/v1"  # 指向本机网关
    result["models"] = entries  # 挂上本次拉到的模型条目
    return result  # 返回可直接塞进 providers 的字典


# 解析凭据文件并确保只有一个 YAML 文档
def parse_credentials_document(text):
    try:
        docs = list(yaml.safe_load_all(text))
    except yaml.YAMLError:
        raise SystemExit("凭据文件 YAML 解析失败，请从备份还原后重试")
    if len(docs) != 1 or not isinstance(docs[0], dict):
        raise SystemExit("凭据文件校验失败：必须只有一个 YAML 文档，请从备份还原后重试")
    return docs[0]


# 在凭据文件 refs 段插入或更新引用行
def upsert_credential_ref(text, ref, secret):
    lines = text.splitlines(keepends=True)
    target = "  " + ref + ":"
    value = json.dumps(secret, ensure_ascii=False)
    for i, line in enumerate(lines):
        stripped = line.rstrip("\r\n")
        if stripped == target or stripped.startswith(target + " "):
            lines[i] = target + " " + value + "\n"
            return "".join(lines)
    for i, line in enumerate(lines):
        if line.rstrip("\r\n") == "refs:":
            lines.insert(i + 1, target + " " + value + "\n")
            return "".join(lines)
    raise SystemExit("凭据文件里找不到 refs 段，已停止以免破坏配置")


# 删除凭据文件中的指定引用行
def remove_credential_ref(text, ref):
    lines = text.splitlines(keepends=True)
    target = "  " + ref + ":"
    for i, line in enumerate(lines):
        stripped = line.rstrip("\r\n")
        if stripped == target or stripped.startswith(target + " "):
            del lines[i]
            return "".join(lines), True
    return text, False


# 校验凭据文件单文档且引用值正确
def validate_credentials_document(text, ref, secret):
    refs = parse_credentials_document(text).get("refs")
    if not isinstance(refs, dict) or refs.get(ref) != secret:
        raise SystemExit("凭据文件校验失败：refs 中缺少正确的 " + ref + "，已拒绝写入")


# 在 cordis.patch.yml 中定位 llm-pi-ai 条目的起止下标
def patch_entry_bounds(lines):
    start = next((i for i, line in enumerate(lines) if line.rstrip("\r\n") == "- id: llm-pi-ai"), None)
    if start is None:
        raise SystemExit("DSH profile 补丁里找不到 llm-pi-ai 条目，已拒绝写入")
    end = len(lines)
    for j in range(start + 1, len(lines)):
        if lines[j].startswith("- id: "):
            end = j
            break
    return start, end


# 把 provider 写入或移出新版 DSH 的 cordis.patch.yml（幂等、保留他人配置）
def apply_dsh_patch(path, cfg, entries, uninstall):
    provider_id = cfg["dsh_provider_id"]
    text = path.read_text(encoding="utf-8")
    data = yaml.safe_load(text)
    if not isinstance(data, list):
        raise SystemExit("DSH profile 补丁顶层必须是数组，已停止以免破坏配置")
    entry = next((e for e in data if isinstance(e, dict) and e.get("id") == "llm-pi-ai"), None)
    if uninstall and entry is None:
        return
    if entry is None:
        entry = {"id": "llm-pi-ai", "name": "@deepseek-ai/dsh-llm-pi-ai", "config": {"providers": {}}}
        entry["config"]["providers"][provider_id] = dsh_provider_dict(cfg, entries)
        block = yaml.safe_dump([entry], allow_unicode=True, sort_keys=False, default_flow_style=False)
        new_text = text.rstrip("\n") + "\n" + block
    else:
        config = entry.get("config")
        if not isinstance(config, dict):
            raise SystemExit("DSH profile 补丁的 llm-pi-ai.config 必须是映射，已停止以免破坏配置")
        providers = config.get("providers")
        if not isinstance(providers, dict):
            raise SystemExit("DSH profile 补丁的 providers 必须是映射，已停止以免破坏配置")
        if uninstall:
            providers.pop(provider_id, None)
            only_own = not providers and set(entry.keys()) <= {"id", "name", "config"} and set(config.keys()) <= {"providers"}
            if only_own:
                lines = text.splitlines(keepends=True)
                start, end = patch_entry_bounds(lines)
                new_text = "".join(lines[:start] + lines[end:])
            else:
                new_text = yaml.safe_dump(data, allow_unicode=True, sort_keys=False, default_flow_style=False)
        else:
            only_own = set(entry.keys()) <= {"id", "name", "config"} and set(config.keys()) <= {"providers"} and set(providers.keys()) <= {provider_id}
            providers[provider_id] = dsh_provider_dict(cfg, entries)
            if only_own:
                block = yaml.safe_dump([entry], allow_unicode=True, sort_keys=False, default_flow_style=False)
                lines = text.splitlines(keepends=True)
                start, end = patch_entry_bounds(lines)
                new_text = "".join(lines[:start]) + block + "".join(lines[end:])
            else:
                new_text = yaml.safe_dump(data, allow_unicode=True, sort_keys=False, default_flow_style=False)
    parsed = yaml.safe_load(new_text)
    if not isinstance(parsed, list):
        raise SystemExit("DSH profile 补丁渲染结果不是数组，已拒绝写入")
    target = next((e for e in parsed if isinstance(e, dict) and e.get("id") == "llm-pi-ai"), None)
    final_providers = target.get("config", {}).get("providers", {}) if target else {}
    if uninstall:
        if provider_id in final_providers:
            raise SystemExit("DSH profile 补丁仍含 " + provider_id + "，已拒绝写入")
    else:
        if final_providers.get(provider_id) != dsh_provider_dict(cfg, entries):
            raise SystemExit("DSH profile 补丁的 " + provider_id + " 校验失败，已拒绝写入")
    backup(path, Path(__file__).resolve().parent.parent)
    path.write_text(new_text, encoding="utf-8")


# 应用 DSH 配置：目前项目实际使用 cordis.patch.yml，统一走补丁路径
def apply_dsh(cfg, module_dir, entries, uninstall=False):
    settings = dsh_settings_path()
    creds = dsh_credentials_path()
    for p in (settings, creds):
        if not p.is_file():
            raise SystemExit("未找到 " + str(p) + "，请先确认 DeepSeek Harness 已生成该文件")
    creds_text = creds.read_text(encoding="utf-8")
    parse_credentials_document(creds_text)
    ref = cfg["credential_ref"]
    secret = cfg.get("local_secret", "")
    if uninstall:
        creds_text, _ = remove_credential_ref(creds_text, ref)
    elif not secret:
        # DSH 凭据插件拒绝空值（会直接导致启动失败），本地网关无密钥时改为删除该引用行
        creds_text, _ = remove_credential_ref(creds_text, ref)
    else:
        creds_text = upsert_credential_ref(creds_text, ref, secret)
        validate_credentials_document(creds_text, ref, secret)
    if settings.name == "cordis.patch.yml":
        apply_dsh_patch(settings, cfg, entries, uninstall)
    else:
        raise SystemExit("当前 DSH 配置不是 cordis.patch.yml，已停止以免破坏旧版配置")
    backup(creds, module_dir)
    creds.write_text(creds_text, encoding="utf-8")
    print("完成：DSH 配置已" + ("卸载，请重启 DSH 生效" if uninstall else "注册，请在 DSH 模型选择器刷新后选择 " + cfg["prefix"] + " 前缀模型"))


# 主流程：解析参数、拉目录、生成条目、应用目标
def main(module_dir):
    parser = argparse.ArgumentParser(description="注册或卸载本桥接模块管理的自定义模型")
    parser.add_argument("action", choices=["register", "uninstall", "list"], help="register 注册, uninstall 卸载, list 仅预览")
    parser.add_argument("--target", choices=["workbuddy", "dsh"], default="dsh", help="注册目标：workbuddy 或 dsh")
    args = parser.parse_args()
    cfg = load_config(module_dir)
    # 多网关模块（config 的 gateways 数组）逐网关处理；单网关配置包成单元素列表，行为与旧版一致
    gateways = cfg["gateways"] if isinstance(cfg.get("gateways"), list) and cfg["gateways"] else [cfg]

    def sub(gw):
        # 网关级字段覆盖模块级字段，得到该网关的完整配置（端口/前缀/provider id/缓存文件各归各）
        merged = dict(cfg)
        merged.update(gw)
        return merged

    if args.action == "list":
        skipped = []  # 记录目录为空或离线的网关，预览时如实提示
        for gw in gateways:
            s = sub(gw)
            name = s.get("display_name", "?")
            try:
                catalog = fetch_catalog(s, module_dir)
            except SystemExit as err:
                skipped.append(name + "（" + str(err) + "）")
                continue
            catalog = filter_by_usable(s, catalog, module_dir)  # 白名单过滤（测过的可用模型）
            if not catalog:
                skipped.append(name + "（目录为空，请先启动网关并加载模型）")
                continue
            entries = build_dsh_entries(s, catalog) if args.target == "dsh" else build_workbuddy_entries(s, catalog)
            for entry in entries:
                print(entry["id"] + " -> " + entry["name"])
        if skipped:
            print("跳过的网关：" + "；".join(skipped))
        return
    if args.action == "uninstall":
        failed = []  # 单网关卸载失败不阻断其它网关，最后汇总提示
        for gw in gateways:
            s = sub(gw)
            try:
                if args.target == "dsh":
                    apply_dsh(s, module_dir, [], uninstall=True)
                else:
                    apply_workbuddy(s, module_dir, [], uninstall=True)
            except SystemExit as err:
                failed.append(s.get("display_name", "?") + "（" + str(err) + "）")
        if failed:
            raise SystemExit("部分网关卸载失败：" + "；".join(failed))
        return
    # register：逐网关注册，单网关目录为空或离线不阻断其它网关，最后汇总失败原因
    failed = []
    for gw in gateways:
        s = sub(gw)
        name = s.get("display_name", "?")
        try:
            catalog = fetch_catalog(s, module_dir)
        except SystemExit as err:
            failed.append(name + "（" + str(err) + "）")
            continue
        catalog = filter_by_usable(s, catalog, module_dir)  # 白名单过滤（测过的可用模型）
        if not catalog:
            failed.append(name + "（网关未返回可用模型，请先启动网关并加载模型）")
            continue
        if args.target == "dsh":
            apply_dsh(s, module_dir, build_dsh_entries(s, catalog))
        else:
            apply_workbuddy(s, module_dir, build_workbuddy_entries(s, catalog))
    if failed:
        raise SystemExit("部分网关注册失败：" + "；".join(failed))
