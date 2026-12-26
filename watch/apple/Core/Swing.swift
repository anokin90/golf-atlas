import Foundation

// Feels a golf swing in the turn of the wrist. The same rules as swing.js, tested on the same recordings.
struct Hit { let t, peak, back, down, tempo, bt, dt: Double }

struct Detector {
    static let peak = 10.0, down = 1.2, back = 0.8, minDown = 0.06, maxDown = 0.7, minBack = 0.25, maxBack = 2.0, rest = 2.5
    private struct Q { let t, x, y, z, m: Double }

    var sens = 1.0
    private var b: [Q] = []
    private var last = -99.0, top = 0.0, at = -1.0, sx = 0.0, sy = 0.0, sz = 0.0

    init(sens: Double = 1) { self.sens = sens }

    // A hole you scored yourself shows whether swings were missed or invented: lean a little the other way, never far
    static func learn(_ sens: Double, _ shots: Int, _ felt: Int) -> Double { (max(0.55, min(1.6, sens * (felt < shots ? 0.97 : felt > shots ? 1.03 : 1))) * 1000).rounded() / 1000 }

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
        return Hit(t: t0, peak: peak, back: back, down: down, tempo: tb / max(td, 0.05), bt: tb, dt: td)
    }
}

// A putting stroke: still hands, back, through along the same line in about half the time, still again. Listened for by the green only.
// again: no walking since the last one, so that was a practice stroke and this one takes its place
struct Stroke { let t: Double, again: Bool }

struct Putting {
    private static let peak = 0.55, top = 4.5, back = 0.06, through = 0.05, quiet = 0.4, hold = 0.24, walk = 0.7, gone = 1.3, minBack = 0.28, maxBack = 1.4, minDown = 0.1, maxDown = 0.6
    private struct Q { let t, x, y, z, m: Double }
    private struct C { let t, peak, moved: Double; var from: Double? }
    private var b: [Q] = [], top = 0.0, at = -1.0, moved = 9.0, c: C?, sx = 0.0, sy = 0.0, sz = 0.0

    init() {}

    mutating func push(_ t: Double, _ x: Double, _ y: Double, _ z: Double) -> Stroke? {
        let p = b.last?.t
        if let p { if t <= p { return nil }; if t - p > 0.5 { b.removeAll(); top = 0; c = nil; moved = 9; sx = x; sy = y; sz = z } }
        sx += 0.35 * (x - sx); sy += 0.35 * (y - sy); sz += 0.35 * (z - sz)
        let m = (sx * sx + sy * sy + sz * sz).squareRoot()
        b.append(Q(t: t, x: sx, y: sy, z: sz, m: m)); while b[0].t < t - 3.2 { b.removeFirst() }
        if m > Putting.walk, let p { moved += t - p }
        if var k = c { // waiting to see the hands settle
            if m >= max(Putting.quiet, k.peak * 0.25) { k.from = nil } else if k.from == nil { k.from = t }
            c = k
            if let f = k.from, t - f >= Putting.hold { c = nil; moved = 0; top = 0; return Stroke(t: k.t, again: k.moved < Putting.gone) }
            if t - k.t > 1.4 || m > k.peak * 1.05 { c = nil } else { return nil }
        }
        if m > top { top = m; at = t; return nil }
        if top >= Putting.peak && m < top * 0.7 { let k = top <= Putting.top ? check(at, top) : nil; top = 0; if k != nil { c = k } } else if m < Putting.quiet * 0.5 { top = 0 }
        return nil
    }

    private func check(_ t0: Double, _ peak: Double) -> C? {
        guard let i = b.firstIndex(where: { $0.t == t0 }), i >= 5, !b.contains(where: { $0.m > Putting.top }) else { return nil }
        let ux = b[i].x / peak, uy = b[i].y / peak, uz = b[i].z / peak
        func along(_ q: Q) -> Double { q.x * ux + q.y * uy + q.z * uz }
        var j = i, thr = 0.0
        while j > 0 && along(b[j]) > 0 { if b[j].m > peak { return nil }; thr += along(b[j]) * (b[j].t - b[j - 1].t); j -= 1 }
        let td = b[i].t - b[j].t; if thr < Putting.through || td < Putting.minDown || td > Putting.maxDown { return nil }
        var n = j, back = 0.0, off = 0.0
        while n > 0 && -along(b[n]) <= peak * 0.1 && b[j].t - b[n].t < 0.18 { n -= 1 }
        while n > 0 && -along(b[n]) > peak * 0.1 { let v = -along(b[n]), dt = b[n].t - b[n - 1].t; back += v * dt; off += max(0, b[n].m * b[n].m - v * v).squareRoot() * dt; n -= 1 }
        let tb = b[j].t - b[n].t; if back < Putting.back || tb < Putting.minBack || tb > Putting.maxBack || tb < td * 1.1 || off > back * 0.8 { return nil }
        var quiet = 0, all = 0, q = n
        while q > 0 && b[n].t - b[q].t < 0.45 { all += 1; if b[q].m < max(Putting.quiet, peak * 0.3) { quiet += 1 }; q -= 1 }
        if all < 8 || Double(quiet) < Double(all) * 0.85 { return nil }
        var own = 0.0; if n + 1 < b.count { for w in (n + 1)..<b.count where b[w].m > Putting.walk { own += b[w].t - b[w - 1].t } }
        return C(t: t0, peak: peak, moved: moved - own, from: nil)
    }
}
