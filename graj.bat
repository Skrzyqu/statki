@echo off
cd /d "%~dp0"
title Statki
where node >nul 2>nul
if errorlevel 1 (
  echo Brakuje Node.js. Zainstaluj wersje LTS z https://nodejs.org i uruchom ten plik ponownie.
  pause
  exit /b 1
)
if not exist node_modules\ws call npm install --no-fund --no-audit
chcp 65001 >nul
start "" http://localhost:3001
node start.js
pause
