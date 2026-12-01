@echo off
title Update New House Ledger
cd /d "%~dp0"
git pull
call npm install --no-audit --no-fund
call npm run build
echo.
echo   Updated. Close the New House window and open it again.
pause
