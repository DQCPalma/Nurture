@echo off
cd /d "%~dp0"
where py >nul 2>nul
if errorlevel 1 (
 echo Python 3.11+ necessario. Instala em https://www.python.org/downloads/
 pause
 exit /b 1
)
start "Nurture V4.3.1 - teste local" cmd /k "set FRANCISCO_SINGLE_FAMILY=1&& py -3 server.py"
timeout /t 2 /nobreak >nul
start "" "http://localhost:8765"
