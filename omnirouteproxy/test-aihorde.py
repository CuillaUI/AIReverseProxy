# -*- coding: utf-8 -*-  # 声明 UTF-8 编码，保证中文注释可读
# aihorde 池串行可用性测试：逐个模型发请求，请求间留间隔避免压垮网关。
import json  # JSON 解析
import os  # 读取环境变量与判断本机配置文件是否存在
import time  # 睡眠间隔
import urllib.request  # HTTP 请求
import urllib.error  # HTTP 错误处理

PORT = 20229  # OmniRoute API 端口
import os  # 读取环境变量与判断本机配置文件是否存在
_CFG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "config.json")  # 本机桥接配置路径，该文件不入库
KEY = os.environ.get("GATEWAY_KEY") or (json.load(open(_CFG, encoding="utf-8")).get("local_secret", "") if os.path.isfile(_CFG) else "")  # 优先环境变量，其次本机配置，缺失时留空由网关拒绝
TIMEOUT = 25  # 单模型超时：AI Horde 慢模型给足时间
INTERVAL = 1.5  # 请求间隔秒数：让网关 event loop 喘息


# 测单个模型：返回 (id, ok, 详情)
def test_one(mid):
    body = json.dumps({"model": mid, "messages": [{"role": "user", "content": "hi"}], "max_tokens": 16}).encode()  # AI Horde 要求最少 16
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


# 拉目录取 aihorde 池
req = urllib.request.Request(f"http://127.0.0.1:{PORT}/v1/models", headers={"Authorization": "Bearer " + KEY})
models = json.loads(urllib.request.urlopen(req, timeout=30).read())["data"]
aihorde = [m["id"] for m in models if m["id"].startswith("aihorde/")]
print(f"aihorde 池 {len(aihorde)} 个，串行抽样 8 个...")

# 串行全量测试（间隔避免压垮）
results = []
total = len(aihorde)
for i, mid in enumerate(aihorde):
    mid, ok, detail = test_one(mid)
    results.append((mid, ok, detail))
    if (i + 1) % 20 == 0 or i == total - 1:
        ok_so_far = sum(1 for _, ok, _ in results if ok)
        print(f"  进度 {i+1}/{total}（已测可用 {ok_so_far}）", flush=True)
    time.sleep(INTERVAL)  # 请求间留间隔

# 结论：只把实测可用的模型进白名单
usable = [r[0] for r in results if r[1]]
with open(r"D:\Programs\AIReverseProxy\omnirouteproxy\usable-models.json", "w", encoding="utf-8") as fp:
    json.dump(usable, fp, ensure_ascii=False, indent=2)
print(f"\n全量 {total} 个，实测可用 {len(usable)} 个，白名单已写入 usable-models.json")
