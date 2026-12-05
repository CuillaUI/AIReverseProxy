# -*- coding: utf-8 -*-  # 声明源码编码为 UTF-8，保证中文注释可读
# workbuddy 池模型注册脚本：把 workbuddy2api 白名单模型写入 WorkBuddy 与 DeepSeek Harness，支持一键卸载。
# 安全约定：只管理带 WB2API_ 前缀的条目，绝不改动用户已有的任何模型配置；写入前强制镜像备份。

import argparse  # 导入命令行参数解析模块，用于解析 register / uninstall / list 子命令
import json  # 导入 JSON 模块，用于读写配置与模型目录
import os  # 导入操作系统模块，用于读取环境变量与原子替换
import shutil  # 导入文件复制模块，用于创建镜像备份
import subprocess  # 导入子进程模块，调用浏览器完成 OAuth 登录
import urllib.error  # 导入 HTTP 错误类，用于处理网关不可达
import urllib.request  # 导入 HTTP 请求模块，用于调用本机网关目录接口
import webbrowser  # 导入浏览器模块，用于打开 OAuth 授权页
from datetime import datetime  # 导入日期时间类，用于生成备份文件名
from pathlib import Path  # 导入路径类，用于跨平台拼接路径

PREFIX = "WB2API_"  # 本脚本管理的模型 ID 前缀，用于精确识别自己的条目
DSH_PROVIDER_ID = "wb2api"  # DSH providers 字典里的路由键，必须小写连字符
DSH_CREDENTIAL_REF = "WB2API_GATEWAY_KEY"  # 写入 DSH 凭据文件 refs 的引用名
PROJECT_DIR = Path(__file__).resolve().parent  # 本模块根目录
CONFIG_PATH = PROJECT_DIR / "config.json"  # 本地网关配置文件路径
BACKUP_DIR = Path(os.environ.get("WB2API_BACKUP_DIR", r"D:\Programs\_backup"))  # 全局备份根目录，可用环境变量覆盖
GLOBAL_BACKUP_DIR = BACKUP_DIR  # 全局备份目录别名，保持命名清晰
LOCAL_BACKUP_DIR = PROJECT_DIR / "backups"  # 项目内备份目录，用于保留最近快照


def load_config():  # 读取本地网关配置
    with CONFIG_PATH.open("r", encoding="utf-8") as fp:  # 以 UTF-8 打开配置文件
        return json.load(fp)  # 返回配置字典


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
    GLOBAL_BACKUP_DIR.mkdir(parents=True, exist_ok=True)  # 确保全局备份目录存在
    LOCAL_BACKUP_DIR.mkdir(parents=True, exist_ok=True)  # 确保项目内备份目录存在
    global_target = GLOBAL_BACKUP_DIR / (label + "-" + stamp + ".bak")  # 构造全局备份文件路径
    local_target = LOCAL_BACKUP_DIR / (label + "-" + stamp + ".bak")  # 构造项目内备份文件路径
    shutil.copy2(path, global_target)  # 复制到全局备份目录
    shutil.copy2(path, local_target)  # 复制到项目内备份目录
    print("已镜像备份：" + str(global_target))  # 输出全局备份位置
    print("已镜像备份：" + str(local_target))  # 输出项目内备份位置
    return global_target  # 返回全局备份路径


def fetch_catalog(cfg):  # 从本机网关拉取模型目录，网关不可达时回落上次缓存
    port = int(cfg["listen"].rsplit(":", 1)[1])  # 从 listen 地址解析端口
    url = f"http://127.0.0.1:{port}/v1/models"  # 构造本机模型目录接口地址
    req = urllib.request.Request(url, headers={"Authorization": "Bearer " + cfg["api_key"]})  # 构造带本机密钥的请求
    try:  # 优先读取实时目录
        with urllib.request.urlopen(req, timeout=10) as resp:  # 发起请求并读取响应
            payload = json.loads(resp.read().decode("utf-8"))  # 解析返回的模型目录
        return payload.get("data", [])  # 返回模型数据列表
    except (urllib.error.URLError, OSError):  # 网关未启动或本机连接失败
        cache = PROJECT_DIR / "catalog.cache.json"  # 定位上次成功拉取的目录缓存
        if not cache.is_file():  # 缓存不存在
            raise SystemExit("网关未运行且没有目录缓存，请先启动 workbuddy 网关")  # 明确提示
        print("网关未运行，改用上次缓存的模型目录")  # 输出回落说明
        return json.loads(cache.read_text(encoding="utf-8"))  # 返回缓存列表


def strip_realm_prefix(mid):  # 剥离网关侧选号协议前缀：/v1/models 的条目全部带 cn: / global: 前缀，注册到宿主必须用裸名
    if mid.startswith("cn:"):  # cn 域前缀
        return mid[3:]  # 剥掉 cn:
    if mid.startswith("global:"):  # global 域前缀
        return mid[7:]  # 剥掉 global:
    return mid  # 无前缀原样返回


def build_entries(cfg, catalog):  # 根据目录与配置生成本脚本管理的 WorkBuddy 模型条目
    port = int(cfg["listen"].rsplit(":", 1)[1])  # 从 listen 地址解析端口
    entries = []  # 初始化条目列表
    seen = set()  # 已注册模型 ID 集合，目录里同名模型（免费/付费档）只保留首个
    for model in catalog:  # 遍历模型目录
        mid = strip_realm_prefix(str(model.get("id", "")))  # 剥域前缀取裸名
        if not mid or mid in seen:  # 跳过空 ID 与重复条目
            continue  # 继续下一个模型
        seen.add(mid)  # 记录已收录的模型 ID
        ctx = int(model.get("context_length", 131072))  # 读取上下文长度
        maxout = int(model.get("max_output_tokens", 65536))  # 读取最大输出长度
        caps = model.get("capabilities", {}) if isinstance(model.get("capabilities"), dict) else {}  # 安全取出能力标记
        entries.append({  # 构造一条 WorkBuddy 自定义模型配置
            "id": PREFIX + mid,  # 加前缀的路由 ID，用于识别归属
            "name": "WorkBuddy·" + model.get("name", mid),  # 下拉框显示名
            "vendor": "Custom",  # 供应商标记为自定义
            "apiKey": cfg["api_key"],  # 本机网关密钥，仅存本机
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
    seen = set()  # 已注册模型 ID 集合，同名模型只保留首个
    for model in catalog:  # 遍历模型目录
        mid = strip_realm_prefix(str(model.get("id", "")))  # 剥域前缀取裸名
        if not mid or mid in seen:  # 跳过空 ID 与重复条目
            continue  # 继续下一个模型
        seen.add(mid)  # 记录已收录的模型 ID
        ctx = int(model.get("context_length", 131072))  # 读取上下文长度
        maxout = int(model.get("max_output_tokens", 65536))  # 读取最大输出长度
        caps = model.get("capabilities", {}) if isinstance(model.get("capabilities"), dict) else {}  # 安全取出能力标记
        inputs = ["text"]  # DSH 模型默认支持文本
        if caps.get("vision", False):  # 支持视觉时追加图片输入
            inputs.append("image")  # 加入图片模态
        entry = {  # 构造一条 DSH 自定义 provider 模型配置
            "id": PREFIX + mid,  # 加前缀的模型 ID，用于识别归属
            "name": "WorkBuddy·" + model.get("name", mid),  # 模型选择器显示名
            "contextWindow": ctx,  # 输入上下文长度
            "maxTokens": maxout,  # 输出长度上限
            "input": inputs,  # 支持的输入模态
        }  # 单条配置构造结束
        if caps.get("reasoning", False):  # 支持思考模式时声明推理档位
            entry["reasoningEfforts"] = {"high": "high"}  # 仅声明 high 档，避免档位与网关能力不符
        entries.append(entry)  # 加入结果列表
    return entries  # 返回生成的条目列表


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


def sync_aliases(entries, uninstall=False):  # 同步网关 models.aliases：把 WB2API_ 前缀的注册 ID 映射回裸名，DSH / WorkBuddy 直发注册 ID 时网关自动翻译，卸载时移除自己加的条目
    path = CONFIG_PATH  # 网关配置文件
    if not path.is_file():  # 配置不存在时跳过（网关首启会自动生成）
        return  # 结束同步
    raw = json.loads(path.read_text(encoding="utf-8"))  # 读取现有配置
    models = raw.get("models") if isinstance(raw.get("models"), dict) else {}  # 取出 models 段
    aliases = models.get("aliases")  # 现有别名列表
    if not isinstance(aliases, list):  # 别名缺失或形态异常时按空列表处理
        aliases = []  # 归零
    kept = [a for a in aliases if not (isinstance(a, str) and a.split("=", 1)[0].lower().startswith("cn:wb2api_"))]  # 过滤掉本脚本管理的旧别名（键为 cn:wb2api_ 前缀）
    if not uninstall:  # 注册模式：追加新别名
        for e in entries:  # 遍历条目
            mid = str(e.get("id", "")).replace(PREFIX, "", 1)  # 剥 WB2API_ 取裸名
            if not mid:  # 空名跳过
                continue  # 继续
            kept.append("cn:wb2api_" + mid.lower() + "=" + mid)  # 键小写（网关查找口径），值用原始裸名
    models["aliases"] = kept  # 写回别名列表
    raw["models"] = models  # 写回 models 段
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")  # 备份时间戳
    backup_root = Path(os.environ.get("WB2API_BACKUP_DIR", r"D:\Programs\_backup"))  # 全局备份目录
    try:  # 备份失败不应阻断写入
        backup_root.mkdir(parents=True, exist_ok=True)  # 确保目录存在
        shutil.copy2(path, backup_root / ("wb2api-aliases-" + stamp + ".json.bak"))  # 镜像备份
    except OSError:  # 备份异常忽略
        pass  # 继续写入
    tmp = path.with_suffix(".json.tmp")  # 临时文件
    with tmp.open("w", encoding="utf-8") as fp:  # 写入临时文件
        json.dump(raw, fp, ensure_ascii=False, indent=2)  # 格式化写入
        fp.write("\n")  # 末尾换行
    os.replace(tmp, path)  # 原子替换


def main():  # 命令行入口：register 注册双宿主，uninstall 卸载，list 只读列出
    parser = argparse.ArgumentParser(description="workbuddy 池模型注册：WorkBuddy 与 DeepSeek Harness 双宿主")  # 构造参数解析器
    parser.add_argument("action", choices=["register", "uninstall", "list"], help="register 注册，uninstall 卸载，list 只读列出")  # 动作参数
    parser.add_argument("--target", choices=["workbuddy", "dsh", "both"], default="both", help="注册目标，默认双宿主")  # 目标参数
    parser.add_argument("--no-backup", action="store_true", help="跳过镜像备份（仅调试用）")  # 调试开关
    args = parser.parse_args()  # 解析命令行
    cfg = load_config()  # 读取配置
    catalog = fetch_catalog(cfg)  # 拉取模型目录
    if args.action == "list":  # 只读列出模式
        for m in catalog:  # 遍历目录
            print(str(m.get("id", "")) + "  " + str(m.get("name", "")))  # 输出 ID 与名称
        return  # 结束
    entries = build_entries(cfg, catalog)  # 生成 WorkBuddy 条目（剥域前缀后）
    if not entries:  # 条目为空说明目录为空或全部被过滤，无法注册任何模型
        raise SystemExit("没有可注册的模型：请先启动网关并通过「内置面板」登录 CodeBuddy 账号，网关探测到模型后才能注册")  # 明确指引，避免静默成功却什么都没注册
    if args.target in ("workbuddy", "both") and entries:  # 目标包含 WorkBuddy 且有条目
        apply(entries, uninstall=(args.action == "uninstall"))  # 注册或卸载 WorkBuddy 条目（备份在 apply 内部统一执行）
    if args.target in ("dsh", "both") and entries:  # 目标包含 DSH 且有条目
        from dsh_apply import apply_dsh  # 延迟导入 DSH 写入逻辑，保持单文件主流程清晰
        apply_dsh(cfg, entries, uninstall=(args.action == "uninstall"), do_backup=not args.no_backup)  # 注册或卸载 DSH 条目
    sync_aliases(entries, uninstall=(args.action == "uninstall"))  # 同步网关别名：WB2API_ 前缀 ID 自动翻译回裸名，直发注册 ID 的宿主也能用


if __name__ == "__main__":  # 直接运行时执行入口
    main()  # 进入命令行流程
