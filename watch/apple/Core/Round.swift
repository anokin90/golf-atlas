import Foundation

struct Swing: Equatable { var t: Int, lat, lon, peak: Double, hole: Int, putt = false, tempo = 0.0, bt = 0.0, dt = 0.0 } // t in milliseconds
struct Other: Equatable { var name: String, gross, toPar, thru: Int }
struct Club: Equatable { var name: String, d: Int }
struct Link: Equatable { var rid, code, pid: String }

// One player's round on the watch
struct Round {
    var courseId, course, state, date: String
    var card: Card
    var idx: [Int]
    var hole = 0, stay = -1
    var scores: [Int?], putts: [Int?]
    var swings: [Swing] = [], others: [Other] = []
    var link: Link?
    var reached = -1 // the last hole whose green the player has been at
    var extra = 1.26 // shots over regulation this player usually needs to reach a green
    var bag: [Club] = []

    init(courseId: String, course: String, state: String, date: String, card: Card, idx: [Int]) { self.courseId = courseId; self.course = course; self.state = state; self.date = date; self.card = card; self.idx = idx; scores = Array(repeating: nil, count: idx.count); putts = scores }

    var par: [Int] { idx.map { card.par[$0] } }
    func label(_ k: Int) -> Int { card.par.count == 9 && idx.count == 18 ? k + 1 : idx[k] + 1 }
    var gross: Int { scores.compactMap { $0 }.filter { $0 > 0 }.reduce(0, +) }
    var toPar: Int { zip(scores, par).reduce(0) { a, q in if let s = q.0, s > 0 { return a + s - q.1 }; return a } }
    var thru: Int { scores.filter { $0 != nil }.count }
    func green(_ k: Int? = nil) -> Pt? { let i = idx[k ?? hole]; return i < card.greens.count ? card.greens[i] : nil }
    func tee(_ k: Int? = nil) -> Pt? { let i = idx[k ?? hole]; return i < card.lines.count ? card.lines[i]?.first : nil }

    // Practice swings beside the ball are one shot, and the last one counts
    func shots(_ c: Course?, _ k: Int? = nil) -> [Swing] {
        var o: [Swing] = []
        for s in swings where s.hole == k ?? hole && !s.putt { if let p = o.last, gap(c, p, s) < 12 { o[o.count - 1] = s } else { o.append(s) } }
        return o
    }

    private func gap(_ c: Course?, _ a: Swing, _ b: Swing) -> Double { let q = c ?? Course(id: "", lat: a.lat, lon: a.lon); return q.at(a.lat, a.lon).to(q.at(b.lat, b.lon)) }

    // Putts felt since the last full swing
    func strokes(_ c: Course?, _ k: Int? = nil) -> [Swing] { let k = k ?? hole, t = shots(c, k).last?.t ?? 0; return swings.filter { $0.hole == k && $0.putt && $0.t > t } }

    // A new swing or putt. A practice stroke gives way to the real one. Returns the one it replaced
    @discardableResult mutating func felt(_ s: Swing, again: Bool = false) -> Swing? { var o: Swing?; if again, s.putt, let p = swings.last, p.putt, p.hole == s.hole { o = swings.removeLast() }; swings.append(s); return o }

    // Take back the last shot or putt felt on this hole, with its practice swings
    @discardableResult mutating func drop(_ c: Course?) -> [Swing] { guard let l = swings.last(where: { $0.hole == hole }) else { return [] }; let out = l.putt ? [l] : swings.filter { $0.hole == hole && !$0.putt && gap(c, $0, l) < 12 }; swings.removeAll { out.contains($0) }; return out }

    // The likeliest score and putts for a hole that is not fully scored, once the player has reached its green or left it
    func fill(_ c: Course?, _ k: Int? = nil) -> Guess? {
        let k = k ?? hole; if scores[k] != nil && putts[k] != nil || (scores[k] ?? 1) < 0 { return nil }
        let sh = shots(c, k), st = strokes(c, k); if scores[k] == nil && (sh.isEmpty || k == hole && reached != k && st.isEmpty) { return nil }
        var n: Int? = sh.isEmpty ? nil : sh.count
        if !sh.isEmpty, let c, let g = green(k) { n = Fill.tally(sh.map { c.at($0.lat, $0.lon) }, tee: tee(k), green: c.green(g).mid, longest: Double(max(230, bag.map(\.d).max() ?? 0))) { c.on(g, $0) } }
        return Fill.likely(par: par[k], extra: extra, shots: n, strokes: st.isEmpty ? nil : st.count, first: st.count > 1 ? max(0.5, gap(c, st[0], st[st.count - 1])) : nil, score: scores[k], putt: putts[k])
    }
    @discardableResult mutating func accept(_ c: Course?, _ k: Int? = nil) -> Bool { let k = k ?? hole; guard let g = fill(c, k) else { return false }; scores[k] = scores[k] ?? g.s; putts[k] = putts[k] ?? g.u; return true }
    func toCheck(_ c: Course?) -> [Int] { idx.indices.filter { $0 != hole && scores[$0] == nil && fill(c, $0) != nil } }

    // The club that goes nearest to this far. The longest one if nothing reaches
    func club(_ d: Int) -> String? { d < 25 ? nil : bag.min { abs($0.d - d) < abs($1.d - d) }?.name }
    static func clubs(_ t: String) -> [Club] { t.split(separator: ";").compactMap { let p = $0.split(separator: "|", omittingEmptySubsequences: false); guard p.count == 2, let d = Int(p[1]), d > 0 else { return nil }; return Club(name: String(p[0]), d: d) } }

    // Walked to the next tee with this hole played: move on, once
    mutating func walkedOn(_ c: Course?, _ lat: Double, _ lon: Double) -> Bool {
        guard let c, let g = green() else { return false }
        let me = c.at(lat, lon); if me.to(c.green(g).mid) < 30 { reached = hole }
        guard hole + 1 < idx.count, stay != hole, let tee = tee(hole + 1), scores[hole] != nil || fill(c) != nil else { return false }
        if me.to(tee) >= 28 || me.to(tee) >= me.to(g) { return false }
        hole += 1; return true
    }

    // The card in the form the web app shares it
    var cardJSON: JSON {
        func pts(_ a: [Pt?]) -> [Any] { a.map { $0.map { $0.json as Any } ?? NSNull() } }
        return ["n": card.name, "par": card.par, "si": card.si, "m": card.metres, "sr": 0, "sl": 0, "g": pts(card.greens), "t": pts(card.lines.map { $0?.first }), "idx": idx]
    }

    var json: JSON {
        func list(_ a: [Int?]) -> [Any] { a.map { $0.map { $0 as Any } ?? NSNull() } }
        var o: JSON = ["courseId": courseId, "course": course, "state": state, "date": date, "card": cardJSON, "hole": hole, "scores": list(scores), "putts": list(putts), "swings": swings.map { [$0.t, $0.lat, $0.lon, $0.peak, $0.hole, $0.putt ? 1 : 0, $0.tempo, $0.bt, $0.dt] as [Any] }, "reached": reached, "extra": extra, "bag": bag.map { "\($0.name)|\($0.d)" }.joined(separator: ";")]
        if let l = link { o["link"] = [l.rid, l.code, l.pid] }
        return o
    }

    init?(json o: JSON) {
        guard let c = o["card"] as? JSON, let card = Card(json: c), let x = (c["idx"] as? [Any])?.compactMap({ int($0) }), !x.isEmpty, x.allSatisfy({ card.par.indices.contains($0) }) else { return nil }
        self.init(courseId: o["courseId"] as? String ?? "", course: o["course"] as? String ?? "", state: o["state"] as? String ?? "", date: o["date"] as? String ?? "", card: card, idx: x)
        hole = min(max(int(o["hole"]) ?? 0, 0), x.count - 1)
        if let a = o["scores"] as? [Any] { for i in x.indices where i < a.count { scores[i] = int(a[i]) } }
        if let a = o["putts"] as? [Any] { for i in x.indices where i < a.count { putts[i] = int(a[i]) } }
        swings = (o["swings"] as? [[Any]] ?? []).compactMap { s in guard s.count > 4, let t = int(s[0]), let la = num(s[1]), let lo = num(s[2]), let p = num(s[3]), let h = int(s[4]) else { return nil }; func at(_ i: Int) -> Double { i < s.count ? num(s[i]) ?? 0 : 0 }; return Swing(t: t, lat: la, lon: lo, peak: p, hole: h, putt: at(5) == 1, tempo: at(6), bt: at(7), dt: at(8)) }
        reached = int(o["reached"]) ?? -1; extra = num(o["extra"]) ?? 1.26; bag = Round.clubs(o["bag"] as? String ?? "")
        if let l = o["link"] as? [String], l.count > 2 { link = Link(rid: l[0], code: l[1], pid: l[2]) }
    }
}
