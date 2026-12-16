@echo off
chcp 65001 >nul
title Вольт — сервер магазина
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js не найден. Устанавливаю Node.js LTS через winget...
  winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
  set "PATH=%PATH%;%ProgramFiles%\nodejs"
)

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo Не удалось найти Node.js. Установите его с https://nodejs.org и запустите этот файл ещё раз.
  pause
  exit /b 1
)

echo Node.js:
node -v

rem Если старая версия сервера уже запущена на порту 3000 — останавливаем её
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":3000 " ^| findstr LISTENING') do (
  echo Останавливаю старый сервер ^(PID %%a^)...
  taskkill /PID %%a /F >nul 2>nul
)

echo Проверяю пакеты проекта...
call npm install --no-audit --no-fund

echo.
echo Сайт откроется по адресу http://localhost:3000
echo Чтобы остановить сервер, закройте это окно или нажмите Ctrl+C.
echo.
start "" http://localhost:3000
call npm start
pause
