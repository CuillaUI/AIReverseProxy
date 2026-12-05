# -*- coding: utf-8 -*-  # 声明 UTF-8 编码，保证中文注释与显示名可读
# localmodels 桥接的注册入口：只负责定位本模块目录并调用通用注册引擎。
# 引擎读取 config.json 的 gateways 数组，逐个网关（Strata 47831 / Maya 8080）注册与卸载。
import sys  # 导入系统模块，用于拼接入口路径
from pathlib import Path  # 导入路径类，用于解析模块目录

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "relaylib"))  # 把通用引擎目录加入导入路径
import register_engine  # 导入通用注册引擎

if __name__ == "__main__":  # 仅作为脚本运行时执行
    register_engine.main(Path(__file__).resolve().parent)  # 把本模块目录交给引擎，引擎据此读 config.json
