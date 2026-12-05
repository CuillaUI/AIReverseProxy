@echo off
rem Start loomy-bridge gateway in foreground. Keep this file pure ASCII for cmd.exe compatibility.
cd /d "%~dp0"
title loomy-bridge gateway
echo Starting loomy-bridge gateway...
echo Press Ctrl+C to stop.
python bridge.py
echo.
echo Gateway exited.
pause
