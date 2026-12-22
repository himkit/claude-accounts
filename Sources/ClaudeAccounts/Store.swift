import SwiftUI
import AppKit

import ClaudeAccountsCore

/// UI state of the menu bar app. All file work happens in the engine.
@MainActor
final class Store: ObservableObject {
    @Published var status: Status?
    @Published var busy: String?
    @Published var banner: Banner?
    @Published var launchAtLogin = LoginItem.isEnabled
    @Published var showHidden = false
    @Published var backups: [BackupInfo] = []
    @Published var update: UpdateInfo?
    /// The last good live usage of each account (docs/usage-live.md); empty while the setting is
    /// off. Saved in the app's preferences, so it shows at once after a launch. No cookie in it.
    @Published var liveCache: [String: CachedUsage] = Store.loadLiveCache()
    private var lastLiveAttempt: Double?
    private static let liveCacheKey = "liveUsageCache"
    /// Why live usage could not be read (for example, no Keychain access), shown in Settings.
    @Published var liveUsageProblem: String?
    /// The Claude Safe Storage password, kept in memory only for this launch. Never written anywhere.
    private var safeStorage: String?
    private var liveUsageRunning = false
    private var lastUpdateCheck = Date.distantPast
    static var version: String { Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0.0.0" }
    private var windows: [String: NSWindow] = [:]
    private var windowObservers: [String: NSObjectProtocol] = [:]

    let engine: EngineClient
    let notifier = Notifier()
    private var timer: Timer?
    private var hotKeys: HotKeys?
    private var nextRunning = false

    init(engine: EngineClient = .bundled(), startTimer: Bool = true) {
        self.engine = engine
        // A debug render draws one PNG and exits: no notifications, timer, shortcuts or welcome window.
        // (The App's own Store is made in a render too, so this check is needed besides startTimer.)
        guard startTimer, !RenderMode.isOn() else { return }
        notifier.onSwitch = { [weak self] id in
            guard let self, let a = self.account(id) else { return }
            self.switchTo(a)
        }
        notifier.start()
        hotKeys = HotKeys { [weak self] key in
            switch key {
            case .openPanel: self?.openPanel()
            case .nextAccount: self?.switchToNext()
            }
        }
        hotKeys?.apply()
        if !UserDefaults.standard.bool(forKey: "welcomeDone") {
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in self?.showWelcome() }
        }
        Task { await tick() }
        timer = Timer.scheduledTimer(withTimeInterval: 300, repeats: true) { [weak self] _ in
            Task { await self?.tick() }
        }
    }

    // MARK: engine calls

    func run(_ args: [String]) async -> EngineResult { await engine.run(args) }

    private var recovering = false

    func refresh() async {
        do {
            let s = try await engine.status()
            if s != status { status = s }
            if s.pendingRecovery && !recovering { await recover() }
            notifier.update(s)
        } catch let e as EngineError {
            banner = .error(e.message)
        } catch {
            banner = .error("Cannot read the engine output: \(error.localizedDescription)")
        }
    }

    /// Read live usage from claude.ai, only while the setting is on and when the schedule says so
    /// (LiveSchedule): every 10 minutes, and when the panel opens if the last read is 2 minutes old.
    /// `force` reads now (the setting was just turned on). The password goes to the engine on stdin.
    /// A debug render never reads the Keychain.
    func refreshLiveUsage(panelOpened: Bool = false, force: Bool = false) async {
        let now = Date().timeIntervalSince1970
        if RenderMode.isOn() {  // demo renders: the demo engine's cache entries, never the Keychain
            struct Demo: Decodable { let accounts: [String: CachedUsage] }
            guard !Theme.renderLiveOff else { liveCache = [:]; return }  // off means no bars, like the real app
            let r = await engine.run(["usage-demo"])
            liveCache = (try? JSONDecoder().decode(Demo.self, from: Data(r.output.utf8)))?.accounts ?? [:]
            return
        }
        guard status?.settings.liveUsageOn == true else {
            if !liveCache.isEmpty { liveCache = [:]; saveLiveCache() }
            liveUsageProblem = nil; safeStorage = nil; lastLiveAttempt = nil
            return
        }
        guard !liveUsageRunning, force || LiveSchedule.due(lastAttempt: lastLiveAttempt, now: now, panelOpened: panelOpened)
        else { return }
        liveUsageRunning = true
        defer { liveUsageRunning = false }
        lastLiveAttempt = now
        if safeStorage == nil {
            switch await Task.detached(operation: { Keychain.claudeSafeStorage() }).value {
            case .success(let pw): safeStorage = pw
            case .failure(let f): liveUsageProblem = f.message; return
            }
        }
        // The engine decrypts the cookies; the app sends the requests (Cloudflare challenges the
        // engine's Python). The cookies stay in memory for this call only.
        let r = await engine.run(["usage-cookies"], input: (safeStorage ?? "") + "\n")
        guard r.ok, let cookies = try? JSONDecoder().decode(LiveCookiesResult.self, from: Data(r.output.utf8)) else {
            liveUsageProblem = r.ok ? "Cannot read the engine output for live usage." : r.output
            return
        }
        let result = await LiveUsageClient.fetch(cookies.accounts)
        liveUsageProblem = nil
        let merged = LiveUsageCache.merge(liveCache, result, now: Date().timeIntervalSince1970)
        if merged != liveCache { liveCache = merged; saveLiveCache() }
        warnIfNearLimit()
    }

    /// The 90% warning is on by default (Settings → General); an app setting, like the shortcuts.
    static let usageWarningKey = "usageWarning"
    var usageWarningOn: Bool { UserDefaults.standard.object(forKey: Self.usageWarningKey) as? Bool ?? true }

    func setUsageWarning(_ on: Bool) {
        UserDefaults.standard.set(on, forKey: Self.usageWarningKey)
        objectWillChange.send()
    }

    /// Send the 90% warning once for each 5-hour window of the active account.
    private func warnIfNearLimit() {
        let warnedKey = "usageWarningsSent"
        let warned = Set(UserDefaults.standard.stringArray(forKey: warnedKey) ?? [])
        guard let s = status, let w = s.usageWarning(cache: liveCache, enabled: usageWarningOn, alreadyWarned: warned)
        else { return }
        UserDefaults.standard.set(Array((warned.union([w.key])).sorted().suffix(200)), forKey: warnedKey)
        notifier.usageWarning(w, targetTitle: w.target.flatMap { s.account($0)?.shortTitle })
    }

    private static func loadLiveCache() -> [String: CachedUsage] {
        guard let data = UserDefaults.standard.data(forKey: liveCacheKey) else { return [:] }
        return (try? JSONDecoder().decode([String: CachedUsage].self, from: data)) ?? [:]
    }

    private func saveLiveCache() {
        if liveCache.isEmpty { UserDefaults.standard.removeObject(forKey: Self.liveCacheKey); return }
        UserDefaults.standard.set(try? JSONEncoder().encode(liveCache), forKey: Self.liveCacheKey)
    }

    /// Finish or roll back a switch that stopped in the middle (for example, the Mac lost power).
    func recover() async {
        recovering = true
        busy = "Repairing an unfinished switch…"
        let r = await run(["recover"])
        busy = nil
        if r.json["ok"] as? Bool == false { banner = .error(r.json["message"] as? String ?? "Recovery did not finish.") }
        else if r.ok, let msg = Status.recoverMessage(r.json) { banner = .warning(msg) }
        else if !r.ok { banner = .error(r.output) }
        status = try? await engine.status()
        recovering = false
    }

    func tick() async {
        _ = await run(["tick"])
        await refresh()
        await refreshLiveUsage()
        if Date().timeIntervalSince(lastUpdateCheck) > 24 * 3600 { await checkForUpdate() }
    }

    @discardableResult
    func perform(_ label: String, _ args: [String]) async -> [String: Any]? {
        busy = label; banner = nil
        let r = await run(args)
        busy = nil
        await refresh()
        guard r.ok else { banner = .error(r.output); return nil }
        return r.json
    }

    // MARK: derived state (see ClaudeAccountsCore/Logic.swift)

    /// All accounts in panel order (Settings → Accounts).
    var accounts: [Account] { status?.panelOrder(showHidden: true) ?? [] }
    var visibleAccounts: [Account] { status?.panelOrder(showHidden: showHidden) ?? [] }
    func isPinned(_ a: Account) -> Bool { status?.isPinned(a.id) ?? false }
    var hiddenCount: Int { status?.hiddenCount ?? 0 }
    var current: Account? { status?.currentAccount }
    func account(_ id: String) -> Account? { status?.account(id) }
    var menuBarTitle: String { status?.menuBarTitle ?? "" }
    /// Badge count for the menu bar: paused sessions, shown only when notifications are not allowed.
    var menuBarBadge: Int { notifier.allowed ? 0 : (status?.paused.count ?? 0) }
    var wrongAccountHint: String? { status?.wrongAccountHint }

    /// Highest live usage percent of one account, nil when it has no bars.
    func maxUsage(of account: Account) -> Double? {
        guard let state = status?.liveState(for: account.id, cache: liveCache) else { return nil }
        if case .bars(let bars, _, _) = state { return bars.map(\.percent).max() }
        return nil
    }

    /// The one row that gets the filled Switch (A′ knob 2: one primary action):
    /// the non-active saved-login account with the lowest max usage — but only
    /// while the active account is hot (max ≥ 70%) or is the one stopped on the
    /// usage limit. Otherwise nil and every Switch stays tonal.
    var emphasizedSwitchID: Account.ID? {
        guard let s = status else { return nil }
        let activeMax = s.currentAccount.flatMap { maxUsage(of: $0) } ?? 0
        let stoppedIDs = Set(s.paused.map(\.account))
        let stoppedActive = s.currentAccount.map { stoppedIDs.contains($0.id) } ?? false
        guard activeMax >= 70 || stoppedActive else { return nil }
        return visibleAccounts.filter { !$0.current && $0.savedLogin }
            .compactMap { a in maxUsage(of: a).map { ($0, a.id) } }
            .min(by: { $0.0 < $1.0 })?.1
    }

    // MARK: actions

    /// Switch to `a`. `target`: what to switch (the Switch menu); nil = the main button, which follows the
    /// "Switch the claude CLI too" setting.
    func switchTo(_ a: Account, target: SwitchTarget? = nil) {
        if target == .cli { cliSwitch(a); return }
        let withCli: Bool? = target.map { $0 == .both }
        let cliToo = withCli ?? ((status?.settings.cliOnSwitchOn ?? false) && a.cliSaved && !a.cliCurrent)
        Task {
            guard await Dialog.confirm(cliToo ? "Switch the desktop app and the CLI to \(a.title)?" : "Switch the desktop app to \(a.title)?",
                "The desktop app quits, loads the saved desktop login of this account, and opens again. Your current desktop login is saved first, so you can switch back at any time.\n\nRunning tasks in the desktop app stop. Finish them first."
                    + (cliToo ? "\n\nThe CLI switches too." : ""),
                ok: "Switch") else { return }
            var quitSessions: [CliSession] = []
            if cliToo {
                guard let q = await quitCliSessionsFirst("then switch the desktop app and the CLI to \(a.title)?") else { return }
                quitSessions = q
            }
            let cliArg = withCli.map { [$0 ? "--cli" : "--no-cli"] } ?? []
            guard let r = await perform("Switching the desktop app to \(a.title)… If Claude asks to confirm the quit, click Quit.", ["switch", a.id] + cliArg) else { return }
            let shared = r["shared"] as? Int ?? 0
            let cli = r["cli"] as? String
            let warnings = [r["warning"] as? String,
                            cli == "kept" ? "The CLI did not switch: " + (r["cliMessage"] as? String ?? "") : nil].compactMap { $0 }
            busy = "Checking the desktop login…"
            let v = await run(["verify", a.id])
            busy = nil
            await refresh()
            let obj = v.json
            if obj["ok"] as? Bool == true {
                recordSuccessfulSwitch()
                let text = "The desktop app uses \(a.title)." + (cli == "switched" ? " The CLI uses it too." : "")
                    + (shared > 0 ? " \(shared) sessions shared." : "") + resumeText(quitSessions)
                banner = warnings.isEmpty ? .success(text) : .warning(([text] + warnings).joined(separator: " "))
                notifier.say("Desktop app switched", text)
            } else {
                banner = .error(obj["message"] as? String ?? v.output)
                notifier.say("Desktop login expired", "\(a.title): sign in again in the desktop app. The app saves the new desktop login.")
            }
        }
    }

    /// Make the claude CLI in the terminals use the saved CLI login of `a`. The desktop app does not change.
    func cliSwitch(_ a: Account) {
        Task {
            let open = await cliSessions()
            if open.isEmpty {
                guard await Dialog.confirm("Switch the CLI to \(a.title)?",
                    "New claude sessions in your terminals use this account. The desktop app does not change.",
                    ok: "Switch CLI") else { return }
            }
            guard let quit = await quitCliSessionsFirst("then switch the CLI to \(a.title)?", open) else { return }
            if await perform("Switching the CLI…", ["cli", "switch", a.id]) != nil {
                banner = .success("The CLI now uses \(a.title)." + (quit.isEmpty ? " Start claude again in your terminals." : resumeText(quit)))
            }
        }
    }

    /// The claude sessions in terminals and editors; [] also when the engine cannot list them.
    func cliSessions() async -> [CliSession] {
        struct List: Decodable { let sessions: [CliSession] }
        let r = await run(["cli", "sessions"])
        return (try? JSONDecoder().decode(List.self, from: Data(r.output.utf8)))?.sessions ?? []
    }

    /// Before a CLI switch: when claude sessions are open, ask to quit them (the engine sends SIGTERM and
    /// waits up to 5 s), so none can write its old login back. Returns the quit sessions ([] when none
    /// was open), or nil when the user cancels or a session did not quit (the banner says which).
    /// `question` ends the dialog title: "Quit 2 claude sessions, <question>".
    func quitCliSessionsFirst(_ question: String, _ known: [CliSession]? = nil) async -> [CliSession]? {
        var open = known ?? []
        if known == nil { open = await cliSessions() }
        guard !open.isEmpty else { return [] }
        let n = open.count == 1 ? "1 claude session" : "\(open.count) claude sessions"
        guard await Dialog.confirmQuitSessions("Quit \(n), \(question)", open) else { return nil }
        busy = "Quitting claude sessions…"; banner = nil
        let r = await run(["cli", "quit-sessions"])
        busy = nil
        guard let q = try? JSONDecoder().decode(CliQuitResult.self, from: Data(r.output.utf8)) else {
            banner = .error(r.output); return nil
        }
        guard q.ok else {
            let left = q.stillRunning.count == 1 ? "1 claude session did not quit" : "\(q.stillRunning.count) claude sessions did not quit"
            banner = .error("\(left), so the CLI did not switch: " + q.stillRunning.map(\.line).joined(separator: ", ")
                            + ". Quit it in its terminal (type /exit), then switch again.")
            await refresh()
            return nil
        }
        return q.quit
    }

    /// " 2 claude sessions were quit. To open them again, run:\ncd … && claude --continue", or "".
    func resumeText(_ quit: [CliSession]) -> String {
        guard !quit.isEmpty else { return "" }
        let n = quit.count == 1 ? "1 claude session was" : "\(quit.count) claude sessions were"
        return " \(n) quit. To open them again, run:\n" + CliSession.resumeCommands(quit).joined(separator: "\n")
    }

    /// Add a CLI login: save the one in use, then sign the CLI out on this Mac only. The user signs in
    /// with /login, and the 5-minute timer saves that login.
    func cliAdd() {
        Task {
            guard await Dialog.confirm("Add a CLI login?",
                "The app saves the CLI login you use now, then signs the CLI out on this Mac only.\n\nThen run claude in a terminal and sign in with the other account (/login). The app saves that login within 5 minutes.\n\nDo not use /logout in claude: it ends the login on the server, and its saved copy stops working too.",
                ok: "Continue") else { return }
            if let r = await perform("Saving the CLI login…", ["cli", "add"]) {
                banner = .info(r["message"] as? String ?? "Run claude and sign in with the other account.")
            }
        }
    }

    func cliForget(_ a: Account) {
        Task {
            guard await Dialog.confirm("Forget the CLI login of \(a.title)?",
                "The saved CLI login of this account is deleted from the Keychain. Its desktop login and sessions stay.",
                ok: "Forget") else { return }
            await perform("Saving…", ["cli", "forget", a.id])
        }
    }

    /// ⌃⌥⌘N: switch to the next account that is mine and has a saved login, in panel order.
    /// Does nothing while a switch or another engine task runs.
    func switchToNext() {
        guard busy == nil, !nextRunning else { return }
        nextRunning = true
        Task {
            defer { nextRunning = false }
            await refresh()
            guard busy == nil else { return }
            guard let next = status?.nextAccount(showHidden: showHidden) else {
                notifier.say("No other account", "Save the desktop login of another account first. Then the shortcut can switch the desktop app to it.")
                return
            }
            switchTo(next)
        }
    }

    // MARK: GitHub invitations (see ClaudeAccountsCore/Promotion.swift). Counts stay in the
    // app's preferences and are never sent anywhere. The app never stars the repo itself.

    private static let switchesKey = "successfulSwitches"
    private static let starAnsweredKey = "starRequestAnswered"
    private static let lastSeenVersionKey = "lastSeenVersion"

    var successfulSwitches: Int { UserDefaults.standard.integer(forKey: Self.switchesKey) }

    /// The one-time star request in the panel. Never in a debug render.
    var showStarRequest: Bool {
        !RenderMode.isOn() && Promotion.shouldAskForStar(
            successfulSwitches: successfulSwitches, answered: UserDefaults.standard.bool(forKey: Self.starAnsweredKey))
    }

    /// The version to announce with "What's new" after an update, until the user closes it.
    @Published var whatsNewVersion: String? = Store.checkWhatsNew()

    private static func checkWhatsNew() -> String? {
        guard !RenderMode.isOn() else { return nil }
        let d = UserDefaults.standard
        let new = Promotion.whatsNew(current: version, lastSeen: d.string(forKey: lastSeenVersionKey))
        if new == nil, Promotion.isRelease(version) { d.set(version, forKey: lastSeenVersionKey) }
        return new
    }

    private func recordSuccessfulSwitch() {
        UserDefaults.standard.set(successfulSwitches + 1, forKey: Self.switchesKey)
        objectWillChange.send()
    }

    /// Either button answers the star request for good.
    func answerStarRequest(star: Bool) {
        UserDefaults.standard.set(true, forKey: Self.starAnsweredKey)
        objectWillChange.send()
        if star { openGitHub() }
    }

    func closeWhatsNew(open: Bool) {
        if let v = whatsNewVersion {
            UserDefaults.standard.set(v, forKey: Self.lastSeenVersionKey)
            if open { closePanel(); NSWorkspace.shared.open(Promotion.releaseURL(version: v)) }
        }
        whatsNewVersion = nil
    }

    func openGitHub() {
        closePanel()
        NSWorkspace.shared.open(Promotion.repoURL)
    }

    /// The panel's own window, recorded by the panel view (see WindowReader).
    weak var panelWindow: NSWindow? {
        didSet { Dialog.panel = panelWindow }
    }

    /// The menu bar icon and its panel (MenuBar.swift); set by the app delegate.
    weak var menuBar: MenuBar?

    /// ⌃⌥⌘C: open the panel, as a click on the menu bar icon does.
    func openPanel() {
        NSApp.activate(ignoringOtherApps: true)
        menuBar?.open()
    }

    /// Close the panel, so a window opened from it is not hidden behind it.
    func closePanel() {
        menuBar?.close()
    }

    /// Turns a shortcut on or off (Settings → General).
    func setShortcut(_ key: HotKeys.Key, _ on: Bool) {
        UserDefaults.standard.set(on, forKey: key.setting)
        hotKeys?.apply()
        objectWillChange.send()
    }

    /// "Add login…": ask which login to add, then the desktop or the CLI flow.
    func addLogin() {
        Task {
            let pick = await Dialog.choose("Add a login",
                "Which login do you want to add? Each account needs one sign-in in the desktop app and, if you use it, one in the CLI.",
                ["Desktop app login", "CLI login"], ok: "Continue")
            if pick == 0 { addAccount() } else if pick == 1 { cliAdd() }
        }
    }

    func addAccount() {
        Task {
            guard await Dialog.confirm("Add a desktop login?",
                "The desktop app quits, saves your current desktop login, and opens signed out. Sign in with the other account. The app saves that desktop login too, so you can switch with one click.",
                ok: "Continue") else { return }
            if await perform("Saving your desktop login…", ["add"]) != nil {
                banner = .info("Sign in to the new account in the desktop app. The app saves the desktop login within 5 minutes, or when you switch.")
            }
        }
    }

    /// "Sign in to save": the `add` flow, then wait until Claude is signed in to the picked account.
    func signInToSave(_ a: Account) {
        Task {
            guard await Dialog.confirm("Sign in to \(a.title) in the desktop app?",
                "The desktop app quits and opens signed out. Your desktop login is saved first.\n\nThen sign in to \(a.title) in the desktop app. The app saves that desktop login and tells you.\n\nRunning tasks in the desktop app stop.",
                ok: "Continue") else { return }
            guard await perform("Saving your login…", ["add"]) != nil else { return }
            banner = .info("Now sign in to \(a.title) in Claude. The app waits for the sign-in.")
            await waitForSignIn(a)
        }
    }

    private func waitForSignIn(_ a: Account) async {
        let end = Date().addingTimeInterval(15 * 60)
        while Date() < end {
            try? await Task.sleep(nanoseconds: 3_000_000_000)
            let r = await run(["save-login", a.id])
            guard r.ok else { banner = .error(r.output); return }
            if let b = Status.signInResult(r.json, title: a.title) {
                banner = b
                await refresh()
                if case .success(let t) = b { notifier.say("Desktop login saved", t) }
                else if case .warning(let t) = b { notifier.say("Other account", t) }
                return
            }
        }
        banner = .info("No sign-in to \(a.title) in 15 minutes. Click Sign in on desktop to try again.")
    }

    func syncNow() {
        Task {
            guard let s = status else { return }
            guard !s.ownedAccounts.isEmpty else {
                banner = .info("Mark your own accounts first: right-click an account, then Mark as mine.")
                return
            }
            let dry = await run(["sync", "--dry-run"])
            guard dry.ok, let r = try? JSONDecoder().decode(SyncResult.self, from: Data(dry.output.utf8)) else {
                banner = .error(dry.output); return
            }
            guard r.changes > 0 else { banner = .info("All your accounts already have every session."); return }
            let p = Self.syncPrompt(s, r)
            guard await Dialog.confirm(p.title, p.text, ok: "Sync") else { return }
            if let out = await perform("Syncing sessions…", ["sync"]) {
                banner = .success("\(out["changes"] as? Int ?? 0) sessions synced.")
            }
        }
    }

    /// Title and text of the sync preview dialog.
    static func syncPrompt(_ s: Status, _ r: SyncResult) -> (title: String, text: String) {
        let lines = s.syncPreview(r).map { "• " + $0 }.joined(separator: "\n")
        let first = s.settings.syncConfirmed ? "" : "This is your first sync. Check the numbers.\n\n"
        return ("Sync \(r.changes) sessions between your accounts?",
                first + lines + "\n\nA backup is made first. Claude quits during the sync and opens again. Accounts that are not marked as mine are not touched.")
    }

    func setOwned(_ a: Account, _ mine: Bool) {
        Task { await perform("Saving…", [mine ? "mine" : "not-mine", a.id]) }
    }

    func restoreBackup() {
        Task {
            let r = await run(["backups"])
            guard r.ok, let data = try? JSONSerialization.data(withJSONObject: r.json["backups"] ?? []),
                  let list = try? JSONDecoder().decode([BackupInfo].self, from: data), !list.isEmpty else {
                banner = .info("No backups yet."); return
            }
            let titles = list.map { b in b.title + "  (\(b.sessions) sessions)" }
            guard let i = await Dialog.choose("Restore a backup",
                "The session lists of all accounts go back to the backup. The current state is backed up first, so you can undo this. Claude quits and opens again.\n\nA \"Removed account\" backup brings back only the sessions of that account.",
                titles, ok: "Restore") else { return }
            await restoreDone(list[i], await perform("Restoring…", ["restore", list[i].name]))
        }
    }

    func backup() {
        Task {
            if let r = await perform("Backing up…", ["backup"]), let p = r["path"] as? String {
                banner = .success("Backup saved to \(p.replacingOccurrences(of: NSHomeDirectory(), with: "~")).")
            }
        }
    }

    func rename(_ a: Account) {
        Task {
            guard let v = await Dialog.ask("Name this account", "For example, its email address. Leave empty to remove the name.", value: a.name) else { return }
            await perform("Saving…", ["label", a.id, v])
        }
    }

    func forget(_ a: Account) {
        Task {
            guard await Dialog.confirm("Forget the desktop login of \(a.title)?",
                "Its sessions and its CLI login stay. To switch the desktop app to this account again, you must sign in once more.", ok: "Forget") else { return }
            await perform("Saving…", ["forget", a.id])
        }
    }

    func remove(_ a: Account) {
        if let why = Status.removeRefusal(status, a) { banner = .info(why); return }
        guard let s = status else { return }
        let c = s.removeConfirmation(a)
        Task {
            guard await Dialog.confirm(c.title, c.text, ok: "Remove") else { return }
            if let r = await perform("Removing \(a.title)…", ["remove", a.id]) {
                banner = .success("Removed \(a.title). Its sessions are in the backup \(r["backup"] as? String ?? "").")
                await loadBackups()
            }
        }
    }

    func setHidden(_ a: Account, _ hide: Bool) {
        Task { await perform("Saving…", [hide ? "hide" : "unhide", a.id]) }
    }

    func setPinned(_ a: Account, _ pin: Bool) {
        Task { await perform("Saving…", [pin ? "pin" : "unpin", a.id]) }
    }

    /// Saves the order after a drag in Settings → Accounts.
    func reorder(_ ids: [String], to index: Int) {
        guard let order = status?.orderAfterMove(ids, to: index), order != accounts.map(\.id) else { return }
        Task { await perform("Saving…", ["order"] + order) }
    }

    func set(_ key: String, _ value: Bool) {
        Task {
            await perform("Saving…", ["set", key, value ? "true" : "false"])
            if key == "liveUsage" { await refreshLiveUsage(force: true) }
        }
    }

    func setNumber(_ key: String, _ value: Int) {
        Task { await perform("Saving…", ["set", key, String(value)]) }
    }

    func open(_ p: PausedSession) {
        Task { await perform("Opening…", ["open-session", p.id]) }
    }

    // MARK: updates

    func checkForUpdate() async {
        lastUpdateCheck = Date()
        let r = await run(["update-check", Self.version])
        update = try? JSONDecoder().decode(UpdateInfo.self, from: Data(r.output.utf8))
    }

    func installUpdate() {
        guard let tag = update?.latest else { return }
        Task {
            guard await Dialog.confirm("Install Claude Accounts \(tag)?",
                "The app downloads the release, checks its checksum, replaces itself, and opens again. Claude is not touched.",
                ok: "Install") else { return }
            if await perform("Downloading \(tag)…", ["update-install", tag]) != nil {
                busy = "Installing \(tag)…"  // the installer stops this app and opens the new one
            }
        }
    }

    // MARK: uninstall

    func uninstall() {
        Task {
            guard await Dialog.confirm("Uninstall Claude Accounts?",
                """
                This removes the app, the login item and the claude-switch command. \
                Claude and its sessions do not change.

                These stay, so you can install again without losing anything:
                • Saved logins and settings: ~/Library/Application Support/Claude Account Switcher
                • Backups: ~/Backups/claude-sessions
                """, ok: "Uninstall") else { return }
            busy = "Uninstalling…"; banner = nil
            // The engine stops this app when it is done, so there is nothing to refresh after it.
            let r = await run(["uninstall"])
            busy = nil
            if r.ok { NSApp.terminate(nil) } else { banner = .error(r.output) }
        }
    }

    // MARK: windows

    /// Opens (or brings to front) a normal window. The app is a menu bar app, so it must
    /// activate itself for the window to come to the front.
    func open<V: View>(_ id: String, title: String, _ view: V) {
        closePanel()
        NSApp.activate(ignoringOtherApps: true)
        if let w = windows[id] { w.makeKeyAndOrderFront(nil); return }
        let w = NSWindow(contentViewController: NSHostingController(rootView: view.environmentObject(self)))
        w.title = title
        w.styleMask = [.titled, .closable, .miniaturizable]
        w.isReleasedWhenClosed = false
        w.center()
        w.makeKeyAndOrderFront(nil)
        windows[id] = w
        windowObservers[id] = NotificationCenter.default.addObserver(
            forName: NSWindow.willCloseNotification, object: w, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.windowClosed(id) }
        }
    }

    /// A closed window is freed, not kept for the next open: its SwiftUI views and their
    /// caches are most of the memory the app uses (issue #22). The next open builds it again.
    private func windowClosed(_ id: String) {
        if let o = windowObservers.removeValue(forKey: id) { NotificationCenter.default.removeObserver(o) }
        guard let w = windows.removeValue(forKey: id) else { return }
        // Tear down the view tree after AppKit has finished closing the window.
        DispatchQueue.main.async { w.contentViewController = nil }
    }

    func showSettings(tab: String = "general") {
        windows["settings"]?.close()
        open("settings", title: "Claude Accounts Settings", SettingsView(tab: tab))
    }

    func showWelcome() {
        open("welcome", title: "Welcome to Claude Accounts",
             WelcomeView(close: { [weak self] in self?.windows["welcome"]?.close() }))
    }

    func finishWelcome() { UserDefaults.standard.set(true, forKey: "welcomeDone") }

    func loadBackups() async {
        let r = await run(["backups"])
        guard r.ok, let data = try? JSONSerialization.data(withJSONObject: r.json["backups"] ?? []),
              let list = try? JSONDecoder().decode([BackupInfo].self, from: data) else { return }
        backups = list
    }

    func restore(_ b: BackupInfo) {
        Task {
            guard await Dialog.confirm("Restore the backup \(b.title)?", b.isRemoved
                ? "The sessions of the removed account come back. Newer session files stay. Other accounts do not change. The account comes back as not mine and without a saved login."
                : "The session lists of all accounts go back to this backup. The current state is backed up first, so you can undo this. Claude quits and opens again.",
                ok: "Restore") else { return }
            await restoreDone(b, await perform("Restoring…", ["restore", b.name]))
            await loadBackups()
        }
    }

    private func restoreDone(_ b: BackupInfo, _ out: [String: Any]?) async {
        guard let out else { return }
        let undo = "To undo, restore \"Before restore\" (\(out["undo"] as? String ?? ""))."
        banner = .success(b.isRemoved ? "The sessions of the removed account are back. \(undo)" : "Restored \(b.title). \(undo)")
    }

    /// Copies the engine's debug report (no emails, no account IDs) to the clipboard.
    /// Returns a short message for the user.
    func copyDebugReport() async -> String {
        let r = await run(Status.reportArguments(
            appSettings: HotKeys.Key.allCases.map { ($0.setting, $0.isOn) } + [(Self.usageWarningKey, usageWarningOn)],
            liveUsage: liveCache))
        guard r.ok, !r.output.isEmpty else { return "Cannot make the report: \(r.output)" }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(r.output, forType: .string)
        return "Report copied. It has no emails and no account IDs."
    }

    func openLog() {
        let log = NSHomeDirectory() + "/Library/Application Support/Claude Account Switcher/switch.log"
        NSWorkspace.shared.open(URL(fileURLWithPath: log))
    }
}

// MARK: - Launch at login (LaunchAgent)

enum LoginItem {
    static let label = "local.claude-accounts"
    static var plist: URL {
        FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/LaunchAgents/\(label).plist")
    }
    static var isEnabled: Bool { FileManager.default.fileExists(atPath: plist.path) }

    static func set(_ on: Bool) {
        if on {
            let dict: [String: Any] = ["Label": label, "ProgramArguments": [Bundle.main.executablePath ?? ""],
                                       "RunAtLoad": true, "ProcessType": "Interactive",
                                       "LimitLoadToSessionType": "Aqua"]
            try? FileManager.default.createDirectory(at: plist.deletingLastPathComponent(), withIntermediateDirectories: true)
            (dict as NSDictionary).write(to: plist, atomically: true)
        } else {
            try? FileManager.default.removeItem(at: plist)
        }
    }
}

// MARK: - Dialogs

@MainActor
enum Dialog {
    /// The menu bar panel while it is open (the Store records its window here). The panel is a
    /// window at the pop-up-menu level, far above the level of a dialog, so a dialog opened
    /// from it is a sheet of the panel: a sheet is ordered above its window whatever the level.
    /// A dialog on the screen instead (the old `runModal`) was hidden behind the panel.
    weak static var panel: NSWindow?

    static func confirm(_ title: String, _ text: String, ok: String) async -> Bool {
        await run(alert(title, text, ok: ok)) == .alertFirstButtonReturn
    }

    /// Quit the claude sessions in terminals? Lists each one (folder · app). "Quit and Switch" is the
    /// destructive button; Cancel is the default (Return), so a quick Return quits nothing.
    static func confirmQuitSessions(_ title: String, _ sessions: [CliSession]) async -> Bool {
        await run(quitSessionsAlert(title, sessions)) == .alertFirstButtonReturn
    }

    /// The alert that `confirmQuitSessions` shows (also used by the debug render).
    static func quitSessionsAlert(_ title: String, _ sessions: [CliSession]) -> NSAlert {
        let a = NSAlert()
        a.alertStyle = .warning
        a.messageText = title
        a.informativeText = "Work in progress in them stops, for example a running build. The conversations are kept: open one again with claude --continue in its folder."
        // One line for each session; a long one is cut in the middle, so the folder and the app stay readable.
        let lines = sessions.map { s -> NSTextField in
            let l = NSTextField(labelWithString: s.line)
            l.font = .monospacedSystemFont(ofSize: 11, weight: .regular)
            l.lineBreakMode = .byTruncatingMiddle
            l.toolTip = s.line
            l.translatesAutoresizingMaskIntoConstraints = false
            l.widthAnchor.constraint(equalToConstant: 260).isActive = true
            return l
        }
        let list = NSStackView(views: lines)
        list.orientation = .vertical; list.alignment = .leading; list.spacing = 2
        list.frame = NSRect(x: 0, y: 0, width: 260, height: list.fittingSize.height)
        a.accessoryView = list
        let quit = a.addButton(withTitle: "Quit and Switch")
        quit.hasDestructiveAction = true
        quit.keyEquivalent = ""
        a.addButton(withTitle: "Cancel").keyEquivalent = "\r"
        return a
    }

    /// The alert that `confirm` shows (also used by the debug render of the sync preview).
    static func alert(_ title: String, _ text: String, ok: String) -> NSAlert {
        let a = NSAlert()
        a.messageText = title; a.informativeText = text
        a.addButton(withTitle: ok); a.addButton(withTitle: "Cancel")
        return a
    }

    /// A list choice. Returns the chosen index, or nil.
    static func choose(_ title: String, _ text: String, _ items: [String], ok: String) async -> Int? {
        let a = NSAlert()
        a.messageText = title; a.informativeText = text
        let pop = NSPopUpButton(frame: NSRect(x: 0, y: 0, width: 300, height: 26), pullsDown: false)
        pop.addItems(withTitles: items)
        a.accessoryView = pop
        a.addButton(withTitle: ok); a.addButton(withTitle: "Cancel")
        return await run(a) == .alertFirstButtonReturn ? pop.indexOfSelectedItem : nil
    }

    static func ask(_ title: String, _ text: String, value: String) async -> String? {
        let a = NSAlert()
        a.messageText = title; a.informativeText = text
        let f = NSTextField(frame: NSRect(x: 0, y: 0, width: 280, height: 24))
        f.stringValue = value; f.placeholderString = "name@example.com"
        a.accessoryView = f
        a.addButton(withTitle: "Save"); a.addButton(withTitle: "Cancel")
        a.window.initialFirstResponder = f
        guard await run(a) == .alertFirstButtonReturn else { return nil }
        return f.stringValue.trimmingCharacters(in: .whitespaces)
    }

    /// Shows the alert and returns the pressed button. Over the open panel it is a sheet of the
    /// panel, so it shows where the click was and the panel stays open under it. Without the
    /// panel (the shortcuts, a notification) it is the usual modal dialog, centred on screen.
    /// The sheet is non-blocking: the caller awaits the answer.
    private static func run(_ alert: NSAlert) async -> NSApplication.ModalResponse {
        NSApp.activate(ignoringOtherApps: true)
        guard let panel = panel, panel.isVisible else { return alert.runModal() }
        // A second request while a sheet is up is dropped, like a click on a blocked window.
        guard panel.attachedSheet == nil else { return .alertSecondButtonReturn }
        alert.layout()
        return await withCheckedContinuation { done in
            // The panel's menu bar icon is not blocked by the sheet: the panel can close under
            // the sheet, which goes with it and is never answered by itself. So the caller is
            // answered (Cancel) once the panel is gone.
            let watchdog = Task { @MainActor in
                while panel.isVisible {
                    do { try await Task.sleep(nanoseconds: 200_000_000) } catch { return }  // the sheet ended
                }
                panel.endSheet(alert.window, returnCode: .abort)
            }
            panel.beginSheet(alert.window) { response in
                watchdog.cancel()
                done.resume(returning: response)
            }
        }
    }
}
