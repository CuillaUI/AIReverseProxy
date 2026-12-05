# -*- coding: utf-8 -*-  # 声明源码编码为 UTF-8，保证中文注释可读
# Anthropic Messages 协议 ↔ OpenAI Chat Completions 协议双向转换器。
# 目的：让 Claude Code 等只认 /v1/messages 的客户端也能使用本网关，而无需改动网关核心逻辑。

import json  # 导入 JSON 模块，用于构造 SSE 事件数据
import time  # 导入时间模块，用于生成事件序号与时间字段

NEW_LINE = "\n\n"  # SSE 事件分隔符合常量


def blocks_to_text(content):  # 把 Anthropic 的 content 块列表拼接成纯文本
    if isinstance(content, str):  # 内容本身是字符串时
        return content  # 直接返回
    if not isinstance(content, list):  # 非列表非字符串
        return ""  # 返回空串
    parts = []  # 初始化文本片段列表
    for block in content:  # 遍历内容块
        if not isinstance(block, dict):  # 非字典块跳过
            continue  # 继续下一个
        kind = block.get("type", "")  # 取出块类型
        if kind == "text":  # 文本块
            parts.append(str(block.get("text", "")))  # 追加文本
        elif kind == "tool_result":  # 工具结果块
            value = block.get("content", "")  # 取出工具结果内容
            parts.append(value if isinstance(value, str) else json.dumps(value, ensure_ascii=False))  # 转成字符串追加
    return "".join(parts)  # 返回拼接后的文本


def to_openai(req):  # 把 Anthropic 请求转换成 OpenAI 请求体，返回 (转换后的请求, 是否有效)
    if not isinstance(req, dict):  # 请求不是字典
        return None, False  # 返回无效标记
    messages = []  # 初始化 OpenAI 消息列表
    system = req.get("system", "")  # 取出顶层 system 提示词
    if system:  # system 非空时先加入一条系统消息
        messages.append({"role": "system", "content": blocks_to_text(system)})  # 追加系统消息
    tools = []  # 初始化工具列表
    for tool in req.get("tools", []) or []:  # 遍历 Anthropic 工具定义
        if not isinstance(tool, dict):  # 非字典跳过
            continue  # 继续下一个
        tools.append({  # 转换成 OpenAI 工具格式
            "type": "function",  # OpenAI 固定工具类型
            "function": {  # 函数定义
                "name": tool.get("name", ""),  # 工具名
                "description": tool.get("description", ""),  # 工具描述
                "parameters": tool.get("input_schema", {"type": "object", "properties": {}}),  # 参数 schema
            }  # 函数定义结束
        })  # 工具转换结束
    for msg in req.get("messages", []) or []:  # 遍历 Anthropic 消息
        if not isinstance(msg, dict):  # 非字典跳过
            continue  # 继续下一个
        role = msg.get("role", "user")  # 取出角色
        content = msg.get("content", "")  # 取出内容
        if role == "assistant":  # 助手消息
            text = blocks_to_text(content)  # 提取文本
            tool_calls = []  # 初始化工具调用列表
            if isinstance(content, list):  # 内容为块列表时
                for block in content:  # 遍历块
                    if isinstance(block, dict) and block.get("type") == "tool_use":  # 工具使用块
                        tool_calls.append({  # 转换成 OpenAI 工具调用格式
                            "id": block.get("id", ""),  # 工具调用 ID
                            "type": "function",  # 固定类型
                            "function": {  # 函数信息
                                "name": block.get("name", ""),  # 函数名
                                "arguments": json.dumps(block.get("input", {}), ensure_ascii=False),  # 参数转 JSON 串
                            }  # 函数信息结束
                        })  # 工具调用转换结束
            item = {"role": "assistant", "content": text}  # 构造助手消息
            if tool_calls:  # 存在工具调用时
                item["tool_calls"] = tool_calls  # 附加工具调用
            messages.append(item)  # 追加助手消息
        elif role == "user" and isinstance(content, list) and any(  # 用户消息且含工具结果块
            isinstance(b, dict) and b.get("type") == "tool_result" for b in content  # 检测工具结果块
        ):  # 工具结果消息判断结束
            for block in content:  # 遍历块
                if isinstance(block, dict) and block.get("type") == "tool_result":  # 工具结果块
                    value = block.get("content", "")  # 取出结果内容
                    messages.append({  # 转换成 OpenAI 工具消息
                        "role": "tool",  # 固定角色
                        "tool_call_id": block.get("tool_use_id", ""),  # 关联的工具调用 ID
                        "content": value if isinstance(value, str) else json.dumps(value, ensure_ascii=False),  # 结果文本
                    })  # 工具消息结束
        else:  # 普通用户消息
            messages.append({"role": "user", "content": blocks_to_text(content)})  # 追加用户消息
    out = {  # 构造 OpenAI 请求体
        "model": req.get("model", ""),  # 模型名
        "messages": messages,  # 消息列表
        "stream": bool(req.get("stream", False)),  # 流式标记
    }  # 请求体构造结束
    if tools:  # 有工具定义时
        out["tools"] = tools  # 附加工具列表
    if req.get("max_tokens"):  # 有最大输出长度时
        out["max_tokens"] = req["max_tokens"]  # 透传输出上限
    thinking = req.get("thinking", {})  # 取出思考配置
    if isinstance(thinking, dict) and thinking.get("type") == "enabled":  # 显式启用思考
        out["reasoning_effort"] = "medium"  # 映射到中等思考强度
    return out, True  # 返回转换结果


def estimate_tokens(text):  # 粗略估算 token 数，用于 Anthropic 流式末尾的 usage 字段
    if not text:  # 空文本
        return 0  # 返回零
    return max(1, len(text) // 3)  # 中文按约 3 字符一个 token 粗算


class StreamTranslator:  # OpenAI SSE 流 → Anthropic SSE 流的增量转换器
    def __init__(self, model):  # 构造函数接收模型名
        self.model = model  # 保存模型名
        self.seq = 0  # SSE 事件序号
        self.text = ""  # 累积正文，用于估算输出 token
        self.tool_index = 0  # 工具调用块序号
        self.opened = False  # 文本块是否已开始
        self.finished = False  # 是否已结束

    def _event(self, name, data):  # 生成一个 Anthropic SSE 事件字符串
        self.seq += 1  # 序号递增
        return "event: " + name + NEW_LINE + "data: " + json.dumps(data, ensure_ascii=False) + NEW_LINE  # 返回事件文本

    def start(self):  # 生成流开始事件序列
        parts = [  # 事件列表
            self._event("message_start", {  # 消息开始事件
                "type": "message_start",  # 事件类型
                "message": {  # 消息对象
                    "id": "msg-" + str(int(time.time() * 1000)),  # 生成消息 ID
                    "type": "message",  # 固定类型
                    "role": "assistant",  # 固定角色
                    "model": self.model,  # 模型名
                    "content": [],  # 初始内容为空
                    "stop_reason": None,  # 停止原因未知
                    "stop_sequence": None,  # 停止序列未知
                    "usage": {"input_tokens": 0, "output_tokens": 0},  # 初始用量
                }  # 消息对象结束
            }),  # 消息开始事件结束
            self._event("content_block_start", {  # 文本块开始事件
                "type": "content_block_start",  # 事件类型
                "index": 0,  # 块序号
                "content_block": {"type": "text", "text": ""},  # 空文本块
            }),  # 文本块开始事件结束
            self._event("ping", {"type": "ping"}),  # ping 事件，部分客户端需要
        ]  # 事件列表结束
        self.opened = True  # 标记文本块已打开
        return "".join(parts)  # 拼接返回

    def feed(self, obj):  # 把一个 OpenAI chunk 转换成若干 Anthropic 事件，返回事件字符串
        if not isinstance(obj, dict):  # 非字典对象忽略
            return ""  # 返回空串
        choices = obj.get("choices") or []  # 取出 choices 列表
        out = []  # 初始化输出事件列表
        for choice in choices:  # 遍历 choices
            if not isinstance(choice, dict):  # 非字典跳过
                continue  # 继续下一个
            delta = choice.get("delta") or {}  # 取出增量
            if isinstance(delta.get("reasoning_content"), str) and delta["reasoning_content"]:  # 思考链增量
                pass  # Anthropic 标准 thinking 块较复杂，这里静默丢弃思考链，只输出正文
            if isinstance(delta.get("content"), str) and delta["content"]:  # 正文增量
                text = delta["content"]  # 取出文本
                self.text += text  # 累积正文
                out.append(self._event("content_block_delta", {  # 文本增量事件
                    "type": "content_block_delta",  # 事件类型
                    "index": 0,  # 块序号
                    "delta": {"type": "text_delta", "text": text},  # 文本增量
                }))  # 事件结束
            for call in delta.get("tool_calls") or []:  # 遍历工具调用增量
                if not isinstance(call, dict):  # 非字典跳过
                    continue  # 继续下一个
                fn = call.get("function") or {}  # 取出函数信息
                index = int(call.get("index", self.tool_index))  # 工具调用序号
                if index >= self.tool_index:  # 新工具调用开始
                    self.tool_index = index + 1  # 更新序号
                    out.append(self._event("content_block_start", {  # 工具块开始事件
                        "type": "content_block_start",  # 事件类型
                        "index": index + 1,  # 块序号（文本块占 0）
                        "content_block": {  # 工具使用块
                            "type": "tool_use",  # 块类型
                            "id": call.get("id", ""),  # 工具调用 ID
                            "name": fn.get("name", ""),  # 工具名
                            "input": {},  # 初始输入
                        }  # 工具使用块结束
                    }))  # 事件结束
                if fn.get("arguments"):  # 参数增量
                    out.append(self._event("content_block_delta", {  # 参数增量事件
                        "type": "content_block_delta",  # 事件类型
                        "index": index + 1,  # 块序号
                        "delta": {"type": "input_json_delta", "partial_json": fn["arguments"]},  # 参数片段
                    }))  # 事件结束
            if choice.get("finish_reason"):  # 存在停止原因
                self.finished = True  # 标记结束
                reason = "tool_use" if choice["finish_reason"] == "tool_calls" else "end_turn"  # 映射停止原因
                out.append(self._event("content_block_stop", {"type": "content_block_stop", "index": 0}))  # 关闭文本块
                out.append(self._event("message_delta", {  # 消息增量事件
                    "type": "message_delta",  # 事件类型
                    "delta": {"stop_reason": reason, "stop_sequence": None},  # 停止信息
                    "usage": {"output_tokens": estimate_tokens(self.text)},  # 输出 token 估算
                }))  # 事件结束
        return "".join(out)  # 拼接返回

    def finish(self):  # 生成流结束事件序列
        parts = []  # 初始化事件列表
        if not self.finished:  # 上游未给出停止原因时补发
            parts.append(self._event("content_block_stop", {"type": "content_block_stop", "index": 0}))  # 关闭文本块
            parts.append(self._event("message_delta", {  # 消息增量事件
                "type": "message_delta",  # 事件类型
                "delta": {"stop_reason": "end_turn", "stop_sequence": None},  # 默认停止原因
                "usage": {"output_tokens": estimate_tokens(self.text)},  # 输出 token 估算
            }))  # 事件结束
        parts.append(self._event("message_stop", {"type": "message_stop"}))  # 消息结束事件
        return "".join(parts)  # 拼接返回

    def to_nonstream(self, obj):  # 把非流式 OpenAI 响应转换成 Anthropic 响应对象
        choices = obj.get("choices") or []  # 取出 choices
        choice = choices[0] if choices else {}  # 取第一个 choice
        msg = choice.get("message") or {}  # 取出消息
        text = msg.get("content") or ""  # 取出正文
        content = []  # 初始化内容块列表
        if text:  # 正文非空
            content.append({"type": "text", "text": text})  # 追加文本块
        for call in msg.get("tool_calls") or []:  # 遍历工具调用
            fn = call.get("function") or {}  # 取出函数信息
            try:  # 尝试解析参数
                inp = json.loads(fn.get("arguments", "{}"))  # 参数 JSON 解析
            except (ValueError, TypeError):  # 解析失败
                inp = {}  # 置空参数
            content.append({  # 追加工具使用块
                "type": "tool_use",  # 块类型
                "id": call.get("id", ""),  # 调用 ID
                "name": fn.get("name", ""),  # 工具名
                "input": inp,  # 参数对象
            })  # 工具块结束
        usage = obj.get("usage") or {}  # 取出用量
        return {  # 返回 Anthropic 响应
            "id": "msg-" + str(int(time.time() * 1000)),  # 消息 ID
            "type": "message",  # 固定类型
            "role": "assistant",  # 固定角色
            "model": obj.get("model", self.model),  # 模型名
            "content": content,  # 内容块列表
            "stop_reason": "tool_use" if msg.get("tool_calls") else "end_turn",  # 停止原因
            "stop_sequence": None,  # 停止序列
            "usage": {  # 用量
                "input_tokens": usage.get("prompt_tokens", 0),  # 输入 token
                "output_tokens": usage.get("completion_tokens", estimate_tokens(text)),  # 输出 token
            }  # 用量结束
        }  # 响应结束
