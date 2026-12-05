@echo off & REM 关闭命令回显，避免窗口刷屏
cd /D "%~dp0" & REM 切换到本模块目录，保证相对路径正确
workbuddy.exe & REM 前台启动 WorkBuddy 多账号网关（Go 单文件），按 Ctrl+C 停止
pause & REM 异常退出时停留窗口，方便查看错误信息
