# Engine platforms (macOS, Linux, Windows)

`engine/claude-switch` is one Python file with the same commands and JSON on all three
platforms. The macOS paths are the original code moved into `_macos_*` / `*_macos`
functions; Linux and Windows add their own branches. The hard rule of ARCHITECTURE.md
stands everywhere: **only the engine changes files**; the host app spawns it as a child
process with `PATH` pinned to system directories, reads JSON on stdout, reads
`ERROR: ...` on stderr with exit 1 (2 for a wrong command line), and passes secrets (macOS only) on stdin.

## Paths and environment overrides

| What | macOS | Linux | Windows |
|---|---|---|---|
| `APP` (Claude data) | `~/Library/Application Support/Claude` | `$XDG_CONFIG_HOME/Claude`, else `~/.config/Claude` | `%APPDATA%\Claude` |
| `BASE` (profiles, settings, journal, log) | `~/Library/Application Support/Claude Account Switcher` | `$XDG_DATA_HOME/claude-account-switcher`, else `~/.local/share/claude-account-switcher` | `%APPDATA%\Claude Account Switcher` |
| `BACKUPS` | `~/Backups/claude-sessions` | same | same |
| Claude executable (`CLAUDE_BIN`) | `/Applications/Claude.app/Contents/MacOS/Claude` | `claude` on `PATH`, else `claude` | `%LOCALAPPDATA%\AnthropicClaude\claude.exe` |
| User bin folder (uninstall links) | `~/.local/bin` | `~/.local/bin` | `%LOCALAPPDATA%\Microsoft\WindowsApps`, `%USERPROFILE%\bin` |

The base folder for `HOME` is `os.environ["HOME"]` when set, else `expanduser("~")`, so a
test or host with a fake `HOME` never leaks to the real profile (Windows `expanduser` uses
`USERPROFILE`, which tests also point at the fake home). Overrides: `CLAUDE_APP_DIR`,
`CLAUDE_SWITCH_HOME`, `CLAUDE_SWITCH_BACKUPS`, `CLAUDE_SWITCH_CLAUDE_BIN`,
`CLAUDE_INFO_PLIST` (macOS), `CLAUDE_SWITCH_TEST` (fake running/quit/open and safe
uninstall), plus the existing update test seams. `status` returns
`"paths": {"app", "base", "backups"}` so the host app can show real folders.
`verifiedVersions` stays the macOS key; Linux and Windows use `verifiedVersions.linux` and
`verifiedVersions.windows`.

## Claude process handling

- **Running:** macOS `ps -axo comm` (exact exe path); Linux reads `/proc/<pid>/exe` and
  matches its **realpath basename** against the configured desktop exe via the pure helper
  `is_desktop_process(exe, comm, configured)` — `comm` is never trusted (Claude Code is
  also `claude`) and processes whose exe is the Claude Code CLI
  (`node_modules/@anthropic-ai/claude-code`, `~/.claude/local`, `~/.local/bin/claude`
  script/symlink) are always skipped. The Linux default `CLAUDE_BIN` is desktop-specific:
  candidates by basename `claude-desktop`, `Claude`, `claude-desktop-bin`, and `claude`
  **only** when its realpath is inside a desktop install (`/opt/claude*`,
  `/usr/lib/claude-desktop*`, AppImage paths `/usr/bin/claude-desktop`,
  `~/.local/bin/claude-desktop`); the fallback name is `claude-desktop`. It is never
  `shutil.which("claude")` (the Code CLI). `CLAUDE_SWITCH_CLAUDE_BIN` overrides it.
  Windows lists the processes named like `CLAUDE_BIN` with the Toolhelp API and tells them apart
  by full path (`windows_process_kind`), because the Claude Code CLI is `claude.exe` too. The
  desktop app is in the folder of `CLAUDE_BIN`, in `AnthropicClaude` or in `WindowsApps\Claude_*`.
- **Quit:** macOS `osascript ... tell application id "com.anthropic.claudefordesktop" to
  quit`; Linux SIGTERM to the matching desktop PIDs, wait up to `QUIT_WAIT`, then SIGKILL;
  Windows `taskkill /PID` for the desktop processes only (WM_CLOSE), wait, then `taskkill /F /PID`.
  A `claude.exe` in a folder that is neither the desktop app nor a known CLI install stops the
  command before any change, with its path in the message.
- **CLI logins:** `cli ...`, `switch --cli` and the CLI fields of `status` work on every platform.
  `status` also returns `cliSupported` and `cliStore` (`keychain`, `file` or `dpapi`).

  | | macOS | Linux | Windows |
  |---|---|---|---|
  | Tokens of the CLI in use | Keychain item `Claude Code-credentials` | `~/.claude/.credentials.json` | `%USERPROFILE%\.claude\.credentials.json` |
  | Saved CLI logins | Keychain items `Claude Accounts CLI` | `BASE/cli-logins/<account>.json`, folder 700, file 600 | `BASE\cli-logins\<account>.dpapi`, DPAPI for this user |
  | claude sessions (`cli sessions`) | `ps` + `lsof` | `/proc` (exe, cmdline, cwd, parents) | Toolhelp snapshot + `NtQueryInformationProcess` command line; no folder |
  | `cli quit-sessions [<pid>...]` | SIGTERM | SIGTERM | refused: a console program has no SIGTERM, so the user types `/exit` |

  Every secret file is written by `write_private`: a temporary file created with mode 600, fsync,
  then a rename, so no other user can read it at any time and a crash leaves the old or the new
  file. An account ID that is not a plain UUID gets a hash as its file name. The matching rules
  for sessions are one pure function, `cli_sessions_from`, tested with Linux and Windows process
  tables on every platform. `CLI_SUPPORTED` stays as a switch (tests set it to false).
- **Open:** `claude://` URL scheme everywhere: macOS `open`, Linux `xdg-open`, Windows
  `os.startfile`. On POSIX the launcher is spawned with `stdin/stdout/stderr=DEVNULL`,
  `start_new_session=True`, `close_fds=True` and without waiting, so the launched Claude
  never inherits the engine's stdout/stderr pipes (the host waits for those pipes). Test
  mode (`CLAUDE_SWITCH_TEST=1`) uses `APP/.running` and never launches anything.
- **Version:** macOS reads `Info.plist`; Windows reads the exe version resource with
  ctypes `GetFileVersionInfoW` when `CLAUDE_SWITCH_CLAUDE_BIN` is an existing `.exe`, else
  `"unknown"`; Linux `dpkg-query -W -f='${Version}' claude-desktop`, else `"unknown"`.

## File operations

- **No rsync.** Backup (overwrite), restore (mirror with delete), pre-restore backup and
  restore-removed (skip files as new or newer in the destination) use `sync_tree()` in
  Python. Files are copied with `shutil.copy2`, so mtimes are preserved for `sync`.
- **UTF-8 everywhere.** Every text open and text subprocess uses `encoding="utf-8"`
  (`errors="replace"` for logs and transcript tails); stdout/stderr are reconfigured to
  UTF-8. `load_login()` parses `config.json` strictly and raises `Fail` before deleting
  anything if it exists but cannot be parsed (so `recover()`, which bypasses `guard()`,
  can never replace a user's config with `{}`). `load_login()` also refuses a non-object
  config.
- **Windows-safe deletes and replaces.** `remove_path()` retries on `PermissionError`/OSError
  (AV scanners, indexers, Claude/Electron children) with short backoff, clears read-only
  bits, then raises `Fail` instead of half-deleting. `copy_file()`, `replace_path()` and
  `write_json()` retry the same way (a concurrent `status` reader may hold a file).
  `shutil.rmtree` uses an `onerror` that clears the read-only bit; `copytree` uses
  `dirs_exist_ok=True` and `ignore_dangling_symlinks=True`. `long_path()` adds the
  `\\?\` prefix on Windows above 240 characters in the delete/copy/move/login helpers.
- **Journal:** `checkpoint()` fsyncs the journal temp file before the rename. `end_journal()`
  removes `journal.json` through `remove_path()` (retries on Windows locks); a journal that
  is already gone is not an error. `recover()` never raises: a failed rollback/finish logs
  the error, keeps the journal and returns `{"ok": false, ..., "message": "Recovery did
  not finish. Close Claude and run recover again."}`. A busy lock returns
  `{"ok": true, "recovered": false, "running": true}`.
- **Profile folders:** account folders are UUIDs. Staging `PROFILES/<acc>.tmp` /
  `PROFILES/<acc>.old` folders and the `tmp`/`update` working folders are never accounts:
  `known_accounts()`/`profile_names()`, account enumeration from sessions, `status`/`list`
  and `restore-removed` skip names ending in `.tmp`/`.old`, hidden names, `tmp` and
  `update`. A leftover tmp/old folder therefore cannot create ghost accounts or make
  `resolve("<uuid>")` ambiguous.
- **Saving a login while Claude runs** (`save_login` mode `auto`/`signin`): the profile is
  built in `dest.tmp`; if any file (including LevelDB files) cannot be copied, or any build
  step raises `Fail`/OSError, the temp folder is removed, the error propagates, and the
  previous profile stays untouched. The old profile is moved aside to `dest.old` before
  the swap (via `replace_path`) so even a failed rename keeps the previous saved login;
  the `.old` cleanup goes through `remove_path()` (retries, read-only fallback) and a
  remaining `.old` is logged and ignored by account enumeration.
- **SQLite URIs:** Windows uses `pathlib.Path(path).as_uri() + "?immutable=1"` (absolute
  `file:///C:/...`); POSIX keeps `file:<path>?...`.
- **Permissions:** `os.umask(0o077)` is POSIX only. On Windows profiles live under
  `%APPDATA%\Claude Account Switcher` and inherit the user's private profile ACL; the
  engine does not add ACLs itself.

## Locking

POSIX keeps `fcntl.flock(LOCK_EX | LOCK_NB)` on `BASE/lock`. Windows opens `BASE/lock` with
`os.open(O_RDWR | O_CREAT)` (no truncation), ensures at least one byte, and locks byte 0
with `msvcrt.locking(LK_NBLCK)`; any `OSError` from open or lock becomes `Busy` ("Another
switch is running. Wait for it to finish."). `lock_held()` on Windows returns `True` when
the byte cannot be locked, `False` when it can, and never crashes `status()`/`recover()`.

## Cookie decryption (`usage-cookies`)

On macOS the Claude Safe Storage password still comes on stdin and must be present; the
`/usr/bin/openssl` path is unchanged (PBKDF2-HMAC-SHA1, salt `saltysalt`, 1003 iterations,
16-byte key, AES-128-CBC, IV 16 spaces, `v10`). Off macOS the password is optional and
ignored; empty stdin uses the platform key source:

- **Linux:** PBKDF2-HMAC-SHA1 salt `saltysalt`, **1 iteration**, 16-byte key, AES-128-CBC,
  same IV. `v10` uses password `peanuts`; `v11` uses `secret-tool lookup application
  claude`, then `secret-tool lookup xdg:schema chrome_libsecret_os_crypt_password_v2
  application claude`, each with a 5 s timeout (secret-tool can hang without D-Bus), and
  falls back to `peanuts` when the keyring is unavailable. Database version >= 24 has a
  32-byte SHA256(host_key) prefix.
- **Windows:** key from `<Claude userData>/Local State` JSON `os_crypt.encrypted_key`
  (base64; strip the 5-byte `DPAPI` prefix; `CryptUnprotectData` via ctypes) → AES-256-GCM.
  A `v10` blob is IV `blob[3:15]`, ciphertext `blob[15:-16]`, tag = last 16 bytes; database
  version >= 24 has the 32-byte host hash in front. App-bound encryption is surfaced as
  the distinct error `"decrypt-app-bound"`: `os_crypt.app_bound_encrypted_key` without
  `encrypted_key`, or a `v20` cookie value. Other failures stay `"decrypt"`.

AES is implemented with the `cryptography` package (declared in `engine/requirements.txt`,
imported lazily so macOS works without it; PyInstaller bundles it). The host app (Rust)
still performs the HTTP request with the decrypted cookies; the engine prints them only
through the stdout pipe and never logs them.

## Uninstall and updates

- `update-install` off macOS raises `Fail("On Windows and Linux, updates come from the app
  itself.")`. `update-check` still works on all platforms with `curl` from `PATH`
  (`shutil.which`, including `System32\curl.exe`) and `gh` when present.
- macOS `uninstall` is unchanged (app copies to Trash, LaunchAgent, CLI link, stubs in
  test mode). Off macOS, `uninstall` removes only our own `claude-switch` /
  `claude-accounts` links or shims in the user's bin folder (symlinks whose target names
  this app, or regular files/shim content that references `claude-switch`/
  `claude-accounts`; never a user's own unrelated file), keeps data and backups, and
  returns `{"ok": true, "removed": [...], "data": BASE, "backups": BACKUPS, "app": "Use the
  system uninstaller for the app itself."}`. `own_bundle`/`app_copies`/`trash_item` stay
  macOS-only.

## What is verified vs assumed

Verified on macOS (this repo, every change):
`tests/engine_test.sh`, `tests/crash_test.sh`, `tests/install_test.sh`,
`tests/sync_property_test.py`, `tests/engine_platform_test.py`,
`python3 -m py_compile engine/claude-switch`. `swift run CoreTests` is 183/184 on this
Mac: the one failure ("the old value shows with its age and the reason") is the
`RelativeDateTimeFormatter` wording in untouched `Sources/ClaudeAccountsCore/Logic.swift`,
not an engine path.

Verified on macOS by `tests/engine_platform_test.py`: lock/Busy with a second process,
recover failure keeping the journal with a read-only app folder, full switch with fake
HOME (UTF-8 config round-trip, status `paths`, `report --app-version`), backup / restore /
restore-removed without rsync, Linux `peanuts` and Windows AES-GCM decryption routines with
synthetic databases and a test key (when `cryptography` is installed), app-bound error
detection, macOS openssl decryption, and `load_login` refusing an unparseable config.

Assumed until CI runs `tests/engine_platform_test.py` on Linux and Windows (not runnable
on this Mac):
- Windows: `msvcrt` lock semantics against a second process, the Toolhelp process list, `taskkill`/
  `os.startfile`, file-version ctypes, DPAPI `CryptUnprotectData` against a real Claude
  `Local State`, `%APPDATA%`/`%LOCALAPPDATA%` paths, SQLite `file:///C:/...` URIs, long
  paths, read-only/locked file retries (the recover failure test uses a real locked file
  handle on Windows), and uninstall shim detection in `%LOCALAPPDATA%\Microsoft\WindowsApps`/
  `%USERPROFILE%\bin`.
- Linux: `/proc/<pid>/exe` process detection against a real desktop install, default
  desktop exe discovery across `PATH`/`/opt`/`/usr/lib/claude-desktop*`/`~/.local/bin`,
  SIGTERM→SIGKILL quit, `xdg-open` detached stdio, `dpkg-query` version, XDG paths,
  `secret-tool` keyring lookup (with timeout; falls back to `peanuts`), and link removal
  in `~/.local/bin`. The pure matcher and candidate rules are covered on all platforms by
  `tests/engine_platform_test.py`. Claude desktop on Linux is unofficial: the
  `~/.config/Claude` / `~/.local/share/claude-account-switcher` layout is assumed.
- Not ported in this pass: the bash suites (`engine_test.sh`, `crash_test.sh`,
  `install_test.sh`) use `/usr/bin/python3`, the `sqlite3` CLI and `fcntl` lock holders;
  they stay macOS-only. `tests/engine_platform_test.py` covers the same engine paths in
  plain Python on all three platforms.
