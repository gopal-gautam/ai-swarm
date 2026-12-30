@echo off
rem AI Swarm launcher. Double-click to start, or run with flags: ai-swarm.bat --dev
setlocal
cd /d "%~dp0"

set "ELECTRON=node_modules\electron\dist\electron.exe"

if not exist "%ELECTRON%" (
  where npm >nul 2>&1
  if errorlevel 1 (
    echo.
    echo Node.js was not found on PATH.
    echo Install it from https://nodejs.org and run this file again.
    echo.
    pause
    exit /b 1
  )
  echo Installing dependencies - first run only, this takes a minute...
  call npm install
)

if not exist "%ELECTRON%" (
  echo.
  echo Setup did not finish. Run "npm install" in this folder to see the error.
  echo.
  pause
  exit /b 1
)

rem start + exit so the console window closes and the app keeps running.
start "AI Swarm" "%ELECTRON%" "." %*
exit /b 0
