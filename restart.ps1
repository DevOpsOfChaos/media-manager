[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Invoke-Native {
    param(
        [Parameter(Mandatory)] [string] $Command,
        [string[]] $Arguments = @()
    )

    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "$Command failed with exit code $LASTEXITCODE."
    }
}

try {
    $root = [IO.Path]::GetFullPath($PSScriptRoot)
    $desktop = Join-Path $root 'desktop'
    $packageLock = Join-Path $desktop 'package-lock.json'
    $installedLock = Join-Path $desktop 'node_modules\.package-lock.json'
    $executable = [IO.Path]::GetFullPath(
        (Join-Path $desktop 'src-tauri\target\release\desktop.exe')
    )

    foreach ($command in @('npm', 'cargo')) {
        if (-not (Get-Command $command -ErrorAction SilentlyContinue)) {
            throw "Required command is unavailable: $command"
        }
    }
    foreach ($path in @($desktop, $packageLock)) {
        if (-not (Test-Path -LiteralPath $path)) {
            throw "Required project path is missing: $path"
        }
    }

    $localPython = Join-Path $root '.venv\Scripts\python.exe'
    if ($env:MEDIA_MANAGER_PYTHON) {
        if (-not [IO.Path]::IsPathRooted($env:MEDIA_MANAGER_PYTHON) -or
            -not (Test-Path -LiteralPath $env:MEDIA_MANAGER_PYTHON -PathType Leaf)) {
            throw 'MEDIA_MANAGER_PYTHON must point to an existing absolute executable path.'
        }
        $python = [IO.Path]::GetFullPath($env:MEDIA_MANAGER_PYTHON)
    } elseif (Test-Path -LiteralPath $localPython -PathType Leaf) {
        $python = [IO.Path]::GetFullPath($localPython)
    } else {
        throw "Local Python runtime is missing: $localPython. Run 'make setup' first."
    }

    $env:MEDIA_MANAGER_PROJECT_ROOT = $root
    $env:MEDIA_MANAGER_PYTHON = $python
    if (-not $env:CARGO_BUILD_JOBS) { $env:CARGO_BUILD_JOBS = '2' }
    $src = Join-Path $root 'src'
    $env:PYTHONPATH = if ($env:PYTHONPATH) { "$src;$env:PYTHONPATH" } else { $src }
    Invoke-Native $python @('-c', 'import media_manager')

    $needsNpmCi = -not (Test-Path -LiteralPath (Join-Path $desktop 'node_modules')) -or
        -not (Test-Path -LiteralPath $installedLock) -or
        (Get-Item -LiteralPath $packageLock).LastWriteTimeUtc -gt
            (Get-Item -LiteralPath $installedLock).LastWriteTimeUtc
    if ($needsNpmCi) {
        Push-Location $desktop
        try { Invoke-Native 'npm' @('ci') } finally { Pop-Location }
    }

    $running = Get-CimInstance Win32_Process -Filter "Name = 'desktop.exe'" |
        Where-Object {
            $_.ExecutablePath -and
            [string]::Equals(
                [IO.Path]::GetFullPath($_.ExecutablePath),
                $executable,
                [StringComparison]::OrdinalIgnoreCase
            )
        }
    foreach ($process in $running) {
        Stop-Process -Id $process.ProcessId -Force
        $deadline = [DateTime]::UtcNow.AddSeconds(15)
        while (Get-Process -Id $process.ProcessId -ErrorAction SilentlyContinue) {
            if ([DateTime]::UtcNow -ge $deadline) {
                throw "Timed out stopping process $($process.ProcessId)."
            }
            Start-Sleep -Milliseconds 200
        }
    }

    Push-Location $desktop
    try {
        Invoke-Native 'npm' @('run', 'tauri', '--', 'build', '--no-bundle', '--ci')
    } finally {
        Pop-Location
    }

    if (-not (Test-Path -LiteralPath $executable -PathType Leaf)) {
        throw "Tauri reported success but did not produce: $executable"
    }

    $started = Start-Process -FilePath $executable -WorkingDirectory $root -PassThru
    Start-Sleep -Seconds 3
    $started.Refresh()
    if ($started.HasExited) {
        $crashLog = Join-Path ([IO.Path]::GetTempPath()) 'media-manager-crash.log'
        throw "Desktop exited during startup with code $($started.ExitCode). Crash log: $crashLog"
    }

    Write-Host "Started latest release build: $executable (PID $($started.Id))"
} catch {
    Write-Error "Restart failed: $($_.Exception.Message)"
    exit 1
}
