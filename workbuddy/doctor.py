# -*- coding: utf-8 -*-  # 声明源码编码为 UTF-8，保证中文注释可读
# workbuddy 池只读诊断：检查配置、网关连通性、账号池与模型目录，默认不发起消耗积分的调用。

import argparse  # 导入命令行参数解析模块
import json  # 导入 JSON 模块，用于解析配置与响应
import urllib.error  # 导入 HTTP 错误类，用于处理网关不可用
import urllib.request  # 导入 HTTP 请求模块，用于访问本机网关
from pathlib import Path  # 导入路径类，用于定位配置与状态文件

PROJECT_DIR = Path(__file__).resolve().parent  # 本模块根目录


def load_config():  # 读取本地网关配置
    with (PROJECT_DIR / "config.json").open("r", encoding="utf-8") as fp:  # 打开配置文件
        return json.load(fp)  # 返回配置字典


def call(cfg, path, timeout=8):  # 调用本机网关端点，返回 (是否成功, 数据或错误)
    port = int(cfg["listen"].rsplit(":", 1)[1])  # 从 listen 地址解析端口
    url = "http://127.0.0.1:" + str(port) + path  # 构造本机地址
    req = urllib.request.Request(url, headers={"Authorization": "Bearer " + cfg["api_key"]})  # 构造带本机密钥的请求
    try:  # 优先发起请求
        with urllib.request.urlopen(req, timeout=timeout) as resp:  # 发起请求并读取响应
            return True, json.loads(resp.read().decode("utf-8"))  # 返回成功与数据
    except urllib.error.HTTPError as exc:  # 网关在线但返回了错误状态（如无账号时的 503）
        try:  # 尝试读取错误响应体，503 的 body 仍带 service 标识可判存活
            return True, json.loads(exc.read().decode("utf-8"))  # 返回成功与解析后的 body
        except (ValueError, OSError):  # body 非 JSON 时回落状态文本
            return True, f"HTTP {exc.code}：{exc.reason}"  # 返回状态与原因
    except (urllib.error.URLError, OSError) as exc:  # 网关未启动或本机连接失败
        return False, "连接失败：" + type(exc).__name__  # 返回异常类型，不透出底层噪声


def healthy(health):  # 判断健康探测是否通过：200 恒通过；503 出现在无可用账号时（body 仍带 service 标识），能解析出 service 即视为网关存活
    if isinstance(health, dict) and health.get("service"):  # body 带 service 字段说明网关进程正常响应
        return True  # 视为存活
    return False  # 其余形态视为不可用


def main():  # 诊断入口：逐项检查并输出中文摘要
    parser = argparse.ArgumentParser(description="workbuddy 池只读诊断")  # 创建参数解析器
    args = parser.parse_args()  # 解析命令行（无参数）
    cfg = load_config()  # 读取配置
    print("配置文件：" + str(PROJECT_DIR / "config.json"))  # 输出配置位置
    ok_health, health = call(cfg, "/healthz")  # 检查健康端点
    if ok_health and healthy(health):  # HTTP 可达且判定存活
        print("网关健康：正常（service=" + str(health.get("service", "?")) + "）" + ("；当前无可用账号，属首次启动后的正常形态" if health.get("healthy") == 0 else ""))  # 输出健康结论
    elif ok_health:  # HTTP 可达但形态异常
        print("网关健康：响应异常（" + str(health) + "）")  # 输出异常结论
    else:  # HTTP 不可达
        print("网关健康：不可用（" + str(health) + "）")  # 输出不可用结论
        print("建议：先在控制台「WorkBuddy 池」标签点击启动，或用 workbuddy\\start.bat 前台启动查看日志")  # 给出修复指引
        return  # 结束诊断
    ok_models, models = call(cfg, "/v1/models")  # 检查模型目录
    data = models.get("data", []) if ok_models else []  # 取出模型列表
    print("模型目录：" + ("共 " + str(len(data)) + " 个模型" if ok_models else "不可用（" + str(models) + "）"))  # 输出目录结论
    if data:  # 目录可用时列出前几个
        for m in data[:10]:  # 最多展示 10 个
            print("  - " + str(m.get("id", "?")))  # 输出模型 ID
    ok_state, state = call(cfg, "/panel/api/overview")  # 面板概览：账号池与积分概况
    if ok_state:  # 概览可用时输出摘要
        summary = state.get("summary") if isinstance(state, dict) else None  # 尝试取出聚合摘要
        accounts = state.get("accounts") if isinstance(state, dict) else None  # 尝试取出账号列表
        count = len(accounts) if isinstance(accounts, list) else "?"  # 统计账号数量
        print("账号池：概览接口可用，当前账号数 " + str(count))  # 输出账号池结论
    else:  # 概览不可用
        print("账号池：概览接口不可用（" + str(state) + "）——通常说明尚未注册任何 CodeBuddy 账号，请先通过面板「添加账号」完成 OAuth 登录")  # 给出指引
    print("诊断完成：以上均为只读检查，未消耗积分")  # 收尾说明


if __name__ == "__main__":  # 直接运行时执行诊断
    main()  # 进入诊断流程
