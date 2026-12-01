@echo off
rem Lets phones on your home Wi-Fi reach the app. Right-click this file, Run as administrator, once.
netsh advfirewall firewall add rule name="New House Ledger" dir=in action=allow protocol=TCP localport=8080 profile=private
echo.
echo Done. Make sure your Wi-Fi is set to a Private network in Windows settings.
pause
