# Claude Accounts desktop (Windows and Linux)

The Tauri 2 window app for Claude Accounts. The UI is React + TypeScript in `src/`; the Rust
host in `src-tauri/` is thin:

- spawns the Python engine (`engine/claude-switch`) with a pinned system `PATH`, secrets on stdin
  only, and returns `{ ok, output }`;
- fetches live usage from claude.ai in Rust (the engine only decrypts the cookies, so cookies
  never enter the webview);
- registers the notification, global shortcut, autostart and opener plugins the UI uses;
- owns the tray icon and close-to-tray behavior.

The macOS app in `Sources/` is separate and unchanged.

## Develop

```sh
cd desktop
npm install
npm run tauri dev
```

During development the engine runs from `../engine/claude-switch` with the resolved
`python3`/`python` interpreter (flags `-I`). To test against another engine (a fake or a script),
set `CLAUDE_SWITCH_ENGINE` to its path. A file that starts with `#!` and is executable runs
directly; a Python `claude-switch` source runs with the interpreter.

Rust tests (engine spawn, stdin, failure parsing, live usage parsing):

```sh
cd desktop/src-tauri
cargo test
```

## Release build

The engine ships as a PyInstaller **onedir** sidecar inside the bundle's resources, named
`resources/claude-switch/` (see `bundle.resources` in `src-tauri/tauri.conf.json`). It is not an
`externalBin` (onedir is not supported there) and not onefile (onefile re-extracts to `%TEMP%` on
every `status`/`tick`).

```sh
cd desktop
./scripts/build-sidecar.sh   # creates .venv-sidecar and src-tauri/resources/claude-switch/
npm run tauri build
```

`build-sidecar.sh` works on macOS, Linux and Git-Bash/MSYS on Windows. It installs
`engine/requirements.txt` (or `cryptography` if that file is absent) plus PyInstaller and prints
the sidecar path and size.

Artifacts land in `desktop/src-tauri/target/release/bundle/`:

- Linux (`ubuntu-22.04`, for the glibc floor): `deb/` and `appimage/`
- Windows: `nsis/` and `msi/`

`bundle.resources` keeps the `resources/` prefix, so the sidecar is at
`<resource_dir>/resources/claude-switch/claude-switch(.exe)` in the bundle (the app also checks
`<resource_dir>/claude-switch/claude-switch(.exe)`). Engine resolution order is: env
`CLAUDE_SWITCH_ENGINE`, the bundled sidecar, the dev source tree (debug builds only), otherwise
`{ ok: false, output: "Engine not found. Reinstall the app." }`.

## Rust command contract

The UI store calls these through `@tauri-apps/api/core` `invoke`:

| Command | Result |
| --- | --- |
| `engine_run(args: string[], input?: string \| null)` | `{ ok: boolean, output: string }` — exit 0 gives stdout; else `(stderr or stdout)` without `"ERROR: "`, trimmed. 10 minute timeout kills the engine (`"The engine did not answer in time."`). |
| `live_usage_fetch()` | `Record<accountId, { ok: boolean, limits: LiveLimit[], error: string \| null }>` with `LiveLimit { kind, percent, resetsAt, label }`. Runs `usage-cookies` itself, then `GET https://claude.ai/api/organizations/<org>/usage` with the cookie, 15 s timeout. Errors: `decrypt`, `no-login`, `network`, `http-<code>`, `not-json`. On macOS every account reports `unsupported-platform`. |
| `platform()` | `"macos" \| "linux" \| "windows"` |
| `app_version()` | Cargo package version |
| `engine_path()` | The engine path `engine_run` will spawn (Settings/diagnostics) |
| `open_path(path: string)` | Opens a file (the engine's `switch.log`) with the OS default app |
| `set_keep_running(value: boolean)` | Whether closing the window hides it instead of quitting |

Secrets (the Keychain password on macOS) are passed on stdin, never in arguments. The engine
process gets a pinned system `PATH` (Linux `/usr/local/bin:/usr/bin:/bin`, Windows
`C:\Windows\System32;...`) and `CREATE_NO_WINDOW` on Windows so no console flashes.

## Window and tray

Closing the main window hides it to the tray while keep-running is on (the default). The tray
menu has **Show Claude Accounts** and **Quit**; a left click on the tray icon shows and focuses
the window. With keep-running off, closing the window closes the app. The app is a single
instance: launching it again shows and focuses the running window (single-instance identifier
`com.himkit.claudeaccounts`).

Permissions live in `src-tauri/capabilities/default.json`: core defaults plus window show/hide/
set-focus, `notification:default`, `global-shortcut:*`, `autostart:default`,
`opener:default`/`allow-open-path`/`allow-reveal-item-in-dir`.
