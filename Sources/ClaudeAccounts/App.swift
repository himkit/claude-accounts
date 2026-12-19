import SwiftUI
import AppKit
import ClaudeAccountsCore

@main
struct ClaudeAccountsApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate

    init() {
        let args = CommandLine.arguments
        // Debug renders: --render <png> [dark] | --render-settings <tab> <png> | --render-sync <png> | --render-welcome <page> <png>
        // --render-hover <ids> <png> [dark] [--live-off]: panel with forced hover for the named controls
        // (a real pointer hover cannot be captured by `screencapture`); --live-off renders Live usage off
        // (Theme.renderLiveOff: the pill, and no bars). The demo engine always reports the setting on.
        let dark = args.contains("dark")
        if let i = args.firstIndex(of: "--render-hover"), i + 2 < args.count {
            let path = args[i + 2]
            Task { @MainActor in
                let store = Store(startTimer: false)
                await store.refresh(); await store.refreshLiveUsage()
                await renderSnapshot(MenuView().environmentObject(store), path, dark: dark); exit(0)
            }
        }
        if let i = args.firstIndex(of: "--render"), i + 1 < args.count {
            let path = args[i + 1]
            Task { @MainActor in
                let store = Store(startTimer: false); await store.refresh(); await store.refreshLiveUsage()
                await renderSnapshot(MenuView().environmentObject(store), path, dark: dark); exit(0)
            }
        }
        if let i = args.firstIndex(of: "--render-settings"), i + 2 < args.count {
            let tab = args[i + 1], path = args[i + 2]
            Task { @MainActor in
                let store = Store(startTimer: false); await store.refresh(); await store.loadBackups(); await store.refreshLiveUsage()
                await renderSnapshot(SettingsView(tab: tab).environmentObject(store), path, dark: dark); exit(0)
            }
        }
        if let i = args.firstIndex(of: "--render-sync"), i + 1 < args.count {
            let path = args[i + 1]
            Task { @MainActor in
                let store = Store(startTimer: false); await store.refresh()
                let dry = await store.run(["sync", "--dry-run"])
                if let s = store.status, let r = try? JSONDecoder().decode(SyncResult.self, from: Data(dry.output.utf8)) {
                    let p = Store.syncPrompt(s, r)
                    await renderAlert(Dialog.alert(p.title, p.text, ok: "Sync"), path, dark: dark)
                }
                exit(0)
            }
        }
        if let i = args.firstIndex(of: "--render-quit-sessions"), i + 1 < args.count {
            let path = args[i + 1]
            Task { @MainActor in
                let demo = [CliSession(pid: 1, cwd: "~/code/billing-api", app: "Terminal"),
                            CliSession(pid: 2, cwd: "~/code/web", app: "iTerm2"),
                            CliSession(pid: 3, cwd: "~/code/claude-accounts", app: "Visual Studio Code")]
                await renderAlert(Dialog.quitSessionsAlert("Quit 3 claude sessions, then switch the CLI to Sam?", demo), path, dark: dark)
                exit(0)
            }
        }
        if let i = args.firstIndex(of: "--render-welcome"), i + 2 < args.count {
            let page = Int(args[i + 1]) ?? 0, path = args[i + 2]
            Task { @MainActor in
                let store = Store(startTimer: false); await store.refresh()
                await renderSnapshot(WelcomeView(page: page).environmentObject(store), path, dark: dark); exit(0)
            }
        }
    }

    var body: some Scene {
        // The menu bar icon and its panel are AppKit (MenuBar.swift), not a MenuBarExtra: that
        // closes its panel when the menu bar auto-hides, and ends a menu-bar-only app when macOS
        // takes the icon off the bar. The Settings and Welcome windows are the Store's own
        // NSWindows (issue #22), so this scene is never shown.
        Settings { EmptyView() }
    }
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    private var store: Store?
    private var menuBar: MenuBar?

    func applicationDidFinishLaunching(_ notification: Notification) {
        guard !RenderMode.isOn() else { return }  // a debug render draws one PNG and exits
        let store = Store()
        self.store = store
        let bar = MenuBar(store: store)
        store.menuBar = bar
        bar.install()
        menuBar = bar
        DispatchQueue.main.async { self.dropSettingsMenuItem(); self.closeEmptySettingsWindow() }
        settingsWindowObserver = NotificationCenter.default.addObserver(
            forName: NSWindow.didBecomeKeyNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.closeEmptySettingsWindow() }
        }
    }

    func applicationDidBecomeActive(_ notification: Notification) { dropSettingsMenuItem(); closeEmptySettingsWindow() }

    private var settingsWindowObserver: Any?

    /// SwiftUI can open the empty Settings scene by itself, as a blank window (seen at launch on
    /// macOS 26). The app's Settings window is the Store's own NSWindow, so the SwiftUI one is
    /// closed whenever it shows.
    private func closeEmptySettingsWindow() {
        let name = "com_apple_SwiftUI_Settings_window"
        for w in NSApp.windows where w.isVisible && (w.frameAutosaveName == name || w.identifier?.rawValue == name) {
            w.close()
        }
    }

    /// SwiftUI's default app menu has "Settings… ⌘," for the empty Settings scene; the app has
    /// its own Settings window, so that item would open a blank window. SwiftUI installs the menu
    /// after launch, so this is tried again on the first activation.
    private func dropSettingsMenuItem() {
        guard let appMenu = NSApp.mainMenu?.items.first?.submenu else { return }
        for item in appMenu.items where item.keyEquivalent == "," { appMenu.removeItem(item) }
    }

    /// A click on the Dock icon (shown only while macOS hides the menu bar icon) opens the panel.
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        store?.openPanel()
        return false
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
}

/// Offscreen window for debug renders. It acts as the key window, so controls show their accent colors.
final class RenderWindow: NSWindow {
    override var isKeyWindow: Bool { true }
    override var isMainWindow: Bool { true }
}

/// Draws a view to a PNG file (debug renders) and returns.
@MainActor
func renderSnapshot<V: View>(_ view: V, _ path: String, dark: Bool) async {
    let host = NSHostingView(rootView: view.environment(\.controlActiveState, .key)
        .background(Color(nsColor: .windowBackgroundColor)))
    host.frame = NSRect(origin: .zero, size: host.fittingSize)
    await writePNG(host, path, dark: dark)
}

/// Draws an alert (as `Dialog.confirm` shows it) to a PNG file.
@MainActor
func renderAlert(_ alert: NSAlert, _ path: String, dark: Bool) async {
    if let icon = Bundle.main.image(forResource: "AppIcon") { alert.icon = icon }
    alert.layout()
    guard let view = alert.window.contentView else { return }
    alert.window.contentView = NSView()
    await writePNG(view, path, dark: dark)
}

/// Puts the view in an offscreen key window, then writes it on the window background color.
@MainActor
func writePNG(_ view: NSView, _ path: String, dark: Bool) async {
    let appearance = NSAppearance(named: dark ? .darkAqua : .aqua)!
    let win = RenderWindow(contentRect: view.frame, styleMask: [.borderless], backing: .buffered, defer: false)
    NSApp.appearance = appearance  // some AppKit controls (the tab bar) read the app appearance
    win.appearance = appearance
    win.contentView = view
    view.layoutSubtreeIfNeeded()
    try? await Task.sleep(nanoseconds: 600_000_000)
    view.layoutSubtreeIfNeeded()
    // 2x pixels, so the PNG is sharp on Retina screens.
    let size = view.bounds.size
    guard let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(size.width * 2), pixelsHigh: Int(size.height * 2),
                                     bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                                     colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0) else { return }
    rep.size = size
    // Materials (vibrancy) do not draw offscreen, so fill the background first.
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    appearance.performAsCurrentDrawingAppearance { NSColor.windowBackgroundColor.setFill() }
    NSRect(origin: .zero, size: rep.size).fill()
    NSGraphicsContext.restoreGraphicsState()
    appearance.performAsCurrentDrawingAppearance { view.cacheDisplay(in: view.bounds, to: rep) }
    try? rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: path))
}
