# -*- coding: utf-8 -*-
# 诊断脚本：检查登录态、网关连通性、熔断状态与模型目录，默认不发起任何消耗积分的推理调用。

import argparse  # 导入命令行参数解析模块，用于解析诊断参数
import json  # 导入 JSON 模块，用于解析响应
import urllib.error  # 导入 HTTP 错误类，用于处理网关不可用
import urllib.request  # 导入 HTTP 请求模块，用于访问本机网关
from pathlib import Path  # 导入路径类，用于拼接登录态路径
import getpass  # 导入用户名获取模块，用于推导 Loomy 配置目录
import hashlib  # 导入哈希模块，用于计算用户名哈希
import os  # 导入操作系统模块，用于读取 PUBLIC 环境变量

PROJECT_DIR = Path(__file__).resolve().parent  # 项目根目录


def load_config():  # 读取本地网关配置
    with (PROJECT_DIR / "config.json").open("r", encoding="utf-8") as fp:  # 打开配置文件
        return json.load(fp)  # 返回配置字典


def session_info():  # 检查 Loomy 登录态文件是否存在且可读，返回状态描述
    username = getpass.getuser()  # 获取当前 Windows 用户名
    digest = hashlib.sha256(username.encode("utf-8")).hexdigest()[:12]  # 计算用户名哈希前 12 位
    path = Path(os.environ.get("PUBLIC", r"C:\Users\Public")) / "Loomy" / digest / "userData" / "auth-session.json"  # 拼接登录态路径
    if not path.is_file():  # 文件不存在
        return False, "未找到登录态，请先在 Loomy 桌面端登录", str(path)  # 返回失败状态
    try:  # 尝试读取并校验字段
        with path.open("r", encoding="utf-8") as fp:  # 打开登录态文件
            data = json.load(fp)  # 解析 JSON
        ok = bool(data.get("session"))  # 检查 session 字段非空
        return ok, "登录态可读" if ok else "session 字段为空，请重新登录", str(path)  # 返回结果
    except (OSError, ValueError) as exc:  # 读取或解析失败
        return False, "登录态读取失败：" + type(exc).__name__, str(path)  # 返回异常类型不泄露内容


def call(cfg, path):  # 调用本机网关的只读端点，返回 (是否成功, 数据或错误)
    port = int(cfg["listen_port"])  # 读取端口
    url = f"http://127.0.0.1:{port}{path}"  # 构造本机地址
    req = urllib.request.Request(url, headers={"Authorization": "Bearer " + cfg["local_secret"]})  # 带本地密钥发起请求
    try:  # 捕获网络异常
        with urllib.request.urlopen(req, timeout=15) as resp:  # 发起请求
            return True, json.loads(resp.read().decode("utf-8"))  # 返回解析结果
    except urllib.error.HTTPError as exc:  # HTTP 错误
        return False, f"HTTP {exc.code}：{exc.read().decode('utf-8', errors='replace')[:200]}"  # 返回错误摘要
    except Exception as exc:  # 其它异常
        return False, type(exc).__name__ + "：网关未启动或不可达"  # 返回异常类型


def main():  # 程序入口
    parser = argparse.ArgumentParser(description="loomy-bridge 只读诊断")  # 创建参数解析器
    parser.add_argument("--probe", action="store_true", help="额外发起一次真实流式调用验证链路，会消耗少量积分")  # 添加可选探测参数
    args = parser.parse_args()  # 解析参数
    cfg = load_config()  # 读取配置
    print("=== loomy-bridge 诊断 ===")  # 打印标题
    ok, msg, path = session_info()  # 检查登录态
    print(f"[登录态] {'OK' if ok else 'FAIL'} {msg}")  # 输出登录态结果
    print(f"         文件：{path}")  # 输出文件路径
    ok, health = call(cfg, "/health")  # 检查网关健康
    print(f"[网关]   {'OK' if ok else 'FAIL'} {health}")  # 输出健康结果
    ok, models = call(cfg, "/v1/models")  # 检查模型目录
    if ok:  # 目录获取成功
        ids = [m.get("id") for m in models.get("data", [])]  # 提取模型 ID 列表
        print(f"[模型]   OK 共 {len(ids)} 个：{', '.join(ids)}")  # 输出模型清单
    else:  # 获取失败
        print(f"[模型]   FAIL {models}")  # 输出失败原因
    ok, points = call(cfg, "/v1/points")  # 查询只读积分面板
    if ok:  # 查询成功
        print(f"[积分]   可用 {points.get('availableBalance')} / 总 {points.get('balance')} / 每日 {points.get('dailyBalance')}")  # 输出积分摘要
    else:  # 查询失败
        print(f"[积分]   FAIL {points}")  # 输出失败原因
    if args.probe:  # 用户显式要求探测时
        print("[提示] 探测会消耗少量积分，正在发起一次最小化流式请求……")  # 提示消耗
        body = json.dumps({"model": "spark-x2.6", "messages": [{"role": "user", "content": "只回复OK"}], "stream": True, "max_tokens": 8}).encode("utf-8")  # 构造最小化请求体
        port = int(cfg["listen_port"])  # 读取端口
        req = urllib.request.Request(f"http://127.0.0.1:{port}/v1/chat/completions", data=body, headers={"Authorization": "Bearer " + cfg["local_secret"], "Content-Type": "application/json"})  # 构造探测请求
        try:  # 捕获异常
            with urllib.request.urlopen(req, timeout=60) as resp:  # 发起探测
                text = resp.read().decode("utf-8", errors="replace")  # 读取流式响应
            print("[探测]   OK 收到响应，模型回落标记：" + str(resp.headers.get("X-Loomy-Model-Mismatch")))  # 输出结果
        except Exception as exc:  # 探测失败
            print("[探测]   FAIL " + type(exc).__name__)  # 输出失败类型


if __name__ == "__main__":  # 仅当作为脚本运行时执行
    main()  # 调用入口函数
