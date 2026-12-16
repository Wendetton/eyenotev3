@echo off
rem Mantem o agente de impressao rodando; se ele cair, abre de novo.
cd /d "%~dp0"
:loop
node agent.mjs >> agent.log 2>&1
ping -n 4 127.0.0.1 >nul
goto loop
