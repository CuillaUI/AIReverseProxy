# -*- coding: utf-8 -*-  # 声明 UTF-8 编码，保证中文注释可读
# OmniRoute 模型可用性抽样测试：每池抽代表模型（并发 2），按池结论推断整池可用性。
import json  # JSON 解析
import os  # 读取环境变量与判断本机配置文件是否存在
import urllib.request  # HTTP 请求
import urllib.error  # HTTP 错误处理
from concurrent.futures import ThreadPoolExecutor, as_completed  # 并发测试

PORT = 20229  # OmniRoute API 端口
import os  # 读取环境变量与判断本机配置文件是否存在
_CFG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "config.json")  # 本机桥接配置路径，该文件不入库
KEY = os.environ.get("GATEWAY_KEY") or (json.load(open(_CFG, encoding="utf-8")).get("local_secret", "") if os.path.isfile(_CFG) else "")  # 优先环境变量，其次本机配置，缺失时留空由网关拒绝
TIMEOUT = 15  # 单模型超时秒数
CONCURRENCY = 2  # 极低并发避免压垮网关
SAMPLE_PER_POOL = 5  # 每池抽样数


# 测单个模型：返回 (id, ok, 详情)
def test_one(mid):
    body = json.dumps({"model": mid, "messages": [{"role": "user", "content": "hi"}], "max_tokens": 8}).encode()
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


# 拉目录并按池分组
req = urllib.request.Request(f"http://127.0.0.1:{PORT}/v1/models", headers={"Authorization": "Bearer " + KEY})
models = json.loads(urllib.request.urlopen(req, timeout=30).read())["data"]
# 按第一个路径段分组（aihorde/koboldcpp/X → aihorde）
pools = {}
for m in models:
    p = m["id"].split("/")[0] if "/" in m["id"] else m["id"]
    pools.setdefault(p, []).append(m["id"])

# 每池抽样
samples = []
for pool, ids in pools.items():
    samples.extend(ids[:SAMPLE_PER_POOL])  # 取每池前 N 个
print(f"目录 {len(models)} 个，分 {len(pools)} 池，抽样 {len(samples)} 个测试中...")

# 并发测试抽样
results = {}
with ThreadPoolExecutor(max_workers=CONCURRENCY) as pool_exec:
    futures = {pool_exec.submit(test_one, mid): mid for mid in samples}
    for f in as_completed(futures):
        mid, ok, detail = f.result()
        results[mid] = (ok, detail)

# 按池汇总：池内抽样全可用 → 整池可用
pool_verdict = {}
for pool, ids in pools.items():
    sampled = [i for i in ids if i in results]
    if not sampled:
        pool_verdict[pool] = (False, "未抽样")
        continue
    ok_count = sum(1 for i in sampled if results[i][0])
    pool_verdict[pool] = (ok_count == len(sampled), f"{ok_count}/{len(sampled)} 可用")

# 整池可用 → 全部模型进白名单
usable = []
for pool, ids in pools.items():
    ok, detail = pool_verdict[pool]
    if ok:
        usable.extend(ids)  # 整池可用全部加入
    else:
        print(f"  池 {pool}: 不可用（{detail}）")

print(f"\n可用池模型合计: {len(usable)}")
# 输出白名单
with open("/d/Programs/AIReverseProxy/omnirouteproxy/usable-models.json", "w", encoding="utf-8") as fp:
    json.dump(usable, fp, ensure_ascii=False, indent=2)
print("白名单已写入 omnirouteproxy/usable-models.json")
print("\n池结论:")
for pool, (ok, detail) in pool_verdict.items():
    print(f"  {pool}: {'可用' if ok else '不可用'} ({detail})")
