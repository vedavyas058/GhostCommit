@echo off
setlocal
cd /d "%~dp0"
set "GCPY="
if exist ".runtime\python.txt" set /p GCPY=<".runtime\python.txt"
if not exist "%GCPY%" set "GCPY=python"
"%GCPY%" -X utf8 launcher.py
if errorlevel 1 pause
