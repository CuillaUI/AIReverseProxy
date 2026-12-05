@echo off
rem Register Loomy models into WorkBuddy. Keep this file pure ASCII for cmd.exe compatibility.
cd /d "%~dp0"
title Register Loomy models
python register_models.py register
echo.
echo Done. Restart WorkBuddy or refresh the model dropdown.
pause
