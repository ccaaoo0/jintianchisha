@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"

set "NODE_EXE="
where node >nul 2>nul
if not errorlevel 1 set "NODE_EXE=node"
if not defined NODE_EXE if exist "%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe" set "NODE_EXE=%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
if not defined NODE_EXE (
  echo Node.js 18+ was not found.
  echo Please install Node.js, or run server.js with the Node.js bundled in DeepSeek Harness.
  pause
  exit /b 1
)

if not exist "data" mkdir "data"
echo.
echo   今天吃啥 is starting...
echo   Local:   http://127.0.0.1:4317
echo   Same Wi-Fi roommates: use the LAN URL printed below.
echo   Press Ctrl+C in this window to stop the server.
echo.
start "" /min powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 1; Start-Process 'http://127.0.0.1:4317'"
"%NODE_EXE%" server.js
pause
