# -*- coding: utf-8 -*-  # 声明 UTF-8 编码，保证中文注释可读
# freellmiproxy 已注册模型真实可用性测试：串行逐个实测，只留可用的进白名单。
import json  # JSON 解析
import os  # 读取环境变量与判断本机配置文件是否存在
import time  # 睡眠间隔
import urllib.request  # HTTP 请求
import urllib.error  # HTTP 错误处理

PORT = 3001  # freellmapi API 端口
import os  # 读取环境变量与判断本机配置文件是否存在
_CFG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "config.json")  # 本机桥接配置路径，该文件不入库
KEY = os.environ.get("GATEWAY_KEY") or (json.load(open(_CFG, encoding="utf-8")).get("local_secret", "") if os.path.isfile(_CFG) else "")  # 优先环境变量，其次本机配置，缺失时留空由网关拒绝
TIMEOUT = 30  # 单模型超时：免费池响应不一，给足时间
INTERVAL = 0.5  # 请求间隔：freellmapi 比 OmniRoute 稳，轻度间隔即可


# 测单个模型：返回 (id, ok, 详情)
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


# 拉目录取 available=true 的模型（与已注册的 52 个一致）
req = urllib.request.Request(f"http://127.0.0.1:{PORT}/v1/models", headers={"Authorization": "Bearer " + KEY})
models = json.loads(urllib.request.urlopen(req, timeout=30).read())["data"]
ids = [m["id"] for m in models if m.get("available") is True]
print(f"available=true 共 {len(ids)} 个，串行实测中...")

# 串行全量测试
usable = []
for i, mid in enumerate(ids):
    mid, ok, detail = test_one(mid)
    tag = "可用" if ok else "不可用 " + detail
    print(f"  [{i+1}/{len(ids)}] {mid[:45]}: {tag}", flush=True)
    if ok:
        usable.append(mid)
    time.sleep(INTERVAL)

# 写白名单（只含实测可用的）
with open(r"D:\Programs\AIReverseProxy\freellmiproxy\usable-models.json", "w", encoding="utf-8") as fp:
    json.dump(usable, fp, ensure_ascii=False, indent=2)
print(f"\n实测可用 {len(usable)}/{len(ids)}，白名单已写入 usable-models.json")
