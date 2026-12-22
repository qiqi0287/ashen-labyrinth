param(
    [switch]$ServerOnly
)

# 灰幕回廊 · 游戏启动界面桌面启动器
# 1) 确认本地预览服务器在 127.0.0.1:8123 运行；未运行则后台启动
# 2) 以 Edge/Chrome 的独立应用窗口打开 /game/，不带标签栏和地址栏

$ErrorActionPreference = 'Stop'
$GameDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectDir = Split-Path -Parent $GameDir
$Port = 8123
$Url = "http://127.0.0.1:$Port/game/"
$LogPath = Join-Path $GameDir 'launch_start.log'

function Write-LaunchLog {
    param([string]$Message)
    $line = (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' ' + $Message
    try { Add-Content -LiteralPath $LogPath -Value $line -Encoding UTF8 -ErrorAction SilentlyContinue } catch { }
}

function Show-LaunchError {
    param([string]$Message)
    Write-LaunchLog ('ERROR ' + $Message)
    try {
        Add-Type -AssemblyName PresentationFramework -ErrorAction Stop
        [System.Windows.MessageBox]::Show($Message, '灰幕回廊', 'OK', 'Error') | Out-Null
    } catch {
        try {
            $shell = New-Object -ComObject WScript.Shell
            $shell.Popup($Message, 0, '灰幕回廊', 16) | Out-Null
        } catch { }
    }
}

function Test-GameServer {
    try {
        $response = Invoke-WebRequest -UseBasicParsing -Uri $Url -TimeoutSec 2 -ErrorAction Stop
        return ($response.StatusCode -eq 200 -and $response.Content -match 'start-button')
    } catch {
        return $false
    }
}

function Get-NodePath {
    $candidates = @(
        'C:\Program Files\nodejs\node.exe',
        'C:\Program Files (x86)\nodejs\node.exe'
    )
    $cmd = Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($cmd -and $cmd.Source) { $candidates = @($cmd.Source) + $candidates }
    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path -LiteralPath $candidate)) { return $candidate }
    }
    return $null
}

function Start-GameServer {
    $node = Get-NodePath
    $stdoutLog = Join-Path $GameDir 'server_launcher_stdout.log'
    $stderrLog = Join-Path $GameDir 'server_launcher_stderr.log'

    if ($node) {
        $arguments = @('tools/serve.mjs')
        Start-Process -FilePath $node -ArgumentList $arguments -WorkingDirectory $ProjectDir -WindowStyle Hidden -RedirectStandardOutput $stdoutLog -RedirectStandardError $stderrLog | Out-Null
        Write-LaunchLog ('started node server: ' + $node)
        return $true
    }

    $py = $null
    $pyCmd = Get-Command py.exe -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($pyCmd -and $pyCmd.Source) { $py = $pyCmd.Source }
    if (-not $py) {
        $pythonCmd = Get-Command python.exe -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($pythonCmd -and $pythonCmd.Source) { $py = $pythonCmd.Source }
    }
    if ($py) {
        $arguments = @('-m', 'http.server', "$Port", '--bind', '127.0.0.1')
        Start-Process -FilePath $py -ArgumentList $arguments -WorkingDirectory $ProjectDir -WindowStyle Hidden -RedirectStandardOutput $stdoutLog -RedirectStandardError $stderrLog | Out-Null
        Write-LaunchLog ('started python fallback server: ' + $py)
        return $true
    }

    return $false
}

try {
    Write-LaunchLog ('launch requested. project=' + $ProjectDir)

    if (-not (Test-GameServer)) {
        Write-LaunchLog 'server not ready; starting local server'
        if (-not (Start-GameServer)) {
            Show-LaunchError '找不到 Node.js 或 Python，无法启动本地预览服务器。请先安装 Node.js，或从项目目录双击 serve.bat。'
            exit 1
        }
        $ready = $false
        for ($i = 0; $i -lt 80; $i++) {
            Start-Sleep -Milliseconds 250
            if (Test-GameServer) { $ready = $true; break }
        }
        if (-not $ready) {
            Show-LaunchError ('本地预览服务器未能在 127.0.0.1:' + $Port + ' 启动。请检查端口占用或查看 game\server_launcher_stderr.log。')
            exit 1
        }
    } else {
        Write-LaunchLog 'server already running'
    }

    if ($ServerOnly) {
        Write-LaunchLog 'ServerOnly test finished'
        exit 0
    }

    $browser = $null
    $browserCandidates = @(
        'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
        'C:\Program Files\Microsoft\Edge\Application\msedge.exe',
        'C:\Program Files\Google\Chrome\Application\chrome.exe',
        'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe'
    )
    foreach ($candidate in $browserCandidates) {
        if (Test-Path -LiteralPath $candidate) { $browser = $candidate; break }
    }

    if (-not $browser) {
        $edgeCmd = Get-Command msedge.exe -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($edgeCmd -and $edgeCmd.Source) { $browser = $edgeCmd.Source }
    }
    if (-not $browser) {
        $chromeCmd = Get-Command chrome.exe -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($chromeCmd -and $chromeCmd.Source) { $browser = $chromeCmd.Source }
    }

    if (-not $browser) {
        Write-LaunchLog 'browser not found; opening with system default browser'
        Start-Process $Url | Out-Null
        exit 0
    }

    $profileDir = Join-Path $env:LOCALAPPDATA 'TripoLab\GameStart\EdgeProfile'
    if (-not (Test-Path -LiteralPath $profileDir)) {
        New-Item -ItemType Directory -Path $profileDir -Force | Out-Null
    }
    $browserArgs = '--app="' + $Url + '" --user-data-dir="' + $profileDir + '" --no-first-run --no-default-browser-check --window-size=1600,1000'
    Write-LaunchLog ('opening ' + $browser + ' | ' + $browserArgs)
    Start-Process -FilePath $browser -ArgumentList $browserArgs | Out-Null
    Write-LaunchLog 'launcher finished'
}
catch {
    Show-LaunchError ('启动失败：' + $_.Exception.Message + '。日志位于 game\launch_start.log。')
    exit 1
}
