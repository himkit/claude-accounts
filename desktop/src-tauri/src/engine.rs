//! Runs the Python engine (`claude-switch`) as a child process.
//!
//! Mirrors `Sources/ClaudeAccountsCore/EngineClient.swift`: the engine path is resolved from an
//! environment override, the bundled sidecar (PyInstaller onedir resource) or the dev source tree.
//! Secrets go to stdin only, never into the arguments. Output is `{ok, output}` where `ok` is
//! exit code 0 and `output` is stdout on success, or the stderr message without `"ERROR: "` on
//! failure.

use serde::Serialize;
use std::env;
use std::ffi::OsString;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

const ENGINE_TIMEOUT: Duration = Duration::from_secs(10 * 60);
/// How long to wait for the stdout/stderr readers after the engine exits. A grandchild that
/// inherited the pipes (for example `xdg-open` launching Claude) keeps them open.
const READER_JOIN_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct EngineResult {
    pub ok: bool,
    pub output: String,
}

impl EngineResult {
    pub fn fail(output: impl Into<String>) -> Self {
        Self {
            ok: false,
            output: output.into(),
        }
    }
}

/// How the engine is started.
#[derive(Debug, Clone, PartialEq)]
pub enum Launch {
    /// A native executable or a shebang script we can execute directly.
    Direct(PathBuf),
    /// The Python source (`claude-switch`) run with `python3`/`python` and `-I`.
    Python { python: PathBuf, script: PathBuf },
    /// Last resort on Windows: the `py -3` launcher.
    PyLauncher { launcher: PathBuf, script: PathBuf },
    /// Windows cannot execute `#!/bin/sh` scripts directly; when `sh` is available (Git-Bash,
    /// MSYS) run the script through it. Used for the fake engines in tests.
    Shell { shell: PathBuf, script: PathBuf },
}

fn engine_file_name() -> &'static str {
    if cfg!(windows) {
        "claude-switch.exe"
    } else {
        "claude-switch"
    }
}

/// The `PATH` the engine runs with. The engine calls `taskkill`, `tasklist`, `curl.exe`, ...
/// and must find the system tools even when the app was started from a minimal environment.
pub fn pinned_path() -> OsString {
    if cfg!(windows) {
        OsString::from(
            r"C:\Windows\System32;C:\Windows;C:\Windows\System32\Wbem;C:\Windows\System32\WindowsPowerShell\v1.0",
        )
    } else if cfg!(target_os = "macos") {
        OsString::from("/usr/bin:/bin:/usr/sbin:/sbin")
    } else {
        OsString::from("/usr/local/bin:/usr/bin:/bin")
    }
}

/// Resolve which engine to run, in the documented order.
pub fn resolve_engine(resource_dir: Option<&Path>) -> Option<Launch> {
    if let Some(spec) = env::var_os("CLAUDE_SWITCH_ENGINE").filter(|value| !value.is_empty()) {
        let path = PathBuf::from(spec);
        if path.is_file() {
            return launch_for_explicit(&path);
        }
    }

    if let Some(dir) = resource_dir {
        let name = engine_file_name();
        // `bundle.resources: ["resources/claude-switch/**/*"]` lands under `resources/claude-switch`;
        // also accept the resource dir directly as `<resource_dir>/claude-switch/claude-switch`.
        for candidate in [
            dir.join("claude-switch").join(name),
            dir.join("resources").join("claude-switch").join(name),
        ] {
            if candidate.is_file() {
                return Some(Launch::Direct(candidate));
            }
        }
    }

    #[cfg(debug_assertions)]
    {
        let dev = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../engine/claude-switch");
        if dev.is_file() {
            return launch_python(&dev);
        }
    }

    None
}

/// The path `engine_run` would spawn (for Settings and diagnostics), or the empty string.
pub fn engine_path(resource_dir: Option<&Path>) -> String {
    match resolve_engine(resource_dir) {
        Some(Launch::Direct(path)) => path.to_string_lossy().into_owned(),
        Some(Launch::Python { script, .. })
        | Some(Launch::PyLauncher { script, .. })
        | Some(Launch::Shell { script, .. }) => script.to_string_lossy().into_owned(),
        None => String::new(),
    }
}

fn launch_for_explicit(path: &Path) -> Option<Launch> {
    let first = first_line(path).unwrap_or_default();
    let shebang = first.starts_with("#!");
    let python_shebang = shebang && first.to_ascii_lowercase().contains("python");
    let named_engine = path
        .file_name()
        .map(|name| name.to_string_lossy().ends_with("claude-switch"))
        .unwrap_or(false);
    let executable = is_executable(path);

    // The Python source of the engine always goes through the resolved interpreter (`-I`); its
    // `#!/usr/bin/python3` shebang would pick the system Python and ignore installations.
    if named_engine && python_shebang {
        return launch_python(path);
    }
    // Tests point at `tests/Fixtures/fake-engine` or `scripts/demo/claude-switch` (sh scripts).
    if shebang && executable {
        #[cfg(windows)]
        if let Some(shell) = find_shell() {
            return Some(Launch::Shell {
                shell,
                script: path.to_path_buf(),
            });
        }
        return Some(Launch::Direct(path.to_path_buf()));
    }
    if named_engine {
        if executable && !shebang {
            // A compiled binary (bundled PyInstaller sidecar).
            return Some(Launch::Direct(path.to_path_buf()));
        }
        return launch_python(path);
    }
    if python_shebang {
        return launch_python(path);
    }
    if executable {
        return Some(Launch::Direct(path.to_path_buf()));
    }
    None
}

fn launch_python(script: &Path) -> Option<Launch> {
    if let Some(python) = find_python() {
        return Some(Launch::Python {
            python,
            script: script.to_path_buf(),
        });
    }
    #[cfg(windows)]
    if let Some(launcher) = find_py_launcher() {
        return Some(Launch::PyLauncher {
            launcher,
            script: script.to_path_buf(),
        });
    }
    None
}

fn first_line(path: &Path) -> Option<String> {
    let mut file = std::fs::File::open(path).ok()?;
    let mut buf = [0u8; 256];
    let n = file.read(&mut buf).ok()?;
    let text = String::from_utf8_lossy(&buf[..n]);
    Some(text.lines().next()?.trim_end_matches('\r').to_string())
}

#[cfg(unix)]
fn is_executable(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    std::fs::metadata(path)
        .map(|meta| meta.is_file() && meta.permissions().mode() & 0o111 != 0)
        .unwrap_or(false)
}

#[cfg(not(unix))]
fn is_executable(path: &Path) -> bool {
    path.is_file()
}

/// Directories to search for a Python interpreter: the current `PATH`, the pinned system `PATH`,
/// and on Windows the per-user Python installs under `%LOCALAPPDATA%\Programs\Python`.
fn python_search_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    let mut push = |dir: PathBuf| {
        if !dir.as_os_str().is_empty() && !dirs.contains(&dir) {
            dirs.push(dir);
        }
    };
    if let Some(path) = env::var_os("PATH") {
        for dir in env::split_paths(&path) {
            push(dir);
        }
    }
    for dir in env::split_paths(&pinned_path()) {
        push(dir);
    }
    #[cfg(windows)]
    if let Some(local) = env::var_os("LOCALAPPDATA") {
        let root = PathBuf::from(local).join("Programs").join("Python");
        if let Ok(entries) = std::fs::read_dir(&root) {
            let mut installs: Vec<PathBuf> = entries
                .filter_map(|entry| entry.ok().map(|e| e.path()))
                .filter(|path| path.is_dir())
                .collect();
            installs.sort();
            installs.reverse();
            for install in installs {
                push(install);
            }
        }
    }
    dirs
}

fn find_python() -> Option<PathBuf> {
    let names: &[&str] = if cfg!(windows) {
        &["python3.exe", "python3", "python.exe", "python"]
    } else {
        &["python3", "python"]
    };
    let dirs = python_search_dirs();
    let mut fallback: Option<PathBuf> = None;
    for name in names {
        for dir in &dirs {
            let candidate = dir.join(name);
            if !is_executable(&candidate) {
                continue;
            }
            // The Windows Store stub (`...\WindowsApps\python.exe`) is a 0-byte alias that opens
            // the Store. Prefer a real install if one exists.
            if cfg!(windows)
                && candidate
                    .to_string_lossy()
                    .to_ascii_lowercase()
                    .contains("windowsapps")
            {
                fallback.get_or_insert(candidate);
                continue;
            }
            return Some(candidate);
        }
    }
    fallback
}

#[cfg(windows)]
fn find_py_launcher() -> Option<PathBuf> {
    let mut dirs = python_search_dirs();
    if let Some(local) = env::var_os("LOCALAPPDATA") {
        dirs.insert(
            0,
            PathBuf::from(local)
                .join("Programs")
                .join("Python")
                .join("Launcher"),
        );
    }
    if let Some(windir) = env::var_os("SystemRoot") {
        dirs.push(PathBuf::from(windir));
    }
    for dir in dirs {
        for name in ["py.exe", "py"] {
            let candidate = dir.join(name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

#[cfg(windows)]
fn find_shell() -> Option<PathBuf> {
    for dir in python_search_dirs() {
        for name in ["sh.exe", "sh"] {
            let candidate = dir.join(name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

fn command_for(launch: &Launch, args: &[String]) -> Command {
    let mut command = match launch {
        Launch::Direct(path) => {
            let mut c = Command::new(path);
            c.args(args);
            c
        }
        Launch::Python { python, script } => {
            let mut c = Command::new(python);
            c.arg("-I").arg(script).args(args);
            c
        }
        Launch::PyLauncher { launcher, script } => {
            let mut c = Command::new(launcher);
            c.args(["-3", "-I"]).arg(script).args(args);
            c
        }
        Launch::Shell { shell, script } => {
            let mut c = Command::new(shell);
            c.arg(script).args(args);
            c
        }
    };
    command.env("PATH", pinned_path());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

/// Run one engine command. `input` goes to stdin and stdin is closed; without input stdin is
/// `/dev/null`. Never rejects: spawn errors, timeouts and non-zero exits all become `ok: false`.
pub fn run_engine(launch: Option<Launch>, args: &[String], input: Option<&str>) -> EngineResult {
    let Some(launch) = launch else {
        return EngineResult::fail("Engine not found. Reinstall the app.");
    };
    let mut command = command_for(&launch, args);
    command.stdout(Stdio::piped()).stderr(Stdio::piped());
    if input.is_some() {
        command.stdin(Stdio::piped());
    } else {
        command.stdin(Stdio::null());
    }

    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(error) => return EngineResult::fail(error.to_string()),
    };

    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();
    let stdout_buf = Arc::new(Mutex::new(Vec::new()));
    let stderr_buf = Arc::new(Mutex::new(Vec::new()));
    let (reader_tx, reader_rx) = mpsc::channel::<u8>();
    let spawn_reader = |pipe: Option<Box<dyn Read + Send>>,
                        buf: Arc<Mutex<Vec<u8>>>,
                        tag: u8| {
        let tx = reader_tx.clone();
        thread::spawn(move || {
            if let Some(mut pipe) = pipe {
                let mut chunk = [0u8; 8192];
                loop {
                    match pipe.read(&mut chunk) {
                        Ok(0) | Err(_) => break,
                        Ok(n) => {
                            let mut guard = buf.lock().unwrap_or_else(|e| e.into_inner());
                            guard.extend_from_slice(&chunk[..n]);
                        }
                    }
                }
            }
            let _ = tx.send(tag);
        });
    };
    spawn_reader(
        stdout_pipe.map(|pipe| Box::new(pipe) as Box<dyn Read + Send>),
        Arc::clone(&stdout_buf),
        0,
    );
    spawn_reader(
        stderr_pipe.map(|pipe| Box::new(pipe) as Box<dyn Read + Send>),
        Arc::clone(&stderr_buf),
        1,
    );
    drop(reader_tx);

    if let Some(text) = input
        && let Some(mut stdin) = child.stdin.take()
    {
        let bytes = text.as_bytes().to_vec();
        // Writing in a thread keeps a large stdin from filling the pipe while the engine is
        // still busy; dropping stdin closes it.
        thread::spawn(move || {
            let _ = stdin.write_all(&bytes);
        });
    }

    let deadline = Instant::now() + ENGINE_TIMEOUT;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) => {
                if Instant::now() >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    break None;
                }
                thread::sleep(Duration::from_millis(20));
            }
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                return EngineResult::fail(error.to_string());
            }
        }
    };

    let Some(status) = status else {
        return EngineResult::fail("The engine did not answer in time.");
    };
    // Wait for both readers with a bounded deadline; on timeout take what has arrived so far.
    // The engine prints its JSON before exiting, so a grandchild holding the pipes open must not
    // hang the command.
    let reader_deadline = Instant::now() + READER_JOIN_TIMEOUT;
    let mut readers_left = 2;
    while readers_left > 0 {
        let Some(left) = reader_deadline.checked_duration_since(Instant::now()) else {
            break;
        };
        match reader_rx.recv_timeout(left) {
            Ok(_) => readers_left -= 1,
            Err(_) => break,
        }
    }
    let stdout_bytes = stdout_buf.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let stderr_bytes = stderr_buf.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let stdout = String::from_utf8_lossy(&stdout_bytes).into_owned();
    let stderr = String::from_utf8_lossy(&stderr_bytes).into_owned();

    if status.success() {
        return EngineResult {
            ok: true,
            output: stdout,
        };
    }
    let message = if stderr.is_empty() { stdout } else { stderr };
    EngineResult {
        ok: false,
        output: message.replace("ERROR: ", "").trim().to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::Mutex;
    use std::time::{SystemTime, UNIX_EPOCH};

    static ENV_LOCK: Mutex<()> = Mutex::new(());

    struct TempDir(PathBuf);

    impl TempDir {
        fn new(tag: &str) -> Self {
            let nanos = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let path = env::temp_dir().join(format!(
                "claude-accounts-{tag}-{}-{nanos}",
                std::process::id()
            ));
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    struct EnvGuard {
        saved: Vec<(&'static str, Option<OsString>)>,
    }

    impl EnvGuard {
        fn apply(vars: &[(&'static str, OsString)]) -> Self {
            let mut saved = Vec::new();
            for (key, value) in vars {
                saved.push((*key, env::var_os(key)));
                unsafe { env::set_var(key, value) };
            }
            Self { saved }
        }
    }

    impl Drop for EnvGuard {
        fn drop(&mut self) {
            for (key, value) in self.saved.drain(..) {
                unsafe {
                    match value {
                        Some(value) => env::set_var(key, value),
                        None => env::remove_var(key),
                    }
                }
            }
        }
    }

    fn lock() -> std::sync::MutexGuard<'static, ()> {
        ENV_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn sh_available() -> bool {
        Command::new("sh")
            .arg("-c")
            .arg("exit 0")
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map(|status| status.success())
            .unwrap_or(false)
    }

    fn write_script(dir: &Path, name: &str, body: &str) -> PathBuf {
        let path = dir.join(name);
        fs::write(&path, body).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
        }
        path
    }

    #[test]
    fn status_against_real_engine() {
        let _guard = lock();
        let engine = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../engine/claude-switch");
        if !engine.is_file() {
            eprintln!("skipping: {} not found", engine.display());
            return;
        }
        let tmp = TempDir::new("status");
        let _env = EnvGuard::apply(&[
            ("CLAUDE_SWITCH_ENGINE", engine.clone().into_os_string()),
            ("CLAUDE_APP_DIR", tmp.path().join("app").into_os_string()),
            ("CLAUDE_SWITCH_HOME", tmp.path().join("home").into_os_string()),
            ("CLAUDE_SWITCH_BACKUPS", tmp.path().join("backups").into_os_string()),
            ("CLAUDE_SWITCH_TEST", OsString::from("1")),
        ]);
        let launch = resolve_engine(None);
        assert!(launch.is_some(), "engine should resolve");
        let result = run_engine(launch, &["status".to_string()], None);
        assert!(result.ok, "status failed: {}", result.output);
        let json: serde_json::Value = serde_json::from_str(&result.output).unwrap();
        assert!(json.get("accounts").is_some_and(|v| v.is_array()));
    }

    #[test]
    fn failure_uses_stderr_without_error_prefix() {
        let _guard = lock();
        if cfg!(windows) && !sh_available() {
            eprintln!("skipping: no sh on Windows");
            return;
        }
        let tmp = TempDir::new("fail");
        let engine = write_script(
            tmp.path(),
            "fake-engine",
            "#!/bin/sh\necho \"ERROR: Claude did not quit.\" >&2\nexit 1\n",
        );
        let _env = EnvGuard::apply(&[("CLAUDE_SWITCH_ENGINE", engine.into_os_string())]);
        let launch = resolve_engine(None);
        assert!(matches!(launch, Some(Launch::Direct(_))));
        let result = run_engine(launch, &["fail".to_string()], None);
        assert!(!result.ok);
        assert_eq!(result.output, "Claude did not quit.");
    }

    #[test]
    fn stdin_is_passed_to_the_engine() {
        let _guard = lock();
        if cfg!(windows) && !sh_available() {
            eprintln!("skipping: no sh on Windows");
            return;
        }
        let tmp = TempDir::new("stdin");
        let engine = write_script(
            tmp.path(),
            "fake-engine",
            "#!/bin/sh\nread -r line\necho \"{\\\"got\\\": \\\"$line\\\"}\"\n",
        );
        let _env = EnvGuard::apply(&[("CLAUDE_SWITCH_ENGINE", engine.into_os_string())]);
        let launch = resolve_engine(None);
        let result = run_engine(launch, &[], Some("secret-value"));
        assert!(result.ok, "stdin fake failed: {}", result.output);
        let json: serde_json::Value = serde_json::from_str(&result.output).unwrap();
        assert_eq!(json["got"], "secret-value");
    }

    #[test]
    fn python_engine_source_uses_the_interpreter() {
        let _guard = lock();
        let tmp = TempDir::new("python");
        let engine = write_script(
            tmp.path(),
            "claude-switch",
            "#!/usr/bin/python3 -I\nimport sys\nprint(sys.flags.isolated)\n",
        );
        let _env = EnvGuard::apply(&[("CLAUDE_SWITCH_ENGINE", engine.into_os_string())]);
        match resolve_engine(None) {
            Some(Launch::Python { script, .. }) => assert_eq!(script, tmp.path().join("claude-switch")),
            other => panic!("expected python launch, got {other:?}"),
        }
    }

    #[test]
    fn missing_engine_is_reported() {
        let result = run_engine(None, &["status".to_string()], None);
        assert!(!result.ok);
        assert_eq!(result.output, "Engine not found. Reinstall the app.");
    }

    #[cfg(unix)]
    #[test]
    fn reader_join_is_bounded_when_grandchild_keeps_pipe_open() {
        let _guard = lock();
        let tmp = TempDir::new("grandchild");
        let engine = write_script(
            tmp.path(),
            "fake-engine",
            "#!/bin/sh\necho '{\"accounts\": []}'\nsleep 30 &\nexit 0\n",
        );
        let _env = EnvGuard::apply(&[("CLAUDE_SWITCH_ENGINE", engine.into_os_string())]);
        let launch = resolve_engine(None);
        let started = Instant::now();
        let result = run_engine(launch, &[], None);
        let elapsed = started.elapsed();
        assert!(result.ok, "grandchild fake failed: {}", result.output);
        assert_eq!(result.output.trim(), "{\"accounts\": []}");
        assert!(
            elapsed < Duration::from_secs(7),
            "run_engine waited on the grandchild: {elapsed:?}"
        );
    }
}
