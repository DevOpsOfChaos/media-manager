# Reliable Desktop Restart Design

## Goal

Provide one obvious Windows command that stops this checkout's running desktop app, produces a fresh release build from the current checkout, and starts exactly that build. A failed build must never fall back to an older executable.

The repository must also prove on GitHub Actions that the Windows desktop release binary can be built, rather than checking the frontend and Rust code only in isolation.

## Current Problem

- `make run-desktop` and `npm run tauri dev` start a development server, not a release build.
- `make build` creates a release binary but does not restart it.
- The existing CI runs TypeScript and Cargo checks but never builds the integrated Tauri application.
- There is no release channel, signing setup, updater configuration, or trustworthy remote artifact that an application updater could consume.
- The existing `desktop.exe` is stale and its filename is generic enough that stopping processes by name would be unsafe.

## User-Facing Contract

From the repository root, the user runs:

```powershell
.\restart.ps1
```

The command:

1. validates the required local runtime and build tools;
2. synchronizes Node dependencies when the lockfile is newer than the installed dependency state or dependencies are missing;
3. stops only a running `desktop.exe` whose executable path is this repository's release binary;
4. performs a fresh integrated Tauri release build;
5. refuses to launch if any build step fails or the expected binary is absent;
6. starts the release binary validated by that build and verifies that it remains alive through initial startup;
7. returns a non-zero exit code with a direct error message on failure.

## Implementation

### Root restart script

Add `restart.ps1` at the repository root so the entrypoint is discoverable and independent of the caller's working directory.

The script uses native PowerShell and existing project commands only. It resolves all paths from `$PSScriptRoot`, uses strict error handling, and restores the original working directory in `finally`.

Local Rust compilation defaults to `CARGO_BUILD_JOBS=2` when the caller has not supplied a value. This checkout reproduced Windows error 1455 under Cargo's unrestricted parallel default, passed serially, and completed the integrated release build with two jobs. The environment variable remains an explicit performance calibration knob for machines that need one job or can sustain more parallel compiler processes.

Process termination is path-scoped. It must not kill every process named `desktop`; it only stops processes whose executable path equals `desktop/src-tauri/target/release/desktop.exe` for this checkout. It waits for termination before starting the build because Windows may lock the running executable.

The build command is the installed Tauri CLI's release build with bundling disabled. Bundling installers on every restart adds time without changing the executable being launched. Tauri still runs the configured frontend build before compiling the Rust shell.

Dependency synchronization uses `npm ci` only when `node_modules` is absent or its npm lock state predates `package-lock.json`. Normal restarts avoid needless reinstalls while lockfile changes cannot silently use stale dependencies.

After the build, the script checks the binary's existence. It does not require a new modification timestamp: Cargo legitimately leaves an already up-to-date binary untouched when the checkout has not changed. It then launches the binary with `Start-Process -PassThru` and treats an immediate exit as failure.

### GitHub Actions release-build proof

Extend `.github/workflows/ci.yml` with a Windows desktop build job that installs Node and Rust, runs `npm ci`, builds the Tauri release binary without installer bundles, and uploads `desktop.exe` as a workflow artifact.

This job is a build proof, not an updater feed. It catches integration failures that separate `tsc --noEmit` and `cargo check` jobs miss.

### Documentation

Add the root command to the desktop run section of `README.md` and distinguish it from development mode.

## Failure Behavior

- Missing `npm`, `cargo`, local Python runtime, or project files: stop before terminating a running app.
- Dependency synchronization failure: stop before terminating a running app.
- Existing app cannot be stopped: abort the build rather than risk launching an ambiguous binary.
- Build failure: leave the app stopped and return failure; never start the stale binary.
- Expected executable missing after a successful build: return failure.
- New process exits during startup verification: return failure and point to the existing crash log location.

## Verification

- Parse `restart.ps1` with PowerShell's parser and fail on syntax errors.
- Run the existing frontend type check and Rust check.
- Run the integrated Tauri release build through the new restart command.
- Confirm the launched process executable path matches this checkout's release binary and remains alive during the startup window.
- Validate the workflow YAML structurally through the available repository tooling.

## Explicit Non-Goals

- No in-app updater.
- No GitHub release publishing.
- No installer signing or update signing.
- No background polling for new versions.
- No new dependency or PowerShell module.

Those features become justified only after the project defines a versioned, signed release channel.
