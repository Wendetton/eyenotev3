@echo off
cd /d "%~dp0"
if not exist teste.ps1 goto naoextraido
powershell -NoProfile -STA -ExecutionPolicy Bypass -File "%~dp0teste.ps1"
echo.
pause
exit /b 0
:naoextraido
echo Extraia o ZIP para uma pasta antes de abrir o testar.bat.
pause
exit /b 1
