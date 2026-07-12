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
    $scriptPath,
    [ref]$tokens,
    [ref]$errors
)
if ($errors.Count) {
    throw "restart.ps1 has parser errors: $($errors -join '; ')"
}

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

Write-Host 'restart.ps1 contract is valid.'
