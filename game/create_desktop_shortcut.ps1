param()

# 在桌面创建（或覆盖）‘灰幕回廊’快捷方式。
$ErrorActionPreference = 'Stop'
$GameDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectDir = Split-Path -Parent $GameDir
$Launcher = Join-Path $GameDir 'launch_start.ps1'
$Icon = Join-Path $GameDir 'start_icon.ico'
if (-not (Test-Path -LiteralPath $Launcher)) { throw ('找不到启动脚本：' + $Launcher) }
if (-not (Test-Path -LiteralPath $Icon)) { throw ('找不到图标：' + $Icon) }

$Desktop = [Environment]::GetFolderPath('Desktop')
$LnkPath = Join-Path $Desktop '灰幕回廊.lnk'
$PowerShell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
if (-not (Test-Path -LiteralPath $PowerShell)) { throw ('找不到 Windows PowerShell：' + $PowerShell) }

$Shell = New-Object -ComObject WScript.Shell
$Shortcut = $Shell.CreateShortcut($LnkPath)
$Shortcut.TargetPath = $PowerShell
$Shortcut.Arguments = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $Launcher + '"'
$Shortcut.WorkingDirectory = $ProjectDir
$Shortcut.IconLocation = $Icon + ',0'
$Shortcut.Description = '灰幕回廊 · 游戏启动界面'
$Shortcut.WindowStyle = 1
$Shortcut.Save()

Write-Output ('Shortcut created: ' + $LnkPath)
$check = $Shell.CreateShortcut($LnkPath)
Write-Output ('  Target: ' + $check.TargetPath)
Write-Output ('  Args: ' + $check.Arguments)
Write-Output ('  Icon: ' + $check.IconLocation)
