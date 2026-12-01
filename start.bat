@echo off
title New House Ledger
cd /d "%~dp0"
if not exist config.json (
  echo config.json is missing. Copy config.example.json to config.json first. See README.md
  pause
  exit /b 1
)
if not exist node_modules (
  echo First run: installing, this takes a minute...
  call npm install || (pause & exit /b 1)
)
if not exist client\dist\index.html call npm run build
node --experimental-strip-types --disable-warning=ExperimentalWarning server\index.ts
pause
