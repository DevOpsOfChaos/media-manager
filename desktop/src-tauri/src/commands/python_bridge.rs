use serde_json::Value;
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;
use tauri::Emitter;
/// Hardened Python discovery, env setup, and subprocess execution for
/// calling `python -m media_manager.<module>` from Tauri commands.
#[derive(Debug)]
pub struct PythonBridge {
    executable: String,
    project_root: PathBuf,
    settings_path: Option<String>,
}

impl PythonBridge {
    /// Resolve the singleton bridge config.
    ///
    /// Order of precedence for Python executable:
    ///   1. `MEDIA_MANAGER_PYTHON` env var (absolute path)
    ///   2. Repository-local `.venv` (preferred desktop runtime)
    ///   3. `VIRTUAL_ENV` → `$VIRTUAL_ENV/Scripts/python.exe` (Windows)
    ///   4. `CONDA_PREFIX` → `$CONDA_PREFIX/python.exe` (Windows)
    ///   5. `python`, `python3` from PATH
    ///
    /// Order for project root (used as working dir + `PYTHONPATH` base):
    ///   1. `MEDIA_MANAGER_PROJECT_ROOT` env var
    ///   2. Compile-time `CARGO_MANIFEST_DIR/../..` (dev fallback)
    ///
    /// Order for settings path:
    ///   1. `MEDIA_MANAGER_SETTINGS_PATH` env var
    ///   2. `None` — Python uses its own default
    pub fn get() -> &'static Result<PythonBridge, String> {
        static INSTANCE: OnceLock<Result<PythonBridge, String>> = OnceLock::new();
        INSTANCE.get_or_init(Self::resolve)
    }

    fn resolve() -> Result<PythonBridge, String> {
        let project_root = resolve_project_root()?;
        let executable = find_python(&project_root)?;
        let settings_path = std::env::var("MEDIA_MANAGER_SETTINGS_PATH").ok();

        Ok(PythonBridge {
            executable,
            project_root,
            settings_path,
        })
    }

    // ── accessors for diagnostics ──

    pub fn executable(&self) -> &str {
        &self.executable
    }

    pub fn project_root(&self) -> &Path {
        &self.project_root
    }

    pub fn settings_path(&self) -> Option<&str> {
        self.settings_path.as_deref()
    }

    /// Compute the PYTHONPATH that would be used for subprocess calls.
    pub fn effective_pythonpath(&self) -> String {
        let src_dir = self.project_root.join("src");
        let separator = if cfg!(windows) { ";" } else { ":" };
        let existing = std::env::var("PYTHONPATH").unwrap_or_default();
        if existing.is_empty() {
            src_dir.to_string_lossy().to_string()
        } else {
            format!("{}{separator}{existing}", src_dir.display())
        }
    }

    /// Run a Python bridge module — spawns Python, waits for completion, returns (stdout, stderr) as raw strings.
    #[allow(dead_code)]
    pub fn run_module_raw(
        &self,
        module: &str,
        action: &str,
        extra_args: &[&str],
        stdin_json: Option<&str>,
    ) -> Result<(String, String), String> {
        let full_module = format!("media_manager.{module}");
        let src_dir = self.project_root.join("src");

        let mut env_vars: HashMap<String, String> =
            std::env::vars().collect();

        let separator = if cfg!(windows) { ";" } else { ":" };
        let existing = env_vars.get("PYTHONPATH").cloned().unwrap_or_default();
        let new_pythonpath = if existing.is_empty() {
            src_dir.to_string_lossy().to_string()
        } else {
            format!("{}{separator}{existing}", src_dir.display())
        };
        env_vars.insert("PYTHONPATH".into(), new_pythonpath);

        if let Some(ref sp) = self.settings_path {
            env_vars.insert("MEDIA_MANAGER_SETTINGS_PATH".into(), sp.clone());
        }

        let mut args: Vec<String> = vec![
            "-m".into(),
            full_module,
            action.into(),
        ];
        for a in extra_args {
            args.push(a.to_string());
        }

        if let Some(ref sp) = self.settings_path {
            args.push("--settings-path".into());
            args.push(sp.clone());
        }

        let mut cmd = Command::new(&self.executable);
        cmd.args(&args)
            .current_dir(&self.project_root)
            .env_clear()
            .envs(&env_vars)
            .stdin(if stdin_json.is_some() {
                Stdio::piped()
            } else {
                Stdio::null()
            })
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
        let mut child = cmd.spawn().map_err(|e| {
            format!(
                "Failed to spawn Python ({}): {e}\n\
                 Project root: {}\n\
                 Hint: Set MEDIA_MANAGER_PYTHON to the correct python executable.",
                self.executable,
                self.project_root.display(),
            )
        })?;

        if let Some(input) = stdin_json {
            if let Some(mut stdin) = child.stdin.take() {
                stdin
                    .write_all(input.as_bytes())
                    .map_err(|e| format!("Failed to write stdin: {e}"))?;
            }
        }

        let output = child
            .wait_with_output()
            .map_err(|e| format!("Python process error: {e}"))?;

        if !output.status.success() {
            let stderr_text = String::from_utf8_lossy(&output.stderr)
                .trim()
                .to_string();
            let detail = if stderr_text.is_empty() {
                format!("exit code {}", output.status.code().unwrap_or(-1))
            } else {
                if let Ok(err_val) = serde_json::from_str::<Value>(&stderr_text) {
                    err_val
                        .get("error")
                        .and_then(|v| v.as_str())
                        .unwrap_or(&stderr_text)
                        .to_string()
                } else {
                    stderr_text
                }
            };
            return Err(format!(
                "Python bridge error ({module} {action}): {detail}"
            ));
        }

        let stdout_text = String::from_utf8_lossy(&output.stdout).to_string();
        let stderr_text = String::from_utf8_lossy(&output.stderr).to_string();

        if stdout_text.trim().is_empty() {
            return Err(format!(
                "Python bridge returned empty output ({module} {action})."
            ));
        }

        Ok((stdout_text, stderr_text))
    }

    /// Run a Python bridge module — spawns Python, waits for completion, returns parsed stdout JSON.
    pub fn run_module(
        &self,
        module: &str,
        action: &str,
        extra_args: &[&str],
        stdin_json: Option<&str>,
    ) -> Result<Value, String> {
        let full_module = format!("media_manager.{module}");
        let src_dir = self.project_root.join("src");

        let mut env_vars: HashMap<String, String> =
            std::env::vars().collect();

        let separator = if cfg!(windows) { ";" } else { ":" };
        let existing = env_vars.get("PYTHONPATH").cloned().unwrap_or_default();
        let new_pythonpath = if existing.is_empty() {
            src_dir.to_string_lossy().to_string()
        } else {
            format!("{}{separator}{existing}", src_dir.display())
        };
        env_vars.insert("PYTHONPATH".into(), new_pythonpath);

        if let Some(ref sp) = self.settings_path {
            env_vars.insert("MEDIA_MANAGER_SETTINGS_PATH".into(), sp.clone());
        }

        let mut args: Vec<String> = vec![
            "-m".into(),
            full_module,
            action.into(),
        ];
        for a in extra_args {
            args.push(a.to_string());
        }

        if let Some(ref sp) = self.settings_path {
            args.push("--settings-path".into());
            args.push(sp.clone());
        }

        let max_retries = 2;
        let mut last_error = String::new();
        for attempt in 0..=max_retries {
            let mut cmd = Command::new(&self.executable);
            cmd.args(&args)
                .current_dir(&self.project_root)
                .env_clear()
                .envs(&env_vars)
                .stdin(if stdin_json.is_some() {
                    Stdio::piped()
                } else {
                    Stdio::null()
                })
                .stdout(Stdio::piped())
                .stderr(Stdio::piped());
            #[cfg(windows)]
            cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
            let mut child = cmd.spawn().map_err(|e| {
                format!(
                    "Failed to spawn Python ({}): {e}\n\
                     Project root: {}\n\
                     Hint: Set MEDIA_MANAGER_PYTHON to the correct python executable.",
                    self.executable,
                    self.project_root.display(),
                )
            })?;

            if let Some(input) = stdin_json {
                if let Some(mut stdin) = child.stdin.take() {
                    stdin
                        .write_all(input.as_bytes())
                        .map_err(|e| format!("Failed to write stdin: {e}"))?;
                }
            }

            let output = child
                .wait_with_output()
                .map_err(|e| format!("Python process error: {e}"))?;

            if !output.status.success() {
                let stderr_text = String::from_utf8_lossy(&output.stderr)
                    .trim()
                    .to_string();
                let detail = if stderr_text.is_empty() {
                    format!("exit code {}", output.status.code().unwrap_or(-1))
                } else {
                    if let Ok(err_val) = serde_json::from_str::<Value>(&stderr_text) {
                        err_val
                            .get("error")
                            .and_then(|v| v.as_str())
                            .unwrap_or(&stderr_text)
                            .to_string()
                    } else {
                        stderr_text
                    }
                };
                let err_msg = format!(
                    "Python bridge error ({module} {action}): {detail}"
                );
                if attempt < max_retries {
                    last_error = err_msg;
                    std::thread::sleep(Duration::from_millis(500));
                    continue;
                }
                return Err(err_msg);
            }

            let stdout_text = String::from_utf8_lossy(&output.stdout);
            let trimmed = stdout_text.trim();
            if trimmed.is_empty() {
                let err_msg = format!(
                    "Python bridge returned empty output ({module} {action})."
                );
                if attempt < max_retries {
                    last_error = err_msg;
                    std::thread::sleep(Duration::from_millis(500));
                    continue;
                }
                return Err(err_msg);
            }

            let value = serde_json::from_str(trimmed).map_err(|e| {
                let preview: String = trimmed
                    .chars()
                    .take(300)
                    .collect();
                format!(
                    "Failed to parse Python bridge output as JSON ({module} {action}): {e}\n\
                     Raw output (first 300 chars): {preview}"
                )
            });

            match value {
                Ok(v) => return Ok(v),
                Err(err_msg) => {
                    if attempt < max_retries {
                        last_error = err_msg;
                        std::thread::sleep(Duration::from_millis(500));
                        continue;
                    }
                    return Err(err_msg);
                }
            }
        }

        Err(last_error)
    }

    /// Run a Python bridge module with real-time progress event forwarding.
    /// Reads stderr line-by-line; lines containing `"kind":"progress"` are emitted
    /// as `operation:progress` events to the Tauri frontend.
    pub fn run_module_streaming(
        &self,
        app: &tauri::AppHandle,
        module: &str,
        action: &str,
        extra_args: &[&str],
        stdin_json: Option<&str>,
    ) -> Result<(String, String), String> {
        let full_module = format!("media_manager.{module}");
        let src_dir = self.project_root.join("src");

        let mut env_vars: HashMap<String, String> =
            std::env::vars().collect();

        let separator = if cfg!(windows) { ";" } else { ":" };
        let existing = env_vars.get("PYTHONPATH").cloned().unwrap_or_default();
        let new_pythonpath = if existing.is_empty() {
            src_dir.to_string_lossy().to_string()
        } else {
            format!("{}{separator}{existing}", src_dir.display())
        };
        env_vars.insert("PYTHONPATH".into(), new_pythonpath);

        if let Some(ref sp) = self.settings_path {
            env_vars.insert("MEDIA_MANAGER_SETTINGS_PATH".into(), sp.clone());
        }

        let mut args: Vec<String> = vec![
            "-m".into(),
            full_module,
            action.into(),
        ];
        for a in extra_args {
            args.push(a.to_string());
        }

        if let Some(ref sp) = self.settings_path {
            args.push("--settings-path".into());
            args.push(sp.clone());
        }

        let mut cmd = Command::new(&self.executable);
        cmd.args(&args)
            .current_dir(&self.project_root)
            .env_clear()
            .envs(&env_vars)
            .stdin(if stdin_json.is_some() {
                Stdio::piped()
            } else {
                Stdio::null()
            })
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
        let mut child = cmd.spawn().map_err(|e| {
            format!(
                "Failed to spawn Python ({}): {e}\n\
                 Project root: {}\n\
                 Hint: Set MEDIA_MANAGER_PYTHON to the correct python executable.",
                self.executable,
                self.project_root.display(),
            )
        })?;

        if let Some(input) = stdin_json {
            if let Some(mut stdin) = child.stdin.take() {
                stdin
                    .write_all(input.as_bytes())
                    .map_err(|e| format!("Failed to write stdin: {e}"))?;
            }
        }

        let stderr_reader = child.stderr.take()
            .map(|s| BufReader::new(s));
        let stderr_lines: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
        let mut stderr_thread = None;

        if let Some(reader) = stderr_reader {
            let app_handle = app.clone();
            let captured_stderr = Arc::clone(&stderr_lines);
            stderr_thread = Some(std::thread::spawn(move || {
                for line in reader.lines() {
                    if let Ok(line) = line {
                        let trimmed = line.trim();
                        let mut emitted_progress = false;
                        if let Ok(val) = serde_json::from_str::<Value>(trimmed) {
                            if val.get("kind").and_then(|v| v.as_str()) == Some("progress") {
                                let _ = app_handle.emit("operation:progress", &val);
                                emitted_progress = true;
                            }
                        }
                        if !emitted_progress {
                            if let Ok(mut lines) = captured_stderr.lock() {
                                lines.push(line);
                            }
                        }
                    }
                }
            }));
        }

        let output = child
            .wait_with_output()
            .map_err(|e| format!("Python process error: {e}"))?;
        if let Some(handle) = stderr_thread {
            let _ = handle.join();
        }
        let captured_stderr = stderr_lines
            .lock()
            .map(|lines| lines.join("\n"))
            .unwrap_or_default();

        if !output.status.success() {
            let output_stderr = String::from_utf8_lossy(&output.stderr);
            let stderr_text = if captured_stderr.trim().is_empty() {
                output_stderr.trim().to_string()
            } else {
                captured_stderr.trim().to_string()
            };
            let detail = if stderr_text.is_empty() {
                format!("exit code {}", output.status.code().unwrap_or(-1))
            } else {
                if let Ok(err_val) = serde_json::from_str::<Value>(&stderr_text) {
                    err_val
                        .get("error")
                        .and_then(|v| v.as_str())
                        .unwrap_or(&stderr_text)
                        .to_string()
                } else {
                    stderr_text
                }
            };
            return Err(format!(
                "Python bridge error ({module} {action}): {detail}"
            ));
        }

        let stdout_text = String::from_utf8_lossy(&output.stdout).to_string();
        let output_stderr = String::from_utf8_lossy(&output.stderr);
        let stderr_text = if captured_stderr.is_empty() {
            output_stderr.to_string()
        } else {
            captured_stderr
        };

        if stdout_text.trim().is_empty() {
            return Err(format!(
                "Python bridge returned empty output ({module} {action})."
            ));
        }

        Ok((stdout_text, stderr_text))
    }
}

fn venv_python_path(venv: &Path) -> PathBuf {
    if cfg!(windows) {
        venv.join("Scripts").join("python.exe")
    } else {
        venv.join("bin").join("python")
    }
}

fn find_python(project_root: &Path) -> Result<String, String> {
    // 1. Explicit override
    if let Ok(path) = std::env::var("MEDIA_MANAGER_PYTHON") {
        let p = Path::new(&path);
        if p.is_file() || p.with_extension("exe").is_file() {
            return Ok(path);
        }
        // Try the path as-is even if not found — user knows best
        return Ok(path);
    }

    // 2. Repository-local virtual environment. This avoids accidentally using
    // unrelated PATH shims such as PlatformIO's Python environment.
    let repo_venv_python = venv_python_path(&project_root.join(".venv"));
    if repo_venv_python.is_file() {
        return Ok(repo_venv_python.to_string_lossy().to_string());
    }

    // 3. Active virtual environment
    if let Ok(venv) = std::env::var("VIRTUAL_ENV") {
        let venv_python = venv_python_path(Path::new(&venv));
        if venv_python.is_file() {
            return Ok(venv_python.to_string_lossy().to_string());
        }
    }

    // 4. Conda
    if let Ok(conda_prefix) = std::env::var("CONDA_PREFIX") {
        let conda_python = if cfg!(windows) {
            Path::new(&conda_prefix).join("python.exe")
        } else {
            Path::new(&conda_prefix).join("bin").join("python")
        };
        if conda_python.is_file() {
            return Ok(conda_python.to_string_lossy().to_string());
        }
    }

    // 5. Fall back to PATH
    for candidate in &["python", "python3"] {
        let mut cmd = Command::new(candidate);
        cmd.arg("--version").stdout(Stdio::null()).stderr(Stdio::null());
        #[cfg(windows)]
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
        if cmd.status().is_ok() {
            return Ok(candidate.to_string());
        }
    }

    Err(
        "Python not found.\n\
         Tried: MEDIA_MANAGER_PYTHON env, repo .venv, VIRTUAL_ENV, CONDA_PREFIX, python, python3.\n\
         Set MEDIA_MANAGER_PYTHON to the python executable path."
            .into(),
    )
}

fn resolve_project_root() -> Result<PathBuf, String> {
    // 1. Explicit override
    if let Ok(root) = std::env::var("MEDIA_MANAGER_PROJECT_ROOT") {
        let p = Path::new(&root);
        if p.is_dir() {
            return Ok(p.to_path_buf());
        }
    }

    // 2. Compile-time fallback: CARGO_MANIFEST_DIR is desktop/src-tauri/
    //    so parent is src-tauri/, parent.parent is desktop/, parent.parent.parent is repo root
    let manifest_dir = Path::new(env!("CARGO_MANIFEST_DIR"));
    // desktop/src-tauri → repo root (two levels up)
    let candidate = manifest_dir
        .parent() // src-tauri
        .and_then(|p| p.parent()) // desktop
        .and_then(|p| p.parent()); // repo root

    if let Some(root) = candidate {
        if root.join("src").join("media_manager").is_dir() {
            return Ok(root.to_path_buf());
        }
    }

    // 3. Walk up from current dir looking for pyproject.toml
    if let Ok(cwd) = std::env::current_dir() {
        let mut current = cwd.as_path();
        for _ in 0..6 {
            if current.join("pyproject.toml").is_file()
                && current.join("src").join("media_manager").is_dir()
            {
                return Ok(current.to_path_buf());
            }
            if let Some(parent) = current.parent() {
                current = parent;
            } else {
                break;
            }
        }
    }

    Err(format!(
        "Could not resolve project root.\n\
         Set MEDIA_MANAGER_PROJECT_ROOT to the repository root (contains src/media_manager/).\n\
         Compile-time manifest: {}",
        env!("CARGO_MANIFEST_DIR")
    ))
}

// ── tests ──

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_find_python_returns_something() {
        // In dev, we should always find at least one python
        let result = resolve_project_root().and_then(|root| find_python(&root));
        assert!(
            result.is_ok(),
            "find_python() failed: {result:?}. Set MEDIA_MANAGER_PYTHON if needed."
        );
    }

    #[test]
    fn test_find_python_respects_env_override() {
        // Safety: save and restore the env var
        let saved = std::env::var("MEDIA_MANAGER_PYTHON").ok();
        std::env::set_var("MEDIA_MANAGER_PYTHON", "nonexistent-python-test");
        let result = find_python(Path::new("."));
        assert_eq!(result.unwrap(), "nonexistent-python-test");
        // Restore
        match saved {
            Some(v) => std::env::set_var("MEDIA_MANAGER_PYTHON", v),
            None => std::env::remove_var("MEDIA_MANAGER_PYTHON"),
        }
    }

    #[test]
    fn test_find_python_prefers_repo_venv_before_active_env() {
        let saved_override = std::env::var("MEDIA_MANAGER_PYTHON").ok();
        let saved_venv = std::env::var("VIRTUAL_ENV").ok();
        let saved_conda = std::env::var("CONDA_PREFIX").ok();

        std::env::remove_var("MEDIA_MANAGER_PYTHON");
        std::env::remove_var("CONDA_PREFIX");

        let base = std::env::temp_dir().join(format!(
            "media-manager-python-bridge-test-{}",
            std::process::id()
        ));
        let repo_python = venv_python_path(&base.join(".venv"));
        let active_python = venv_python_path(&base.join("other-venv"));
        std::fs::create_dir_all(repo_python.parent().unwrap()).unwrap();
        std::fs::create_dir_all(active_python.parent().unwrap()).unwrap();
        std::fs::write(&repo_python, b"").unwrap();
        std::fs::write(&active_python, b"").unwrap();
        std::env::set_var("VIRTUAL_ENV", base.join("other-venv"));

        let result = find_python(&base).unwrap();
        assert_eq!(result, repo_python.to_string_lossy().to_string());

        let _ = std::fs::remove_dir_all(&base);
        match saved_override {
            Some(v) => std::env::set_var("MEDIA_MANAGER_PYTHON", v),
            None => std::env::remove_var("MEDIA_MANAGER_PYTHON"),
        }
        match saved_venv {
            Some(v) => std::env::set_var("VIRTUAL_ENV", v),
            None => std::env::remove_var("VIRTUAL_ENV"),
        }
        match saved_conda {
            Some(v) => std::env::set_var("CONDA_PREFIX", v),
            None => std::env::remove_var("CONDA_PREFIX"),
        }
    }

    #[test]
    fn test_resolve_project_root_finds_repo() {
        let result = resolve_project_root();
        assert!(
            result.is_ok(),
            "resolve_project_root() failed: {result:?}"
        );
        let root = result.unwrap();
        assert!(
            root.join("src").join("media_manager").is_dir(),
            "Resolved root {root:?} does not contain src/media_manager/"
        );
    }

    #[test]
    fn test_bridge_config_resolves() {
        let result = PythonBridge::resolve();
        assert!(result.is_ok(), "PythonBridge::resolve() failed: {result:?}");
    }

    #[test]
    fn test_diagnostics_accessors() {
        let result = PythonBridge::resolve();
        assert!(result.is_ok(), "PythonBridge::resolve() failed: {result:?}");
        let bridge = result.unwrap();

        let exe = bridge.executable();
        assert!(!exe.is_empty(), "executable should not be empty");

        let root = bridge.project_root();
        assert!(
            root.join("src").join("media_manager").is_dir(),
            "project_root should contain src/media_manager/"
        );

        let pp = bridge.effective_pythonpath();
        assert!(!pp.is_empty(), "effective_pythonpath should not be empty");
        assert!(
            pp.contains("src"),
            "PYTHONPATH should contain src/: {pp}"
        );
    }
}
