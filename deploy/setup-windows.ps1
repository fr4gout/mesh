<#
  Mesh - server setup for a Windows Server VM (Azure). deploy.ps1 copies the app here and runs this.
  Safe to run again: updates the app, keeps config, Google key, data (logins, photos) and backups.

  Layout:  C:\Mesh\app      the code (replaced on every deploy)
           C:\Mesh\var      config.json, google-key.json, data\, backups\  (kept)
           C:\Mesh\bin      caddy.exe (HTTPS)
           C:\Mesh\logs     mesh.log, caddy.log
#>
param(
  [string]$Bundle = "$HOME\mesh-bundle.tgz",
  [string]$Domain = '',
  [switch]$PushData,
  [switch]$Tunnel,      # HTTPS comes from a Cloudflare Tunnel on this VM: no Caddy, no ports 80/443
  [switch]$Caddy        # switch back from tunnel mode to Caddy
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Base = 'C:\Mesh'; $App = "$Base\app"; $Var = "$Base\var"; $Bin = "$Base\bin"; $Logs = "$Base\logs"
$Conf = "$Var\config.json"
# Windows PowerShell 5.1 turns anything a program prints on stderr (even a warning) into a fatal
# error while ErrorActionPreference is Stop. Run programs through this; check $LASTEXITCODE instead.
function Run-Native([scriptblock]$Block) {
  $old = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  try { & $Block } finally { $ErrorActionPreference = $old }
}
function Say($t)  { Write-Host "`n  > $t" -ForegroundColor Green }
function Warn($t) { Write-Host "`n  ! $t" -ForegroundColor Yellow }
function Fail($t) { Write-Host "`n  x $t`n" -ForegroundColor Red; exit 1 }

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { Fail 'Log in with an administrator account (the VM admin user from the Azure portal).' }
if (-not (Test-Path $Bundle)) { Fail "No app bundle at $Bundle" }
$Bundle = (Resolve-Path $Bundle).Path
if (-not (Get-Command tar.exe -ErrorAction SilentlyContinue)) { Fail 'tar.exe is missing. Use Windows Server 2019 or newer.' }
New-Item -ItemType Directory -Force -Path $Base, $Var, "$Var\data", "$Var\backups", $Bin, $Logs | Out-Null
# Repair access on C:\Mesh\var before touching it (an earlier version could leave files nobody could open):
# Administrators own everything, the folder allows SYSTEM + Administrators, files inside inherit that.
Run-Native { & icacls.exe $Var /setowner '*S-1-5-32-544' /T /C /Q 2>&1 | Out-Null }
Run-Native { & icacls.exe $Var /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' /C /Q 2>&1 | Out-Null }
Run-Native { & icacls.exe "$Var\*" /reset /T /C /Q 2>&1 | Out-Null }
# HTTPS mode is remembered between deploys
if ($Caddy) { Remove-Item "$Var\tunnel" -ErrorAction SilentlyContinue }
if ($Tunnel) { Set-Content "$Var\tunnel" 'cloudflare' }
$UseTunnel = Test-Path "$Var\tunnel"

# ---------------------------------------------------------------- Node.js (private copy for Mesh)
# Mesh gets its own Node in C:\Mesh\runtime so a system-wide Node (used by other apps on this VM) is never touched.
$NodeDir = "$Base\runtime\node"
function Node-Ok {
  if (-not (Test-Path "$NodeDir\node.exe")) { return $false }
  $v = (Run-Native { & "$NodeDir\node.exe" -v }).TrimStart('v').Split('.')
  return ([int]$v[0] -gt 22) -or ([int]$v[0] -eq 22 -and [int]$v[1] -ge 13)
}
if (-not (Node-Ok)) {
  Say 'Downloading a private Node.js 22 for Mesh (first time only)...'
  $list = Invoke-RestMethod 'https://nodejs.org/dist/index.json'
  $ver = ($list | Where-Object { $_.version -like 'v22.*' -and $_.lts } | Select-Object -First 1).version
  if (-not $ver) { Fail 'Could not find Node.js 22 to download.' }
  $zip = "$env:TEMP\node-$ver-win-x64.zip"; $ex = "$env:TEMP\node-$ver-x"
  Invoke-WebRequest "https://nodejs.org/dist/$ver/node-$ver-win-x64.zip" -OutFile $zip -UseBasicParsing
  if (Test-Path $ex) { Remove-Item -Recurse -Force $ex }
  Expand-Archive $zip -DestinationPath $ex -Force
  if (Test-Path $NodeDir) { Remove-Item -Recurse -Force $NodeDir }
  New-Item -ItemType Directory -Force -Path (Split-Path $NodeDir) | Out-Null
  Move-Item (Get-ChildItem $ex -Directory | Select-Object -First 1).FullName $NodeDir
  Remove-Item -Recurse -Force $zip, $ex -ErrorAction SilentlyContinue
  if (-not (Node-Ok)) { Fail 'Node.js download failed.' }
}
$NodeExe = "$NodeDir\node.exe"
$NpmCmd = "$NodeDir\npm.cmd"
$env:Path = "$NodeDir;" + $env:Path   # only for this setup run (npm scripts call "node")

# ---------------------------------------------------------------- port (other apps on this VM may use 8080)
$Port = 0
if (Test-Path $Conf) { try { $Port = [int]((Get-Content $Conf -Raw | ConvertFrom-Json).port) } catch {} }
$mine = Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.ExecutablePath -like "$Base\*" } | ForEach-Object { $_.ProcessId }
$busy = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $mine -notcontains $_.OwningProcess } | ForEach-Object { $_.LocalPort }
if (-not $Port -or ($busy -contains $Port)) {
  $Port = (8080..8099 | Where-Object { $busy -notcontains $_ } | Select-Object -First 1)
  if (-not $Port) { Fail 'No free port between 8080 and 8099.' }
}
Write-Host "  Mesh will listen on 127.0.0.1:$Port (inside the VM only)."

# ---------------------------------------------------------------- Caddy (HTTPS)
if (-not $UseTunnel -and -not (Test-Path "$Bin\caddy.exe")) {
  Say 'Downloading Caddy (HTTPS)...'
  Invoke-WebRequest 'https://caddyserver.com/api/download?os=windows&arch=amd64' -OutFile "$Bin\caddy.exe" -UseBasicParsing
}

# ---------------------------------------------------------------- domain
if (-not $Domain -and (Test-Path "$Var\domain")) { $Domain = (Get-Content "$Var\domain" -Raw).Trim() }
if (-not $Domain) {
  $ip = ''
  try { $ip = (Invoke-RestMethod -Headers @{ Metadata = 'true' } -TimeoutSec 5 'http://169.254.169.254/metadata/instance/network/interface/0/ipv4/ipAddress/0/publicIpAddress?api-version=2021-02-01&format=text').Trim() } catch {}
  if (-not $ip) { try { $ip = (Invoke-RestMethod -TimeoutSec 8 'https://api.ipify.org').Trim() } catch {} }
  if (-not $ip) { Fail 'Could not find the public IP. Run deploy again with -Domain your.domain' }
  $Domain = ($ip -replace '\.', '-') + '.sslip.io'
}
Set-Content "$Var\domain" $Domain
$Url = "https://$Domain"

# ---------------------------------------------------------------- unpack + build
Say 'Unpacking the app...'
$Stage = Join-Path $env:TEMP "mesh-stage-$(Get-Random)"
New-Item -ItemType Directory -Path $Stage | Out-Null
Run-Native { & tar.exe -xzf $Bundle -C $Stage }
if ($LASTEXITCODE -ne 0) { Fail 'Could not unpack the bundle.' }
if (Test-Path "$App.new") { Remove-Item -Recurse -Force "$App.new" }
Move-Item "$Stage\app" "$App.new"
if ((Test-Path "$App\node_modules") -and -not (Test-Path "$App.new\node_modules")) {
  Run-Native { & robocopy.exe "$App\node_modules" "$App.new\node_modules" /E /NFL /NDL /NJH /NJS /NP | Out-Null }
}
Say 'Installing packages and building (1-3 minutes)...'
Push-Location "$App.new"
try {
  $verb = 'install'; if (Test-Path 'package-lock.json') { $verb = 'ci' }
  Run-Native { & $NpmCmd $verb --no-audit --no-fund --loglevel=error }
  if ($LASTEXITCODE -ne 0) { throw 'npm install failed' }
  Run-Native { & $NpmCmd run build --silent }
  if ($LASTEXITCODE -ne 0) { throw 'build failed' }
} catch { Pop-Location; Fail "Build failed ($_). The running app was not changed." }
Pop-Location

# ---------------------------------------------------------------- stop the old app
Say 'Stopping the old version...'
Stop-ScheduledTask -TaskName 'Mesh' -ErrorAction SilentlyContinue
# only Mesh's own node (it runs from C:\Mesh\runtime); other node apps on this VM are left alone
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.ExecutablePath -like "$Base\*" } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 2

# ---------------------------------------------------------------- config, key, data
$Up = "$Stage\upload"
$fromPc = "$Conf.from-pc"
if ((-not (Test-Path $Conf)) -or $PushData) { if (Test-Path "$Up\config.json") { Copy-Item "$Up\config.json" $fromPc -Force } }
if (-not (Test-Path $Conf)) { Set-Content $Conf '{}' }
$merge = @'
const fs = require("fs"), [conf, url, v, port] = process.argv.slice(2);
const cur = JSON.parse(fs.readFileSync(conf, "utf8").replace(/^\uFEFF/, "") || "{}");
let pc = {}; try { pc = JSON.parse(fs.readFileSync(conf + ".from-pc", "utf8").replace(/^\uFEFF/, "")); } catch {}
const out = { backupDays: 30, ...cur, ...(pc.sheetId ? { sheetId: pc.sheetId } : {}), ...(pc.backupDays ? { backupDays: pc.backupDays } : {}),
  port: Number(port), host: "127.0.0.1", trustProxy: true, publicUrl: url,
  dataDir: v + "\\data", keyFile: v + "\\google-key.json", backupDir: v + "\\backups" };
if (!out.sheetId) out.sheetId = "";
fs.writeFileSync(conf, JSON.stringify(out, null, 2));
'@
$mergeJs = "$env:TEMP\mesh-merge.js"; Set-Content $mergeJs $merge -Encoding ASCII
Run-Native { & $NodeExe $mergeJs $Conf $Url $Var $Port }
if ($LASTEXITCODE -ne 0) { Fail 'Could not write the config.' }
Remove-Item $mergeJs, $fromPc -ErrorAction SilentlyContinue

if ((Test-Path "$Up\google-key.json") -and ((-not (Test-Path "$Var\google-key.json")) -or $PushData)) {
  Copy-Item "$Up\google-key.json" "$Var\google-key.json" -Force; Say 'Google key copied from the PC.'
}
if ((Test-Path "$Up\data") -and ((-not (Test-Path "$Var\data\ledger.db")) -or $PushData)) {
  if (Test-Path "$Var\data\ledger.db") {
    $keep = "$Var\data.before-$(Get-Date -Format yyyyMMdd-HHmmss)"
    Move-Item "$Var\data" $keep; New-Item -ItemType Directory "$Var\data" | Out-Null
    Warn "Old server data kept in $keep"
  }
  Copy-Item "$Up\data\*" "$Var\data" -Recurse -Force
  Say 'Logins, photos and history copied from the PC.'
}
# only SYSTEM and Administrators may read the secrets
# the folder gets SYSTEM + Administrators only; everything inside inherits exactly that
Run-Native { & icacls.exe $Var /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' /Q | Out-Null }
Run-Native { & icacls.exe "$Var\*" /reset /T /C /Q | Out-Null }

# ---------------------------------------------------------------- swap in the new code
if (Test-Path "$App.old") { Remove-Item -Recurse -Force "$App.old" }
if (Test-Path $App) { Move-Item $App "$App.old" }
Move-Item "$App.new" $App
Remove-Item -Recurse -Force $Stage -ErrorAction SilentlyContinue

# ---------------------------------------------------------------- app as a startup task (restarts itself)
$run = @"
`$env:NHL_CONFIG = '$Conf'
`$env:NODE_ENV = 'production'
Set-Location '$App'
while (`$true) {
  `$log = '$Logs\mesh.log'
  if ((Test-Path `$log) -and (Get-Item `$log).Length -gt 10MB) { Move-Item `$log '$Logs\mesh.old.log' -Force }
  & '$NodeExe' --experimental-strip-types --disable-warning=ExperimentalWarning server/index.ts 2>&1 | ForEach-Object { "`$_" } | Out-File -FilePath `$log -Append -Encoding utf8
  Start-Sleep -Seconds 3
}
"@
Set-Content "$Base\run.ps1" $run -Encoding ASCII
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$Base\run.ps1`""
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
Register-ScheduledTask -TaskName 'Mesh' -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
Start-ScheduledTask -TaskName 'Mesh'

# ---------------------------------------------------------------- Caddy as a Windows service
if ($UseTunnel) {
  # Cloudflare Tunnel mode: cloudflared on this VM forwards https://<domain> to 127.0.0.1:<port>
  if (Get-Service MeshCaddy -ErrorAction SilentlyContinue) { Stop-Service MeshCaddy -ErrorAction SilentlyContinue; Set-Service MeshCaddy -StartupType Disabled }
  if (Get-ScheduledTask -TaskName 'MeshCaddy' -ErrorAction SilentlyContinue) { Stop-ScheduledTask -TaskName 'MeshCaddy' -ErrorAction SilentlyContinue; Disable-ScheduledTask -TaskName 'MeshCaddy' | Out-Null }
  Write-Host "  HTTPS: Cloudflare Tunnel. Route $Domain -> http://localhost:$Port in the tunnel's published application routes."
} else {
$caddyfile = @"
{
	log {
		output file $($Logs -replace '\\','/')/caddy.log
	}
}
$Domain {
	encode zstd gzip
	request_body {
		max_size 20MB
	}
	reverse_proxy 127.0.0.1:$Port {
		flush_interval -1
	}
	header {
		Strict-Transport-Security "max-age=31536000"
		X-Content-Type-Options nosniff
		Referrer-Policy same-origin
		-Server
	}
}
"@
Set-Content "$Base\Caddyfile" $caddyfile -Encoding ASCII
$iis = Get-Service W3SVC -ErrorAction SilentlyContinue
if ($iis -and $iis.Status -eq 'Running') { Warn 'IIS is running and uses port 80/443. Stop it (Stop-Service W3SVC) if HTTPS does not come up.' }
# Caddy runs as a Windows service; if that fails on this machine, a startup task runs it instead.
$caddyCmd = "$Bin\caddy.exe run --config $Base\Caddyfile"
$useTask = [bool](Get-ScheduledTask -TaskName 'MeshCaddy' -ErrorAction SilentlyContinue)
if (-not $useTask) {
  if (-not (Get-Service MeshCaddy -ErrorAction SilentlyContinue)) {
    Run-Native { & sc.exe create MeshCaddy start= auto binPath= $caddyCmd DisplayName= 'Mesh HTTPS (Caddy)' | Out-Null }
    Run-Native { & sc.exe failure MeshCaddy reset= 86400 actions= restart/5000/restart/5000/restart/5000 | Out-Null }
  }
  try { Restart-Service MeshCaddy -ErrorAction Stop } catch { try { Start-Service MeshCaddy -ErrorAction Stop } catch {} }
  Start-Sleep -Seconds 4
  if ((Get-Service MeshCaddy -ErrorAction SilentlyContinue).Status -ne 'Running') {
    Warn 'Caddy would not run as a service here; using a startup task instead.'
    Run-Native { & sc.exe delete MeshCaddy | Out-Null }
    $useTask = $true
  }
}
if ($useTask) {
  Get-Process caddy -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  $ca = New-ScheduledTaskAction -Execute "$Bin\caddy.exe" -Argument "run --config $Base\Caddyfile" -WorkingDirectory $Base
  Register-ScheduledTask -TaskName 'MeshCaddy' -Action $ca -Trigger (New-ScheduledTaskTrigger -AtStartup) -Settings $settings -Principal $principal -Force | Out-Null
  Start-ScheduledTask -TaskName 'MeshCaddy'
}

# ---------------------------------------------------------------- Windows firewall
foreach ($port in 80, 443) {
  if (-not (Get-NetFirewallRule -Name "Mesh-$port" -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -Name "Mesh-$port" -DisplayName "Mesh HTTPS port $port" -Direction Inbound -Protocol TCP -LocalPort $port -Action Allow | Out-Null
  }
}

}
# ---------------------------------------------------------------- check
Say 'Starting...'
# Invoke-WebRequest -UseBasicParsing works on every Windows Server (Invoke-RestMethod can fail there)
$ok = $false; $status = $null; $lastErr = ''
for ($i = 0; $i -lt 60; $i++) {
  try {
    $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 "http://127.0.0.1:$Port/api/status"
    $status = $r.Content | ConvertFrom-Json; $ok = $true; break
  } catch { $lastErr = $_.Exception.Message; Start-Sleep -Seconds 1 }
}
if (-not $ok) {
  if (Test-Path "$Logs\mesh.log") { Get-Content "$Logs\mesh.log" -Tail 30 }
  Fail "Mesh did not answer on port $Port ($lastErr). The log is above."
}
if (Test-Path "$App.old") { Remove-Item -Recurse -Force "$App.old" -ErrorAction SilentlyContinue }
# Mesh answers before it has finished connecting to the sheet: give Google a few seconds
for ($i = 0; $i -lt 20 -and -not $status.setup -and -not $status.google.connected; $i++) {
  Start-Sleep -Seconds 1
  try { $status = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 "http://127.0.0.1:$Port/api/status").Content | ConvertFrom-Json } catch {}
}

Write-Host "`n  Mesh is online:  $Url" -ForegroundColor Green
if (-not $UseTunnel) { Write-Host '  (HTTPS is set up by Caddy on the first visit; give it ~30 seconds.)' }
if ($status.setup) { Warn "No logins yet. Open $Url NOW and create the admin account: the first person to open it becomes admin." }
elseif (-not $status.google.connected) { Warn 'Google is not connected on the server yet: log in as admin and finish Admin -> Google.' }
if ($status.google.connected) { Write-Host "  Google Sheet connected: $($status.google.months) months, newest $($status.google.newest)." }
if (-not $UseTunnel) { Write-Host '  If the page does not open: in Azure, VM -> Network settings -> allow inbound ports 80 and 443.' -ForegroundColor DarkGray }
Write-Host "`n  Logs:     $Logs\mesh.log`n  Restart:  Stop-ScheduledTask Mesh; Start-ScheduledTask Mesh`n"
