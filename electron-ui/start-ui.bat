@echo off
REM 关闭命令回显
set "ELECTRON_RUN_AS_NODE="
REM 清除可能继承的 Node 模式环境变量
set "UI_EXE=%~dp0..\electron\electron.exe"
if not exist "%UI_EXE%" set "UI_EXE=%~dp0..\..\electron\electron.exe"
REM 优先使用项目内 Electron，其次使用项目旁的 Electron
start "" "%UI_EXE%" --disable-gpu "%~dp0."
REM 用相对路径启动当前图形界面目录并禁用 GPU

