@echo off
cd /d "%~dp0"
echo Starting NEXORA Creative Hub on http://localhost:8080 ...
powershell -NoProfile -ExecutionPolicy Bypass -File "platform\server.ps1" -Port 8080
