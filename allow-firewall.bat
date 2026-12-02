@echo off
rem Lets phones on your home Wi-Fi open Mesh. Double-click it and click Yes when Windows asks.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\firewall.ps1"
pause
