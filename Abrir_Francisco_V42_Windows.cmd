@echo off
cd /d "%~dp0"
where py >nul 2>nul
if errorlevel 1 (
  echo Instala Python 3.11 ou superior em https://www.python.org/downloads/ e repete.
  pause
  exit /b 1
)
start "Francisco V4.2 - servidor privado" cmd /k py -3 server.py
timeout /t 2 /nobreak >nul
start "" "http://localhost:8765"
echo O servidor precisa de permanecer aberto. Este modo e apenas local.
pause
