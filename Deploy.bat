@echo off
rem One-command deploy to the Azure VM. First time: Deploy azureuser@YOUR_VM_IP   Later: Deploy
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy\deploy.ps1" %*
