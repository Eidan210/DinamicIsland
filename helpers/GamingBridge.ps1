#Requires -Version 5.1
# Notch's UI adapter. The user's script remains the owner of all system changes.
[CmdletBinding()]
param(
    [ValidateSet('Launch', 'Worker', 'Observe', 'Detect')][string]$Mode = 'Observe',
    [string]$SourcePath,
    [string]$RequestPath,
    [int]$HostProcessId = 0,
    [string]$GameName
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

if ($Mode -eq 'Detect') {
    # One read-only lookup on a matching foreground event. No GPU polling,
    # elevation, dot-sourcing, configuration writes or system changes.
    if ($GameName -notmatch '^[\p{L}\p{N} ._!()+-]{1,80}$') { exit 1 }
    $instances = @()
    foreach ($process in @(Get-Process -Name $GameName -ErrorAction SilentlyContinue)) {
        try {
            $started = 0
            try { $started = ([DateTimeOffset]$process.StartTime.ToUniversalTime()).ToUnixTimeMilliseconds() } catch { }
            $instances += [pscustomobject]@{ name = $process.ProcessName; pid = $process.Id; startedAt = $started; memory = $process.WorkingSet64 }
        } catch { } # A closing process must not discard other live instances.
    }
    [Console]::Out.WriteLine((@{ games = $instances } | ConvertTo-Json -Depth 4 -Compress))
    exit 0
}

function Test-HostAlive {
    if ($HostProcessId -le 0) { return $false }
    return $null -ne (Get-Process -Id $HostProcessId -ErrorAction SilentlyContinue)
}
function Write-BridgeState {
    param([string]$Phase, [string]$Message = '', $Telemetry = $null)
    if (-not $script:BridgeRequest) { return }
    try {
        $payload = [ordered]@{
            token = $script:BridgeRequest.token; phase = $Phase; message = $Message
            at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
            startedAt = $script:BridgeStartedAt; telemetry = $Telemetry
            events = @($script:BridgeEvents | Select-Object -Last 8)
            warnings = @($script:BridgeEvents | Where-Object { $_.kind -in @('FALLO', 'AVISO') } | Select-Object -Last 4)
        }
        $target = $RequestPath + '.status'
        $json = $payload | ConvertTo-Json -Depth 7 -Compress
        [IO.File]::WriteAllText(($target + '.tmp'), $json, (New-Object System.Text.UTF8Encoding($false)))
        Move-Item -LiteralPath ($target + '.tmp') -Destination $target -Force
    } catch { } # UI delivery is auxiliary and must never prevent restoration.
}
function Get-BridgeTelemetry {
    param($Games)
    $gpu = $null
    try { $gpu = Get-GpuTelemetry } catch { }
    $running = @()
    foreach ($game in @($Games)) {
        try {
            $running += [pscustomobject]@{ name = $game.ProcessName; pid = $game.Id; memory = $game.WorkingSet64 }
        } catch { }
    }
    $ac = $null
    try {
        Add-Type -AssemblyName System.Windows.Forms
        $line = [System.Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus
        if ($line -ne [System.Windows.Forms.PowerLineStatus]::Unknown) {
            $ac = $line -eq [System.Windows.Forms.PowerLineStatus]::Online
        }
    } catch { }
    return [ordered]@{ gpu = $gpu; games = $running; acOnline = $ac }
}
function Test-BridgeStop {
    if (-not (Test-HostAlive)) { return $true }
    try {
        $pulse = Get-Item -LiteralPath ($RequestPath + '.pulse') -ErrorAction Stop
        if (([DateTime]::UtcNow - $pulse.LastWriteTimeUtc).TotalSeconds -gt 20) { return $true }
        if (Test-Path -LiteralPath ($RequestPath + '.stop')) {
            $stopToken = [IO.File]::ReadAllText($RequestPath + '.stop').Trim()
            if ($stopToken -eq $script:BridgeRequest.token) { return $true }
        }
    } catch { return $true }
    return $false
}

if ($Mode -eq 'Launch') {
    # Only this fixed helper is elevated. No batch input, menu keystrokes or shell commands.
    try {
        if ($RequestPath -match '["\r\n]') { throw 'Ruta de solicitud no válida.' }
        $arguments = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "{0}" -Mode Worker -RequestPath "{1}"' -f $PSCommandPath, $RequestPath
        $worker = Start-Process -FilePath "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -ArgumentList $arguments -Verb RunAs -WindowStyle Hidden -Wait -PassThru
        exit $worker.ExitCode
    } catch {
        # ERROR_CANCELLED is a normal outcome of declining Windows' UAC prompt.
        [Console]::Error.WriteLine($_.Exception.Message)
        exit 1223
    }
}

$script:BridgeRequest = $null
$script:BridgeEvents = New-Object System.Collections.Generic.List[object]
$script:BridgeStartedAt = $null
$bridgeMutex = $null
$bridgeOwnsMutex = $false
try {
    if ($Mode -eq 'Worker') {
        $script:BridgeRequest = [IO.File]::ReadAllText($RequestPath) | ConvertFrom-Json
        if ($script:BridgeRequest.token -notmatch '^[a-f0-9]{32}$') { throw 'Solicitud no válida.' }
        $HostProcessId = [int]$script:BridgeRequest.parentPid
        $SourcePath = [string]$script:BridgeRequest.sourcePath
        if ((Get-FileHash -LiteralPath $SourcePath -Algorithm SHA256).Hash -ne $script:BridgeRequest.sourceHash) { throw 'El script cambió. Vuelve a iniciar Gaming.' }
        if (Test-BridgeStop) { Write-BridgeState 'idle' 'Inicio cancelado.'; exit 0 }
        $identity = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
        if (-not $identity.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Windows no concedió permisos de administrador.' }
        # Shares the original script's lock: an external session cannot be overwritten.
        $bridgeMutex = New-Object System.Threading.Mutex($false, 'Local\ModoBestiaProV11')
        try { $bridgeOwnsMutex = $bridgeMutex.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $bridgeOwnsMutex = $true }
        if (-not $bridgeOwnsMutex) { throw 'MODO BESTIA ya está abierto. Termina esa sesión primero.' }
        Write-BridgeState 'starting' 'Preparando tu sesión…'
    }
    # Dot-sourcing loads functions; the original entry-point guard prevents its menu.
    # Observe uses DryRun and never calls a mutating function or creates a config file.
    . $SourcePath -DryRun:($Mode -eq 'Observe')
    $script:SmiPath = Find-NvidiaSmi
    if ($Mode -eq 'Observe') {
        function Write-Log { param([string]$Message) }
        function Write-Result { param([string]$Text, [string]$Kind = 'INFO') }
        $cfg = Read-Config
        while (Test-HostAlive) {
            $games = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $cfg.Games.Contains($_.ProcessName) })
            $sample = Get-BridgeTelemetry $games
            [Console]::Out.WriteLine(($sample | ConvertTo-Json -Depth 5 -Compress))
            Start-Sleep -Milliseconds 2400
        }
        exit 0
    }

    $originalWriteResult = ${function:Write-Result}
    $originalRestore = ${function:Restore-GameSession}
    $script:BridgeRestoreFailed = $false
    function Write-Result {
        param([string]$Text, [string]$Kind = 'INFO')
        & $originalWriteResult $Text $Kind
        $script:BridgeEvents.Add([pscustomobject]@{ text = $Text; kind = $Kind })
        if ($Kind -eq 'FALLO' -or $Text -match 'Restauracion con \d+ fallo') { $script:BridgeRestoreFailed = $true }
        Write-BridgeState $script:BridgePhase $Text
    }
    function Restore-GameSession {
        param([switch]$Quiet)
        $script:BridgePhase = 'restoring'
        Write-BridgeState 'restoring' 'Restaurando los ajustes de tu sesión…'
        $savedState = $null
        if (Test-Path -LiteralPath $script:StatePath) { $savedState = [IO.File]::ReadAllText($script:StatePath) }
        $script:BridgeRestoreFailed = $false
        try { & $originalRestore -Quiet:$Quiet }
        catch { $script:BridgeRestoreFailed = $true; throw }
        finally {
            # The original archives state even after partial failure. Preserve recovery.
            if ($script:BridgeRestoreFailed -and $savedState) {
                [IO.File]::WriteAllText($script:StatePath, $savedState, (New-Object System.Text.UTF8Encoding($false)))
                [void](Register-RunOnce)
            }
        }
        if ($script:BridgeRestoreFailed) { throw 'Quedaron ajustes por restaurar. Pulsa Recuperar ajustes para reintentarlo.' }
        if ($Quiet) { $script:BridgePhase = 'starting' }
    }
    function Invoke-GameMonitor {
        param($Cfg, $State, [hashtable]$Stats = @{})
        if ($Cfg.EcoQos.Count -gt 0) { Initialize-Native }
        $seen = @{}; $checked = @{}; $restops = @{}; $limiters = @{}
        $lastCycle = [DateTime]::MinValue; $lastKeep = Get-Date
        $lastSample = [DateTime]::MinValue
        $script:BridgeStartedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        $script:BridgePhase = 'active'
        while (-not (Test-BridgeStop)) {
            $now = Get-Date
            if (($now - $lastCycle).TotalSeconds -ge $Cfg.PollSeconds) {
                $games = Invoke-MonitorCycle -Cfg $Cfg -State $State -Seen $seen -Quiet
                Test-GamesOnDgpu -Cfg $Cfg -Games $games -Checked $checked
                $lastCycle = $now
            }
            if (($now - $lastKeep).TotalSeconds -ge 30) {
                Invoke-KeepServicesPaused -State $State -Restops $restops
                Invoke-Keep50WLimitersPaused -State $State -Restops $limiters
                $lastKeep = $now
            }
            if (($now - $lastSample).TotalSeconds -ge 2.4) {
                Write-BridgeState 'active' 'Perfil 3 · Alto FPS CPU + Anti-Picos' (Get-BridgeTelemetry $games)
                $lastSample = $now
            }
            Start-Sleep -Milliseconds 300
        }
    }
    $script:BridgePhase = 'starting'
    if ($script:BridgeRequest.action -eq 'restore') {
        Restore-GameSession
    } elseif ($script:BridgeRequest.action -eq 'start') {
        $cfg = Read-Config
        # Equivalent to menu 1, then monitor key 3. Does not rewrite the user's config.
        $cfg.CpuProfile50W = 3
        $cfg.Unlock50W = $true
        $cfg.Live2sHud = $true
        Start-GameSession -Cfg $cfg
    } else { throw 'Acción no válida.' }
    if ($script:BridgeRestoreFailed) { throw 'Quedaron ajustes por restaurar. Pulsa Recuperar ajustes para reintentarlo.' }
    Write-BridgeState 'idle' 'Sesión terminada. Ajustes restaurados.'
} catch {
    if ($Mode -eq 'Worker') { Write-BridgeState 'error' $_.Exception.Message }
    else { [Console]::Error.WriteLine($_.Exception.Message) }
    exit 1
} finally {
    if ($bridgeOwnsMutex) { $bridgeMutex.ReleaseMutex() }
    if ($bridgeMutex) { $bridgeMutex.Dispose() }
}
