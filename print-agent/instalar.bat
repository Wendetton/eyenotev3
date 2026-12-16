@echo off
setlocal
cd /d "%~dp0"
echo === Instalador do agente de impressao do eyenote ===
echo.
where node >nul 2>nul
if errorlevel 1 goto nonode
echo Instalando dependencias (pode levar alguns minutos)...
call npm install --omit=dev --no-audit --no-fund
if errorlevel 1 goto npmfail
if exist config.json goto startup
echo.
set /p SITE=Endereco do site do eyenote (ex: https://meusite.com.br): 
> config.json echo {"siteUrl": "%SITE%", "printer": "", "maxAgeSeconds": 120}
:startup
set "STARTUP=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
> "%STARTUP%\eyenote-impressao.vbs" echo CreateObject("WScript.Shell").Run """%~dp0iniciar.bat""", 0, False
wscript "%STARTUP%\eyenote-impressao.vbs"
echo.
echo Pronto. O agente ja esta rodando e vai abrir sozinho sempre que o Windows ligar.
echo As receitas saem na impressora padrao do Windows.
echo Se algo der errado, veja o arquivo agent.log nesta pasta.
pause
exit /b 0
:nonode
echo Node.js nao encontrado. Instale a versao LTS em https://nodejs.org e rode este instalador de novo.
pause
exit /b 1
:npmfail
echo Falha ao instalar as dependencias. Confira a internet e rode de novo.
pause
exit /b 1
