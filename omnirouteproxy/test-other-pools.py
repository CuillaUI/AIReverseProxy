# -*- coding: utf-8 -*-  # 声明 UTF-8 编码，保证中文注释可读
# 其他池快速验证：每池串行测 2 个模型（max_tokens=16），判断整池可用性。
import json  # JSON 解析
import os  # 读取环境变量与判断本机配置文件是否存在
import time  # 睡眠间隔
import urllib.request  # HTTP 请求
import urllib.error  # HTTP 错误处理

PORT = 20229  # OmniRoute API 端口
import os  # 读取环境变量与判断本机配置文件是否存在
_CFG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "config.json")  # 本机桥接配置路径，该文件不入库
KEY = os.environ.get("GATEWAY_KEY") or (json.load(open(_CFG, encoding="utf-8")).get("local_secret", "") if os.path.isfile(_CFG) else "")  # 优先环境变量，其次本机配置，缺失时留空由网关拒绝


# 测单个模型
def test_one(mid):
    body = json.dumps({"model": mid, "messages": [{"role": "user", "content": "hi"}], "max_tokens": 16}).encode()
    req = urllib.request.Request(
        f"http://127.0.0.1:{PORT}/v1/chat/completions",
        data=body,
        headers={"Authorization": "Bearer " + KEY, "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            d = json.loads(resp.read())
            return mid, True, "ok" if d.get("choices") else "no_choices"
    except urllib.error.HTTPError as e:
        return mid, False, f"HTTP {e.code}"
    except Exception as e:
        return mid, False, type(e).__name__


# 拉目录，按池分组（跳过 aihorde，它单独全量测）
req = urllib.request.Request(f"http://127.0.0.1:{PORT}/v1/models", headers={"Authorization": "Bearer " + KEY})
models = json.loads(urllib.request.urlopen(req, timeout=30).read())["data"]
pools = {}
for m in models:
    p = m["id"].split("/")[0] if "/" in m["id"] else m["id"]
    if p != "aihorde":  # aihorde 由全量脚本负责
        pools.setdefault(p, []).append(m["id"])

print(f"其他池共 {len(pools)} 个，串行抽测中...")
verdict = {}
for pool, ids in pools.items():
    samples = ids[:2]  # 每池测前 2 个
    oks = 0
    for mid in samples:
        mid, ok, detail = test_one(mid)
        if ok:
            oks += 1
        time.sleep(1)  # 间隔
    verdict[pool] = (oks > 0, f"{oks}/{len(samples)}")
    print(f"  池 {pool}: {'可用' if oks > 0 else '不可用'} ({oks}/{len(samples)})")

# 汇总可用池的全部模型
usable = []
for pool, ids in pools.items():
    if verdict[pool][0]:
        usable.extend(ids)
print(f"\n其他池可用模型合计: {len(usable)}")
# 合并写入白名单（追加到 aihorde 全量结果文件）
with open(r"D:\Programs\AIReverseProxy\omnirouteproxy\usable-models-other-pools.json", "w", encoding="utf-8") as fp:
    json.dump(usable, fp, ensure_ascii=False, indent=2)
print("其他池白名单已写入 usable-models-other-pools.json")
