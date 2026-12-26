import Foundation

typealias JSON = [String: Any]

func parse(_ d: Data) -> Any? { try? JSONSerialization.jsonObject(with: d, options: [.fragmentsAllowed]) }
func text(_ v: Any) -> String { (try? JSONSerialization.data(withJSONObject: v, options: [.sortedKeys, .withoutEscapingSlashes])).map { String(decoding: $0, as: UTF8.self) } ?? "" }
func num(_ v: Any?) -> Double? { (v as? NSNumber)?.doubleValue }
func int(_ v: Any?) -> Int? { (v as? NSNumber)?.intValue }

// A place on the course, in metres east and north of its middle
struct Pt: Equatable {
    var x, y: Double
    init(_ x: Double, _ y: Double) { self.x = x; self.y = y }
    init?(json v: Any?) { guard let a = v as? [Any], a.count > 1, let x = num(a[0]), let y = num(a[1]) else { return nil }; self.x = x; self.y = y }
    func to(_ o: Pt) -> Double { hypot(x - o.x, y - o.y) }
    var json: [Int] { [Int(x.rounded()), Int(y.rounded())] }
}

struct Row: Identifiable, Equatable {
    let id, name, state: String
    let lat, lon: Double
    let holes, par: Int
    let mapped: Bool
}

struct Yards: Equatable { var front: Int?; var middle: Int; var back: Int? }

struct Card {
    var name: String, par, si, metres: [Int], greens: [Pt?], lines: [[Pt]?]

    init(name: String, par: [Int], si: [Int], metres: [Int] = [], greens: [Pt?] = [], lines: [[Pt]?] = []) { self.name = name; self.par = par; self.si = si; self.metres = metres; self.greens = greens; self.lines = lines }

    // Works for the course files and for the card inside a shared round
    init?(json k: JSON) {
        guard let par = ((k["p"] ?? k["par"]) as? [Any])?.map({ int($0) ?? 4 }), !par.isEmpty else { return nil }
        let s = ((k["s"] ?? k["si"]) as? [Any])?.map { int($0) ?? 0 } ?? [], g = k["g"] as? [Any] ?? [], l = k["l"] as? [Any] ?? [], t = k["t"] as? [Any] ?? [], n = k["n"] as? String ?? ""
        self.init(name: n.isEmpty ? "Card" : n, par: par, si: s.contains { $0 > 0 } ? s : Course.guess(par.count, 0).si, metres: (k["m"] as? [Any])?.map { int($0) ?? 0 } ?? [],
                  greens: par.indices.map { $0 < g.count ? Pt(json: g[$0]) : nil },
                  lines: par.indices.map { i in
                      if i < l.count, let a = l[i] as? [Any] { return a.compactMap { Pt(json: $0) } }
                      return i < t.count ? Pt(json: t[i]).map { [$0] } : nil
                  })
    }
}

struct Course {
    let id: String, lat, lon: Double, cards: [Card]
    private let greens: [[Pt]], mids: [Pt]

    init(id: String, lat: Double, lon: Double, greens: [[Pt]] = [], cards: [Card] = []) { self.id = id; self.lat = lat; self.lon = lon; self.greens = greens; self.cards = cards; mids = greens.map(Course.centre) }

    init?(json o: JSON) {
        guard let id = o["i"] as? String, let c = o["c"] as? [Any], c.count > 1, let la = num(c[0]), let lo = num(c[1]) else { return nil }
        self.init(id: id, lat: la, lon: lo, greens: (o["g"] as? [[Any]] ?? []).map(Course.unpack).filter { !$0.isEmpty }, cards: (o["k"] as? [JSON] ?? []).compactMap { Card(json: $0) })
    }

    func at(_ la: Double, _ lo: Double) -> Pt { Pt((lo - lon) * 111320 * cos(lat * .pi / 180), (la - lat) * 110600) }

    // The drawn green nearest this point, or just the point if none is close
    func green(_ p: Pt) -> (mid: Pt, edge: [Pt]) {
        var b = -1, d = 45.0
        for (i, g) in greens.enumerated() { let v = Course.inside(p, g) ? 0 : p.to(mids[i]); if v < d { d = v; b = i } }
        return b < 0 ? (p, [p]) : (mids[b], greens[b])
    }

    func yards(_ green: Pt, from me: Pt) -> Yards {
        let g = self.green(green), d = g.edge.count > 2 ? g.edge.map { $0.to(me) } : []
        return Yards(front: d.min().map { Int($0.rounded()) }, middle: Int(g.mid.to(me).rounded()), back: d.max().map { Int($0.rounded()) })
    }

    func on(_ green: Pt, _ q: Pt) -> Bool { let g = self.green(green); return g.edge.count > 2 ? Course.inside(q, g.edge) || q.to(g.mid) < 5 : q.to(g.mid) < 14 }

    static func shard(_ id: String) -> Int { var h: UInt32 = 0; for c in id.utf16 { h = h &* 31 &+ UInt32(c) }; return Int(h % 48) }

    static func rows(_ d: Data) -> [Row] {
        (parse(d) as? [[Any]] ?? []).compactMap { r in
            guard r.count > 10, let id = r[0] as? String, let name = r[1] as? String, let la = num(r[4]), let lo = num(r[5]) else { return nil }
            return Row(id: id, name: name, state: r[2] as? String ?? "", lat: la, lon: lo, holes: int(r[6]) ?? 0, par: int(r[7]) ?? 0, mapped: (int(r[10]) ?? 0) & 12 != 0)
        }
    }

    static func away(_ la: Double, _ lo: Double, _ r: Row) -> Double { hypot((lo - r.lon) * 111.32 * cos(la * .pi / 180), (la - r.lat) * 110.6) }

    // One course out of a data file that holds several
    static func find(_ d: Data, _ id: String) -> Course? { (parse(d) as? [JSON])?.first { $0["i"] as? String == id }.flatMap { Course(json: $0) } }

    private static func unpack(_ a: [Any]) -> [Pt] { var o: [Pt] = [], x = 0.0, y = 0.0, i = 0; while i + 1 < a.count { x += num(a[i]) ?? 0; y += num(a[i + 1]) ?? 0; o.append(Pt(x, y)); i += 2 }; return o }

    private static func centre(_ p: [Pt]) -> Pt {
        var a = 0.0, x = 0.0, y = 0.0
        for (i, q) in p.enumerated() { let n = p[(i + 1) % p.count], c = q.x * n.y - n.x * q.y; a += c; x += (q.x + n.x) * c; y += (q.y + n.y) * c }
        return a != 0 ? Pt(x / 3 / a, y / 3 / a) : p[0]
    }

    private static func inside(_ q: Pt, _ p: [Pt]) -> Bool {
        var r = false, j = p.count - 1
        for i in p.indices { if (p[i].y > q.y) != (p[j].y > q.y) && q.x < (p[j].x - p[i].x) * (q.y - p[i].y) / (p[j].y - p[i].y) + p[i].x { r.toggle() }; j = i }
        return r
    }

    // A starting card for a course nobody has mapped, the same one the web app offers
    static func guess(_ holes: Int, _ total: Int) -> (par: [Int], si: [Int]) {
        let n = (1...17).contains(holes) ? holes : 18, order = [12, 3, 17, 8, 4, 13, 0, 9, 7, 16, 1, 10, 5, 14].filter { $0 < n }
        var p = Array([4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5].prefix(n)), turns = 0
        while total > 0 && p.reduce(0, +) != total && turns < 60 {
            turns += 1; let less = p.reduce(0, +) > total, all = order.map { p[$0] }
            guard let edge = less ? all.max() : all.min(), let i = order.first(where: { (less ? p[$0] > 3 : p[$0] < 5) && p[$0] == edge }) else { break }
            p[i] += less ? -1 : 1
        }
        return (p, n == 9 || n == 18 ? Array([7, 11, 15, 3, 9, 1, 17, 13, 5, 8, 12, 16, 4, 10, 2, 18, 14, 6].prefix(n)) : Array(1...n))
    }
}
