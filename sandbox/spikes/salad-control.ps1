# Spike: can Volcore Host stop and restart Salad cleanly, and how fast does the GPU free up?
# Throwaway test script. Not used by the app.
#
#   .\salad-control.ps1 status     # show what Salad is running right now
#   .\salad-control.ps1 stop       # stop Salad, time how long until the GPU is free
#   .\salad-control.ps1 start      # start Salad again
#   .\salad-control.ps1 cycle      # stop, wait, start, and report timings

param(
    [ValidateSet('status', 'stop', 'start', 'cycle')]
    [string]$Action = 'status',
    [int]$GpuFreeTimeoutSec = 120
)

function Get-SaladProcesses {
    Get-Process -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -and $_.Path -match '\\Salad' }
}

function Get-SaladServices {
    Get-CimInstance Win32_Service |
        Where-Object { $_.PathName -match 'Salad' -or $_.Name -match 'Salad' }
}

function Get-SaladDistros {
    # wsl.exe prints UTF-16; strip the null bytes before matching.
    (wsl.exe -l -q) -replace "`0", '' | Where-Object { $_ -match 'salad' } | ForEach-Object { $_.Trim() }
}

function Get-RunningDistros {
    (wsl.exe -l -q --running) -replace "`0", '' | Where-Object { $_.Trim() } | ForEach-Object { $_.Trim() }
}

function Get-GpuMemoryUsedMiB {
    [int](nvidia-smi --query-gpu=memory.used --format=csv,noheader,nounits | Select-Object -First 1)
}

function Get-SaladExe {
    $proc = Get-SaladProcesses | Where-Object { $_.ProcessName -match '^Salad$' } | Select-Object -First 1
    if ($proc) { return $proc.Path }
    $candidates = @(
        "$env:LOCALAPPDATA\Programs\Salad\Salad.exe",
        "$env:ProgramFiles\Salad\Salad.exe",
        "${env:ProgramFiles(x86)}\Salad\Salad.exe"
    )
    $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
}

function Show-Status {
    "== Salad processes"
    Get-SaladProcesses | Select-Object ProcessName, Id, Path | Format-Table -AutoSize | Out-String -Width 250
    "== Salad services"
    Get-SaladServices | Select-Object Name, State, StartMode, PathName | Format-Table -AutoSize | Out-String -Width 250
    "== Salad WSL distros: $((Get-SaladDistros) -join ', ')"
    "== Running WSL distros: $((Get-RunningDistros) -join ', ')"
    "== GPU memory used: $(Get-GpuMemoryUsedMiB) MiB"
    "== Salad exe: $(Get-SaladExe)"
}

function Stop-Salad {
    $before = Get-GpuMemoryUsedMiB
    $timer = [Diagnostics.Stopwatch]::StartNew()

    # 1. Ask the app windows to close, then kill whatever is left.
    $procs = Get-SaladProcesses
    $procs | ForEach-Object { [void]$_.CloseMainWindow() }
    Start-Sleep -Seconds 5
    Get-SaladProcesses | Stop-Process -Force -ErrorAction SilentlyContinue

    # 2. Stop any Salad Windows service (needs admin).
    Get-SaladServices | Where-Object State -eq 'Running' | ForEach-Object {
        try { Stop-Service -Name $_.Name -Force -ErrorAction Stop } catch { "WARN: could not stop service $($_.Name): $_" }
    }

    # 3. Shut down Salad's WSL distro, which is where GPU jobs actually run.
    Get-SaladDistros | ForEach-Object { wsl.exe --terminate $_ | Out-Null }
    $appStopped = $timer.Elapsed.TotalSeconds

    # 4. Wait for GPU memory to drop back down.
    $after = Get-GpuMemoryUsedMiB
    while ($timer.Elapsed.TotalSeconds -lt $GpuFreeTimeoutSec) {
        $after = Get-GpuMemoryUsedMiB
        if (-not (Get-SaladProcesses) -and -not ((Get-RunningDistros) | Where-Object { $_ -match 'salad' })) { break }
        Start-Sleep -Seconds 1
    }

    [pscustomobject]@{
        AppStoppedSec      = [math]::Round($appStopped, 1)
        FullyStoppedSec    = [math]::Round($timer.Elapsed.TotalSeconds, 1)
        GpuMiBBefore       = $before
        GpuMiBAfter        = $after
        LeftoverProcesses  = (Get-SaladProcesses | ForEach-Object ProcessName) -join ', '
        SaladDistroRunning = [bool]((Get-RunningDistros) | Where-Object { $_ -match 'salad' })
    }
}

function Start-Salad {
    Get-SaladServices | Where-Object State -ne 'Running' | ForEach-Object {
        try { Start-Service -Name $_.Name -ErrorAction Stop } catch { "WARN: could not start service $($_.Name): $_" }
    }
    $exe = Get-SaladExe
    if (-not $exe) { throw "Salad.exe not found. Is Salad installed?" }
    Start-Process -FilePath $exe
    "Started $exe"
}

switch ($Action) {
    'status' { Show-Status }
    'stop'   { Stop-Salad | Format-List }
    'start'  { Start-Salad }
    'cycle'  {
        "== Before"; Show-Status
        "== Stopping"; Stop-Salad | Format-List
        Start-Sleep -Seconds 10
        "== Starting"; Start-Salad
        Start-Sleep -Seconds 30
        "== After restart"; Show-Status
    }
}
