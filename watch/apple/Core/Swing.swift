import Foundation

// Feels a golf swing in the turn of the wrist. The same rules as swing.js, tested on the same recordings.
struct Hit { let t, peak, back, down, tempo: Double }

struct Detector {
    static let peak = 10.0, down = 1.2, back = 0.8, minDown = 0.06, maxDown = 0.7, minBack = 0.25, maxBack = 2.0, rest = 2.5
    private struct Q { let t, x, y, z, m: Double }

    var sens = 1.0
    private var b: [Q] = []
    private var last = -99.0, top = 0.0, at = -1.0, sx = 0.0, sy = 0.0, sz = 0.0

    init(sens: Double = 1) { self.sens = sens }

    // Three of the player's own swings set how firm the detector is. The slowest counts, with a margin
    static func teach(_ peaks: [Double]) -> Double { peaks.count < 3 ? 1 : (max(0.55, min(1.6, peaks.min()! * 0.6 / peak)) * 100).rounded() / 100 }

    // t in seconds, turning speed in radians a second about each axis
    mutating func push(_ t: Double, _ x: Double, _ y: Double, _ z: Double) -> Hit? {
        if let p = b.last {
            if t <= p.t { return nil }
            if t - p.t > 0.5 { b.removeAll(); top = 0; sx = x; sy = y; sz = z }
        }
        sx += 0.6 * (x - sx); sy += 0.6 * (y - sy); sz += 0.6 * (z - sz)
        let m = (sx * sx + sy * sy + sz * sz).squareRoot()
        b.append(Q(t: t, x: sx, y: sy, z: sz, m: m))
        while b[0].t < t - 3.2 { b.removeFirst() }
        if t - last < Detector.rest { return nil }
        if m > top { top = m; at = t; return nil }
        // Past the fastest point and clearly slowing down: look back over what just happened
        if top >= Detector.peak * sens && m < top * 0.6 {
            let g = check(at, top); top = 0
            if let g { last = g.t; return g }
        } else if m < 1.5 { top = 0 }
        return nil
    }

    private func check(_ t0: Double, _ peak: Double) -> Hit? {
        guard let i = b.firstIndex(where: { $0.t == t0 }), i >= 3 else { return nil }
        let ux = b[i].x / peak, uy = b[i].y / peak, uz = b[i].z / peak
        func along(_ q: Q) -> Double { q.x * ux + q.y * uy + q.z * uz }
        var j = i, down = 0.0
        while j > 0 && along(b[j]) > peak * 0.06 { down += along(b[j]) * (b[j].t - b[j - 1].t); j -= 1 }
        let td = b[i].t - b[j].t
        if down < Detector.down * sens || td < Detector.minDown || td > Detector.maxDown { return nil }
        var back = 0.0, start = j, fwd = 0.0, n = j
        while n > 0 && b[j].t - b[n].t < Detector.maxBack {
            let v = along(b[n]) * (b[n].t - b[n - 1].t)
            if v < 0 { back -= v; if -along(b[n]) > 0.4 { start = n } } else { fwd += v }
            n -= 1
        }
        let tb = b[j].t - b[start].t
        if back < Detector.back * sens || tb < Detector.minBack || fwd > back * 0.7 { return nil }
        return Hit(t: t0, peak: peak, back: back, down: down, tempo: tb / max(td, 0.05))
    }
}
