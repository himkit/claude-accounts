import SwiftUI

/// Shared visual tokens for the panel, Settings and welcome guide.
/// Plain values only: spacing in multiples of 8, one corner radius,
/// and usage-bar sizes. Colours stay semantic at the use site
/// (.primary / .secondary / .tertiary, Color.accentColor, .tint)
/// so light and dark appearances both work.
enum Theme {
    static let panelWidth: CGFloat = 380
    static let cornerRadius: CGFloat = 8
    static let contentPadding: CGFloat = 16
    static let cardPadding: CGFloat = 12
    static let rowHPadding: CGFloat = 8
    static let barHeight: CGFloat = 6
    static let barLabelWidth: CGFloat = 40
    static let barValueWidth: CGFloat = 36
}
