# Claude Accounts

> Unofficial. Not made by or affiliated with Anthropic.

A macOS menu bar app that switches the **Claude desktop app** between your accounts with one click, and, if you want, the **`claude` CLI** in your terminals too. You sign in to each account one time. You do not lose sessions.

A **window app for Windows and Linux** with the same engine is in [`desktop/`](desktop/README.md) (Tauri 2 + React; see [Windows and Linux](#windows-and-linux)).

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/panel-dark.png">
    <img src="docs/screenshots/panel-light.png" width="380" alt="The menu bar panel with four demo accounts: live usage bars for the 5-hour and weekly limits, a Fable bar, an old value after a failed read, and one session stopped on the usage limit">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/sync-preview-dark.png">
    <img src="docs/screenshots/sync-preview-light.png" width="260" alt="The sync preview: 23 sessions go to two accounts">
  </picture>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/settings-accounts-dark.png">
  <img src="docs/screenshots/settings-accounts-light.png" width="700" alt="Settings, Accounts tab: one table with plan, sessions, last switch, live usage bars, login, Mine and Show for each account">
</picture>

The screenshots use demo data. `scripts/screenshots.sh` makes them again.

## What it does

The Claude desktop app keeps one login at a time. To use another account, you must sign out and sign in again. Claude Accounts saves the login of each account. A switch quits Claude, saves the current login, loads the other login, and opens Claude again. Then it checks that the new login works.

Sessions are stored per account. Claude Accounts can sync the session lists of your own accounts, so every account shows every session.

## Features

- **One-click switch** from the menu bar panel.
- **Automatic login save.** Every 5 minutes, the app reads the account Claude uses now, and saves its login when the saved copy is missing or more than 6 hours old.
- **Two-way session sync** between the accounts that you mark as "mine". You see a preview first, and a backup is made first. Sync never reads or writes accounts that are not "mine".
- **Stopped on usage limit.** The panel lists sessions that stopped on the usage limit, with the time the limit resets. A notification offers a switch to another of your accounts. The app never switches by itself.
- **Wrong-account warning** when the active account has few sessions and another account has many.
- **Daily backups and restore.** A restore backs up the current state first, so you can undo it.
- **Settings window** with General, Accounts, Sync, Backups, Advanced and About tabs.
- **First-run guide** that explains the app and helps you add your accounts.

New in 1.1:

- **Pin and sort.** Pin an account to the top of the panel. Drag to sort in Settings → Accounts.
- **Sign in to save.** An account without a saved login shows **Sign in to save**. The app guides you, then saves the login.
- **Usage reset time** under each account that stopped on the limit.
- **Keyboard shortcuts:** ⌃⌥⌘C opens the panel, ⌃⌥⌘N switches to the next account. You can turn each one off.
- **Remove account.** Its sessions move into the backups, so you can get them back.
- **Copy debug report** (Settings → About). Emails and account IDs show as "account 1", "account 2".
- **Uninstall** (Settings → About). Saved logins and backups stay.

New in 1.2:

- **Account details.** The panel shows the plan and organization under each account. Settings → Accounts adds Plan and Last switch columns. The data comes from the Claude Code sign-in files (`~/.claude.json`, `~/.claude-*/.claude.json`), so it shows only for accounts signed in to Claude Code.
- **Last limit hit.** The reset line names the limit: "5-hour limit resets 4:50 PM" or "Weekly limit resets Mon 8:30 PM". Settings → Accounts adds a Last limit column, for example "Weekly · 2 days ago". The data comes from the session transcripts of the last 8 days.
- **Debug report** lists the plan and the last limit window of each account. Display names and organization names are not in it.
- **Stopped on usage limit** now names the account that hit the limit, also for a session that sync copied to several accounts.

All of this comes from files on your Mac.

New in 1.3:

- **Live usage (off by default).** Turn it on with the **Usage** button in the panel, or in Settings → Accounts. Each account then shows a bar for each limit on its claude.ai Usage page: 5-hour, weekly, and model limits such as Fable. A bar turns orange at 70% and red at 90%, and then shows when the limit resets. See [Live usage](#live-usage).
- **Warning at 90%.** When the active account reaches 90% of its 5-hour limit, a notification names your account with the most free capacity, with a Switch button. Once for each 5-hour window. Turn it off in Settings → General.
- **Cleaner panel.** The active account is tinted, a key marks a saved login, and opening Settings closes the panel.

New in 1.5:

- **The `claude` CLI.** The app also saves the login of the `claude` command in your terminals (the CLI login), one for each account, and switches it. The icon on the **Switch** button says what it changes: the Claude app icon for the desktop app, a terminal icon for the CLI, or both; its tooltip says it in words. The ▾ part of the button picks: *Switch desktop app and CLI*, *Switch desktop app only*, *Switch CLI only*. The same icons after an account's name show where it is in use now: the Claude app icon for the desktop app, the terminal icon for the CLI. The line under the panel header names both, for example *Desktop app · CLI: Sam*. See [The claude CLI](#the-claude-cli).
- **Switch the CLI with the desktop app** (Settings → General, off by default): the Switch button then changes both.
- **Add login…** asks which login to add: a desktop login or a CLI login. Labels now say *desktop login* or *CLI login* everywhere.
- **Logins column** in Settings → Accounts: a desktop icon and a terminal icon for each account. A blue dot: in use. Plain: saved. Faint: none. The desktop icon is the icon of your installed Claude app; no Anthropic logo ships with this app.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/welcome-dark.png">
  <img src="docs/screenshots/welcome-light.png" width="520" alt="First-run guide, page 1">
</picture>

## Install

Needs macOS 14 or later and the Xcode Command Line Tools (`xcode-select --install`): the engine is Python, and macOS has no `python3` without them. Homebrew needs them too. No GitHub account or GitHub CLI is needed.

**With Homebrew:**

```bash
brew tap himkit/tap
brew trust himkit/tap          # if your Homebrew asks
brew install --cask himkit/tap/claude-accounts
```

The app is not notarized. Homebrew removed `--no-quarantine` from its commands, so the cask removes the quarantine flag itself after each install and upgrade; do not add the flag, current Homebrew refuses it.

**By hand:**

1. Download `Claude-Accounts-<version>.zip` from the [latest release](https://github.com/himkit/claude-accounts/releases/latest).
2. Unzip it and move **Claude Accounts** to Applications.
3. The first time, **right-click the app → Open → Open**. The app is not notarized, so a double-click does not open it the first time.

**With one command:**

```bash
curl -fsSL https://github.com/himkit/claude-accounts/releases/latest/download/install-release.sh | bash
```

To read the script first, open [install-release.sh](scripts/install-release.sh). The install script:

1. Downloads the latest release from the public GitHub API and checks its sha256.
2. Installs the app to `~/Applications`. To replace a copy in another folder, set `CLAUDE_ACCOUNTS_DEST`, for example `curl … | CLAUDE_ACCOUNTS_DEST="/Applications/Claude Accounts.app" bash`.
3. Removes the quarantine flag from the app.
4. Links `claude-switch` into `~/.local/bin`.
5. Adds the login item and opens the app.

**Why the script removes the quarantine flag:** the app is not notarized by Apple. Notarization needs a paid Apple Developer account. Without it, macOS blocks a downloaded app that has the quarantine flag and says that it "cannot be opened". The script removes the flag only from this app, after it checks the sha256 of the download. The sha256 file comes from the same release, so it catches a corrupted download, not a tampered release: the releases are unsigned. If you prefer to do it by hand, use the steps above.

### Windows and Linux

The Windows and Linux app (`desktop/`) is a normal window, not a menu bar. It uses the same
engine as the macOS app, so saved logins, the journal and the backups work the same way; the
engine's paths, lock, process handling and cookie decryption per platform are in
[docs/engine-platforms.md](docs/engine-platforms.md). The app keeps running in the tray when
you close the window, so the 5-minute login save and the backups continue; **Quit** is in the
tray menu. It switches the `claude` CLI too, as on macOS ([The claude CLI](#the-claude-cli)):
the table has a column for the desktop app and one for the CLI. Choose an account in one or both,
check the bar below the table, and switch both at once. **Switch the CLI with the desktop app** is
in Settings → General.

It is in development. Until it is on the releases page, the [Desktop workflow](.github/workflows/desktop.yml)
builds it on every push: `.deb` and `.AppImage` on Linux, `.exe` (NSIS) and `.msi` on Windows,
as workflow artifacts. To build it yourself, see [desktop/README.md](desktop/README.md).

What is not there yet: the in-app updater (the app opens the releases page instead), the
command-line link, and a signed build, so Windows SmartScreen and some Linux desktops ask
before the first start.

## How it stores logins

- **What it saves.** For each account, the app copies the login files of the Claude desktop app: `Cookies`, `Local Storage`, `Session Storage`, `IndexedDB`, `WebStorage`, and five keys from Claude's `config.json`: `oauth:tokenCacheV2`, `lastKnownAccountUuid`, `oauth:tokenCache`, `oauth:staleSessionLatch`, `lastActiveOrgUuid`. The last three are newer: `oauth:tokenCache` holds the Claude Code token, `oauth:staleSessionLatch` records that the server wants a new sign-in, and `lastActiveOrgUuid` is the organization the account used last. Left in place, they would keep the login of the account from before the switch.
- **Where.** In `~/Library/Application Support/Claude Account Switcher/profiles/<account>`, one folder per account. Only your macOS user can read these folders.
- **No decryption, except live usage.** The app copies the files of the desktop app as they are, and does not decrypt them, except for live usage (opt-in), which decrypts a copy of the cookies. See [Live usage](#live-usage).
- **The `claude` CLI logins are in the Keychain** on macOS: one item for each account, under the name "Claude Accounts CLI", never written to a file. On Linux each one is a file in `~/.local/share/claude-account-switcher/cli-logins/` (folder mode 700, file mode 600), the same protection Claude Code gives its own `~/.claude/.credentials.json`. On Windows each one is a file in `%APPDATA%\Claude Account Switcher\cli-logins\`, encrypted with DPAPI for your Windows user. See [The claude CLI](#the-claude-cli).
- **No password.** You sign in to Claude in the Claude app. The app never sees your password.
- **No network, except updates and, if you turn it on, live usage.** The app connects only to the public GitHub API, at launch and at most once a day, to check for a new release. It sends no account data.
- **Delete a login.** `claude-switch forget <account>` deletes the saved login of one account. Settings → Accounts → Remove removes the whole account.

**Updates:** the app checks GitHub Releases at launch, then at most once a day (and when you click **Check now** in Settings). When a new version exists, the panel shows **Update**. **Update** replaces the copy of the app that is running, in `/Applications` or in `~/Applications`, so it also works for an app installed with Homebrew, and the `claude-switch` link of Homebrew stays valid. The old app stays in place until the new one is downloaded and checked. If that copy cannot be replaced (for example, you have no write permission for its folder), the update goes to `~/Applications` and the other copy stays; `install.log` in `~/Library/Application Support/Claude Account Switcher/update` says so. You can also update with Homebrew: `brew upgrade --cask himkit/tap/claude-accounts`.

**Uninstall:** Settings → About → Uninstall, or `claude-switch uninstall`.

## First use

1. Click the menu bar icon, then **Add login** and choose **Desktop app login**.
2. Claude opens signed out. Sign in with your other account.
3. Do the same for each other account. Then use **Switch**.
4. Right-click your own accounts and click **Mark as mine**. Then **Sync now** keeps their sessions the same.

## The claude-switch command

The install links one command, `claude-switch`. `<account>` is a full account ID or its first 8 characters.

| Command | What it does |
|---|---|
| `list [--json]` | Table of accounts (the default when you give no command); `--json` prints the same as `status` |
| `status` | Everything about the accounts, logins and settings, as JSON |
| `switch <account> [--force] [--cli\|--no-cli]` | Quit Claude, save this login, load the other login, open Claude. `--cli` switches the `claude` CLI too; without either flag, the setting decides |
| `add [--force]` | Save this login, then open Claude signed out |
| `sync [--dry-run]` | Two-way sync of session lists between "mine" accounts |
| `backup` | Copy all session lists to `~/Backups/claude-sessions` |
| `backups` | List backups |
| `restore <name>` | Restore a backup (the current state is backed up first) |
| `forget <account>` | Delete the saved login of an account |
| `cli switch <account> [--force]` | Make the `claude` CLI use the saved CLI login of the account |
| `cli add [--force]` | Save the CLI login in use, then sign the CLI out on this computer only |
| `cli save` | Save the CLI login in use now (the app also does it every 5 minutes) |
| `cli sessions` | List the `claude` sessions in terminals and editors: process, folder, app |
| `cli quit-sessions [<pid>...]` | Ask them to quit (SIGTERM), all or only the ones with these process IDs, and wait up to 5 seconds; lists any that did not quit. Not on Windows |
| `cli forget <account>` | Delete the saved CLI login of an account |
| `recover` | Finish or roll back a switch that stopped in the middle |
| `report` | Debug report with no emails and no account IDs |
| `uninstall` | Remove the app, the login item and the `claude-switch` link (saved desktop and CLI logins and backups stay) |
| `help [<command>]` | This table, or the usage of one command (`<command> --help` does the same) |

The app uses more commands that print JSON (`verify`, `save-login`, `tick`, `usage-cookies`, the update and settings commands); they are not documented for people.

Example:

```bash
claude-switch switch aaaa1111
claude-switch sync --dry-run
```

Run `claude-switch help` to see this table.

### For scripts and agents

- **Output.** Every command except `list`, `report`, `help` and `uninstall` prints one JSON object on stdout. For the accounts, use `claude-switch list --json`. It contains names and email addresses, but no tokens.
- **Exit codes.** `0`: done. `1`: failed. `2`: wrong command line, and nothing was changed. An unknown option or an extra argument is always refused.
- **Errors** go to stderr as `ERROR: <message>`. With `--json` on any command they are one JSON object:

  ```json
  {"error": {"code": "unknown_account", "message": "Unknown account: zzzz"}}
  ```

| Code | Meaning |
|---|---|
| `usage` | Wrong command line |
| `unknown_account`, `ambiguous_account` | No account, or more than one, starts with that ID |
| `no_saved_login` | No desktop login or CLI login is saved for the account |
| `account_in_use` | `remove`: the desktop app or the CLI uses the account now |
| `no_backup` | No backup has that name |
| `no_mine_accounts` | `sync`: no account is marked as mine |
| `cli_running` | `claude` runs in a terminal; quit it first |
| `cli_signed_out` | The `claude` CLI is not signed in |
| `busy` | Another switch or save runs now; try again in a moment |
| `recovery_needed` | A switch stopped in the middle; run `recover` |
| `unknown_layout` | This Claude version stores its login in an unknown way |
| `unsupported` | Not available on this system |
| `failed` | Any other error; read the message |

`switch` and `add` quit the Claude desktop app. An agent that runs inside the desktop app stops with it.
A new sign-in always needs a person.

## The claude CLI

The `claude` command in a terminal has its own login, apart from the Claude desktop app: its tokens are in the Keychain item "Claude Code-credentials" on macOS and in the file `~/.claude/.credentials.json` (mode 600) on Linux and Windows, and its account is the `oauthAccount` key of `~/.claude.json`. So each account needs one sign-in in the desktop app and one in the CLI. After that, a switch needs no sign-in.

**Add a CLI login:**

1. In the panel, click **Add login** and choose **CLI login** (or **Add CLI login…** in the menu next to **Switch**, or `claude-switch cli add`). The app saves the CLI login you use now, then signs the CLI out on this computer only. In the Linux and Windows app: click **Sign in** in the CLI column of the account, or **Add account** and choose **CLI**. A sheet leads you through the steps.
2. Run `claude` in a terminal and sign in with the other account (`/login`).
3. The app saves that login within 5 minutes (`claude-switch cli save` saves it at once).

**Switch:** **Switch CLI only** in the menu next to **Switch**, or `claude-switch cli switch <account>`. In the Linux and Windows app: choose the account in the CLI column, then click **Switch** in the bar below the table. You can choose another account in the Desktop app column at the same time. New `claude` sessions use that account.

> **Read this first.** The server renews a CLI login every few hours. Each time, the old token stops working. If a copy with an old token is ever put back, the server locks that whole login, and you must sign in again. The app is built around this:
>
> - **Do not type `/logout` in claude.** It ends the login on the server, so the saved copy stops working too. To add an account, use **Add login → CLI login**.
> - **Do not type `/login` with another account without the app.** The app saves the CLI login every 5 minutes. If claude renewed its token less than 5 minutes ago, `/login` overwrites the only working copy of the old account, and that account must sign in again later. Use **Add CLI login**, or run `claude-switch cli save` first.
> - **Quit every `claude` session before a CLI switch.** An open session keeps its old token and can write it back over the new login. When sessions are open, the app lists them (folder and app) and offers **Quit and Switch**: it asks each one to quit (SIGTERM, never a forced kill) and waits up to 5 seconds. Work in progress in them stops; the conversations stay, and `claude --continue` in a folder opens its conversation again (the app shows these commands after the switch). If a session does not quit, the CLI does not switch. `claude-switch cli switch --force` skips that check; restart every open session right after, and expect the old account to need a new sign-in if a session renewed its token in between.

How a CLI switch works: the engine saves the login in use to the account it belongs to, then writes the tokens of the other account into "Claude Code-credentials" or `~/.claude/.credentials.json` (other keys, such as MCP sign-ins, stay; the file is written whole with mode 600, then renamed into place), then sets `oauthAccount` in `~/.claude.json` (every other key stays). A journal covers the two writes: if the switch stops between them, `recover` finishes it. When the tokens changed in the meantime, it does not guess whose they are: it saves nothing, shows the CLI as signed out, and asks you to run `claude`.

With **Switch the CLI with the desktop app** on, a switch of the desktop app also switches the CLI, after the desktop switch is done. When the CLI cannot switch (no CLI login saved for that account, or `claude` runs), the desktop switch still counts, and the CLI stays where it was.

Sessions: the CLI keeps its sessions in `~/.claude/projects`, for every account at once, so the CLI needs no session sync. `claude --resume` shows the same sessions after a switch.

Limits:

- Only the default config folder. With `CLAUDE_CONFIG_DIR` set, Claude Code uses other places, and the app does not see that login.
- The app finds a running `claude` by its process: the native install (`~/.local/share/claude/versions/…`), a `claude` command, or the npm package. The copies of Claude Code inside the desktop app do not count. On Linux it reads `/proc`; on Windows it lists the processes with the Toolhelp API and does not know their folders, so the resume commands after a switch are a plain `claude --continue`.
- On Windows there is no SIGTERM for a program in a console, only a forced end, so the app never ends a `claude` session there. It lists the open sessions and waits until you type `/exit` in each one.
- The app does not test a saved CLI login with the server (no network). If one stopped working, `claude` asks you to sign in; sign in to the same account, and the app saves the new login.
- macOS may ask once to allow the app to use the "Claude Code-credentials" item. The app reads and writes it with the `/usr/bin/security` tool, the same way Claude Code does.

## Live usage

Live usage is **off** until you turn it on. When it is on:

- **What is sent:** one request to claude.ai for each account with a saved login (`GET /api/organizations/<org>/usage`), with that account's own cookies. Nothing else, and to nowhere else. It reads every 10 minutes, and when you open the panel if the last read is 2 minutes old or more.
- **The Keychain dialog:** the saved cookies are encrypted with the "Claude Safe Storage" key, the same key the Claude app uses. macOS asks you to allow it; see [The Keychain password dialog](#the-keychain-password-dialog) for what it is and what to enter.
- **What is kept:** the key stays in memory until the app quits. The engine decrypts a copy of each cookie file and gives the cookies only to the app, through a pipe. They are never written to disk. The app keeps the last good usage (percents, reset times, the read time) in its preferences, so a failed read still shows the last value with its age.
- **The risk:** the usage request is not a public interface. claude.ai can change it at any time. Then the panel shows "Usage unavailable" until the app is updated. The test and the design are in [docs/usage-live.md](docs/usage-live.md).

### The Keychain password dialog

When live usage reads the cookies for the first time, macOS shows this dialog (it comes from macOS, not from the app):

> **Claude Accounts** wants to use your confidential information stored in "Claude Safe Storage" in your keychain.
> To allow this, enter your "login" keychain password.
>
> `________________` &nbsp; Always Allow &nbsp; Deny &nbsp; Allow

What it means:

- **Why it asks:** Claude locks its saved cookies with a key, and keeps that key in the Keychain under the name "Claude Safe Storage". Live usage needs the key to read a copy of the cookies for the usage numbers. macOS never hands a key of one app to another app without your OK, and this dialog is that OK.
- **What to type:** the password of your Mac (the one you type when you unlock it or install an app). Not your Claude password. The app never sees either: macOS takes the password, checks it and closes the dialog by itself.
- **Which button:** **Allow** lets the app read the key this time. **Always Allow** lets *Claude Accounts* read it without asking again, because macOS ties the permission to this app. Both are fine. The app asks for the key once per launch, so with **Allow** you see the dialog again the next time the app starts.
- **Deny** is fine too. Nothing else needs the key: switching accounts works as before. The usage bars stay away, Settings → Accounts shows the reason, and macOS asks again at the next read (every 10 minutes, or when you open the panel) until you allow it or turn live usage off.
- **It comes back after an update.** The app is not notarized, so macOS sees each new version as a new app and asks again.
- **The one thing not to do:** if a dialog like this ever names `/usr/bin/security` instead of Claude Accounts, do not click "Always Allow". That tool has no identity, so every program on the Mac could then read the key without asking. This app never reads "Claude Safe Storage" with that tool. It uses it only for the `claude` CLI logins ([The claude CLI](#the-claude-cli)).

## Safety design

The app changes files that the Claude desktop app owns. It is careful with them:

- **One engine.** Only the engine (`engine/claude-switch`, Python) changes files. The app calls it.
- **Journal.** A switch writes its progress to `journal.json` before each step: `started → saved → loaded → synced`. If the switch stops in the middle (for example, the Mac loses power), `recover` reads the journal. It rolls back to the last state, or it finishes the switch. The app runs `recover` when it starts. While a journal exists, all other changes are refused.
- **Last state.** Before every switch, the exact login state goes to `last-state`, so you can restore it.
- **Backups.** Sync, restore and remove always make a backup first. A daily backup goes to `~/Backups/claude-sessions`.
- **Sync never deletes.** The newest copy of each session wins. A session that you deleted in one account is not added back. Sync never reads or writes accounts that are not "mine".
- **Layout check.** Before a switch, the engine checks that the Claude data folder has the layout it knows. If not, it stops and changes nothing.
- **CLI logins.** A CLI switch saves the CLI login in use first, refuses while `claude` runs, and writes its own journal steps (`cli-started → cli-saved → cli-writing → cli-keychain → cli-config`). `recover` finishes it. The 5-minute save skips while a journal exists, so it never saves a half-switched login.
- **Private files.** Saved logins are in `~/Library/Application Support/Claude Account Switcher/profiles`, readable only by you (mode 700). Every action is written to `switch.log` in the same folder. `limit-scan.json` in the same folder lets the engine read only the new part of each session transcript. It keeps the usage-limit messages, not the text of your sessions.

Tests check this: `tests/crash_test.sh` stops the engine after each step and checks the recovery, `tests/sync_property_test.py` checks the sync rules on 500 random stores, and `tests/cli_login_test.sh` checks the CLI logins with a fake `security` tool.

### How the login is saved

The Claude desktop app keeps its login under `~/Library/Application Support/Claude`: the `Cookies` database, five keys in `config.json` (`oauth:tokenCacheV2`, `lastKnownAccountUuid`, `oauth:tokenCache`, `oauth:staleSessionLatch`, `lastActiveOrgUuid`), and its web storage folders. These are encrypted with the key `Claude Safe Storage` in the macOS Keychain. That key is the same for every account, so a saved copy restores the login.

## Limits

- The `claude` CLI has its own login: sign in to each account one time in the CLI too. See [The claude CLI](#the-claude-cli).
- A switch stops tasks that run in Claude. Finish them first.
- If a saved login expires, the app tells you. Sign in again, and the app saves the new login.
- Sync only between your own accounts. Do not mark an account that another person uses as "mine".
- The app depends on how the Claude desktop app stores its files. If an update changes that, the layout check stops the switch.
- Usage percents come only from claude.ai (live usage). Claude keeps no local record of them ([#30](https://github.com/jomonkj/claude-accounts/issues/30)). With live usage off, the app shows only when an account hit a limit and when it resets.
- A limit hit belongs to the account that `switch.log` shows as active at that time. Before the first logged switch, it belongs to the account folder with the newest copy of the session.

## Build from source

Needs the Xcode Command Line Tools (`xcode-select --install`) and macOS 14 or later. Xcode is not needed.

```bash
scripts/install.sh                 # run all tests, build for this Mac, install
```

Development:

```bash
tests/engine_test.sh               # engine tests in a fake app folder
tests/crash_test.sh                # stop the engine at each switch step, then recover
tests/cli_login_test.sh            # claude CLI logins, with a fake security tool and a fake HOME
tests/sync_property_test.py 500    # sync rules on random stores
tests/install_test.sh              # installer in a fake HOME (run ARCHS=arm64 scripts/build.sh first)
tests/ocr_check_test.sh            # the screenshot text check
python3 tests/engine_platform_test.py  # engine on macOS, Linux and Windows (plain Python)
swift run CoreTests                # app logic tests
scripts/build.sh                   # universal build into ./build (ARCHS=arm64 for a fast one)
scripts/screenshots.sh             # README screenshots, with a demo engine and demo data
swift scripts/ocr-check.swift --expect alex@example.com docs/screenshots/*.png
```

The Windows and Linux app in `desktop/`: `npm install && npm run tauri dev` runs it with the
engine from `engine/`; `npm test` runs its logic tests; `scripts/build-sidecar.sh` (in
`desktop/`) packs the engine, then `npm run tauri build` makes the installer. Details:
[desktop/README.md](desktop/README.md).

`scripts/screenshots.sh` builds a copy of the app with `scripts/demo/claude-switch` as its engine. The demo engine prints fixed demo data and reads no files. `scripts/ocr-check.swift` reads all text in the PNGs with the macOS Vision framework. It fails on any email that is not `@example.com`, on any `--deny` pattern, and when an `--expect` text is missing.

Layout:

```
engine/claude-switch          Python engine (all file work; the app calls it)
Sources/ClaudeAccountsCore/   models, engine client, rules (no UI)
Sources/ClaudeAccounts/       SwiftUI menu bar app
desktop/                      Windows and Linux window app (Tauri 2 + React + TypeScript)
tests/                        engine, crash, sync, install and app logic tests
scripts/                      build, install, screenshots, OCR check
ARCHITECTURE.md               architecture overview generated from the code knowledge graph
docs/engine-platforms.md      how the engine works on macOS, Linux and Windows
```

How the parts fit together: [ARCHITECTURE.md](ARCHITECTURE.md).

**Releases:** the release workflow (`.github/workflows/release.yml`) runs on a tag such as `v1.1.0`. It runs all tests, builds a universal app, zips it, and makes a GitHub Release.

## License

MIT. See [LICENSE](LICENSE).
