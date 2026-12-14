// Draws the app icon: `swift scripts/make-icon.swift <out.iconset>`
// Terracotta tile + cream procedural spark (same 9-ray mark as the menu bar
// glyph, Dock <-> menu bar read as one app) + a small swap badge, bottom-right.
// Set BADGE=B in the environment to preview the cream-circle variant; the
// comparison sheet goes to /tmp/appicon-compare.png. Default (A): graphite
// circle with cream arrows.
import AppKit

let rays: [(Double, Double)] = [(0,1.0),(38,0.72),(82,0.95),(121,0.68),(158,0.9),(197,0.74),(236,0.98),(274,0.7),(312,0.88)]
let defaultBadgeB = ProcessInfo.processInfo.environment["BADGE"] == "B"

func spark(_ s: CGFloat, color: NSColor, width: CGFloat) {
    color.set()
    let p = NSBezierPath(); p.lineCapStyle = .round; p.lineWidth = width
    let c = s / 2, R = s * 0.30
    for (deg, len) in rays {
        let a = deg * Double.pi / 180
        p.move(to: NSPoint(x: c + sin(a) * R * 0.22, y: c + cos(a) * R * 0.22))
        p.line(to: NSPoint(x: c + sin(a) * R * len, y: c + cos(a) * R * len))
    }
    p.stroke()
}

func arrows(center: NSPoint, half: CGFloat, head: CGFloat, width: CGFloat, color: NSColor) {
    color.set()
    let p = NSBezierPath(); p.lineCapStyle = .round; p.lineJoinStyle = .round; p.lineWidth = width
    p.move(to: NSPoint(x: center.x - half, y: center.y)); p.line(to: NSPoint(x: center.x + half, y: center.y))
    for (x0, d) in [(center.x - half, 1.0), (center.x + half, -1.0)] {
        p.move(to: NSPoint(x: x0 + CGFloat(d) * head, y: center.y - head)); p.line(to: NSPoint(x: x0, y: center.y)); p.line(to: NSPoint(x: x0 + CGFloat(d) * head, y: center.y + head))
    }
    p.stroke()
}

func draw(_ px: Int, badgeB: Bool) -> Data {
    let s = CGFloat(px)
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8,
                               samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
                               bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    // Terracotta tile, subtle top light.
    let inset = s * 0.06
    let rect = NSRect(x: inset, y: inset, width: s - 2 * inset, height: s - 2 * inset)
    let tile = NSBezierPath(roundedRect: rect, xRadius: rect.width * 0.24, yRadius: rect.width * 0.24)
    NSGradient(colors: [NSColor(red: 0.88, green: 0.55, blue: 0.38, alpha: 1),
                        NSColor(red: 0.78, green: 0.42, blue: 0.27, alpha: 1)])!.draw(in: tile, angle: -60)
    // Cream spark, centred slightly above middle to leave room for the badge.
    NSGraphicsContext.saveGraphicsState()
    let t = NSAffineTransform(); t.translateX(by: 0, yBy: s * 0.04); t.concat()
    spark(s, color: NSColor(red: 0.94, green: 0.93, blue: 0.90, alpha: 1), width: s * 0.075)
    NSGraphicsContext.restoreGraphicsState()
    // Badge, bottom-right inside the safe area.
    let bc = NSPoint(x: s * 0.74, y: s * 0.28), br = s * 0.155
    if badgeB {
        NSColor(red: 0.94, green: 0.93, blue: 0.90, alpha: 1).set()
        NSBezierPath(ovalIn: NSRect(x: bc.x - br, y: bc.y - br, width: 2 * br, height: 2 * br)).fill()
        arrows(center: bc, half: br * 0.52, head: br * 0.34, width: br * 0.30,
               color: NSColor(red: 0.78, green: 0.42, blue: 0.27, alpha: 1))
    } else {
        NSColor(red: 0.17, green: 0.17, blue: 0.17, alpha: 1).set()
        NSBezierPath(ovalIn: NSRect(x: bc.x - br, y: bc.y - br, width: 2 * br, height: 2 * br)).fill()
        arrows(center: bc, half: br * 0.52, head: br * 0.34, width: br * 0.30,
               color: NSColor(red: 0.94, green: 0.93, blue: 0.90, alpha: 1))
    }
    NSGraphicsContext.restoreGraphicsState()
    return rep.representation(using: .png, properties: [:])!
}

if CommandLine.arguments.count > 1 && CommandLine.arguments[1] == "--compare" {
    // Comparison sheet: badge A vs B at 128/64/32/16.
    let sizes = [128, 64, 32, 16]
    let W = 560, H = 320
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: W, pixelsHigh: H, bitsPerSample: 8,
                               samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
                               bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    NSColor.white.setFill(); NSRect(x: 0, y: 0, width: W, height: H).fill(using: .copy)
    let font = NSFont.systemFont(ofSize: 20)
    ("A  graphite badge" as NSString).draw(at: NSPoint(x: 40, y: 286), withAttributes: [.font: font, .foregroundColor: NSColor.black])
    ("B  cream badge" as NSString).draw(at: NSPoint(x: 320, y: 286), withAttributes: [.font: font, .foregroundColor: NSColor.black])
    var curY = 272
    for px in sizes {
        curY -= px
        for (j, b) in [false, true].enumerated() {
            let tile = NSImage(data: draw(px, badgeB: b))!
            tile.draw(in: NSRect(x: 60 + j * 280, y: curY, width: px, height: px))
        }
        ("\(px)" as NSString).draw(at: NSPoint(x: 8, y: curY + px / 2 - 10),
            withAttributes: [.font: font, .foregroundColor: NSColor.gray])
        curY -= 24
    }
    NSGraphicsContext.restoreGraphicsState()
    try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "/tmp/appicon-compare.png"))
    print("compare written")
} else {
    let out = CommandLine.arguments[1]
    try? FileManager.default.createDirectory(atPath: out, withIntermediateDirectories: true)
    for (name, px) in [("16x16", 16), ("16x16@2x", 32), ("32x32", 32), ("32x32@2x", 64), ("128x128", 128),
                       ("128x128@2x", 256), ("256x256", 256), ("256x256@2x", 512), ("512x512", 512), ("512x512@2x", 1024)] {
        try! draw(px, badgeB: defaultBadgeB).write(to: URL(fileURLWithPath: "\(out)/icon_\(name).png"))
    }
}
