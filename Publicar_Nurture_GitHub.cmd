@echo off
cd /d "%~dp0"
where git >nul 2>nul || (echo Instala Git for Windows primeiro.& pause & exit /b 1)
echo Este script publica apenas o commit e tag preparados para Nurture.
echo Confirma que criaste DQCPalma/Nurture como repositorio PRIVADO e vazio.
echo Nao uses este script numa pasta com dados de utilizadores adicionados aos commits.
choice /M "Confirmas que o destino e privado e vazio"
if errorlevel 2 exit /b 1
git push -u origin main || (pause & exit /b 1)
git push origin v4.3.1 || (pause & exit /b 1)
echo Publicacao concluida. Confirma a visibilidade no GitHub.
pause
