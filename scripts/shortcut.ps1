# Makes "Mesh" shortcuts (with the Mesh icon) on the Desktop and in the Start menu,
# plus "Update Mesh" in the Start menu. Safe to run again: it just refreshes them.
$root = Split-Path -Parent $PSScriptRoot
$icon = Join-Path $root 'client\public\favicon.ico'
if (-not (Test-Path $icon)) { & node (Join-Path $root 'scripts\icons.mjs') 2>$null | Out-Null }
$ws = New-Object -ComObject WScript.Shell
function Make($path, $target, $desc, $style) {
  $s = $ws.CreateShortcut($path)
  $s.TargetPath = $target
  $s.WorkingDirectory = $root
  if (Test-Path $icon) { $s.IconLocation = "$icon,0" }
  $s.WindowStyle = $style
  $s.Description = $desc
  $s.Save()
}
$desk = [Environment]::GetFolderPath('Desktop')
$menu = Join-Path ([Environment]::GetFolderPath('Programs')) 'Mesh'
New-Item -ItemType Directory -Force -Path $menu | Out-Null
foreach ($old in 'New House.lnk', 'New House Ledger.lnk') { Remove-Item (Join-Path $desk $old) -ErrorAction SilentlyContinue }
Make (Join-Path $desk 'Mesh.lnk') (Join-Path $root 'New House.bat') 'Open Mesh (New House)' 7
Make (Join-Path $menu 'Mesh.lnk') (Join-Path $root 'New House.bat') 'Open Mesh (New House)' 7
Make (Join-Path $menu 'Update Mesh.lnk') (Join-Path $root 'Update.bat') 'Update Mesh to the newest version' 1
Write-Host '  Shortcuts ready: "Mesh" on the Desktop and in the Start menu.'
