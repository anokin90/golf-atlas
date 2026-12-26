import Foundation

protocol Store: AnyObject { func get(_ k: String) -> String?; func set(_ k: String, _ v: String?) }
struct Refused: LocalizedError { let why: String; init(_ w: String) { why = w }; var errorDescription: String? { why } }
struct Offline: LocalizedError { var errorDescription: String? { "No connection. Try again when you have signal" } }

struct Shared {
    let rid, code: String, v: JSON
    var people: [(pid: String, name: String)] {
        (v["players"] as? [String: JSON] ?? [:]).map { (pid: $0.key, o: int($0.value["o"]) ?? 9, name: $0.value["name"] as? String ?? "") }.sorted { ($0.o, $0.pid) < ($1.o, $1.pid) }.map { (pid: $0.pid, name: $0.name) }
    }
}

// Shared rounds, over the same web addresses and access rules as live.js
@MainActor final class Live {
    private let key, base, ns, auth, tok: String, store: Store
    private var uid = "", token = "", until = Date.distantPast, asking: Task<String, Error>?
    private var out: JSON = [:]

    init(_ cfg: JSON, _ store: Store) {
        func s(_ k: String) -> String { cfg[k] as? String ?? "" }
        key = s("apiKey"); base = s("databaseURL").hasSuffix("/") ? String(s("databaseURL").dropLast()) : s("databaseURL"); ns = s("ns"); self.store = store
        auth = s("authURL").isEmpty ? "https://identitytoolkit.googleapis.com/v1" : s("authURL"); tok = s("tokenURL").isEmpty ? "https://securetoken.googleapis.com/v1" : s("tokenURL")
        if let o = saved("me") { uid = o["uid"] as? String ?? "" }; if let o = saved("out") { out = o }
    }
    var on: Bool { !key.isEmpty && !base.isEmpty }
    var waiting: Int { out.count }
    private func saved(_ k: String) -> JSON? { store.get(k).flatMap { parse(Data($0.utf8)) as? JSON } }
    private func keep() { store.set("out", out.isEmpty ? nil : text(out)) }

    private func call(_ method: String, _ url: String, _ body: String? = nil, type: String = "application/json") async throws -> Any? {
        guard let u = URL(string: url) else { throw Refused("Not allowed") }
        var q = URLRequest(url: u, timeoutInterval: 15); q.httpMethod = method
        if let body { q.httpBody = Data(body.utf8); q.setValue(type, forHTTPHeaderField: "Content-Type") }
        let d: Data, r: URLResponse
        do { (d, r) = try await URLSession.shared.data(for: q) } catch { throw Offline() }
        let s = (r as? HTTPURLResponse)?.statusCode ?? 0
        if s >= 500 || s == 429 || s == 0 { throw Offline() }
        if s >= 400 { throw Refused("Not allowed") }
        return parse(d)
    }

    private func fresh() async throws -> String {
        if !token.isEmpty && Date() < until { return token }
        if let asking { return try await asking.value }
        let t = Task { () throws -> String in
            let v: JSON
            if let me = saved("me"), let r = me["refresh"] as? String { v = try await call("POST", "\(tok)/token?key=\(key)", "grant_type=refresh_token&refresh_token=" + (r.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? r), type: "application/x-www-form-urlencoded") as? JSON ?? [:] }
            else { v = try await call("POST", "\(auth)/accounts:signUp?key=\(key)", "{\"returnSecureToken\":true}") as? JSON ?? [:] }
            func s(_ a: String, _ b: String) -> String { v[a] as? String ?? v[b] as? String ?? "" }
            guard !s("idToken", "id_token").isEmpty else { throw Offline() }
            uid = s("localId", "user_id"); token = s("idToken", "id_token"); until = Date().addingTimeInterval((Double(s("expiresIn", "expires_in")) ?? 3600) - 120)
            store.set("me", text(["uid": uid, "refresh": s("refreshToken", "refresh_token")])); return token
        }
        asking = t; defer { asking = nil }; return try await t.value
    }

    private func at(_ path: String) async throws -> String { let t = try await fresh(); return "\(base)/\(path).json?auth=\(t)" + (ns.isEmpty ? "" : "&ns=\(ns)") }
    func get(_ path: String) async throws -> Any? { let v = try await call("GET", at(path)); return v is NSNull ? nil : v }
    func now(_ u: JSON) async throws { _ = try await call("PATCH", at(""), text(u)) }

    // Changes wait here until there is signal. One that the rules refuse is dropped, so it can't hold up the rest
    func write(_ u: JSON) { out.merge(u) { $1 }; keep() }
    func send() async throws {
        let u = out; if u.isEmpty { return }
        func done(_ k: String, _ v: Any) { if let w = out[k], text([w]) == text([v]) { out[k] = nil } }
        do { try await now(u); for (k, v) in u { done(k, v) } } catch is Refused { for (k, v) in u { do { try await now([k: v]) } catch is Refused {}; done(k, v) } }
        keep()
    }

    func open(_ typed: String) async throws -> Shared {
        let c = Live.clean(typed); if c.count != 6 { throw Refused("A round code has 6 letters and numbers") }
        guard let d = try await get("doors/\(c)") as? JSON, let to = d["to"] as? String else { throw Refused("No round has that code") }
        if !to.hasPrefix("r") { throw Refused("That code is for a club day. Join it on your phone") }
        let rid = String(to.dropFirst())
        do { try await now(["rounds/\(rid)/members/\(uid)": c]) } catch is Refused { throw Refused("That round has finished") }
        guard let v = try await get("rounds/\(rid)") as? JSON else { throw Refused("That round has finished") }
        return Shared(rid: rid, code: c, v: v)
    }

    // Score for the player you are on the phone. The phone keeps the place; the watch only helps
    func seat(_ s: Shared, _ pid: String) throws -> Round {
        func inner(_ k: String) -> JSON? { ((s.v["meta"] as? JSON)?[k] as? String).flatMap { parse(Data($0.utf8)) as? JSON } }
        guard let c = inner("card"), let k = inner("course"), var r = Round(json: ["courseId": k["id"] as? String ?? "", "course": k["name"] as? String ?? "", "state": k["st"] as? String ?? "", "date": (s.v["meta"] as? JSON)?["date"] as? String ?? "", "card": c]) else { throw Refused("That round can’t be read here") }
        r.link = Link(rid: s.rid, code: s.code, pid: pid); _ = merge(&r, s.v)
        if let p = (s.v["players"] as? [String: JSON])?[pid] { r.bag = Round.clubs(p["bag"] as? String ?? ""); if let h = num(p["dh"]) { r.extra = 0.45 + max(0, h) * 0.045 } }
        r.hole = r.scores.firstIndex { $0 == nil } ?? 0; return r
    }

    // Put a round that began on the watch online, so the phone can join it as this player
    func host(_ r: inout Round, name: String) async throws -> String {
        _ = try await fresh(); let ms = Int(Date().timeIntervalSince1970 * 1000), rid = String(ms, radix: 36) + Live.code(6).lowercased(), c = Live.code(6), b = "rounds/\(rid)/"
        let course = text(["id": r.courseId, "name": String(r.course.prefix(120)), "st": r.state])
        try await now(["doors/\(c)": ["to": "r" + rid, "by": uid, "t": ms] as JSON, b + "meta": ["by": uid, "code": c, "course": course, "card": text(r.cardJSON), "date": r.date, "t": ms] as JSON, b + "members/\(uid)": c, b + "players/p0": ["name": name.isEmpty ? "Player 1" : String(name.prefix(40)), "o": 0] as JSON])
        r.link = Link(rid: rid, code: c, pid: "p0"); for k in r.idx.indices { score(r, k) }; for s in r.swings { swing(r, s) }; return c
    }

    func score(_ r: Round, _ k: Int) { guard let l = r.link else { return }; var u: JSON = [:]; if let v = r.scores[k] { u["rounds/\(l.rid)/scores/\(l.pid)/h\(k)"] = v }; if let v = r.putts[k] { u["rounds/\(l.rid)/putts/\(l.pid)/h\(k)"] = v }; if !u.isEmpty { write(u) } }
    func swing(_ r: Round, _ s: Swing) { guard let l = r.link else { return }; 
        var o: JSON = ["t": Double(s.t) / 1000, "lat": s.lat, "lon": s.lon, "peak": (s.peak * 10).rounded() / 10]; if s.putt { o["putt"] = true }; if s.tempo > 0 { o["tempo"] = s.tempo; o["bt"] = s.bt; o["dt"] = s.dt }
        write(["rounds/\(l.rid)/swings/\(l.pid)/s\(s.t)": o])
    }
    func drop(_ r: Round, _ s: Swing) { guard let l = r.link else { return }; write(["rounds/\(l.rid)/swings/\(l.pid)/s\(s.t)": NSNull()]) }

    // A score still waiting to be sent from this watch wins over what came in
    func merge(_ r: inout Round, _ v: JSON) -> Bool {
        guard let l = r.link else { return false }; var ch = false; let all = v["scores"] as? [String: JSON] ?? [:], mine = all[l.pid] ?? [:]
        for k in r.idx.indices where out["rounds/\(l.rid)/scores/\(l.pid)/h\(k)"] == nil { let n = int(mine["h\(k)"]); if r.scores[k] != n { r.scores[k] = n; ch = true } }
        let pt = (v["putts"] as? [String: JSON])?[l.pid]; for k in r.idx.indices where r.putts[k] == nil { if let n = int(pt?["h\(k)"]) { r.putts[k] = n; ch = true } }
        let o = Shared(rid: l.rid, code: l.code, v: v).people.filter { $0.pid != l.pid }.map { p -> Other in
            let got = r.par.enumerated().compactMap { k, par in int(all[p.pid]?["h\(k)"]).flatMap { $0 > 0 ? ($0, par) : nil } }
            return Other(name: p.name, gross: got.reduce(0) { $0 + $1.0 }, toPar: got.reduce(0) { $0 + $1.0 - $1.1 }, thru: got.count)
        }
        if o != r.others { r.others = o; ch = true }; return ch
    }

    nonisolated static func code(_ n: Int) -> String { let abc = Array("ABCDEFGHJKLMNPQRSTUVWXYZ23456789"); return String((0..<n).map { _ in abc.randomElement()! }) }
    nonisolated static func clean(_ c: String) -> String { c.uppercased().filter { ("A"..."Z").contains($0) || ("0"..."9").contains($0) } }
}
