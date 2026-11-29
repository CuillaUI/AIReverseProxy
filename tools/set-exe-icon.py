import ctypes # 引入 Windows API 调用模块
import struct # 引入二进制结构解析模块
from pathlib import Path # 引入路径处理模块
RT_ICON = 3 # 定义图标资源类型常量
RT_GROUP_ICON = 14 # 定义图标组资源类型常量
LANG_CHINESE_SIMPLIFIED = 0x0404 # 定义简体中文资源语言
LANG_ENGLISH_US = 0x0409 # 定义英文资源语言
kernel32 = ctypes.WinDLL('kernel32', use_last_error=True) # 加载 Windows 内核动态库
kernel32.BeginUpdateResourceW.argtypes = [ctypes.c_wchar_p, ctypes.c_int] # 声明资源更新开始函数的参数
kernel32.BeginUpdateResourceW.restype = ctypes.c_void_p # 声明资源更新开始函数的返回值
kernel32.UpdateResourceW.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_ushort, ctypes.c_void_p, ctypes.c_uint] # 声明资源更新函数的参数
kernel32.UpdateResourceW.restype = ctypes.c_int # 声明资源更新函数的返回值
kernel32.EndUpdateResourceW.argtypes = [ctypes.c_void_p, ctypes.c_int] # 声明资源更新结束函数的参数
kernel32.EndUpdateResourceW.restype = ctypes.c_int # 声明资源更新结束函数的返回值
def resource_id(value): # 定义把整数转换为 Windows 资源标识的函数
    return ctypes.cast(ctypes.c_void_p(value), ctypes.c_void_p) # 返回整数资源标识指针
def read_ico(path): # 定义读取 ICO 文件内容的函数
    data = Path(path).read_bytes() # 读取 ICO 原始字节
    count = struct.unpack_from('<H', data, 4)[0] # 读取图标数量
    icons = [] # 初始化图标列表
    for i in range(count): # 遍历所有图标尺寸
        width, height, colors, reserved, planes, bits, size, offset = struct.unpack_from('<BBBBHHII', data, 6 + 16 * i) # 解析图标目录项
        icons.append((width, height, colors, planes, bits, data[offset:offset + size])) # 保存图标图像数据
    return icons # 返回图标列表
def build_group(icons): # 定义构造图标组资源的函数
    group = struct.pack('<HHH', 0, 1, len(icons)) # 写入图标组文件头
    for index, (width, height, colors, planes, bits, data) in enumerate(icons, start=1): # 遍历图标并生成目录项
        group += struct.pack('<BBBBHHIH', width, height, colors, 0, planes, bits, len(data), index) # 写入图标组目录项
    return group # 返回图标组资源字节
def set_icon(exe_path, ico_path): # 定义替换 exe 图标资源的函数
    icons = read_ico(ico_path) # 读取 ICO 资源
    if not icons: raise RuntimeError('ICO 文件没有图标数据') # 空图标时抛出异常
    handle = kernel32.BeginUpdateResourceW(str(exe_path), 0) # 开始更新 exe 资源
    if not handle: raise ctypes.WinError(ctypes.get_last_error()) # 更新失败时抛出异常
    for index, icon in enumerate(icons, start=1): # 遍历并替换每个图标资源
        data = icon[5] # 取得图标字节数据
        buffer = ctypes.create_string_buffer(data) # 创建可被 Windows API 使用的缓冲区
        for lang in (LANG_CHINESE_SIMPLIFIED, LANG_ENGLISH_US, 0): # 尝试更新常见语言资源
            ok = kernel32.UpdateResourceW(handle, resource_id(RT_ICON), resource_id(index), lang, buffer, len(data)) # 更新图标资源
            if not ok and lang == 0: raise ctypes.WinError(ctypes.get_last_error()) # 默认语言也失败时抛出异常
    group = build_group(icons) # 构造图标组资源
    group_buffer = ctypes.create_string_buffer(group) # 创建图标组缓冲区
    for lang in (LANG_CHINESE_SIMPLIFIED, LANG_ENGLISH_US, 0): # 尝试更新常见语言资源
        ok = kernel32.UpdateResourceW(handle, resource_id(RT_GROUP_ICON), resource_id(1), lang, group_buffer, len(group)) # 更新图标组资源
        if not ok and lang == 0: raise ctypes.WinError(ctypes.get_last_error()) # 默认语言也失败时抛出异常
    if not kernel32.EndUpdateResourceW(handle, 0): raise ctypes.WinError(ctypes.get_last_error()) # 结束更新并提交修改
if __name__ == '__main__': # 定义脚本入口
    import sys # 引入命令行参数模块
    if len(sys.argv) != 3: raise SystemExit('用法：set-exe-icon.py <exe路径> <ico路径>') # 参数不正确时退出
    set_icon(sys.argv[1], sys.argv[2]) # 替换 exe 图标
    print('exe 图标已更新：' + sys.argv[1]) # 输出结果
