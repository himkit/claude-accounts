import AppKit
import SwiftUI
import Combine
import ClaudeAccountsCore

/// The menu bar icon and the panel under it, in AppKit instead of SwiftUI's MenuBarExtra.
///
/// A MenuBarExtra window is tied to the menu bar being shown: with "Automatically hide and show
/// the menu bar" on (macOS 26/27), the first click in the panel hides the menu bar and SwiftUI
/// closes the panel with it. A menu-bar-only app is also terminated by SwiftUI when macOS takes
/// its icon off the bar (⌘-drag, or Control Center's "Allow in the Menu Bar" on macOS 26).
/// This panel is an ordinary NSPanel: the menu bar may hide above it, the panel stays; the app
/// lives on and shows a Dock icon instead when the icon is gone.
@MainActor
final class MenuBar: NSObject, NSWindowDelegate {
    let store: Store
    private var item: NSStatusItem?
    private var button: NSStatusBarButton? { item?.button }
    private let panel = MenuBarPanel()
    /// The panel's view tree; a new one for each open (see open()).
    private var host: PanelHost?
    /// The icon and its screen when the panel opened; the panel is placed and resized from it.
    private var anchor = NSRect.zero
    private var screen: NSScreen?
    private var drawn: (badge: Int, title: String)?
    private var subscriptions = Set<AnyCancellable>()
    private var clicks: Any?
    private var visibility: NSKeyValueObservation?

    init(store: Store) {
        self.store = store
        super.init()
    }

    func install() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        self.item = item
        // ⌘-drag still takes the icon off the bar, but the app is not terminated then.
        item.behavior = [.removalAllowed]
        panel.delegate = self
        guard let b = item.button else { return }
        b.imagePosition = .imageLeading
        b.target = self
        b.action = #selector(toggle)
        updateLabel()

        // The icon follows the badge count and the title (the label of the old MenuBarExtra).
        // objectWillChange comes before the change, so the read waits for the next turn.
        store.objectWillChange.sink { [weak self] _ in self?.labelChanged() }.store(in: &subscriptions)
        store.notifier.objectWillChange.sink { [weak self] _ in self?.labelChanged() }.store(in: &subscriptions)
        // The panel follows its content: every size change (a banner, the accounts, "Loading…")
        // is a Store change. SwiftUI does not call invalidateIntrinsicContentSize for these.
        store.objectWillChange.sink { [weak self] _ in
            guard let self, self.panel.isVisible else { return }
            self.host?.reportSoon()
        }.store(in: &subscriptions)

        // The panel closes when it stops being the key window: a click in another app (which also
        // hides it, hidesOnDeactivate), or in one of our own windows (Settings, Welcome). A dialog
        // sheet on the panel takes the key without closing it (windowDidResignKey).
        clicks = NSEvent.addGlobalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown]) { [weak self] _ in
            Task { @MainActor in self?.outsideClick() }
        }

        // macOS 26 can hide the icon (Control Center → "Allow in the Menu Bar"). The app keeps
        // running without it, so it shows a Dock icon instead; a click on that opens the panel.
        visibility = item.observe(\.isVisible, options: [.new]) { [weak self] _, _ in
            Task { @MainActor in self?.iconVisibilityChanged() }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in self?.iconVisibilityChanged() }
    }

    // MARK: icon

    private func labelChanged() {
        Task { @MainActor in self.updateLabel() }
    }

    private func updateLabel() {
        guard let b = button else { return }
        let badge = store.menuBarBadge, title = store.menuBarTitle
        guard badge != drawn?.badge || title != drawn?.title else { return }  // no redraw per Store change
        drawn = (badge, title)
        if badge > 0 {
            let image = NSImage(systemSymbolName: "exclamationmark.circle.fill", accessibilityDescription: "Stopped sessions")
            b.image = image?.withSymbolConfiguration(.init(pointSize: 14, weight: .regular))
            b.title = "\(badge)"
        } else {
            b.image = MenuBarGlyph.image
            b.title = title
        }
    }

    private func iconVisibilityChanged() {
        let hidden = item?.isVisible == false
        let policy: NSApplication.ActivationPolicy = hidden ? .regular : .accessory
        if NSApp.activationPolicy() != policy { NSApp.setActivationPolicy(policy) }
    }

    // MARK: panel

    /// A click on the icon: open or close.
    @objc private func toggle() {
        if panel.isVisible { close() } else { open() }
    }

    func open() {
        guard !panel.isVisible, let b = button, let bar = b.window, !RenderMode.isOn() else { return }
        NSApp.activate(ignoringOtherApps: true)
        // A fresh view tree per open, like MenuBarExtra: the panel's onAppear and .task run each
        // time, and a hidden panel holds no SwiftUI caches (issue #22).
        let host = PanelHost(rootView: AnyView(MenuView().environmentObject(store)))
        host.onResize = { [weak self] size in self?.fit(size) }
        self.host = host
        panel.content = host
        anchor = bar.convertToScreen(b.convert(b.bounds, to: nil))
        screen = bar.screen
        fit(host.idealSize)
        panel.makeKeyAndOrderFront(nil)
        b.highlight(true)
    }

    func close() {
        guard panel.isVisible else { return }
        panel.orderOut(nil)
        didHide()
    }

    func windowDidResignKey(_ notification: Notification) {
        // Esc and hidesOnDeactivate order the panel out without going through close().
        guard panel.attachedSheet == nil else { return }  // a dialog is up: the panel stays under it
        if panel.isVisible { panel.orderOut(nil) }
        didHide()
    }

    /// Sizes the panel to its content and keeps it under the icon: centered, 2pt below the bar
    /// (as MenuBarExtra placed it), inside the screen. The top edge stays put when content grows.
    private func fit(_ size: NSSize) {
        let width = max(size.width, Theme.panelWidth)  // MenuView fixes its width
        let visible = (screen ?? NSScreen.main)?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        var x = anchor.midX - width / 2
        x = min(max(x, visible.minX), visible.maxX - width)
        let top = min(anchor.minY - 2, visible.maxY)
        panel.setFrame(NSRect(x: x, y: top - size.height, width: width, height: size.height), display: true)
    }

    private func outsideClick() {
        // NSEvent.mouseLocation is in screen coordinates, like panel.frame.
        if panel.isVisible, !NSPointInRect(NSEvent.mouseLocation, panel.frame) { close() }
    }

    private func didHide() {
        host?.onResize = nil
        host = nil
        panel.content = nil  // removes the view tree: onDisappear takes the key monitor down
        button?.highlight(false)
    }
}

/// The panel window: above normal windows and dialogs (the level of the old MenuBarExtra
/// window), key while open, hidden by the system when the app deactivates.
final class MenuBarPanel: NSPanel {
    init() {
        super.init(contentRect: NSRect(x: 0, y: 0, width: Theme.panelWidth, height: 100),
                   styleMask: [.nonactivatingPanel, .borderless, .fullSizeContentView], backing: .buffered, defer: false)
        isFloatingPanel = true
        level = .popUpMenu
        hidesOnDeactivate = true
        becomesKeyOnlyIfNeeded = false
        isReleasedWhenClosed = false
        isMovable = false
        isMovableByWindowBackground = false
        isOpaque = false
        backgroundColor = .clear
        hasShadow = true
        animationBehavior = .none
        tabbingMode = .disallowed
        collectionBehavior = [.transient, .fullScreenAuxiliary, .moveToActiveSpace, .stationary, .ignoresCycle]
        // The rounded grey panel; the content draws on it.
        let effect = NSVisualEffectView()
        effect.material = .popover
        effect.state = .active
        effect.blendingMode = .behindWindow
        effect.wantsLayer = true
        effect.layer?.cornerCurve = .continuous
        effect.layer?.cornerRadius = 16
        effect.layer?.masksToBounds = true
        contentView = effect
    }

    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }

    /// The SwiftUI view tree, pinned to the panel's edges.
    var content: NSView? {
        get { contentView?.subviews.first }
        set {
            contentView?.subviews.forEach { $0.removeFromSuperview() }
            guard let v = newValue, let effect = contentView else { return }
            v.translatesAutoresizingMaskIntoConstraints = false
            effect.addSubview(v)
            NSLayoutConstraint.activate([
                v.leadingAnchor.constraint(equalTo: effect.leadingAnchor),
                v.trailingAnchor.constraint(equalTo: effect.trailingAnchor),
                v.topAnchor.constraint(equalTo: effect.topAnchor),
                v.bottomAnchor.constraint(equalTo: effect.bottomAnchor),
            ])
        }
    }
}

/// The hosting view. The window does not size itself from SwiftUI (no min size in sizingOptions),
/// so the view reports its ideal size when the content changes and MenuBar resizes the panel.
final class PanelHost: NSHostingView<AnyView> {
    var onResize: ((NSSize) -> Void)?
    private var reported = NSSize.zero

    required init(rootView: AnyView) {
        super.init(rootView: rootView)
        sizingOptions = [.intrinsicContentSize]
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    /// The content's ideal size (MenuView fixes its width; a ScrollView then takes the height it
    /// needs). The intrinsic size is on, so fittingSize is the SwiftUI size; the min size is off,
    /// so the view never resizes the panel itself.
    var idealSize: NSSize { fittingSize }

    /// SwiftUI calls this when the content's ideal size changes; MenuBar calls it on Store changes.
    /// layout() must not report too: reading fittingSize lays the view out again, which would
    /// report again, every frame.
    override func invalidateIntrinsicContentSize() {
        super.invalidateIntrinsicContentSize()
        reportSoon()
    }

    func reportSoon() {
        Task { @MainActor [weak self] in self?.report() }
    }

    private func report() {
        let size = idealSize
        guard size != reported, size.height > 0 else { return }
        reported = size
        onResize?(size)
    }
}
