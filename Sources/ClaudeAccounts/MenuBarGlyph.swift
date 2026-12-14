import AppKit

/// Menu bar status item: an original 9-ray spark (Claude-evoking, procedurally
/// drawn — not traced from any logo) as a template image, plus a small ⇄
/// badge knocked out at the bottom-right on Retina (illegible at 1x, so the
/// 1x representation ships the spark alone). Pure black + alpha, 18pt.
/// Alert state stays exactly as today (`!` circle + count).
enum MenuBarGlyph {
    /// (angle from 12 o'clock, clockwise, degrees; length as a fraction of R)
    /// Nine rays, deliberately irregular — distinct from any 8-ray mark.
    static let rays: [(Double, Double)] = [
        (0, 1.0), (38, 0.72), (82, 0.95), (121, 0.68), (158, 0.9),
        (197, 0.74), (236, 0.98), (274, 0.7), (312, 0.88),
    ]
    static let innerRadius = 2.2
    static let outerRadius = 10.2
    static let rayWidth = 2.6

    static func sparkPath() -> NSBezierPath {
        let p = NSBezierPath()
        p.lineCapStyle = .round
        for (deg, len) in rays {
            let a = deg * Double.pi / 180
            let r1 = innerRadius, r2 = outerRadius * len
            p.move(to: NSPoint(x: 12 + sin(a) * r1, y: 12 + cos(a) * r1))
            p.line(to: NSPoint(x: 12 + sin(a) * r2, y: 12 + cos(a) * r2))
        }
        return p
    }

    /// ⇄ mark used for the badge (same arrows as the icon badge).
    static func arrowsPath(center: NSPoint, halfWidth: Double, head: Double, width: Double) -> NSBezierPath {
        let p = NSBezierPath()
        p.lineCapStyle = .round
        p.lineJoinStyle = .round
        p.lineWidth = CGFloat(width)
        let y = center.y, x0 = center.x - halfWidth, x1 = center.x + halfWidth
        p.move(to: NSPoint(x: x0, y: y)); p.line(to: NSPoint(x: x1, y: y))
        p.move(to: NSPoint(x: x0 + head, y: y - head)); p.line(to: NSPoint(x: x0, y: y)); p.line(to: NSPoint(x: x0 + head, y: y + head))
        p.move(to: NSPoint(x: x1 - head, y: y - head)); p.line(to: NSPoint(x: x1, y: y)); p.line(to: NSPoint(x: x1 - head, y: y + head))
        return p
    }

    static func draw(into rep: NSBitmapImageRep, badge: Bool) {
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
        let s = CGFloat(rep.pixelsWide) / 24
        let xf = NSAffineTransform()
        xf.scale(by: s)
        xf.concat()
        NSColor.black.set()
        NSGraphicsContext.saveGraphicsState()
        let shift = NSAffineTransform()
        shift.translateX(by: -0.5, yBy: 0.5)
        shift.concat()
        let spark = sparkPath()
        spark.lineWidth = CGFloat(rayWidth)
        spark.stroke()
        NSGraphicsContext.restoreGraphicsState()
        if badge {
            // Knock the disc out of the spark first, so no ray crosses the badge
            // edge; fill the disc; then knock the arrows out of the disc.
            NSGraphicsContext.current?.compositingOperation = .destinationOut
            NSBezierPath(ovalIn: NSRect(x: 17.3 - 4.5, y: 6.7 - 4.5, width: 9, height: 9)).fill()
            NSGraphicsContext.current?.compositingOperation = .sourceOver
            NSColor.black.set()
            NSBezierPath(ovalIn: NSRect(x: 17.3 - 4.5, y: 6.7 - 4.5, width: 9, height: 9)).fill()
            NSGraphicsContext.current?.compositingOperation = .destinationOut
            arrowsPath(center: NSPoint(x: 17.3, y: 6.7), halfWidth: 3.0, head: 2.3, width: 1.6).stroke()
            NSGraphicsContext.current?.compositingOperation = .sourceOver
        }
        NSGraphicsContext.restoreGraphicsState()
    }

    static func rep(pixels: Int, badge: Bool) -> NSBitmapImageRep {
        let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels,
                                   bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                                   colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
        draw(into: rep, badge: badge)
        return rep
    }

    /// 18pt image; 1x shows the spark alone, 2x adds the ⇄ badge.
    static let image: NSImage = {
        let img = NSImage(size: NSSize(width: 18, height: 18))
        img.addRepresentation(rep(pixels: 18, badge: false))
        img.addRepresentation(rep(pixels: 36, badge: true))
        img.isTemplate = true
        return img
    }()
}
