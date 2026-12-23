import Cocoa

let size: CGFloat = 1024
let rep = NSBitmapImageRep(
    bitmapDataPlanes: nil,
    pixelsWide: Int(size),
    pixelsHigh: Int(size),
    bitsPerSample: 8,
    samplesPerPixel: 4,
    hasAlpha: true,
    isPlanar: false,
    colorSpaceName: .deviceRGB,
    bytesPerRow: 0,
    bitsPerPixel: 0
)!

NSGraphicsContext.saveGraphicsState()
let nsCtx = NSGraphicsContext(bitmapImageRep: rep)!
NSGraphicsContext.current = nsCtx
let ctx = nsCtx.cgContext
let cs = CGColorSpaceCreateDeviceRGB()

// 1. macOS squircle-like rounded rect backdrop with subtle margin (824x824 centered)
let pad: CGFloat = 96
let box = CGRect(x: pad, y: pad, width: size - pad * 2, height: size - pad * 2)
let radius: CGFloat = 188
let squircle = CGPath(roundedRect: box, cornerWidth: radius, cornerHeight: radius, transform: nil)

// Drop shadow
ctx.saveGState()
ctx.setShadow(offset: CGSize(width: 0, height: -18), blur: 36, color: NSColor(white: 0, alpha: 0.55).cgColor)
ctx.addPath(squircle)
ctx.setFillColor(NSColor(calibratedRed: 0.06, green: 0.08, blue: 0.12, alpha: 1).cgColor)
ctx.fillPath()
ctx.restoreGState()

// Clip to squircle
ctx.saveGState()
ctx.addPath(squircle)
ctx.clip()

// Deep obsidian-indigo background gradient
let bgGrad = CGGradient(
    colorsSpace: cs,
    colors: [
        NSColor(calibratedRed: 0.05, green: 0.07, blue: 0.12, alpha: 1).cgColor,
        NSColor(calibratedRed: 0.09, green: 0.12, blue: 0.18, alpha: 1).cgColor,
        NSColor(calibratedRed: 0.05, green: 0.10, blue: 0.13, alpha: 1).cgColor
    ] as CFArray,
    locations: [0.0, 0.55, 1.0]
)!
ctx.drawLinearGradient(bgGrad, start: CGPoint(x: pad, y: size - pad), end: CGPoint(x: size - pad, y: pad), options: [])

// Subtle emerald/cyan ambient radial glow behind cube
let glowGrad = CGGradient(
    colorsSpace: cs,
    colors: [
        NSColor(calibratedRed: 0.10, green: 0.85, blue: 0.62, alpha: 0.28).cgColor,
        NSColor(calibratedRed: 0.05, green: 0.45, blue: 0.70, alpha: 0.10).cgColor,
        NSColor(calibratedRed: 0.0, green: 0.0, blue: 0.0, alpha: 0.0).cgColor
    ] as CFArray,
    locations: [0.0, 0.5, 1.0]
)!
ctx.drawRadialGradient(
    glowGrad,
    startCenter: CGPoint(x: size * 0.5, y: size * 0.55), startRadius: 20,
    endCenter: CGPoint(x: size * 0.5, y: size * 0.55), endRadius: 400,
    options: []
)

// 2. Isometric 3D Minecraft Voxel Cube geometry
let cx: CGFloat = size * 0.5
let cy: CGFloat = size * 0.51
let r: CGFloat = 295
let dx: CGFloat = r * cos(.pi / 6) // ~255.5
let dy: CGFloat = r * sin(.pi / 6) // ~147.5

let pTop    = CGPoint(x: cx,      y: cy + r)
let pLeftT  = CGPoint(x: cx - dx, y: cy + dy)
let pRightT = CGPoint(x: cx + dx, y: cy + dy)
let pCenter = CGPoint(x: cx,      y: cy)
let pLeftB  = CGPoint(x: cx - dx, y: cy - dy)
let pRightB = CGPoint(x: cx + dx, y: cy - dy)
let pBottom = CGPoint(x: cx,      y: cy - r)

func isoLerp(_ a: CGPoint, _ b: CGPoint, _ c: CGPoint, _ u: CGFloat, _ v: CGFloat) -> CGPoint {
    // parallelogram from origin a, edges (b-a) and (c-a)
    return CGPoint(
        x: a.x + (b.x - a.x) * u + (c.x - a.x) * v,
        y: a.y + (b.y - a.y) * u + (c.y - a.y) * v
    )
}

func fillQuad(_ p0: CGPoint, _ p1: CGPoint, _ p2: CGPoint, _ p3: CGPoint, color: NSColor) {
    let path = CGMutablePath()
    path.move(to: p0)
    path.addLine(to: p1)
    path.addLine(to: p2)
    path.addLine(to: p3)
    path.closeSubpath()
    ctx.addPath(path)
    ctx.setFillColor(color.cgColor)
    ctx.fillPath()
}

// Cube outer shadow
ctx.saveGState()
let hexPath = CGMutablePath()
hexPath.move(to: pTop)
hexPath.addLine(to: pRightT)
hexPath.addLine(to: pRightB)
hexPath.addLine(to: pBottom)
hexPath.addLine(to: pLeftB)
hexPath.addLine(to: pLeftT)
hexPath.closeSubpath()
ctx.setShadow(offset: CGSize(width: 0, height: -20), blur: 32, color: NSColor(white: 0, alpha: 0.65).cgColor)
ctx.addPath(hexPath)
ctx.setFillColor(NSColor(calibratedRed: 0.08, green: 0.10, blue: 0.14, alpha: 1).cgColor)
ctx.fillPath()
ctx.restoreGState()

// Helper: deterministic pseudo-noise for voxel pixel texture
func hash(_ x: Int, _ y: Int, _ s: Int) -> CGFloat {
    let n = (x * 374761393 + y * 668265263 + s * 1442695041) & 0x7fffffff
    let m = ((n ^ (n >> 13)) * 1274126177) & 0x7fffffff
    return CGFloat(m % 1000) / 1000.0
}

let grid = 8

// Top face: luminous emerald-mint Minecraft grass voxel tiles
for ix in 0..<grid {
    for iy in 0..<grid {
        let u0 = CGFloat(ix) / CGFloat(grid)
        let u1 = CGFloat(ix + 1) / CGFloat(grid)
        let v0 = CGFloat(iy) / CGFloat(grid)
        let v1 = CGFloat(iy + 1) / CGFloat(grid)
        let h = hash(ix, iy, 1)
        let shade = 0.82 + h * 0.24
        let col = NSColor(
            calibratedRed: 0.16 * shade,
            green: min(1.0, 0.82 * shade),
            blue: min(1.0, 0.48 * shade),
            alpha: 1.0
        )
        fillQuad(
            isoLerp(pTop, pRightT, pLeftT, u0, v0),
            isoLerp(pTop, pRightT, pLeftT, u1, v0),
            isoLerp(pTop, pRightT, pLeftT, u1, v1),
            isoLerp(pTop, pRightT, pLeftT, u0, v1),
            color: col
        )
    }
}

// Left face: grass overhang on top 2 rows + obsidian-slate stone voxels below
let overhangL = [2, 3, 2, 1, 2, 3, 2, 2]
for ix in 0..<grid {
    for iy in 0..<grid {
        let u0 = CGFloat(ix) / CGFloat(grid)
        let u1 = CGFloat(ix + 1) / CGFloat(grid)
        let v0 = CGFloat(iy) / CGFloat(grid)
        let v1 = CGFloat(iy + 1) / CGFloat(grid)
        let h = hash(ix, iy, 2)
        let col: NSColor
        if iy < overhangL[ix] {
            let s = 0.68 + h * 0.20
            col = NSColor(calibratedRed: 0.12 * s, green: 0.68 * s, blue: 0.42 * s, alpha: 1)
        } else {
            let s = 0.78 + h * 0.34
            col = NSColor(calibratedRed: 0.16 * s, green: 0.20 * s, blue: 0.27 * s, alpha: 1)
        }
        fillQuad(
            isoLerp(pLeftT, pCenter, pLeftB, u0, v0),
            isoLerp(pLeftT, pCenter, pLeftB, u1, v0),
            isoLerp(pLeftT, pCenter, pLeftB, u1, v1),
            isoLerp(pLeftT, pCenter, pLeftB, u0, v1),
            color: col
        )
    }
}

// Right face: grass overhang + darker slate-obsidian voxels
let overhangR = [2, 2, 3, 2, 1, 2, 2, 3]
for ix in 0..<grid {
    for iy in 0..<grid {
        let u0 = CGFloat(ix) / CGFloat(grid)
        let u1 = CGFloat(ix + 1) / CGFloat(grid)
        let v0 = CGFloat(iy) / CGFloat(grid)
        let v1 = CGFloat(iy + 1) / CGFloat(grid)
        let h = hash(ix, iy, 3)
        let col: NSColor
        if iy < overhangR[ix] {
            let s = 0.56 + h * 0.18
            col = NSColor(calibratedRed: 0.10 * s, green: 0.58 * s, blue: 0.38 * s, alpha: 1)
        } else {
            let s = 0.65 + h * 0.30
            col = NSColor(calibratedRed: 0.11 * s, green: 0.14 * s, blue: 0.21 * s, alpha: 1)
        }
        fillQuad(
            isoLerp(pCenter, pRightT, pBottom, u0, v0),
            isoLerp(pCenter, pRightT, pBottom, u1, v0),
            isoLerp(pCenter, pRightT, pBottom, u1, v1),
            isoLerp(pCenter, pRightT, pBottom, u0, v1),
            color: col
        )
    }
}

// 3. Luminous Softmax Sigmoid / Neural Probability Ribbon wrapping across left & right faces
func softmaxRibbonPath() -> CGMutablePath {
    let path = CGMutablePath()
    let steps = 80
    for i in 0...steps {
        let t = CGFloat(i) / CGFloat(steps) // 0..1 across both faces
        let xNorm = (t - 0.5) * 9.0
        let sig = 1.0 / (1.0 + exp(-xNorm)) // smooth Softmax / sigmoid S-curve 0..1
        // Map onto lower 70% of left face (t < 0.5) and right face (t >= 0.5)
        let pt: CGPoint
        if t <= 0.5 {
            let u = t * 2.0
            let v = 0.84 - sig * 0.50
            pt = isoLerp(pLeftT, pCenter, pLeftB, u, v)
        } else {
            let u = (t - 0.5) * 2.0
            let v = 0.84 - sig * 0.50
            pt = isoLerp(pCenter, pRightT, pBottom, u, v)
        }
        if i == 0 { path.move(to: pt) } else { path.addLine(to: pt) }
    }
    return path
}

let ribbon = softmaxRibbonPath()

// Outer neon glow of Softmax curve
ctx.saveGState()
ctx.addPath(hexPath)
ctx.clip()
ctx.setShadow(offset: .zero, blur: 26, color: NSColor(calibratedRed: 0.15, green: 0.95, blue: 0.85, alpha: 0.95).cgColor)
ctx.addPath(ribbon)
ctx.setLineCap(.round)
ctx.setLineJoin(.round)
ctx.setLineWidth(38)
ctx.replacePathWithStrokedPath()
ctx.clip()
let ribbonGrad = CGGradient(
    colorsSpace: cs,
    colors: [
        NSColor(calibratedRed: 0.10, green: 0.82, blue: 1.00, alpha: 1).cgColor,
        NSColor(calibratedRed: 0.20, green: 0.96, blue: 0.65, alpha: 1).cgColor,
        NSColor(calibratedRed: 1.00, green: 0.78, blue: 0.25, alpha: 1).cgColor
    ] as CFArray,
    locations: [0.0, 0.52, 1.0]
)!
ctx.drawLinearGradient(ribbonGrad, start: pLeftB, end: pRightT, options: [])
ctx.restoreGState()

// Crisp white-cyan core highlight along the Softmax S-curve
ctx.saveGState()
ctx.addPath(hexPath)
ctx.clip()
ctx.addPath(ribbon)
ctx.setLineCap(.round)
ctx.setLineJoin(.round)
ctx.setLineWidth(10)
ctx.setStrokeColor(NSColor(calibratedRed: 0.92, green: 1.0, blue: 0.98, alpha: 0.88).cgColor)
ctx.strokePath()
ctx.restoreGState()

// Subtle crisp bevel edges on the cube
ctx.saveGState()
ctx.setLineWidth(4.5)
ctx.setStrokeColor(NSColor(white: 1.0, alpha: 0.22).cgColor)
ctx.addPath(hexPath)
ctx.strokePath()
let innerEdges = CGMutablePath()
innerEdges.move(to: pLeftT); innerEdges.addLine(to: pCenter)
innerEdges.move(to: pRightT); innerEdges.addLine(to: pCenter)
innerEdges.move(to: pBottom); innerEdges.addLine(to: pCenter)
ctx.addPath(innerEdges)
ctx.setLineWidth(3.5)
ctx.setStrokeColor(NSColor(white: 1.0, alpha: 0.18).cgColor)
ctx.strokePath()
ctx.restoreGState()

// Subtle top rim highlight on the squircle
ctx.addPath(squircle)
ctx.setLineWidth(6)
ctx.setStrokeColor(NSColor(white: 1.0, alpha: 0.12).cgColor)
ctx.strokePath()

ctx.restoreGState() // end squircle clip
NSGraphicsContext.restoreGraphicsState()

let outPath = CommandLine.arguments[1]
let pngData = rep.representation(using: .png, properties: [:])!
try! pngData.write(to: URL(fileURLWithPath: outPath))
print("Wrote icon PNG to \(outPath)")
