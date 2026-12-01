@echo off
title Update Mesh
cd /d "%~dp0"
git pull
call npm install --no-audit --no-fund
call npm run build
echo.
echo   Updated. Close the Mesh window and open it again.
pause
