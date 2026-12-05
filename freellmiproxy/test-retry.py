# -*- coding: utf-8 -*-  # 声明 UTF-8 编码，保证中文注释可读
# 对首轮失败的模型重试一次：429 限流可能是瞬时的，重试后确认真实可用性。
import json  # JSON 解析
import os  # 读取环境变量与判断本机配置文件是否存在
import time  # 睡眠间隔
import urllib.request  # HTTP 请求
import urllib.error  # HTTP 错误处理

PORT = 3001  # freellmapi API 端口
import os  # 读取环境变量与判断本机配置文件是否存在
_CFG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "config.json")  # 本机桥接配置路径，该文件不入库
KEY = os.environ.get("GATEWAY_KEY") or (json.load(open(_CFG, encoding="utf-8")).get("local_secret", "") if os.path.isfile(_CFG) else "")  # 优先环境变量，其次本机配置，缺失时留空由网关拒绝
TIMEOUT = 30  # 单模型超时
INTERVAL = 1.5  # 重试间隔放宽：等限流窗口过去


# 测单个模型
def test_one(mid):
    body = json.dumps({"model": mid, "messages": [{"role": "user", "content": "hi"}], "max_tokens": 16}).encode()
    req = urllib.request.Request(
        f"http://127.0.0.1:{PORT}/v1/chat/completions",
        data=body,
        headers={"Authorization": "Bearer " + KEY, "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
            d = json.loads(resp.read())
            return mid, True, "ok" if d.get("choices") else "no_choices"
    except urllib.error.HTTPError as e:
        return mid, False, f"HTTP {e.code}"
    except Exception as e:
        return mid, False, type(e).__name__


# 读首轮白名单（13 个可用）+ 全部 available=true 目录
usable = json.load(open(r"D:\Programs\AIReverseProxy\freellmiproxy\usable-models.json", encoding="utf-8"))
req = urllib.request.Request(f"http://127.0.0.1:{PORT}/v1/models", headers={"Authorization": "Bearer " + KEY})
models = json.loads(urllib.request.urlopen(req, timeout=30).read())["data"]
ids = [m["id"] for m in models if m.get("available") is True]
failed = [i for i in ids if i not in usable]
print(f"首轮可用 {len(usable)} 个；重试 {len(failed)} 个失败模型（间隔 {INTERVAL}s）...")

# 重试失败的
still_bad = []
for i, mid in enumerate(failed):
    mid, ok, detail = test_one(mid)
    tag = "可用" if ok else "仍不可用 " + detail
    print(f"  [{i+1}/{len(failed)}] {mid[:45]}: {tag}", flush=True)
    if ok:
        usable.append(mid)
    else:
        still_bad.append(mid)
    time.sleep(INTERVAL)

# 写最终白名单
with open(r"D:\Programs\AIReverseProxy\freellmiproxy\usable-models.json", "w", encoding="utf-8") as fp:
    json.dump(usable, fp, ensure_ascii=False, indent=2)
print(f"\n重试后可用 {len(usable)}/{len(ids)}，白名单已更新")
print(f"过滤掉 {len(still_bad)} 个不可用模型")
