# -*- coding: utf-8 -*-  # 声明源码编码为 UTF-8，保证中文注释可读
# 天翼 token 池只读诊断：检查 Key 池、网关连通性、熔断状态与模型目录，默认不发起消耗 token 的调用。

import argparse  # 导入命令行参数解析模块
import json  # 导入 JSON 模块，用于解析配置与响应
import urllib.error  # 导入 HTTP 错误类，用于处理网关不可用
import urllib.request  # 导入 HTTP 请求模块，用于访问本机网关
from pathlib import Path  # 导入路径类，用于定位密钥池文件

PROJECT_DIR = Path(__file__).resolve().parent  # 本模块根目录


def load_config():  # 读取本地网关配置
    with (PROJECT_DIR / "config.json").open("r", encoding="utf-8") as fp:  # 打开配置文件
        return json.load(fp)  # 返回配置字典


def keys_info(cfg):  # 只读检查 Key 池文件，返回 (是否正常, 摘要, 首把 Key 名称)
    raw = cfg.get("keys_file") or "keys.json"  # 读取配置中的密钥池文件名
    path = Path(raw)  # 构造路径对象
    if not path.is_absolute():  # 相对路径相对于模块目录
        path = PROJECT_DIR / path  # 拼接绝对路径
    if not path.is_file():  # 文件不存在
        return False, "未找到 keys.json，请先复制 keys.example.json 并填写 sk- API Key", str(path)  # 返回失败
    try:  # 尝试解析
        data = json.loads(path.read_text(encoding="utf-8"))  # 读取并解析 JSON
    except (OSError, ValueError) as exc:  # 读取或解析失败
        return False, "keys.json 读取失败：" + type(exc).__name__, str(path)  # 返回异常类型
    items = data.get("keys", []) if isinstance(data, dict) else data  # 兼容裸数组格式
    valid = [k for k in items if isinstance(k, dict) and k.get("secret")]  # 统计有效 Key
    enabled = [k for k in valid if k.get("enabled", True)]  # 统计启用中的 Key
    name = str(enabled[0].get("name", "")) if enabled else ""  # 取第一把启用 Key 名称
    summary = "共 " + str(len(valid)) + " 把 Key，其中启用 " + str(len(enabled)) + " 把"  # 构造摘要，不含密钥
    return bool(enabled), summary, str(path)  # 返回结果


def call(cfg, path, body=None):  # 调用本机网关端点，返回 (是否成功, 数据或错误)
    port = int(cfg["listen_port"])  # 读取端口
    url = "http://127.0.0.1:" + str(port) + path  # 构造本机地址
    headers = {"Authorization": "Bearer " + cfg["local_secret"], "Content-Type": "application/json"}  # 构造带本地密钥的请求头
    data = json.dumps(body).encode("utf-8") if body is not None else None  # 有请求体时序列化
    req = urllib.request.Request(url, data=data, headers=headers)  # 构造请求对象
    try:  # 捕获网络与 HTTP 异常
        with urllib.request.urlopen(req, timeout=20) as resp:  # 发起请求
            return True, json.loads(resp.read().decode("utf-8"))  # 返回解析结果
    except urllib.error.HTTPError as exc:  # HTTP 错误
        return False, "HTTP " + str(exc.code) + "：" + exc.read().decode("utf-8", errors="replace")[:200]  # 返回错误摘要
    except Exception as exc:  # 其它异常
        return False, type(exc).__name__ + "：网关未启动或不可达"  # 返回异常类型


def main():  # 诊断入口
    parser = argparse.ArgumentParser(description="tianyi-bridge 只读诊断")  # 创建参数解析器
    parser.add_argument("--probe", action="store_true", help="额外发起一次真实调用验证链路，会消耗少量 token")  # 添加可选探测参数
    args = parser.parse_args()  # 解析参数
    cfg = load_config()  # 读取配置
    print("=== tianyi-bridge 诊断 ===")  # 打印标题
    ok, summary, path = keys_info(cfg)  # 检查 Key 池
    print("[Key 池]  " + ("OK" if ok else "FAIL") + " " + summary)  # 输出 Key 池结果
    print("          文件：" + path)  # 输出文件路径，便于用户填写
    ok, health = call(cfg, "/health")  # 检查网关健康
    print("[网关]    " + ("OK" if ok else "FAIL") + " " + str(health))  # 输出健康结果
    ok, models = call(cfg, "/v1/models")  # 检查模型目录
    if ok:  # 目录获取成功
        ids = [m.get("id") for m in models.get("data", [])]  # 提取模型 ID
        print("[模型]    OK 共 " + str(len(ids)) + " 个：" + ", ".join(str(i) for i in ids))  # 输出模型清单
    else:  # 获取失败
        print("[模型]    FAIL " + str(models))  # 输出失败原因
    ok, pool = call(cfg, "/v1/keys")  # 查询脱敏 Key 状态
    if ok:  # 查询成功
        print("[Key 状态] 可用 " + str(pool.get("usable")) + " / 总数 " + str(pool.get("count")))  # 输出池状态
    else:  # 查询失败
        print("[Key 状态] FAIL " + str(pool))  # 输出失败原因
    if args.probe:  # 用户显式要求探测时
        model = cfg["model_whitelist"][0]  # 取白名单首个模型
        print("[提示] 探测会消耗少量 token，正在发起一次最小化请求……")  # 输出提示
        body = {"model": model, "messages": [{"role": "user", "content": "只回复OK"}], "stream": False, "max_tokens": 8}  # 构造最小请求体
        ok, result = call(cfg, "/v1/chat/completions", body)  # 发起探测
        print("[探测]    " + ("OK" if ok else "FAIL") + " " + str(result)[:300])  # 输出探测摘要，不打印完整响应


if __name__ == "__main__":  # 仅作为脚本运行时执行
    main()  # 调用入口
