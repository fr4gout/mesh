# Mesh - one-command setup for Windows (PowerShell).
#   irm https://raw.githubusercontent.com/fr4gout/mesh/main/install.ps1 | iex
# Run it again any time to update. Your config.json, google-key.json and data\ are never touched.
$ErrorActionPreference = 'Stop'
$Repo = 'https://github.com/fr4gout/mesh.git'
$Dir  = if ($env:MESH_DIR) { $env:MESH_DIR } else { Join-Path $HOME 'mesh' }

function Say($m)  { Write-Host "`n  > $m" -ForegroundColor Green }
function Fail($m) { Write-Host "`n  x $m" -ForegroundColor Red; throw $m }
function Refresh-Path { $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User') }
function Node-Ok {
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) { return $false }
  $v = (& node -p "process.versions.node").Split('.')
  return ([int]$v[0] -gt 22) -or ([int]$v[0] -eq 22 -and [int]$v[1] -ge 13)
}

Write-Host "`n  Mesh - New House setup" -ForegroundColor Cyan

if (-not (Node-Ok)) {
  Say 'Installing Node.js (say Yes if Windows asks)...'
  winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
  Refresh-Path
  if (-not (Node-Ok)) { Fail 'Node.js 22.13 or newer is needed. Install it from https://nodejs.org and run this again.' }
}
if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
  Say 'Installing Git...'
  winget install -e --id Git.Git --accept-package-agreements --accept-source-agreements
  Refresh-Path
  if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Fail 'Git is needed. Install it from https://git-scm.com and run this again.' }
}

# Already inside a Mesh folder? Use it. Otherwise download or update ~\mesh.
$here = if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }
if (Test-Path (Join-Path $here 'server\index.ts')) { $Dir = $here }
elseif (Test-Path (Join-Path $Dir '.git')) { Say "Updating $Dir" }
else { Say "Downloading Mesh to $Dir (sign in to GitHub if asked)"; git clone $Repo $Dir; if ($LASTEXITCODE) { Fail 'Download failed. Check you can open github.com/fr4gout/mesh.' } }
Set-Location $Dir
if (Test-Path .git) {
  Say 'Getting the newest version...'
  git pull --ff-only
  if ($LASTEXITCODE) { Fail 'Could not update. If you changed files in this folder, undo those changes (git checkout .) and run this again.' }
}

if (-not (Test-Path config.json)) { Copy-Item config.example.json config.json }
$port = 8080; try { $c = Get-Content config.json -Raw | ConvertFrom-Json; if ($c.port) { $port = [int]$c.port } } catch {}

# Stop a running Mesh so the new version can start cleanly.
$running = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique
foreach ($id in $running) { $p = Get-Process -Id $id -ErrorAction SilentlyContinue; if ($p -and $p.ProcessName -eq 'node') { Say 'Stopping the running Mesh...'; Stop-Process -Id $id -Force } }

Say 'Installing packages (about a minute)...'
npm.cmd install --no-audit --no-fund; if ($LASTEXITCODE) { Fail 'npm install failed. Check your internet.' }
Say 'Building the app...'
npm.cmd run build; if ($LASTEXITCODE) { Fail 'Build failed.' }
Copy-Item scripts\build-id.txt client\dist\build-id.txt -Force

Say 'Making shortcuts...'
try { & powershell -NoProfile -ExecutionPolicy Bypass -File scripts\shortcut.ps1 } catch {}
if (-not (Get-NetFirewallRule -DisplayName "Mesh $port" -ErrorAction SilentlyContinue)) {
  Say 'Opening the firewall so phones can connect...'
  & powershell -NoProfile -ExecutionPolicy Bypass -File scripts\firewall.ps1 -Port $port
}

Say "Done. Mesh is in $Dir"
Write-Host '    Open it any time with the "Mesh" shortcut on your Desktop or in the Start menu.'
Write-Host '    To update later, run the same install command again, or Start menu > Mesh > Update Mesh.'
Say 'Starting Mesh...'
Start-Process -FilePath (Join-Path $Dir 'New House.bat') -WorkingDirectory $Dir -WindowStyle Minimized
