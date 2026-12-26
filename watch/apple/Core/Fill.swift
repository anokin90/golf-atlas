import Foundation

// The likeliest score and putts for a hole, from what was felt and how the player usually goes. The same sums as swing.js
struct Guess { let s, n, u: Int, p: Double }

enum Fill {
    private static let holed: [[Double]] = [[0, 0.97, 0.005], [1, 0.84, 0.01], [1.8, 0.6, 0.02], [2.7, 0.4, 0.035], [4.6, 0.2, 0.075], [6.4, 0.11, 0.14], [8.2, 0.08, 0.19], [12, 0.035, 0.29], [18, 0.02, 0.42]]
    private static func putting(_ d: Double?) -> [Double] {
        guard let d else { return [0.02, 0.29, 0.53, 0.14, 0.02] }
        var i = 1; while i < holed.count - 1 && d > holed[i][0] { i += 1 }
        let a = holed[i - 1], b = holed[i], f = max(0, min(1, (d - a[0]) / (b[0] - a[0]))), one = a[1] + f * (b[1] - a[1]), three = a[2] + f * (b[2] - a[2])
        return [0.004, one, max(0.01, 1 - one - three * 1.08 - 0.004), three, three * 0.08]
    }

    static func likely(par: Int, extra: Double = 1, shots: Int? = nil, strokes: Int? = nil, first: Double? = nil, score: Int? = nil, putt: Int? = nil) -> Guess? {
        let q = putting(first), mu = Double(par - 2) + extra; var all = [Double](repeating: 0, count: 20), sum = 0.0, best = -1e9, bn = 0, bu = 0
        for n in 1...12 { for u in 0...4 {
            if let putt, u != putt { continue }; if let score, n + u != score { continue }
            var l = -(Double(n) - mu) * (Double(n) - mu) / 1.8 + log(q[u])
            if let shots { l -= n > shots ? Double(n - shots) * 2 : Double(shots - n) * 2.4 }
            if let strokes { l -= Double(abs(u - strokes)) * (u > strokes ? 1.8 : 1.1) }
            let w = exp(l); sum += w; all[n + u] += w; if l > best { best = l; bn = n; bu = u }
        } }
        if bn == 0 { return nil }
        func cents(_ v: Double) -> Double { (v * 100).rounded() / 100 }
        if let score { return Guess(s: score, n: bn, u: bu, p: cents(exp(best) / sum)) }
        let s = all.firstIndex(of: all.max()!)!
        return likely(par: par, extra: extra, shots: shots, strokes: strokes, first: first, score: s, putt: putt).map { Guess(s: s, n: $0.n, u: $0.u, p: cents(all[s] / sum)) }
    }

    // Shots before the green: places in order, a chip or more apart, plus any gap too long for one shot
    static func tally(_ marks: [Pt], tee: Pt?, green: Pt, longest: Double = 230, onGreen: (Pt) -> Bool) -> Int {
        var m = marks.filter { !onGreen($0) && $0.to(green) < 700 }
        if let tee { if let i = m.firstIndex(where: { $0.to(tee) < 30 }) { m = Array(m[i...]) } else { m.insert(tee, at: 0) } }
        var at: [Pt] = []; for w in m { if let l = at.last, l.to(w) < 12 { at[at.count - 1] = w } else { at.append(w) } }
        return at.indices.reduce(0) { $0 + max(1, Int((at[$1].to($1 + 1 < at.count ? at[$1 + 1] : green) / (longest * 1.2)).rounded(.up))) }
    }
}
