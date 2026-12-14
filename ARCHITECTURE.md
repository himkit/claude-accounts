# Architecture

Generated from the GitNexus knowledge graph on 2026-12-14 (commit `b254023`, `main`).
Index: 39 source files, 944 symbols, 82 execution flows (113 with the `--pdg` layer),
37 Leiden communities grouped by the graph into 5 named clusters.

## Overview

Claude Accounts is a macOS 14+ menu bar app that switches the **Claude desktop app**
between several accounts. It saves each account's login files (the `Cookies` database,
web-storage folders and five keys of `config.json`) under
`~/Library/Application Support/Claude Account Switcher/profiles/<account>`, and swaps
them into `~/Library/Application Support/Claude` on demand. Optional "live usage"
reads each account's usage from claude.ai with that account's saved cookies. The app
also checks GitHub Releases for updates and can install them.

The system has one hard rule: **only the Python engine changes files.** The Swift app
never touches the Claude data folder; it runs the engine as a child process and reads
JSON from its stdout. Everything else follows from that rule.

```
engine/claude-switch            Python engine: all file work, the journal, backups, cookie decryption, updates
Sources/ClaudeAccountsCore/     Models, engine client, pure rules, live-usage request (no UI)
Sources/ClaudeAccounts/         SwiftUI menu bar app: panel, settings, first-run guide, hotkeys
tests/                          engine, crash-recovery, sync-property, installer and app-logic tests
scripts/                        build, installer, screenshots, OCR check
```

## Functional areas

| Cluster (graph label) | Symbols | Cohesion | Files | Role |
|---|---|---|---|---|
| `ClaudeAccounts` | 71 | 68% | `Sources/ClaudeAccounts/{App,Store,Views,SettingsView,WelcomeView,HotKeys,Keychain,Notifier}.swift` | The app. `Store` is the single observable state object: every panel/settings action becomes an engine command (`perform → refresh → recover → run`). |
| `ClaudeAccountsCore` | 16 | 100% | `Sources/ClaudeAccountsCore/{Logic,Model}.swift` | Pure rules (`nextAccount`, `orderAfterMove`, `visibleAccounts`, `resetLine`, `syncPreview`, …) and the Codable models shared by app and tests. |
| `CoreTests` | 16 | 81% | `tests/CoreTests/main.swift` plus the Core symbols it drives: `LiveUsage.swift`, `Promotion.swift`, `Store.checkWhatsNew` | App-logic test runner (`swift run CoreTests`; XCTest needs Xcode, so tests are a program). The graph merged the network and release-check symbols into this cluster because only tests call them directly. |
| `Spikes` | 8 | 100% | `scripts/spikes/usage-live.py` | Research spike for the Chromium cookie decryption scheme; not shipped. |
| `Tests` | 7 | 100% | `tests/sync_property_test.py` | Randomised check of the sync rules. |

`EngineClient.swift` sits between the first two clusters: the app and the test runner
both inject an engine path (the bundled resource, a fake engine in tests).

## Key execution flows

Almost every app action follows one pipeline. The graph names each flow by its entry
symbol and its terminal symbol; the five below are the longest traces.

| Flow | Steps | What it does |
|---|---|---|
| `ShowWelcome → EngineResult` | 9 | `showWelcome` opens `WelcomeView`, the owned-accounts dialog calls `setOwned`, then the common pipeline. |
| `SwitchTo → EngineResult` | 8 | `switchTo` → `perform` → `refresh` → `recover` → `Store.run` → `EngineClient.run` → `runSync` → `EngineResult`. |
| `SignInToSave → EngineResult` | 8 | Same pipeline for the guided sign-in; the engine saves the login once Claude is signed in. |
| `SyncNow → EngineResult` | 8 | Same pipeline; a dry-run result is previewed before the real sync. |
| `InstallUpdate → EngineResult` | 8 | Same pipeline; the engine downloads the release, runs `install-release.sh`, and the app reopens. |

The common pipeline (`Sources/ClaudeAccounts/Store.swift` → `Sources/ClaudeAccountsCore/EngineClient.swift`):

1. An action calls `perform`, which serialises engine runs and keeps a re-entrancy guard.
2. `refresh` reloads `status`; `recover` finishes or rolls back an interrupted switch
   (the engine's `journal.json` decides which).
3. `Store.run` calls `EngineClient.run`, which runs the engine on a detached task
   (`runSync`), with `PATH` pinned to system directories and secrets only on stdin.
4. The result is an `EngineResult` (exit 0, stdout) or an `EngineError` (message from
   stderr). The app then applies it to state (`X → Update`), shows an alert
   (`X → Alert`), or updates the usage cache.

Other flow families in the graph:

- **Settings with a Keychain step:** `Tick → ClaudeSafeStorage`, `Tick → IsOn`,
  `Tick → Due` — the 5-minute timer saves the current login and refreshes limits.
- **Live usage:** `Fetch → LiveAccountUsage`, `Fetch → LiveLimit` (`LiveUsage.swift`),
  fed by the engine's `usage-cookies` command, which decrypts a copy of each account's
  `Cookies` with the "Claude Safe Storage" key that the app reads through the
  Keychain API and passes on stdin.
- **Panel rules:** `NextAccount → Key`, `NextAccount → VisibleAccounts`,
  `OrderAfterMove → Key`, `LiveState → UsageLevel`.
- **Rendering and screenshots:** `RenderSnapshot → RenderWindow`,
  `RenderWindow → RenderWindow` (`App.swift`); `CheckWhatsNew → IsRelease` (`Promotion.swift`).
- **Spike only:** `Main → Openssl`, `Main → Chromium_key`, `Main → Shape`
  (`scripts/spikes/usage-live.py`), all `intra_community` and not reachable from the app.

## Diagram

```mermaid
flowchart LR
    User([User]) --> Panel

    subgraph App["ClaudeAccounts — SwiftUI menu bar app"]
        Panel["MenuView / Views<br/>panel, account list, usage bars"]
        Settings["SettingsView<br/>General · Accounts · Sync · Backups · Advanced · About"]
        Welcome["WelcomeView<br/>first-run guide"]
        HotKeys["HotKeys<br/>⌃⌥⌘C panel · ⌃⌥⌘N next account"]
        Notifier["Notifier<br/>usage-limit and 90% warnings"]
        Keychain["Keychain<br/>Keychain API: Claude Safe Storage key"]
        Store["Store<br/>perform → refresh → recover → run"]
    end

    subgraph Core["ClaudeAccountsCore — no UI"]
        Model["Model<br/>Codable: Status, Account, SyncResult, UpdateInfo"]
        Logic["Logic<br/>pure rules: nextAccount, orderAfterMove, visibleAccounts, resetLine"]
        EngineClient["EngineClient<br/>Process → engine, JSON on stdout, PATH pinned"]
        LiveUsage["LiveUsage<br/>URLSession GET usage"]
        Promotion["Promotion<br/>release and what's-new text"]
    end

    subgraph Engine["engine/claude-switch — Python, all file work"]
        Dispatch["Command dispatch<br/>switch · sync · backup · restore · forget · set · update-install"]
        Journal["journal.json · fcntl lock · last-state · switch.log"]
        Cookies["usage-cookies<br/>decrypt a copy of Cookies: openssl"]
        Update["update-check · update-install<br/>curl + GitHub API → install-release.sh"]
    end

    ClaudeData[("Claude desktop data<br/>~/Library/Application Support/Claude")]
    Profiles[("Profiles and backups<br/>Claude Account Switcher/profiles<br/>~/Backups/claude-sessions")]
    ClaudeAI[("claude.ai<br/>usage endpoint")]
    GitHub[("GitHub Releases")]

    HotKeys --> Panel
    Panel --> Store
    Settings --> Store
    Welcome --> Store
    Store --> Notifier
    Store --> Model
    Store --> Logic
    Store --> Promotion
    Promotion --> GitHub
    Store --> EngineClient
    Store --> Keychain
    Keychain -->|key on stdin| EngineClient
    EngineClient -->|args + JSON| Dispatch
    Dispatch --> Journal
    Dispatch --> ClaudeData
    Dispatch --> Profiles
    Dispatch --> Cookies
    Dispatch --> Update
    Update --> GitHub
    Cookies -->|cookies on stdout| LiveUsage
    LiveUsage --> ClaudeAI

    Tests["CoreTests / engine_test / crash_test<br/>sync_property_test / install_test"] -.->|fake engine, fake HOME| EngineClient
```

## Reading the graph

- Process extraction is bounded: the index reports 35 ranked entry points never traced
  and 36 callees skipped at the branching cap, so an absent flow is not proof that the
  code path does not exist. `explain` (taint) reports no findings, which for Python is
  not evidence of safety either.
- Cluster labels are coarse: the `CoreTests` cluster mixes the test runner with the
  network and release-check code because only tests call them directly.
- Full-text search is disabled in this index (the LadybugDB FTS extension is not
  installed), so use the resources, `context`, `cypher` and `impact` rather than `query`.
- Re-index after changes: `gitnexus analyze --skip-agents-md --skip-skills --pdg`
  (the `.gitnexus/` directory is excluded through `.git/info/exclude`).
