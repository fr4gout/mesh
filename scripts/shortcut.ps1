# Puts a "New House" shortcut (with the house icon) on the Desktop.
$root = Split-Path -Parent $PSScriptRoot
$desk = [Environment]::GetFolderPath('Desktop')
$ws = New-Object -ComObject WScript.Shell
$s = $ws.CreateShortcut((Join-Path $desk 'New House.lnk'))
$s.TargetPath = Join-Path $root 'New House.bat'
$s.WorkingDirectory = $root
$s.IconLocation = (Join-Path $root 'client\public\favicon.ico') + ',0'
$s.WindowStyle = 7
$s.Description = 'Open New House Ledger'
$s.Save()
Write-Host '  Desktop shortcut "New House" created.'
