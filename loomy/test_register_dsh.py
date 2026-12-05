# -*- coding: utf-8 -*-
# DSH 注册离线自测：用临时配置目录验证 register_models.py 的 DeepSeek Harness 注册与卸载，
# 全程不触碰真实 ~/.dsh 配置，不消耗任何积分。

import json  # 导入 JSON 模块，用于读写测试配置
import os  # 导入操作系统模块，用于设置环境变量
import sys  # 导入系统模块，用于注入命令行参数
import tempfile  # 导入临时目录模块，用于隔离测试文件
import threading  # 导入线程模块，用于后台运行假目录服务
import urllib.request  # 导入 HTTP 请求模块，脚本内部拉取目录用
import yaml  # 导入 PyYAML 模块，用于校验凭据文件结构
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer  # 导入 HTTP 服务类，用于搭建假网关
from pathlib import Path  # 导入路径类，用于拼接测试路径

FAKE_PORT = 18793  # 假网关监听端口，避开真实端口
SECRET = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718"  # 测试用 48 位本地密钥，复现 PyYAML 长标量追加文档结束符的场景

SETTINGS_TEMPLATE = """\
llm-pi-ai:
  providers:
    magpie:
      displayName: Magpie
      apiKeyEnv: MAGPIE_GATEWAY_KEY
      api: openai-completions
      baseURL: http://127.0.0.1:8787/v1
      models:
        - id: opencode-zen/big-pickle
          name: Big Pickle
          contextWindow: 160000
          maxTokens: 32000
          input: [text]
  streamIdleTimeoutMs: 600000
llm-deepseek:
  models:
    - id: deepseek-flash
      name: DeepSeek-V4.1-Flash
      contextWindow: 1000000
"""

CREDENTIALS_TEMPLATE = """\
version: 1
records:
  deepseek-account-platform/default:
    kind: token
    payload:
      version: 1
refs:
  MAGPIE_GATEWAY_KEY: magpie-secret-value
  ALIYUN_API_KEY: aliyun-secret-value
"""

PATCH_TEMPLATE = """\
# 测试用 profile 补丁
- id: ui-settings
  config:
    enabled: true
"""

PATCH_WITH_PROVIDER = """\
# 测试用 profile 补丁
- id: ui-settings
  config:
    enabled: true
- id: llm-pi-ai
  config:
    providers:
      magpie:
        apiKeyEnv: MAGPIE_GATEWAY_KEY
"""


class FakeCatalog(BaseHTTPRequestHandler):  # 假网关处理器，只实现模型目录端点
    def log_message(self, fmt, *args):  # 静默默认日志
        pass  # 不输出访问日志

    def do_GET(self):  # 处理 GET 请求
        if self.path.startswith("/v1/models"):  # 模型目录请求
            payload = {"object": "list", "data": [  # 返回三个测试模型
                {"id": "spark-x2.6", "name": "Spark-X2.6(x0.0)", "context_length": 1048576, "max_output_tokens": 65536, "capabilities": {"reasoning": True, "vision": False, "function_calling": True}},  # 白名单模型
                {"id": "GLM-5.3-Flash", "name": "GLM 5.3 Flash(x0.8)", "context_length": 131072, "max_output_tokens": 65536, "capabilities": {"reasoning": True, "vision": True, "function_calling": True}},  # 白名单视觉模型
                {"id": "expensive-max", "name": "expensive(x12)", "context_length": 131072, "capabilities": {}},  # 不在白名单的高倍率模型
            ]}  # 模型列表结束
            data = json.dumps(payload, ensure_ascii=False).encode("utf-8")  # 序列化
            self.send_response(200)  # 发送状态码
            self.send_header("Content-Type", "application/json")  # 声明 JSON
            self.send_header("Content-Length", str(len(data)))  # 设置长度
            self.end_headers()  # 结束头
            self.wfile.write(data)  # 写入响应
        else:  # 其它路径
            self.send_response(404)  # 不支持
            self.end_headers()  # 结束头


def run_main(argv):  # 以给定参数执行 register_models.main
    old = sys.argv  # 保存原参数
    sys.argv = argv  # 注入测试参数
    try:  # 捕获 SystemExit
        import register_models  # 导入注册脚本模块
        register_models.main()  # 执行入口
    finally:  # 无论成败都还原
        sys.argv = old  # 还原参数


def main():  # 测试入口
    sys.stdout.reconfigure(encoding="utf-8")  # 控制台按 UTF-8 输出，避免中文乱码
    tmp = Path(tempfile.mkdtemp(prefix="loomy-dsh-test-"))  # 创建隔离临时目录
    cfg_path = tmp / "config.json"  # 测试用网关配置
    cfg = {  # 测试配置
        "listen_port": FAKE_PORT,  # 指向假网关
        "local_secret": SECRET,  # 测试密钥
        "model_whitelist": ["spark-x2.6", "GLM-5.3-Flash"],  # 只注册这两个
    }  # 配置结束
    cfg_path.write_text(json.dumps(cfg), encoding="utf-8")  # 写入测试配置
    settings_path = tmp / "settings.yaml"  # 测试用 DSH 配置
    creds_path = tmp / ".credentials.yaml"  # 测试用 DSH 凭据
    settings_path.write_text(SETTINGS_TEMPLATE, encoding="utf-8")  # 写入模板
    creds_path.write_text(CREDENTIALS_TEMPLATE, encoding="utf-8")  # 写入模板
    os.environ["LOOMYBRIDGE_DSH_SETTINGS"] = str(settings_path)  # 覆盖 settings 路径
    os.environ["LOOMYBRIDGE_DSH_CREDENTIALS"] = str(creds_path)  # 覆盖凭据路径
    server = ThreadingHTTPServer(("127.0.0.1", FAKE_PORT), FakeCatalog)  # 启动假网关
    threading.Thread(target=server.serve_forever, daemon=True).start()  # 后台运行
    import register_models  # 导入被测模块
    register_models.CONFIG_PATH = cfg_path  # 指向测试配置，避免触碰真实配置
    passed = 0  # 通过计数
    total = 0  # 断言总数

    def check(name, cond):  # 断言辅助
        nonlocal passed, total  # 允许修改外层计数
        total += 1  # 计数加一
        if cond:  # 通过
            passed += 1  # 通过加一
            print("PASS " + name)  # 输出通过
        else:  # 失败
            print("FAIL " + name)  # 输出失败
            sys.exit(1)  # 立即终止

    run_main(["register_models.py", "list", "--target", "dsh"])  # 预览模式
    text = settings_path.read_text(encoding="utf-8")  # 读取注册前文本
    check("预览不改动文件", "loomy:" not in text)  # 预览必须是只读
    run_main(["register_models.py", "register", "--target", "dsh"])  # 执行注册
    text = settings_path.read_text(encoding="utf-8")  # 读取注册后文本
    check("provider 块已插入", "    loomy:" in text)  # provider 路由键存在
    check("baseURL 指向假网关", "http://127.0.0.1:" + str(FAKE_PORT) + "/v1" in text)  # 端口正确
    creds_text = creds_path.read_text(encoding="utf-8")  # 读取注册后的凭据文本供结构校验
    check("凭据引用已插入", "  LOOMYBRIDGE_GATEWAY_KEY: " + json.dumps(SECRET, ensure_ascii=False) in creds_text)  # 密钥以单行双引号标量写入
    check("凭据无文档结束符", "\n...\n" not in creds_text)  # 长密钥不得产生 YAML 文档结束符
    creds_docs = list(yaml.safe_load_all(creds_text))  # 解析所有 YAML 文档
    check("凭据仍是单文档", len(creds_docs) == 1 and isinstance(creds_docs[0], dict))  # 多文档会让 DSH 启动失败
    check("凭据引用值正确", creds_docs[0]["refs"]["LOOMYBRIDGE_GATEWAY_KEY"] == SECRET)  # 写入值与配置一致
    check("原有 magpie 保留", "    magpie:" in text)  # 他人 provider 未动
    check("原有顶层键保留", "llm-deepseek:" in text and "streamIdleTimeoutMs" in text)  # 结构未破坏
    parsed = yaml.safe_load(text)  # 解析注册后文本
    check("settings.yaml 仍是合法 YAML", isinstance(parsed, dict) and "llm-pi-ai" in parsed)  # 结构可解析
    loomy = parsed["llm-pi-ai"]["providers"]["loomy"]  # 取出 loomy provider
    ids = [m["id"] for m in loomy["models"]]  # 取出模型 ID 列表
    check("只注册白名单模型", len(ids) == 2 and "LOOMYBRIDGE_spark-x2.6" in ids and "LOOMYBRIDGE_GLM-5.3-Flash" in ids)  # 白名单过滤生效
    check("非白名单模型被排除", "LOOMYBRIDGE_expensive-max" not in ids)  # 高倍率模型未注册
    glm = next(m for m in loomy["models"] if m["id"] == "LOOMYBRIDGE_GLM-5.3-Flash")  # 取出视觉模型条目
    check("视觉模型含 image 模态", "image" in glm["input"])  # 模态映射正确
    run_main(["register_models.py", "register", "--target", "dsh"])  # 重复注册验证幂等
    text2 = settings_path.read_text(encoding="utf-8")  # 读取幂等检查文本
    check("重复注册幂等", text2.count("    loomy:") == 1)  # 不产生重复块
    run_main(["register_models.py", "uninstall", "--target", "dsh"])  # 执行卸载
    text3 = settings_path.read_text(encoding="utf-8")  # 读取卸载后文本
    check("provider 块已删除", "    loomy:" not in text3)  # 块被移除
    check("卸载后 YAML 仍合法", isinstance(yaml.safe_load(text3), dict))  # 结构可解析
    check("卸载后 magpie 保留", "    magpie:" in text3)  # 他人 provider 未动
    creds3 = creds_path.read_text(encoding="utf-8")  # 读取卸载后凭据
    check("凭据引用已删除", "LOOMYBRIDGE_GATEWAY_KEY" not in creds3)  # 引用被移除
    check("他人凭据保留", "MAGPIE_GATEWAY_KEY" in creds3)  # 他人凭据未动
    check("旧版 settings 卸载还原原文", text3 == SETTINGS_TEMPLATE)  # 自己的 provider 块整块删除后逐字节一致
    check("凭据卸载还原原文", creds3 == CREDENTIALS_TEMPLATE)  # 引用行删除后逐字节一致
    run_main(["register_models.py", "uninstall", "--target", "dsh"])  # 重复卸载验证容错
    patch_path = tmp / "cordis.patch.yml"  # 新版 DSH 使用 profile 补丁，准备独立测试文件
    patch_path.write_text(PATCH_TEMPLATE, encoding="utf-8")  # 写入含他人条目的补丁模板
    os.environ["LOOMYBRIDGE_DSH_SETTINGS"] = str(patch_path)  # 把注册目标切换到新版补丁
    run_main(["register_models.py", "register", "--target", "dsh"])  # 注册到补丁
    patch_data = yaml.safe_load(patch_path.read_text(encoding="utf-8"))  # 解析注册后的补丁
    patch_entry = next(e for e in patch_data if e.get("id") == "llm-pi-ai")  # 取出 provider 条目
    patch_provider = patch_entry["config"]["providers"]["loomy"]  # 取出 loomy provider
    check("新版补丁保留他人条目", any(e.get("id") == "ui-settings" for e in patch_data))  # 原有条目未被覆盖
    check("新版补丁写入 provider", patch_provider["apiKeyEnv"] == "LOOMYBRIDGE_GATEWAY_KEY")  # 凭据引用名正确
    check("新版补丁模型正确", [m["id"] for m in patch_provider["models"]] == ["LOOMYBRIDGE_spark-x2.6", "LOOMYBRIDGE_GLM-5.3-Flash"])  # 白名单过滤生效
    run_main(["register_models.py", "register", "--target", "dsh"])  # 重复注册验证幂等
    patch_data2 = yaml.safe_load(patch_path.read_text(encoding="utf-8"))  # 解析重复注册后的补丁
    check("新版补丁不重复条目", sum(1 for e in patch_data2 if e.get("id") == "llm-pi-ai") == 1)  # 不产生重复 provider 条目
    run_main(["register_models.py", "uninstall", "--target", "dsh"])  # 从补丁卸载
    patch_data3 = yaml.safe_load(patch_path.read_text(encoding="utf-8"))  # 解析卸载后的补丁
    check("新版补丁卸载无残留条目", not any(e.get("id") == "llm-pi-ai" for e in patch_data3))  # 自己创建的条目整块删除
    check("新版补丁卸载还原原文", patch_path.read_text(encoding="utf-8") == PATCH_TEMPLATE)  # 逐字节回到注册前
    patch_path.write_text(PATCH_WITH_PROVIDER, encoding="utf-8")  # 换成已有 llm-pi-ai 条目的补丁
    run_main(["register_models.py", "register", "--target", "dsh"])  # 在已有条目上注册
    run_main(["register_models.py", "uninstall", "--target", "dsh"])  # 从已有条目卸载
    shared_data = yaml.safe_load(patch_path.read_text(encoding="utf-8"))  # 解析卸载后的补丁
    shared_entry = next(e for e in shared_data if e.get("id") == "llm-pi-ai")  # 取出原有条目
    check("已有条目只删自己的 provider", "magpie" in shared_entry["config"]["providers"] and "loomy" not in shared_entry["config"]["providers"])  # 他人 provider 保留
    register_models.PROJECT_DIR = tmp  # 把缓存目录切到测试临时目录
    (tmp / "catalog.cache.json").write_text(json.dumps([{"id": "spark-x2.6", "name": "缓存模型"}]), encoding="utf-8")  # 写入测试缓存
    offline_cfg = dict(cfg, listen_port=FAKE_PORT + 1)  # 指向无人监听的端口模拟网关离线
    cached = register_models.fetch_catalog(offline_cfg)  # 应回落到缓存
    check("网关离线回落缓存", len(cached) == 1 and cached[0]["id"] == "spark-x2.6")  # 缓存内容正确
    register_models.PROJECT_DIR = Path(register_models.__file__).resolve().parent  # 还原模块目录
    wb_path = tmp / "models.json"  # WorkBuddy 模型配置测试文件
    wb_path.write_text(json.dumps([{"id": "OTHER_MODEL", "name": "他人模型"}], ensure_ascii=False, indent=2) + "\n", encoding="utf-8")  # 写入原有条目
    wb_before = wb_path.read_text(encoding="utf-8")  # 记录注册前原文
    os.environ["LOOMYBRIDGE_MODELS_JSON"] = str(wb_path)  # 指向测试配置
    register_models.apply([{"id": "LOOMYBRIDGE_test", "name": "Loomy"}], False)  # 注册一条桥接模型
    register_models.apply([], True)  # 卸载桥接模型
    check("WorkBuddy 卸载还原原文", wb_path.read_text(encoding="utf-8") == wb_before)  # 与注册前逐字节一致
    del os.environ["LOOMYBRIDGE_MODELS_JSON"]  # 还原环境变量
    broken = creds3.replace("refs:\n", "refs:\n  ALIYUN_API_KEY: fake\n...\n", 1)  # 模拟旧版误插入的文档结束符
    creds_path.write_text(broken, encoding="utf-8")  # 写回损坏凭据，准备验证拒绝路径
    before_reject = creds_path.read_text(encoding="utf-8")  # 记录拒绝前的凭据内容
    rejected = False  # 默认未被拒绝
    try:  # 捕获预期的校验中止
        run_main(["register_models.py", "register", "--target", "dsh"])  # 再次注册应被单文档校验拦下
    except SystemExit:  # 校验函数抛出的中止
        rejected = True  # 标记为已拒绝
    check("多文档凭据被拒绝", rejected)  # 防线确实生效
    check("拒绝时未改写凭据", creds_path.read_text(encoding="utf-8") == before_reject)  # 拒绝后文件保持原样
    check("拒绝时未写入 provider", "    loomy:" not in settings_path.read_text(encoding="utf-8"))  # 凭据校验失败不应留下半截 settings 改动
    print(f"通过 {passed}/{total}")  # 输出汇总
    server.shutdown()  # 关闭假网关
    if passed != total:  # 有失败
        sys.exit(1)  # 返回非零退出码
    print("DSH 注册离线自测全部通过")  # 成功提示


if __name__ == "__main__":  # 仅当作为脚本运行时执行
    main()  # 调用入口
