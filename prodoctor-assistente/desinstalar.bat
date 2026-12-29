@echo off
cd /d "%~dp0"
if not exist instalar.ps1 goto naoextraido
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0instalar.ps1" -Remover
echo.
pause
exit /b 0
:naoextraido
echo Extraia o ZIP para uma pasta antes de abrir este arquivo.
pause
exit /b 1
