@echo off
title Mesh (New House) - keep this window open
cd /d "%~dp0"
echo.
echo   Mesh - New House
echo   ----------------
where node >nul 2>nul
if errorlevel 1 (
  echo   Node.js is not installed. Installing it now, say Yes if Windows asks...
  winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
  echo.
  echo   Node.js is installed. Close this window and double-click "New House" again.
  pause
  exit /b
)
if not exist config.json copy config.example.json config.json >nul
if not exist node_modules\vite (
  echo   First run: installing, about 1 minute...
  call npm install --no-audit --no-fund
  if errorlevel 1 ( echo   Install failed. Check your internet and try again. & pause & exit /b 1 )
  call npm run build
  if errorlevel 1 ( pause & exit /b 1 )
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\shortcut.ps1"
)
set BUILD=
set BUILT=
set /p BUILD=<scripts\build-id.txt
if exist client\dist\build-id.txt set /p BUILT=<client\dist\build-id.txt
if not "%BUILD%"=="%BUILT%" (
  echo   Updating the app screens...
  call npm install --no-audit --no-fund >nul
  call npm run build
  if errorlevel 1 ( pause & exit /b 1 )
  copy /y scripts\build-id.txt client\dist\build-id.txt >nul
)
start "" /b cmd /c "timeout /t 3 /nobreak >nul & start http://localhost:8080"
node --experimental-strip-types --disable-warning=ExperimentalWarning server\index.ts
pause
