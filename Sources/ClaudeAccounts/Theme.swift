import SwiftUI
import AppKit
import ClaudeAccountsCore

/// Shared visual tokens for the panel, Settings and welcome guide.
/// Three layers, mirroring tokens.css in the prototypes folder:
/// layer 1 primitive (hues, sizes) → layer 2 semantic (light/dark aware) →
/// layer 3 component (what each view reads; never a raw value in view code).
/// Colours that differ per appearance use a dynamic NSColor, so light and
/// dark appearances both work with no asset catalog.
enum Theme {
    // MARK: Layer 1 · primitive — sizes (panelWidth etc. predate the system)

    static let panelWidth: CGFloat = 380
    static let cornerRadius: CGFloat = 8
    static let contentPadding: CGFloat = 16
    static let cardPadding: CGFloat = 12
    static let rowHPadding: CGFloat = 8
    static let barHeight: CGFloat = 6
    static let barLabelWidth: CGFloat = 40
    static let barValueWidth: CGFloat = 36

    /// 8/4-pt grid (knob 8, "Density"): header 18, rows 16, section 16/12,
    /// actions 16/12, footer 14 total — each side below.
    static let headerVPadding: CGFloat = 9
    static let rowVPadding: CGFloat = 8
    static let sectionTopPadding: CGFloat = 8
    static let sectionBottomPadding: CGFloat = 6
    static let barsTopPadding: CGFloat = 5
    static let barsSpacing: CGFloat = 3
    static let actionsBottomPadding: CGFloat = 6
    static let footerVPadding: CGFloat = 7
    /// 3pt accent bar that marks the active account (knob 4).
    static let accentBarWidth: CGFloat = 3

    // MARK: Layer 2 · semantic — light/dark aware

    private static func dynamic(_ light: NSColor, _ dark: NSColor) -> Color {
        Color(nsColor: NSColor(name: nil, dynamicProvider: { $0.name == .darkAqua ? dark : light }))
    }

    /// Quiet fill for normal usage bars (knob "calmer bars"): mid gray, not accent.
    static let quietBarFill = dynamic(
        NSColor(srgbRed: 0.68, green: 0.68, blue: 0.70, alpha: 1),
        NSColor(srgbRed: 0.43, green: 0.43, blue: 0.45, alpha: 1))
    /// Tonal control fill (tonal Switch, MINE chip, Live usage pill): accent at 15%,
    /// exactly the --chip-bg / tonal treatment from the A′ prototype.
    static let tonalFill = Color.accentColor.opacity(0.15)

    // MARK: Layer 3 · component — what views read

    /// Bar color by level: quiet gray normal, orange ≥ 70, red ≥ 90.
    static func barColor(for level: UsageLevel) -> Color {
        switch level {
        case .normal: quietBarFill
        case .high: .orange
        case .critical: .red
        }
    }

    static var reduceMotion: Bool { NSWorkspace.shared.accessibilityDisplayShouldReduceMotion }
    /// Bar fills ease out in 0.2 s; off under reduced motion.
    static var barAnimation: Animation? { reduceMotion ? nil : .easeOut(duration: 0.2) }
    /// Active-bar fade: 0.15 s; off under reduced motion.
    static var appearTransition: AnyTransition { reduceMotion ? .identity : .opacity }
}
