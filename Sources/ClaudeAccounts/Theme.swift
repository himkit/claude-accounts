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
    /// Tonal fill with the pointer over the control: accent at 25%.
    static let tonalHoverFill = Color.accentColor.opacity(0.25)
    /// Tonal fill while the control is pressed: accent at 32%.
    static let tonalPressedFill = Color.accentColor.opacity(0.32)
    /// Quiet hover wash for rows, text buttons and icon buttons: neutral, so a
    /// control inside a hovered row still stands out against the row highlight.
    static let quietHoverFill = Color.primary.opacity(0.08)
    /// Quiet pressed wash.
    static let quietPressedFill = Color.primary.opacity(0.14)
    /// Resting border of the quiet action buttons (Add account, Sync now, …):
    /// visible on the panel background, but quieter than a hover border.
    static let quietBorder = Color.primary.opacity(0.18)
    /// Border with the pointer over the control.
    static let quietBorderHover = Color.primary.opacity(0.32)

    /// Padding of the quiet action buttons: 8pt sides, 1pt top/bottom (8/4-pt grid).
    static let actionHPadding: CGFloat = 8
    static let actionVPadding: CGFloat = 1
    static let actionRadius: CGFloat = 6
    /// Hover box drawn behind icon buttons (refresh, ✕): fixed, so it never
    /// changes the layout.
    static let iconHoverSize: CGFloat = 24
    static let iconHoverRadius: CGFloat = 6
    /// Hover background of text buttons extends past the text without changing
    /// the layout (a background with a negative outset, so resting size is
    /// pixel-identical).
    static let textHoverOutset: CGFloat = 5
    /// Settings header: air above the segmented tab bar, and the gap between
    /// the bar and the tab content (8/4-pt grid).
    static let settingsTabsTopPadding: CGFloat = 12
    static let settingsTabsBottomPadding: CGFloat = 8

    /// Render-only: `--hover id1,id2` (or `--render-hover <ids> <path>`) forces the
    /// hover look for the named panel controls in `--render` PNGs (a real pointer
    /// hover cannot be captured by `screencapture`). Read only by the styles
    /// below; never in normal app behaviour, and `scripts/screenshots.sh` never
    /// passes it. Parsed once (a `let`), so normal app runs pay nothing per hover.
    static let forcedHover: Set<String> = {
        let args = CommandLine.arguments
        if let i = args.firstIndex(of: "--hover"), i + 1 < args.count {
            return Set(args[i + 1].split(separator: ",").map(String.init))
        }
        if let i = args.firstIndex(of: "--render-hover"), i + 1 < args.count {
            return Set(args[i + 1].split(separator: ",").map(String.init))
        }
        return []
    }()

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
    /// Hover fades in/out in 0.12 s (≤ 0.15 s); off under reduced motion.
    static var hoverAnimation: Animation? { reduceMotion ? nil : .easeInOut(duration: 0.12) }
}

/// Whether the pointer (real or forced for a render) is over a control.
/// Disabled controls never hover, even in a forced-hover render.
private func themeHoverNow(_ hovering: Bool, id: String, enabled: Bool) -> Bool {
    enabled && (hovering || Theme.forcedHover.contains(id))
}

// MARK: - Quiet panel control styles (Theme layer 3 · component)
//
// Every panel control shares one quiet hover/pressed language: a neutral wash
// or a tonal fill brightening — never a new filled button. Resting size and
// feel stay the same; only the pointer-over and pressed states change.

extension Theme {
    /// Quiet text button: the footer (Settings… / Open Claude / Quit) and
    /// "Show N hidden accounts". Rests as plain text; on hover a rounded wash
    /// appears behind the text. The wash is a background, so it fits inside the
    /// existing row/footer height and never grows the panel.
    struct QuietTextButtonStyle: ButtonStyle {
        let hoverID: String

        func makeBody(configuration: Configuration) -> some View {
            QuietTextBody(configuration: configuration, hoverID: hoverID)
        }

        private struct QuietTextBody: View {
            let configuration: ButtonStyleConfiguration
            let hoverID: String
            @State private var hovering = false
            @Environment(\.isEnabled) private var isEnabled

            var body: some View {
                let hover = themeHoverNow(hovering, id: hoverID, enabled: isEnabled)
                configuration.label
                    .background {
                        RoundedRectangle(cornerRadius: Theme.actionRadius)
                            .fill(hover ? (configuration.isPressed ? Theme.quietPressedFill : Theme.quietHoverFill) : .clear)
                            .padding(-Theme.textHoverOutset)
                    }
                    .opacity(isEnabled ? 1 : 0.45)
                    .onHover { hovering = $0 }
                    .animation(Theme.hoverAnimation, value: hover)
                    .animation(Theme.hoverAnimation, value: configuration.isPressed)
            }
        }
    }

    /// Quiet icon button: the header refresh icon and the banner/What's-new ✕.
    /// Rests as a bare icon; on hover a fixed 24pt rounded wash appears behind
    /// it (a background, so the layout never changes). The hit area is slightly
    /// larger than the glyph, so the tiny ✕ is easy to land on.
    struct QuietIconButtonStyle: ButtonStyle {
        let hoverID: String

        func makeBody(configuration: Configuration) -> some View {
            QuietIconBody(configuration: configuration, hoverID: hoverID)
        }

        private struct QuietIconBody: View {
            let configuration: ButtonStyleConfiguration
            let hoverID: String
            @State private var hovering = false
            @Environment(\.isEnabled) private var isEnabled

            var body: some View {
                let hover = themeHoverNow(hovering, id: hoverID, enabled: isEnabled)
                configuration.label
                    .contentShape(Rectangle().inset(by: -4))
                    .background {
                        RoundedRectangle(cornerRadius: Theme.iconHoverRadius)
                            .fill(hover ? (configuration.isPressed ? Theme.quietPressedFill : Theme.quietHoverFill) : .clear)
                            .frame(width: Theme.iconHoverSize, height: Theme.iconHoverSize)
                    }
                    .opacity(isEnabled ? 1 : 0.45)
                    .onHover { hovering = $0 }
                    .animation(Theme.hoverAnimation, value: hover)
                    .animation(Theme.hoverAnimation, value: configuration.isPressed)
            }
        }
    }

    /// Tonal button: the Live usage pill (capsule) and the tonal Switch
    /// (rounded rect). Rests on the accent-15% fill; on hover the fill
    /// brightens to accent-25%, pressed to accent-32%. The label colour stays
    /// with the caller, so the Live pill's off state uses `.primary` text and
    /// never reads as disabled.
    struct TonalButtonStyle: ButtonStyle {
        let hoverID: String
        var capsule = true

        func makeBody(configuration: Configuration) -> some View {
            TonalBody(configuration: configuration, hoverID: hoverID, capsule: capsule)
        }

        private struct TonalBody: View {
            let configuration: ButtonStyleConfiguration
            let hoverID: String
            let capsule: Bool
            @State private var hovering = false
            @Environment(\.isEnabled) private var isEnabled

            var body: some View {
                let hover = themeHoverNow(hovering, id: hoverID, enabled: isEnabled)
                let fill = hover
                    ? (configuration.isPressed ? Theme.tonalPressedFill : Theme.tonalHoverFill)
                    : Theme.tonalFill
                configuration.label
                    .background {
                        if capsule { Capsule().fill(fill) }
                        else { RoundedRectangle(cornerRadius: Theme.actionRadius).fill(fill) }
                    }
                    .opacity(isEnabled ? 1 : 0.45)
                    .onHover { hovering = $0 }
                    .animation(Theme.hoverAnimation, value: hover)
                    .animation(Theme.hoverAnimation, value: configuration.isPressed)
            }
        }
    }

    /// Quiet action button: Add account, Sync now, Open session, Update,
    /// "Sign in to save" and similar small panel buttons. Rests as a quiet
    /// bordered button; on hover the fill washes and the border brightens, and
    /// pressed deepens the fill. Same metrics as `BackupsLabel` below, so the
    /// three actions-row controls read as one group.
    struct QuietActionButtonStyle: ButtonStyle {
        let hoverID: String

        func makeBody(configuration: Configuration) -> some View {
            QuietActionBody(configuration: configuration, hoverID: hoverID)
        }

        private struct QuietActionBody: View {
            let configuration: ButtonStyleConfiguration
            let hoverID: String
            @State private var hovering = false
            @Environment(\.isEnabled) private var isEnabled

            var body: some View {
                let hover = themeHoverNow(hovering, id: hoverID, enabled: isEnabled)
                configuration.label
                    .font(.system(size: 11))
                    .padding(.horizontal, Theme.actionHPadding)
                    .padding(.vertical, Theme.actionVPadding)
                    .background {
                        RoundedRectangle(cornerRadius: Theme.actionRadius)
                            .fill(hover ? (configuration.isPressed ? Theme.quietPressedFill : Theme.quietHoverFill) : .clear)
                    }
                    .overlay {
                        RoundedRectangle(cornerRadius: Theme.actionRadius)
                            .stroke(hover ? Theme.quietBorderHover : Theme.quietBorder, lineWidth: 1)
                    }
                    .opacity(isEnabled ? 1 : 0.45)
                    .onHover { hovering = $0 }
                    .animation(Theme.hoverAnimation, value: hover)
                    .animation(Theme.hoverAnimation, value: configuration.isPressed)
            }
        }
    }
}

/// Label of the Backups menu in the actions row. A `Menu` cannot use a
/// `ButtonStyle`, so this mirrors `Theme.QuietActionButtonStyle` with the same
/// metrics, fills and hover ID scheme — the three actions read as one group.
struct BackupsLabel: View {
    static let hoverID = "action-backups"
    let title: String
    let systemImage: String
    @State private var hovering = false
    @Environment(\.isEnabled) private var isEnabled

    var body: some View {
        let hover = themeHoverNow(hovering, id: Self.hoverID, enabled: isEnabled)
        Label(title, systemImage: systemImage)
            .font(.system(size: 11))
            .padding(.horizontal, Theme.actionHPadding)
            .padding(.vertical, Theme.actionVPadding)
            .background {
                RoundedRectangle(cornerRadius: Theme.actionRadius)
                    .fill(hover ? Theme.quietHoverFill : .clear)
            }
            .overlay {
                RoundedRectangle(cornerRadius: Theme.actionRadius)
                    .stroke(hover ? Theme.quietBorderHover : Theme.quietBorder, lineWidth: 1)
            }
            .opacity(isEnabled ? 1 : 0.45)
            .onHover { hovering = $0 }
            .animation(Theme.hoverAnimation, value: hover)
    }
}
