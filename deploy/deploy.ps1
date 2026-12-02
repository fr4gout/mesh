<#
  Mesh - one-command deploy to your Azure VM: Windows Server or Ubuntu/Debian (detected automatically).

  First time:   .\Deploy.bat azureuser@20.10.30.40
  With a key:   .\Deploy.bat azureuser@20.10.30.40 -Key C:\Users\nabil\.ssh\mesh-vm.pem
  Own domain:   .\Deploy.bat azureuser@20.10.30.40 -Domain mesh.synclabscript.dev
  Update later: .\Deploy.bat                          (remembers the server)
  On the VM itself (Remote Desktop, as administrator):
                .\Deploy.bat here -Domain mesh.synclabscript.dev
                (put data\, config.json and google-key.json from the PC in this folder first, or add -Restore backup.tgz)
  Cloudflare Tunnel already on the VM: add -Tunnel (no Caddy, no ports 80/443; remembered). -Caddy switches back.

  The first deploy copies your logins, photos, history, Google key and sheet link from this PC.
  Later deploys only update the code. Add -PushData to copy this PC's data over the server's again
  (the server's old data is kept in a dated folder).

  New server from a backup (e.g. the old VM is gone): download the newest mesh-full-....tgz from
  Google Drive (My Drive / Mesh Backups) and run
                .\Deploy.bat newuser@NEW_VM_IP -Restore C:\Users\nabil\Downloads\mesh-full-2026-12-02_0300.tgz
#>
param(
  [Parameter(Position = 0)] [string]$Server,
  [string]$Key,
  [string]$Domain,
  [switch]$PushData,
  [string]$Restore,
  [switch]$Tunnel,
  [switch]$Caddy
)
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
$Saved = Join-Path $PSScriptRoot '.target.json'

# Windows PowerShell 5.1 turns anything a program prints on stderr (even a warning) into a fatal
# error while ErrorActionPreference is Stop. Run programs through this; check $LASTEXITCODE instead.
function Run-Native([scriptblock]$Block) {
  $old = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  try { & $Block } finally { $ErrorActionPreference = $old }
}
function Say($t)  { Write-Host "`n  > $t" -ForegroundColor Green }
function Fail($t) { Write-Host "`n  x $t`n" -ForegroundColor Red; exit 1 }

Write-Host "`n  Mesh - deploy to server" -ForegroundColor Cyan

# remember the server between runs
$prev = if (Test-Path $Saved) { Get-Content $Saved -Raw | ConvertFrom-Json } else { $null }
if (-not $Server -and $prev) { $Server = $prev.server }
if (-not $Key -and $prev -and $prev.key) { $Key = $prev.key }
if (-not $Domain -and $prev -and $prev.domain) { $Domain = $prev.domain }
if (-not $Server) { Fail "Tell me the server, e.g.  .\Deploy.bat azureuser@20.10.30.40   (or  .\Deploy.bat here  on the VM itself)" }
$Here = $Server -eq 'here'
if ($Restore) {
  if (-not (Test-Path $Restore)) { Fail "Backup file not found: $Restore" }
  $Restore = (Resolve-Path $Restore).Path
  $PushData = $true
}
if (-not $Here -and $Server -notmatch '@') { Fail "Use user@address, e.g. azureuser@20.10.30.40 (the user name from the Azure portal)" }
@{ server = $Server; key = $Key; domain = $Domain } | ConvertTo-Json | Set-Content $Saved

$need = if ($Here) { @('tar') } else { @('ssh', 'scp', 'tar') }
foreach ($c in $need) { if (-not (Get-Command $c -ErrorAction SilentlyContinue)) { Fail "$c is missing. Windows 10/11 and Server 2019+ have it built in." } }
if ($Here) {
  $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
  if (-not $isAdmin) { Fail 'Open PowerShell or Command Prompt with "Run as administrator", then run Deploy here again.' }
}
$sshArgs = @('-o', 'StrictHostKeyChecking=accept-new', '-o', 'ServerAliveInterval=20')
if ($Key) { if (-not (Test-Path $Key)) { Fail "Key file not found: $Key" }; $sshArgs += @('-i', $Key) }

$IsWin = $true
if (-not $Here) {
Say "Checking the connection to $Server..."
# Windows prints "Windows_NT" here (cmd fills %OS%, PowerShell fills $env:OS); Linux prints neither.
$os = (Run-Native { & ssh @sshArgs -o BatchMode=no -o ConnectTimeout=15 $Server 'echo %OS% $env:OS' }) -join ' '
if ($LASTEXITCODE -ne 0) { Fail "Can't log in to $Server. Check the address, user name and key (-Key path\to\key.pem), that port 22 is open in Azure, and (Windows VM) that OpenSSH Server is on: see README, Hosting online." }
$IsWin = "$os" -match 'Windows_NT'
if ($IsWin) { Write-Host '  Windows server.' } else { Write-Host '  Linux server.' }
} else { Write-Host '  Setting up this machine.' }

# ---------------------------------------------------------------- pack
$Tmp = Join-Path $env:TEMP "mesh-deploy-$(Get-Random)"
New-Item -ItemType Directory -Path "$Tmp\app", "$Tmp\upload" | Out-Null
try {
  Say "Packing the app..."
  $exclude = @('node_modules', '.git', 'data', 'backups', 'client/dist', 'deploy/.target.json', 'config.json', 'google-key.json', '*-key.json', '*.pem', 'push.bundle', '*.tgz')
  $tarEx = $exclude | ForEach-Object { "--exclude=$_" }
  Run-Native { & tar -cf "$Tmp\app.tar" @tarEx -C $Root . }
  if ($LASTEXITCODE -ne 0) { Fail "Packing failed." }
  Run-Native { & tar -xf "$Tmp\app.tar" -C "$Tmp\app" }; Remove-Item "$Tmp\app.tar"

  if ($Restore) {
    Say "Using the backup $(Split-Path $Restore -Leaf)..."
    Run-Native { & tar -xzf $Restore -C "$Tmp\upload" }
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path "$Tmp\upload\config.json")) { Fail "That file is not a Mesh full backup." }
    if (Test-Path "$Tmp\upload\manifest.json") {
      $man = Get-Content "$Tmp\upload\manifest.json" -Raw | ConvertFrom-Json
      Write-Host "  Backup from $($man.made), $($man.users) logins." -ForegroundColor DarkGray
      # keep your own domain; an old <ip>.sslip.io name belongs to the old VM
      if (-not $Domain -and $man.domain -and $man.domain -notlike '*.sslip.io') { $Domain = $man.domain; Write-Host "  Domain: $Domain (point its DNS at the new VM)" -ForegroundColor DarkGray }
    }
  } else {
  # data from this PC (the server only uses it the first time, or with -PushData)
  if (Test-Path 'config.json') { Copy-Item 'config.json' "$Tmp\upload\config.json" }
  $conf = if (Test-Path 'config.json') { Get-Content 'config.json' -Raw | ConvertFrom-Json } else { $null }
  $keyFile = if ($conf -and $conf.keyFile) { $conf.keyFile } else { 'google-key.json' }
  if (Test-Path $keyFile) { Copy-Item $keyFile "$Tmp\upload\google-key.json" }
  $dataDir = if ($conf -and $conf.dataDir) { $conf.dataDir } else { 'data' }
  if (Test-Path "$dataDir\ledger.db") {
    New-Item -ItemType Directory -Path "$Tmp\upload\data" | Out-Null
    # a clean copy even while Mesh is running on this PC
    $snap = $false
    if (Get-Command node -ErrorAction SilentlyContinue) {
      # needs Node 22.5+ (node:sqlite); older Node just falls back to a plain copy below
      Run-Native { & node scripts/snapshot-db.mjs "$dataDir\ledger.db" "$Tmp\upload\data\ledger.db" 2>&1 | Out-Null }
      $snap = ($LASTEXITCODE -eq 0) -and (Test-Path "$Tmp\upload\data\ledger.db")
    }
    if (-not $snap) {
      # no suitable Node here: copy the database files as they are (close Mesh where they came from first)
      foreach ($f in 'ledger.db', 'ledger.db-wal', 'ledger.db-shm') { if (Test-Path "$dataDir\$f") { Copy-Item "$dataDir\$f" "$Tmp\upload\data\$f" -Force } }
    }
    foreach ($d in 'photos', 'avatars') { if (Test-Path "$dataDir\$d") { Copy-Item -Recurse "$dataDir\$d" "$Tmp\upload\data\$d" } }
  } else {
    Write-Host "  (No logins on this PC yet: you'll create the admin on the server.)" -ForegroundColor Yellow
  }
  }

  Run-Native { & tar -czf "$Tmp\mesh-bundle.tgz" -C $Tmp app upload }
  $mb = [math]::Round((Get-Item "$Tmp\mesh-bundle.tgz").Length / 1MB, 1)

  if ($Here) {
    Say "Setting up this machine..."
    $args2 = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $PSScriptRoot 'setup-windows.ps1'), '-Bundle', "$Tmp\mesh-bundle.tgz")
    if ($Domain) { $args2 += @('-Domain', $Domain) }
    if ($PushData) { $args2 += '-PushData' }
    if ($Tunnel) { $args2 += '-Tunnel' }
    if ($Caddy) { $args2 += '-Caddy' }
    Run-Native { & powershell.exe @args2 }
  } else {
  Say "Uploading ($mb MB)..."
  if ($IsWin) {
    # lands in the admin user's home folder on the VM
    Run-Native { & scp @sshArgs -q "$Tmp\mesh-bundle.tgz" "deploy/setup-windows.ps1" "${Server}:" }
    if ($LASTEXITCODE -ne 0) { Fail "Upload failed." }
    Say "Setting up the server..."
    $flags = '-Bundle mesh-bundle.tgz'
    if ($Domain) { $flags += " -Domain $Domain" }
    if ($PushData) { $flags += ' -PushData' }
    if ($Tunnel) { $flags += ' -Tunnel' }
    if ($Caddy) { $flags += ' -Caddy' }
    # sent encoded so no quotes have to survive ssh and cmd.exe
    $remote = "Set-Location `$HOME; & .\setup-windows.ps1 $flags; `$c = `$LASTEXITCODE; Remove-Item mesh-bundle.tgz, setup-windows.ps1 -ErrorAction SilentlyContinue; exit `$c"
    $enc = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($remote))
    Run-Native { & ssh @sshArgs $Server "powershell -NoProfile -ExecutionPolicy Bypass -EncodedCommand $enc" }
  } else {
    Run-Native { & scp @sshArgs -q "$Tmp\mesh-bundle.tgz" "deploy/setup.sh" "${Server}:/tmp/" }
    if ($LASTEXITCODE -ne 0) { Fail "Upload failed." }
    Say "Setting up the server..."
    $flags = '--bundle /tmp/mesh-bundle.tgz'
    if ($Domain) { $flags += " --domain $Domain" }
    if ($PushData) { $flags += ' --push-data' }
    Run-Native { & ssh @sshArgs -t $Server "sed -i 's/\r$//' /tmp/setup.sh && sudo bash /tmp/setup.sh $flags; s=`$?; rm -f /tmp/mesh-bundle.tgz /tmp/setup.sh; exit `$s" }
  }
  }
  if ($LASTEXITCODE -ne 0) { Fail "Server setup failed (see above)." }

  if (-not $IsWin) { Write-Host "  In Azure: VM -> Network settings -> allow inbound ports 80 and 443 (HTTP, HTTPS) if the page doesn't open." -ForegroundColor DarkGray }
  Write-Host "  Next time just run .\Deploy.bat to update.`n" -ForegroundColor DarkGray
} finally {
  Remove-Item -Recurse -Force $Tmp -ErrorAction SilentlyContinue
}
