# Lets phones and other devices on your home network open Mesh.
# Asks Windows for permission once (UAC "Yes"), then adds two inbound firewall rules and
# removes any old rule that blocks Node.js (made when someone clicked Cancel on the Windows popup).
param([int]$Port = 0)
$root = Split-Path -Parent $PSScriptRoot
if ($Port -eq 0) {
  $Port = 8080
  foreach ($f in 'config.json', 'config.example.json') {
    $p = Join-Path $root $f
    if (Test-Path $p) { try { $c = Get-Content $p -Raw | ConvertFrom-Json; if ($c.port) { $Port = [int]$c.port }; break } catch {} }
  }
}
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) {
  Write-Host '  Windows will ask for permission to open the firewall for Mesh. Click Yes.'
  try { Start-Process powershell -Verb RunAs -Wait -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"", '-Port', $Port }
  catch { Write-Host '  Skipped. Run allow-firewall.bat later so phones can connect.' -ForegroundColor Yellow }
  exit
}
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
Get-NetFirewallRule -DisplayName 'Mesh*' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
Get-NetFirewallRule -DisplayName 'New House Ledger' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName "Mesh $Port" -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Port -Profile Private,Domain | Out-Null
if ($node) { New-NetFirewallRule -DisplayName 'Mesh Node' -Direction Inbound -Action Allow -Program $node -Profile Private,Domain | Out-Null }
Get-NetFirewallRule -Direction Inbound -Action Block -ErrorAction SilentlyContinue | Where-Object DisplayName -like '*Node.js*' | Remove-NetFirewallRule
$public = Get-NetConnectionProfile | Where-Object { $_.NetworkCategory -eq 'Public' -and $_.InterfaceAlias -notmatch 'VPN|Radmin|ZeroTier|Tailscale|Hamachi|vEthernet|VirtualBox|VMware' }
foreach ($n in $public) { Set-NetConnectionProfile -InterfaceIndex $n.InterfaceIndex -NetworkCategory Private; Write-Host "  Set '$($n.Name)' to a Private (home) network." }
Write-Host "  Firewall ready: phones on your home Wi-Fi can open Mesh on port $Port." -ForegroundColor Green
Start-Sleep -Seconds 2
