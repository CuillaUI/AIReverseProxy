@echo off & REM 关闭命令回显，避免窗口刷屏
cd /D "%~dp0" & REM 切换到本模块目录，保证相对路径正确
python register_models.py %* & REM 透传参数调用注册脚本（register / uninstall / list）
pause & REM 执行完成后停留窗口，方便查看结果
