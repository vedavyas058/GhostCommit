@echo off
setlocal
set "GCPY="
if exist "%~dp0.runtime\python.txt" set /p GCPY=<"%~dp0.runtime\python.txt"
if not exist "%GCPY%" set "GCPY=python"
"%GCPY%" -X utf8 "%~dp0ghostcommit.py" %*
exit /b %errorlevel%
