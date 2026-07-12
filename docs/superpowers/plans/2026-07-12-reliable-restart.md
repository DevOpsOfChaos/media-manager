# Reliable Desktop Restart Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add one reliable Windows command that rebuilds and restarts the current checkout, plus CI proof that the integrated desktop release still builds.

**Architecture:** A root PowerShell script owns preflight, dependency synchronization, path-scoped process termination, Tauri release compilation, and startup verification. GitHub Actions invokes the same integrated Tauri build command and publishes the resulting executable as a workflow artifact.

**Tech Stack:** Windows PowerShell, npm, Tauri CLI 2, Cargo, GitHub Actions

## Global Constraints

- Resolve repository paths from the script location, never the caller's working directory.
- Never stop a process by name alone; require an exact executable-path match.
- Never launch a pre-existing executable after a failed build.
- Use the existing npm, Tauri, Cargo, and PowerShell tooling; add no dependency.
- Default local Cargo compilation to two jobs unless `CARGO_BUILD_JOBS` is already set.
- Do not add an updater or release-signing placeholder.

---

### Task 1: Canonical build-and-restart entrypoint

**Files:**
- Create: `restart.ps1`
- Create: `tests/test_restart_script.ps1`
- Modify: `README.md`

**Interfaces:**
- Consumes: `desktop/package-lock.json`, `desktop/node_modules/.package-lock.json`, `desktop/src-tauri/target/release/desktop.exe`, `MEDIA_MANAGER_PYTHON`
- Produces: root command `.\restart.ps1` with non-zero failure status and a verified running release process on success

- [ ] **Step 1: Verify the entrypoint is absent**

Run:

```powershell
if (Test-Path .\restart.ps1) { throw 'restart.ps1 unexpectedly exists' }
```

Expected: PASS because the missing entrypoint is the failure being fixed.

- [ ] **Step 2: Create the restart script**

Create `restart.ps1` with this implementation:

```powershell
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
```

Create `tests/test_restart_script.ps1` before `restart.ps1`; it must fail while the entrypoint is absent, then parse the implemented script and require path-scoped process discovery, the integrated Tauri command, the two-job default, and process launch:

```powershell
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$root = Split-Path -Parent $PSScriptRoot
$scriptPath = Join-Path $root 'restart.ps1'
if (-not (Test-Path -LiteralPath $scriptPath -PathType Leaf)) {
    throw "Restart entrypoint is missing: $scriptPath"
}

$tokens = $null
$errors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile(
    $scriptPath, [ref]$tokens, [ref]$errors
)
if ($errors.Count) { throw "restart.ps1 has parser errors: $($errors -join '; ')" }

$source = $ast.Extent.Text
foreach ($required in @(
    'ExecutablePath',
    "@('run', 'tauri', '--', 'build', '--no-bundle', '--ci')",
    "if (-not `$env:CARGO_BUILD_JOBS) { `$env:CARGO_BUILD_JOBS = '2' }",
    'Start-Process'
)) {
    if (-not $source.Contains($required)) {
        throw "restart.ps1 is missing required contract: $required"
    }
}
```

- [ ] **Step 3: Parse the script before executing it**

Run:

```powershell
$tokens = $null
$errors = $null
[void][System.Management.Automation.Language.Parser]::ParseFile(
    (Resolve-Path .\restart.ps1),
    [ref]$tokens,
    [ref]$errors
)
if ($errors.Count) { $errors | ForEach-Object { Write-Error $_ }; exit 1 }
```

Expected: exit 0 with no parser errors.

- [ ] **Step 4: Document release restart separately from development mode**

Add this block beneath `### Run Desktop UI` in `README.md`:

````markdown
For a clean release rebuild and restart of the current checkout on Windows:

```powershell
.\restart.ps1
```

The command never falls back to an older executable when dependency synchronization or compilation fails.
````

- [ ] **Step 5: Execute the real restart path**

Run:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\restart.ps1
```

Expected: Tauri release build succeeds; the command prints the absolute `desktop.exe` path and a live process ID.

- [ ] **Step 6: Independently verify the launched executable**

Run:

```powershell
$expected = [IO.Path]::GetFullPath('.\desktop\src-tauri\target\release\desktop.exe')
$running = Get-CimInstance Win32_Process -Filter "Name = 'desktop.exe'" |
    Where-Object { $_.ExecutablePath -and [IO.Path]::GetFullPath($_.ExecutablePath) -eq $expected }
if (-not $running) { throw "Fresh desktop build is not running: $expected" }
```

Expected: exit 0 and one matching process.

- [ ] **Step 7: Commit the entrypoint and documentation**

```powershell
git add -- restart.ps1 README.md
git commit -m "feat: add reliable desktop restart command"
```

### Task 2: Integrated desktop build in GitHub Actions

**Files:**
- Modify: `.github/workflows/ci.yml`

**Interfaces:**
- Consumes: Node 20, stable Rust, `desktop/package-lock.json`, Tauri CLI from existing dev dependencies
- Produces: `desktop-build` CI job and `media-manager-windows` artifact containing `desktop.exe`

- [ ] **Step 1: Prove CI currently lacks an integrated desktop build**

Run:

```powershell
if (Select-String -Quiet -LiteralPath .github\workflows\ci.yml -Pattern '^  desktop-build:') {
    throw 'desktop-build job unexpectedly exists'
}
```

Expected: PASS because the job is absent.

- [ ] **Step 2: Add the Windows desktop-build job**

Add this job beneath the existing jobs in `.github/workflows/ci.yml`:

```yaml
  desktop-build:
    runs-on: windows-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: "20"
          cache: npm
          cache-dependency-path: desktop/package-lock.json
      - uses: actions-rust-lang/setup-rust-toolchain@v1
        with:
          toolchain: stable
      - name: Install desktop dependencies
        working-directory: desktop
        run: npm ci
      - name: Build desktop release
        working-directory: desktop
        run: npm run tauri -- build --no-bundle --ci
      - name: Upload Windows desktop binary
        uses: actions/upload-artifact@v4
        with:
          name: media-manager-windows
          path: desktop/src-tauri/target/release/desktop.exe
          if-no-files-found: error
```

- [ ] **Step 3: Validate the workflow structure and command locally**

Run:

```powershell
$workflow = Get-Content -Raw .github\workflows\ci.yml
foreach ($required in @('desktop-build:', 'npm run tauri -- build --no-bundle --ci', 'desktop/src-tauri/target/release/desktop.exe')) {
    if (-not $workflow.Contains($required)) { throw "Missing CI contract: $required" }
}
npm --prefix desktop run tauri -- build --no-bundle --ci
```

Expected: contract checks and integrated release build pass.

- [ ] **Step 4: Re-run repository checks affected by the pipeline**

Run:

```powershell
npm --prefix desktop run build
$env:CARGO_BUILD_JOBS = '1'
cargo check --manifest-path desktop/src-tauri/Cargo.toml
git diff --check
```

Expected: all commands exit 0.

- [ ] **Step 5: Inspect graph impact after changes**

Run the code-review graph incremental update, change detection, affected-flow analysis, and test-coverage query for the changed files. Expected: no unreviewed high-risk runtime impact; the changes remain build orchestration and documentation only.

- [ ] **Step 6: Commit the CI build proof**

```powershell
git add -- .github/workflows/ci.yml
git commit -m "ci: build Windows desktop release"
```
