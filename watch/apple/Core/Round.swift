import Foundation

struct Swing: Equatable { var t: Int, lat, lon, peak: Double, hole: Int } // t in milliseconds
struct Other: Equatable { var name: String, gross, toPar, thru: Int }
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
        for s in swings where s.hole == k ?? hole {
            if let p = o.last { let q = c ?? Course(id: "", lat: p.lat, lon: p.lon); if q.at(p.lat, p.lon).to(q.at(s.lat, s.lon)) < 12 { o[o.count - 1] = s; continue } }
            o.append(s)
        }
        return o
    }

    // What the score probably is, from the shots felt and the putts. Offered, never filled in
    func likely(_ c: Course?) -> Int? { let n = shots(c).count; return n > 0 ? n + (putts[hole] ?? 2) : nil }

    // Walked to the next tee with this hole played: move on, once
    mutating func walkedOn(_ c: Course?, _ lat: Double, _ lon: Double) -> Bool {
        guard let c, hole + 1 < idx.count, scores[hole] != nil, stay != hole, let tee = tee(hole + 1), let g = green() else { return false }
        let me = c.at(lat, lon); if me.to(tee) >= 28 || me.to(tee) >= me.to(g) { return false }
        hole += 1; return true
    }

    // The card in the form the web app shares it
    var cardJSON: JSON {
        func pts(_ a: [Pt?]) -> [Any] { a.map { $0.map { $0.json as Any } ?? NSNull() } }
        return ["n": card.name, "par": card.par, "si": card.si, "m": card.metres, "sr": 0, "sl": 0, "g": pts(card.greens), "t": pts(card.lines.map { $0?.first }), "idx": idx]
    }

    var json: JSON {
        func list(_ a: [Int?]) -> [Any] { a.map { $0.map { $0 as Any } ?? NSNull() } }
        var o: JSON = ["courseId": courseId, "course": course, "state": state, "date": date, "card": cardJSON, "hole": hole, "scores": list(scores), "putts": list(putts), "swings": swings.map { [$0.t, $0.lat, $0.lon, $0.peak, $0.hole] as [Any] }]
        if let l = link { o["link"] = [l.rid, l.code, l.pid] }
        return o
    }

    init?(json o: JSON) {
        guard let c = o["card"] as? JSON, let card = Card(json: c), let x = (c["idx"] as? [Any])?.compactMap({ int($0) }), !x.isEmpty, x.allSatisfy({ card.par.indices.contains($0) }) else { return nil }
        self.init(courseId: o["courseId"] as? String ?? "", course: o["course"] as? String ?? "", state: o["state"] as? String ?? "", date: o["date"] as? String ?? "", card: card, idx: x)
        hole = min(max(int(o["hole"]) ?? 0, 0), x.count - 1)
        if let a = o["scores"] as? [Any] { for i in x.indices where i < a.count { scores[i] = int(a[i]) } }
        if let a = o["putts"] as? [Any] { for i in x.indices where i < a.count { putts[i] = int(a[i]) } }
        swings = (o["swings"] as? [[Any]] ?? []).compactMap { s in guard s.count > 4, let t = int(s[0]), let la = num(s[1]), let lo = num(s[2]), let p = num(s[3]), let h = int(s[4]) else { return nil }; return Swing(t: t, lat: la, lon: lo, peak: p, hole: h) }
        if let l = o["link"] as? [String], l.count > 2 { link = Link(rid: l[0], code: l[1], pid: l[2]) }
    }
}
