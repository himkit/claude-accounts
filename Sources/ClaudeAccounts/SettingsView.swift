import SwiftUI
import AppKit
import ClaudeAccountsCore

/// The Settings window: General, Accounts, Sync, Backups, Advanced, About.
struct SettingsView: View {
    @EnvironmentObject var store: Store
    @State var tab: String = "general"

    var body: some View {
        VStack(spacing: 0) {
            // Header: the tab bar as a centered segmented control with air above
            // it, instead of a native TabView glued to the title bar. A native
            // tab bar also draws a glass effect that never renders offscreen
            // (the old --render-settings -24 hack); this draws identically in
            // the window and in renders, in light and dark.
            HStack {
                Spacer(minLength: 0)
                Picker("", selection: $tab) {
                    Label("General", systemImage: "gearshape").tag("general")
                    Label("Accounts", systemImage: "person.2").tag("accounts")
                    Label("Sync", systemImage: "arrow.triangle.2.circlepath").tag("sync")
                    Label("Backups", systemImage: "externaldrive").tag("backups")
                    Label("Advanced", systemImage: "wrench.and.screwdriver").tag("advanced")
                    Label("About", systemImage: "info.circle").tag("about")
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .fixedSize()
                Spacer(minLength: 0)
            }
            .padding(.top, Theme.settingsTabsTopPadding)
            .padding(.bottom, Theme.settingsTabsBottomPadding)
            Group {
                switch tab {
                case "general": GeneralTab()
                case "accounts": AccountsTab()
                case "sync": SyncTab()
                case "backups": BackupsTab()
                case "advanced": AdvancedTab()
                case "about": AboutTab()
                default: GeneralTab()
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .frame(width: 900, height: 440)
        // Checkboxes, not switches: the first switch the app draws costs about 50 MB of graphics
        // memory while the window opens and about 5 MB after it closes (issue #22).
        .toggleStyle(.checkbox)
        .environmentObject(store)
        .task { await store.refresh(); await store.loadBackups() }
    }
}

/// A switch bound to a boolean engine setting.
struct EngineToggle: View {
    @EnvironmentObject var store: Store
    let title: String
    let help: String
    let key: String
    let value: KeyPath<EngineSettings, Bool>

    var body: some View {
        Toggle(isOn: Binding(get: { store.status?.settings[keyPath: value] ?? false },
                             set: { store.set(key, $0) })) {
            VStack(alignment: .leading, spacing: 4) {
                Text(title)
                Text(help).font(.caption).foregroundStyle(.secondary)
            }
        }
    }
}

/// On/off switch for one keyboard shortcut. Works from any app.
struct ShortcutToggle: View {
    @EnvironmentObject var store: Store
    let key: HotKeys.Key
    let title: String

    var body: some View {
        Toggle(isOn: Binding(get: { key.isOn }, set: { store.setShortcut(key, $0) })) {
            VStack(alignment: .leading, spacing: 4) {
                Text("\(title)  \(key.label)")
                Text("Works from any app. Turn it off if another app uses this key.").font(.caption).foregroundStyle(.secondary)
            }
        }
    }
}

struct GeneralTab: View {
    @EnvironmentObject var store: Store
    var body: some View {
        Form {
            Toggle(isOn: Binding(get: { store.launchAtLogin },
                                 set: { LoginItem.set($0); store.launchAtLogin = LoginItem.isEnabled })) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Open at login")
                    Text("Keep Claude Accounts in the menu bar after a restart.").font(.caption).foregroundStyle(.secondary)
                }
            }
            EngineToggle(title: "Show account name in menu bar", help: "Show the active account next to the icon.",
                         key: "showNameInMenuBar", value: \.showNameInMenuBar)
            EngineToggle(title: "Save logins automatically", help: "Every 5 minutes, save the desktop login and the CLI login in use.",
                         key: "autoSaveLogins", value: \.autoSaveLogins)
            EngineToggle(title: "Switch the CLI with the desktop app",
                         help: "The Switch button then changes both, when a CLI login is saved for that account and claude does not run. The menu next to Switch always lets you pick one. Off by default.",
                         key: "cliOnSwitch", value: \.cliOnSwitchOn)
            if store.status?.settings.liveUsageOn == true {
                Toggle(isOn: Binding(get: { store.usageWarningOn }, set: { store.setUsageWarning($0) })) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Warn at 90% of the 5-hour limit")
                        Text("A notification names your account with the most free capacity, with a Switch button. Once for each 5-hour window.")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
            Section("Keyboard shortcuts") {
                ShortcutToggle(key: .openPanel, title: "Open the panel")
                ShortcutToggle(key: .nextAccount, title: "Switch the desktop app to the next account")
            }
            Section("Updates") {
                HStack {
                    if let u = store.update {
                        if u.available, let tag = u.latest {
                            Text("Version \(tag) is available.")
                            Spacer()
                            Button("Update") { store.installUpdate() }
                        } else if let e = u.error {
                            Text("Cannot check: \(e)").foregroundStyle(.secondary).lineLimit(2)
                        } else {
                            Text("Version \(Store.version) is the latest.")
                        }
                    } else {
                        Text("Version \(Store.version)")
                    }
                    if store.update?.available != true {
                        Spacer()
                        Button("Check now") { Task { await store.checkForUpdate() } }
                    }
                }
            }
            Section {
                Button("Show the welcome guide again") { store.showWelcome() }
            }
        }
        .formStyle(.grouped)
    }
}

struct AccountsTab: View {
    @EnvironmentObject var store: Store
    var liveOn: Bool { store.status?.settings.liveUsageOn == true }
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Table(of: Account.self) {
                TableColumn("Account") { a in
                    HStack(spacing: 8) {
                        if store.isPinned(a) { Image(systemName: "pin.fill").font(.caption2).foregroundStyle(.secondary) }
                        Avatar(account: a, size: 22)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(a.panelTitle).lineLimit(1).truncationMode(.middle)
                            Text(([a.details?.email.flatMap { a.panelTitle.contains($0) ? nil : $0 }, String(a.id.prefix(8))]).compactMap { $0 }.joined(separator: " · ")).font(.caption2).foregroundStyle(.secondary)
                                .lineLimit(1).truncationMode(.middle)
                        }
                    }
                    .help("Organization: \(a.orgText)")
                }
                .width(min: 160, ideal: 180, max: 220)
                TableColumn("Plan") { a in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(a.planText).lineLimit(1)
                        if let org = a.details?.orgName {
                            Text(org).font(.caption2).foregroundStyle(.secondary).lineLimit(1).truncationMode(.tail)
                        }
                    }
                }.width(min: 80, ideal: 90)
                TableColumn("Sessions") { a in Text("\(a.sessions)").monospacedDigit() }.width(55)
                TableColumn("Last switch") { a in Text(a.switchedText).lineLimit(1) }.width(min: 70, ideal: 80)
                // While live usage is on, this column shows it (it has the limits and their resets).
                TableColumn(liveOn ? "Usage" : "Last limit") { a in
                    if liveOn, let state = store.status?.liveState(for: a.id, cache: store.liveCache) {
                        SettingsUsageCell(state: state)
                    } else if liveOn {
                        Text("—").foregroundStyle(.secondary).help("No usage for this account: it has no saved desktop login.")
                    } else {
                        Text(a.lastLimitText()).lineLimit(1).foregroundStyle(a.limit == nil ? .secondary : .primary)
                            .help(a.limit.map { "Resets \($0.resets.isEmpty ? "at an unknown time" : $0.resets)" } ?? "No usage limit in the last 8 days")
                    }
                }.width(min: 110, ideal: 140)
                // Desktop login and CLI login in one column: a dot = in use, plain = saved, faint = none.
                TableColumn("Logins") { a in
                    HStack(spacing: 10) {
                        LoginMark(desktop: true, inUse: a.current, saved: a.savedLogin, name: "Desktop app")
                        LoginMark(desktop: false, inUse: a.cliCurrent, saved: a.cliSaved, name: "CLI")
                    }
                    .help(a.loginsHelp)
                }.width(60)
                TableColumn("Mine") { a in
                    Toggle("", isOn: Binding(get: { a.owned }, set: { store.setOwned(a, $0) })).labelsHidden()
                }.width(40)
                TableColumn("Show") { a in
                    Toggle("", isOn: Binding(get: { !a.hidden }, set: { store.setHidden(a, !$0) }))
                        .labelsHidden().disabled(a.current)
                }.width(40)
                TableColumn("") { a in
                    Menu { AccountMenu(account: a) } label: { Image(systemName: "ellipsis.circle") }
                    .menuStyle(.borderlessButton).fixedSize()
                }.width(30)
            } rows: {
                ForEach(store.accounts) { a in TableRow(a).draggable(a.id) }
                    .dropDestination(for: String.self) { index, ids in store.reorder(ids, to: index) }
            }
            HStack {
                Button { store.addLogin() } label: { Label("Add login…", systemImage: "plus") }
                Spacer()
                Text("Drag to sort. Only accounts marked as mine take part in sync.").font(.caption).foregroundStyle(.secondary)
            }
            Divider()
            EngineToggle(title: "Show live usage from claude.ai",
                         help: "Shows the 5-hour and weekly usage under each account. The app sends one request to claude.ai for each account, with that account's own saved desktop login. macOS asks you one time to allow access to the \"Claude Safe Storage\" key. Off by default.",
                         key: "liveUsage", value: \.liveUsageOn)
            if let problem = store.liveUsageProblem {
                Label(problem, systemImage: "exclamationmark.triangle").font(.caption).foregroundStyle(.orange)
            }
        }
        .padding(Theme.contentPadding)
    }
}

struct SyncTab: View {
    @EnvironmentObject var store: Store
    var body: some View {
        Form {
            EngineToggle(title: "Sync sessions on every switch",
                         help: "Two-way sync between the accounts marked as mine, while Claude is closed for the switch.",
                         key: "syncOnSwitch", value: \.syncOnSwitch)
            Section("My accounts") {
                let mine = store.status?.ownedAccounts ?? []
                if mine.isEmpty {
                    Text("No account is marked as mine. Mark them in the Accounts tab.").foregroundStyle(.secondary)
                } else {
                    ForEach(mine) { a in
                        LabeledContent(a.title) { Text("\(a.sessions) sessions").monospacedDigit() }
                    }
                }
            }
            Section {
                HStack {
                    Button("Sync now…") { store.syncNow() }
                    Spacer()
                    Text(store.status?.settings.syncConfirmed == true ? "Sync was confirmed before." : "The first sync shows a preview.")
                        .font(.caption).foregroundStyle(.secondary)
                }
            } footer: {
                Text("Rules: the newest copy of a session wins; a session deleted in one account marked as mine is not added to the others; sync never deletes a file; other accounts are not touched.")
                    .font(.caption).foregroundStyle(.secondary)
            }
        }
        .formStyle(.grouped)
    }
}

struct BackupsTab: View {
    @EnvironmentObject var store: Store
    @State private var selection: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Form {
                EngineToggle(title: "Daily backup", help: "Copy all session lists to ~/Backups/claude-sessions once a day.",
                             key: "dailyBackup", value: \.dailyBackup)
                Stepper("Keep \(store.status?.settings.backupKeep ?? 7) days of backups",
                        value: Binding(get: { store.status?.settings.backupKeep ?? 7 },
                                       set: { store.setNumber("backupKeep", max(1, min(60, $0))) }), in: 1...60)
            }
            .formStyle(.grouped).frame(height: 130)
            List(store.backups, id: \.name, selection: $selection) { b in
                HStack {
                    Image(systemName: b.isUndo ? "arrow.uturn.backward.circle" : b.isRemoved ? "person.badge.minus" : "calendar")
                    Text(b.title)
                    Spacer()
                    Text("\(b.sessions) sessions").monospacedDigit().foregroundStyle(.secondary)
                }
            }
            .frame(minHeight: 140)
            HStack {
                Button("Back up now") { Task { store.backup(); await store.loadBackups() } }
                Button("Restore selected…") {
                    if let b = store.backups.first(where: { $0.name == selection }) { store.restore(b) }
                }.disabled(selection == nil)
                Spacer()
                Button("Show in Finder") {
                    NSWorkspace.shared.open(URL(fileURLWithPath: NSHomeDirectory() + "/Backups/claude-sessions"))
                }
            }
        }
        .padding(Theme.contentPadding)
    }
}

struct AdvancedTab: View {
    @EnvironmentObject var store: Store
    var body: some View {
        Form {
            Section("Claude") {
                LabeledContent("Version", value: store.status?.claudeVersion.isEmpty == false ? store.status!.claudeVersion : "not found")
                LabeledContent("Tested") {
                    Text(store.status?.versionTested == true ? "Yes" : "No, but switching works while the layout is known")
                        .foregroundStyle(store.status?.versionTested == true ? .green : .orange)
                }
                LabeledContent("Login layout") {
                    let probs = store.status?.layoutProblems ?? []
                    Text(probs.isEmpty ? "Known" : probs.joined(separator: "; "))
                        .foregroundStyle(probs.isEmpty ? .green : .red)
                }
            }
            Section("Repair") {
                HStack {
                    Text(store.status?.pendingRecovery == true ? "A switch stopped in the middle." : "No unfinished switch.")
                    Spacer()
                    Button("Recover now") { Task { await store.recover() } }
                        .disabled(store.status?.pendingRecovery != true)
                }
            }
            Section("Files") {
                Button("Open log") { store.openLog() }
                Button("Show saved desktop logins") {
                    NSWorkspace.shared.open(URL(fileURLWithPath: NSHomeDirectory() + "/Library/Application Support/Claude Account Switcher"))
                }
                LabeledContent("Engine", value: store.engine.path.replacingOccurrences(of: NSHomeDirectory(), with: "~"))
                    .font(.caption)
            }
        }
        .formStyle(.grouped)
    }
}

struct AboutTab: View {
    @EnvironmentObject var store: Store
    @State var reportMessage = ""

    var body: some View {
        Form {
            Section("Claude Accounts") {
                LabeledContent("Version", value: Store.version)
                Text("Unofficial. Not made by or affiliated with Anthropic.")
                    .font(.callout).foregroundStyle(.secondary)
                Text("MIT License. Copyright 2026 Jomon Johnson.")
                    .font(.caption).foregroundStyle(.secondary)
                HStack {
                    Button { store.openGitHub() } label: { Label("Star on GitHub", systemImage: "star") }
                    if Promotion.isRelease(Store.version) {
                        Button("What's new in \(Store.version)") {
                            NSWorkspace.shared.open(Promotion.releaseURL(version: Store.version))
                        }
                    }
                }
                Text("Free and open source. A star helps other people find it.")
                    .font(.caption).foregroundStyle(.secondary)
            }
            Section("Report a problem") {
                Text("The debug report has the app and Claude versions, the layout check, the settings (with the keyboard shortcuts) and the last 200 log lines. Emails and account IDs show as \"account 1\", \"account 2\" and so on.")
                    .font(.caption).foregroundStyle(.secondary)
                HStack {
                    Button("Copy debug report") { Task { reportMessage = await store.copyDebugReport() } }
                    Text(reportMessage).font(.caption).foregroundStyle(.secondary)
                }
            }
            UninstallSection()
        }
        .formStyle(.grouped)
    }
}

struct UninstallSection: View {
    @EnvironmentObject var store: Store
    var body: some View {
        Section("Uninstall") {
            HStack {
                Text("Remove the app, the login item and the claude-switch command. Saved desktop and CLI logins and backups stay.")
                    .font(.callout).foregroundStyle(.secondary)
                Spacer()
                Button("Uninstall…") { store.uninstall() }  // the engine refuses while a switch runs
            }
        }
    }
}

/// Live usage in the Settings table: small 5h and Week bars; every limit, reset and the read
/// time in the help text.
struct SettingsUsageCell: View {
    let state: LiveRowState

    var body: some View {
        switch state {
        case .bars(let bars, let lastRead, let reason):
            VStack(alignment: .leading, spacing: 4) {
                ForEach(bars.prefix(2), id: \.label) { UsageBarView(bar: $0) }
            }
            .opacity(lastRead == nil ? 1 : 0.6)
            .help((bars.map { b in "\(b.label): \(b.text)" + (b.resetText.map { ", resets \($0)" } ?? "") }
                   + [lastRead.map { "\($0) (\(reason ?? ""))" } ?? "Live from claude.ai"]).joined(separator: "\n"))
        case .unavailable(let reason):
            Label("Unavailable", systemImage: "exclamationmark.circle").font(.caption).foregroundStyle(.secondary)
                .lineLimit(1).help(reason)
        }
    }
}

/// One login in the Logins column: an accent dot while in use, plain when saved, faint when none.
struct LoginMark: View {
    let desktop: Bool
    let inUse: Bool
    let saved: Bool
    let name: String

    var body: some View {
        Group {
            if desktop { DesktopAppMark(size: 12) } else { CliMark(size: 13).foregroundStyle(.secondary) }
        }
        .opacity(inUse || saved ? 1 : 0.25)
        .saturation(inUse || saved ? 1 : 0)
        .overlay(alignment: .bottomTrailing) {
            if inUse { Circle().fill(Color.accentColor).frame(width: 5, height: 5).offset(x: 3, y: 2) }
        }
        .accessibilityLabel("\(name): " + (inUse ? "in use" : saved ? "saved" : "none"))
    }
}
