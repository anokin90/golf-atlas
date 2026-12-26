import XCTest
@testable import GolfCore

final class Memory: Store { var m: [String: String] = [:]; func get(_ k: String) -> String? { m[k] }; func set(_ k: String, _ v: String?) { m[k] = v } }

final class CoreTests: XCTestCase {
    func vectors(_ n: String) throws -> Any { parse(try Data(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("vectors/" + n)))! }

    func testFeelsTheSameSwingsAsTheWebApp() throws {
        let a = try vectors("swing.json") as! [JSON]; XCTAssertGreaterThan(a.count, 10)
        for o in a {
            var d = Detector(sens: num(o["sens"]) ?? 1), got: [Hit] = []; let name = o["name"] as! String
            for q in o["samples"] as! [[Any]] { if let h = d.push(num(q[0])!, num(q[1])!, num(q[2])!, num(q[3])!) { got.append(h) } }
            let want = o["swings"] as! [JSON]; XCTAssertEqual(got.count, want.count, name)
            for (h, w) in zip(got, want) { XCTAssertEqual(h.t, num(w["t"])!, accuracy: 1e-6, name); XCTAssertEqual(h.peak, num(w["peak"])!, accuracy: 0.06, name) }
        }
        XCTAssertEqual(Detector.teach([12, 14]), 1); XCTAssertEqual(Detector.teach([12, 14, 13]), 0.72, accuracy: 1e-9); XCTAssertEqual(Detector.teach([5, 6, 7]), 0.55, accuracy: 1e-9)
    }

    func testMeasuresTheSameDistancesAsTheWebApp() throws {
        let o = try vectors("course.json") as! JSON; for s in o["shards"] as! [[Any]] { XCTAssertEqual(Course.shard(s[0] as! String), int(s[1])) }
        var n = 0
        for c in o["courses"] as! [JSON] {
            let e = c["entry"] as! JSON, k = Course.find(Data(text([e]).utf8), e["i"] as! String)!
            for w in c["checks"] as! [JSON] {
                let y = k.yards(k.cards[0].greens[int(w["h"])!]!, from: k.at(num(w["lat"])!, num(w["lon"])!)); n += 1
                XCTAssertLessThanOrEqual(abs(y.middle - int(w["mid"])!), 1); XCTAssertLessThanOrEqual(abs((y.front ?? 0) - (int(w["front"]) ?? 0)), 1); XCTAssertLessThanOrEqual(abs((y.back ?? 0) - (int(w["back"]) ?? 0)), 1)
            }
        }
        XCTAssertGreaterThan(n, 90); for w in o["cards"] as! [JSON] { let g = Course.guess(int(w["h"])!, int(w["p"])!); XCTAssertEqual(g.par, (w["par"] as! [Any]).map { int($0)! }); XCTAssertEqual(g.si, (w["si"] as! [Any]).map { int($0)! }) }
        let row = Course.rows(Data(#"[["a","A","VIC","X",-37.9,145.0,18,72,null,null,12,""],["b","B","VIC","X",null,null,9,0,null,null,1,""]]"#.utf8)); XCTAssertEqual(row.count, 1); XCTAssertTrue(row[0].mapped); XCTAssertEqual(Course.away(-37.91, 145, row[0]), 1.1, accuracy: 0.05)
    }

    let course = Course(id: "c", lat: -33.9, lon: 151.2)
    func lat(_ y: Double) -> Double { -33.9 + y / 110600 }
    func round() -> Round { Round(courseId: "c", course: "Watch Links", state: "NSW", date: "2026-12-26", card: Card(name: "W", par: [4, 3, 5], si: [1, 3, 2], metres: [380, 150, 470], greens: [Pt(10, 20), Pt(0, 560), nil], lines: [[Pt(0, -360)], [Pt(0, 80)], nil]), idx: [0, 1, 2]) }

    func testKeepsARound() {
        var r = round(); r.swings = [Swing(t: 1, lat: lat(-360), lon: 151.2, peak: 15, hole: 0), Swing(t: 2, lat: lat(-358), lon: 151.2, peak: 15, hole: 0), Swing(t: 3, lat: lat(-150), lon: 151.2, peak: 15, hole: 0)]
        XCTAssertEqual(r.shots(course).map(\.t), [2, 3]); XCTAssertEqual(r.likely(course), 4); r.putts[0] = 1; XCTAssertEqual(r.likely(course), 3)
        XCTAssertFalse(r.walkedOn(course, lat(80), 151.2), "not before the score is in"); r.scores[0] = 5; XCTAssertFalse(r.walkedOn(course, lat(22), 151.2), "not while on the green"); XCTAssertTrue(r.walkedOn(course, lat(78), 151.2)); XCTAssertEqual(r.hole, 1); XCTAssertNil(r.likely(course))
        r.scores[1] = -1; XCTAssertEqual([r.gross, r.toPar, r.thru], [5, 1, 2]); r.link = Link(rid: "x", code: "ABC234", pid: "p0"); let q = Round(json: parse(Data(text(r.json).utf8)) as! JSON)!
        XCTAssertEqual(text(q.json), text(r.json)); XCTAssertEqual(q.hole, 1); XCTAssertEqual(q.scores, [5, -1, nil]); XCTAssertNil(q.green(2)); XCTAssertEqual(q.tee(0), Pt(0, -360)); XCTAssertEqual(q.swings.count, 3); XCTAssertEqual(q.link?.code, "ABC234")
    }

    // Runs when watch/phone.js is playing the phone: LIVE_DIR is the folder it was given
    @MainActor func testSharesARoundWithThePhone() async throws {
        guard let p = ProcessInfo.processInfo.environment["LIVE_DIR"], !p.isEmpty else { throw XCTSkip("no phone to share with") }
        let dir = URL(fileURLWithPath: p); func wait(_ what: String, _ f: () async throws -> Bool) async throws { let t = Date(); while try await !f() { if Date().timeIntervalSince(t) > 60 { throw Refused("timed out: " + what) }; try await Task.sleep(nanoseconds: 150_000_000) } }
        try await wait("code") { FileManager.default.fileExists(atPath: dir.appendingPathComponent("code").path) }
        let mem = Memory(), cfg = parse(try Data(contentsOf: dir.appendingPathComponent("cloud.json"))) as! JSON, live = Live(cfg, mem); XCTAssertTrue(live.on); XCTAssertFalse(Live(["apiKey": "", "databaseURL": ""], mem).on)
        do { _ = try await live.open("AB"); XCTFail() } catch let e as Refused { XCTAssertTrue(e.why.contains("6 letters")) }; do { _ = try await live.open("ZZZZZZ"); XCTFail() } catch let e as Refused { XCTAssertTrue(e.why.contains("No round")) }
        let s = try await live.open(String(contentsOf: dir.appendingPathComponent("code"), encoding: .utf8).lowercased()); XCTAssertEqual(s.people.map(\.name), ["Ann", "Bob"])
        var r = try live.seat(s, "p0"); XCTAssertEqual(r.course, "Test Links"); XCTAssertEqual(r.idx.count, 9); XCTAssertEqual(r.green(0), Pt(0, 380)); XCTAssertEqual(r.tee(1), Pt(30, 400)); XCTAssertEqual(r.others, [Other(name: "Bob", gross: 5, toPar: 1, thru: 1)])
        r.scores[0] = 4; r.putts[0] = 2; live.score(r, 0); XCTAssertEqual(live.waiting, 2); live.swing(r, Swing(t: Int(Date().timeIntervalSince1970 * 1000), lat: -33.9, lon: 151.2, peak: 17, hole: 0)); live.write(["rounds/\(s.rid)/scores/p0/h5": 99])
        // A restart before anything was sent
        let again = Live(cfg, mem); XCTAssertEqual(again.waiting, 4); try await again.send(); XCTAssertEqual(again.waiting, 0)
        func pull() async throws { if let v = try await again.get("rounds/\(s.rid)") as? JSON { _ = again.merge(&r, v) } }
        try await wait("the phone’s score") { try await pull(); return r.scores[1] == 6 }; XCTAssertEqual(r.scores[0], 4); XCTAssertNil(r.scores[5]); r.scores[2] = 3; again.score(r, 2); try await pull(); XCTAssertEqual(r.scores[2], 3, "unsent score kept"); try await again.send(); try await pull(); XCTAssertEqual(r.scores[2], 3)
        var h = round(); h.scores[0] = 5; h.putts[0] = 2; h.scores[1] = 3; let c = try await again.host(&h, name: "Ann"); try await again.send(); XCTAssertEqual(again.waiting, 0); try c.write(to: dir.appendingPathComponent("watch-code"), atomically: true, encoding: .utf8); try await Task.sleep(nanoseconds: 1_500_000_000)
    }
}
