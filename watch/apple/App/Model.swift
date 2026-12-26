import Foundation
import CoreLocation
import CoreMotion
import HealthKit
import WatchKit

final class Prefs: Store {
    func get(_ k: String) -> String? { UserDefaults.standard.string(forKey: k) }
    func set(_ k: String, _ v: String?) { UserDefaults.standard.set(v, forKey: k) }
}

// Everything the screens show. Location and the swing detector run only during a round
@MainActor final class Model: NSObject, ObservableObject {
    static let site = "https://anokin90.github.io/golf-atlas/"
    @Published var rows: [Row] = []
    @Published var note = "Finding courses near you…"
    @Published var round: Round? { didSet { save() } }
    @Published var course: Course?
    @Published var here: CLLocation?
    @Published var past: [Round] = []
    @Published var feel = UserDefaults.standard.object(forKey: "feel") as? Bool ?? true { didSet { UserDefaults.standard.set(feel, forKey: "feel"); round == nil ? stopFeeling() : startFeeling() } }
    @Published var taught: [Double]? // the swings shown so far while teaching
    @Published var felt = Date.distantPast
    @Published var online = false

    private let prefs = Prefs(), loc = CLLocationManager(), motion = CMMotionManager(), health = HKHealthStore(), queue = OperationQueue()
    private var live: Live?, workout: HKWorkoutSession?, loop: Task<Void, Never>?, all: [Row] = [], started = false, demo = false
    private lazy var detector = Box(Detector(sens: sens))
    private var byGreen = false, mine = -1 // putts are only listened for by the green; mine: a hole the player scored by hand
    private var sens: Double { let v = UserDefaults.standard.double(forKey: "sens"); return v > 0 ? v : 1 }

    // Only the motion queue touches the detector inside
    final class Box: @unchecked Sendable { var d: Detector, p = Putting(); init(_ d: Detector) { self.d = d } }

    func start() async {
        if started { return }; started = true
        if let s = prefs.get("past"), let a = parse(Data(s.utf8)) as? [JSON] { past = a.compactMap { Round(json: $0) } }
        if let s = prefs.get("round"), let o = parse(Data(s.utf8)) as? JSON { round = Round(json: o) }
        loc.delegate = self; loc.desiredAccuracy = kCLLocationAccuracyBest; loc.activityType = .fitness; queue.maxConcurrentOperationCount = 1
        #if DEBUG
        if let i = CommandLine.arguments.firstIndex(of: "-demo"), i + 1 < CommandLine.arguments.count { demo = true; await showcase(CommandLine.arguments[i + 1]); return }
        #endif
        loc.requestWhenInUseAuthorization(); loc.startUpdatingLocation()
        await connect()
        if let r = round { await load(r.courseId); play() }
        all = Course.rows(await fetch("data/courses.json") ?? Data()); if all.isEmpty { note = "No course list yet. Open this once with a connection" }; near()
    }

    func wake() async { guard started, !demo else { return }; if round == nil { loc.startUpdatingLocation() } else if live == nil || live?.on == false { await connect() }; await sync() }

    private func connect() async { if let d = await fetch("cloud.json"), let o = parse(d) as? JSON { live = Live(o, prefs); online = live?.on ?? false } }

    // Files come from the web app's site, and stay on the watch for when there is no signal
    private func fetch(_ path: String) async -> Data? {
        let f = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent(path.replacingOccurrences(of: "/", with: "-"))
        if let u = URL(string: Model.site + path), let (d, r) = try? await URLSession.shared.data(for: URLRequest(url: u, cachePolicy: .reloadRevalidatingCacheData, timeoutInterval: 20)), (r as? HTTPURLResponse)?.statusCode == 200, parse(d) != nil {
            try? FileManager.default.createDirectory(at: f.deletingLastPathComponent(), withIntermediateDirectories: true); try? d.write(to: f, options: .atomic); return d
        }
        return try? Data(contentsOf: f)
    }

    private func load(_ id: String) async { let n = String(format: "%02d", Course.shard(id)); course = await fetch("data/geo/\(n).json").flatMap { Course.find($0, id) } }

    private func near() {
        guard let h = here?.coordinate, !all.isEmpty else { return }
        rows = Array(all.map { ($0, Course.away(h.latitude, h.longitude, $0)) }.filter { $0.1 < 80 }.sorted { $0.1 < $1.1 }.prefix(6).map(\.0)); note = rows.isEmpty ? "No course within 80 km" : ""
    }
    func away(_ r: Row) -> String { guard let h = here?.coordinate else { return "" }; let d = Course.away(h.latitude, h.longitude, r); return d < 1.5 && r.id == rows.first?.id ? "You’re here" : d < 10 ? String(format: "%.1f km", d) : "\(Int(d.rounded())) km" }

    /* ---------- a round ---------- */
    func cards(_ r: Row) async -> [Card] { await load(r.id); let k = course?.cards ?? []; if !k.isEmpty { return k }; let g = Course.guess(r.holes, r.par); return [Card(name: "\(g.par.count) holes, pars are a guess", par: g.par, si: g.si)] }

    func begin(_ r: Row, _ c: Card) { let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "yyyy-MM-dd"; round = Round(courseId: r.id, course: r.name, state: r.state, date: f.string(from: Date()), card: c, idx: Array(c.par.indices)); play() }

    func open(_ code: String) async throws -> Shared { guard let live, live.on else { throw Refused("Sharing isn’t switched on yet") }; return try await live.open(code) }
    func sit(_ s: Shared, _ pid: String) async throws { guard let live else { return }; let r = try live.seat(s, pid); round = r; await load(r.courseId); play() }
    func sendToPhone(_ q: Round) async throws -> String { guard let live, live.on else { throw Refused("Sharing isn’t switched on yet") }; var r = q; let c = try await live.host(&r, name: ""); if round != nil { round = r } else if let i = past.firstIndex(where: { text($0.json) == text(q.json) }) { past[i] = r; keepPast() }; try? await live.send(); return c }

    private func play() {
        loc.allowsBackgroundLocationUpdates = true; loc.startUpdatingLocation(); startWorkout(); startFeeling(); loop?.cancel()
        loop = Task { [weak self] in while !Task.isCancelled { await self?.sync(); try? await Task.sleep(nanoseconds: 15_000_000_000) } }
    }

    func finish() {
        guard var r = round else { return }; r.accept(course); for k in r.toCheck(course) { r.accept(course, k) }; if r.link != nil, let live { for k in r.idx.indices { live.score(r, k) } }
        if r.thru > 0 { past = Array(([r] + past).prefix(8)); keepPast() }; let l = live; round = nil; stopFeeling(); workout?.end(); workout = nil; loop?.cancel(); loc.allowsBackgroundLocationUpdates = false; near(); Task { try? await l?.send() }
    }
    private func keepPast() { if demo { return }; prefs.set("past", text(past.map(\.json))) }
    private func save() { if demo { return }; prefs.set("round", round.map { text($0.json) }) }

    func setScore(_ v: Int) { guard var r = round else { return }; r.scores[r.hole] = max(1, min(30, v)); mine = r.hole; round = r; tell() }
    func setPutts(_ v: Int) { guard var r = round else { return }; r.putts[r.hole] = v; round = r; tell() }
    // Keep what is showing and move on. A score the player changed also tunes how firm the swing detector is
    func next() {
        guard var r = round else { return }; r.accept(course); let n = r.shots(course).count
        if mine == r.hole, feel, n > 0, let s = r.scores[r.hole], let u = r.putts[r.hole], s > u { let v = Detector.learn(sens, s - u, n); UserDefaults.standard.set(v, forKey: "sens"); queue.addOperation { [box = detector] in box.d.sens = v } }
        mine = -1; round = r; tell(); turn(1)
    }
    func go(_ k: Int) { if let r = round { turn(k - r.hole) } }
    // A shot it missed, or one that wasn't
    func addShot() { guard var r = round, let h = here else { return }; let s = Swing(t: Int(Date().timeIntervalSince1970 * 1000), lat: h.coordinate.latitude, lon: h.coordinate.longitude, peak: 0, hole: r.hole); r.felt(s); round = r; live?.swing(r, s); send() }
    func dropShot() { guard var r = round else { return }; let a = r.drop(course); round = r; for s in a { live?.drop(r, s) }; send() }
    private func send() { if round?.link != nil, let live { Task { try? await live.send() } } }
    private func tell() { guard let r = round, r.link != nil, let live else { return }; live.score(r, r.hole); Task { try? await live.send() } }
    func turn(_ by: Int) { guard var r = round else { return }; let n = r.hole + by; if r.idx.indices.contains(n) { if by < 0 { r.stay = n }; r.hole = n; round = r } }

    private func sync() async {
        guard let live, live.on, let l = round?.link else { return }; try? await live.send()
        guard let v = try? await live.get("rounds/\(l.rid)") as? JSON, var r = round, r.link == l else { return }; if live.merge(&r, v) { round = r }
    }

    /* ---------- distances ---------- */
    var spot: Pt? { guard let c = course, let h = here, h.horizontalAccuracy >= 0, h.horizontalAccuracy < 60 else { return nil }; return c.at(h.coordinate.latitude, h.coordinate.longitude) }
    var onGreen: Bool { guard let c = course, let g = round?.green(), let me = spot else { return false }; return c.on(g, me) }
    var yards: Yards? { guard let c = course, let r = round, let g = r.green(), let me = spot, me.to(g) < 900 else { return nil }; return c.yards(g, from: me) }
    var lastShot: Int? { guard let c = course, let s = round?.shots(c).last, let me = spot else { return nil }; let d = Int(c.at(s.lat, s.lon).to(me).rounded()); return d > 5 ? d : nil }

    /* ---------- swings ---------- */
    private func startWorkout() {
        guard workout == nil, HKHealthStore.isHealthDataAvailable() else { return } // a workout keeps the watch following you with the screen off
        let c = HKWorkoutConfiguration(); c.activityType = .golf; c.locationType = .outdoor
        health.requestAuthorization(toShare: [HKObjectType.workoutType()], read: []) { [weak self] _, _ in Task { @MainActor in guard let self, self.round != nil, self.workout == nil, let w = try? HKWorkoutSession(healthStore: self.health, configuration: c) else { return }; self.workout = w; w.startActivity(with: Date()) } }
    }

    private func startFeeling() {
        guard feel, motion.isDeviceMotionAvailable, !motion.isDeviceMotionActive else { return }
        motion.deviceMotionUpdateInterval = 0.02; let box = detector
        motion.startDeviceMotionUpdates(to: queue) { [weak self] v, _ in
            guard let v else { return }; let r = v.rotationRate
            func clock(_ t: Double) -> Date { Date().addingTimeInterval(t - ProcessInfo.processInfo.systemUptime) }
            if let h = box.d.push(v.timestamp, r.x, r.y, r.z) { let t = clock(h.t); Task { @MainActor in self?.hit(h, t) } }
            if let s = box.p.push(v.timestamp, r.x, r.y, r.z) { let t = clock(s.t); Task { @MainActor in self?.putt(t, s.again) } }
        }
    }
    private func stopFeeling() { motion.stopDeviceMotionUpdates() }

    func teach() { taught = []; if !motion.isDeviceMotionActive { feel = true }; queue.addOperation { [box = detector] in box.d.sens = 0.55 } }
    func stopTeaching() { taught = nil; let s = sens; queue.addOperation { [box = detector] in box.d.sens = s } }

    func hit(_ g: Hit, _ t: Date) {
        let peak = g.peak; felt = Date(); WKInterfaceDevice.current().play(.click)
        if var a = taught { a.append(peak); taught = a; if a.count == 3 { UserDefaults.standard.set(Detector.teach(a), forKey: "sens"); stopTeaching(); WKInterfaceDevice.current().play(.success) }; return }
        guard var r = round, let h = here, h.horizontalAccuracy >= 0, h.horizontalAccuracy < 40, Date().timeIntervalSince(h.timestamp) < 60 else { return }
        let s = Swing(t: Int(t.timeIntervalSince1970 * 1000), lat: h.coordinate.latitude, lon: h.coordinate.longitude, peak: peak, hole: r.hole, tempo: cents(g.tempo), bt: cents(g.bt), dt: cents(g.dt)); r.felt(s); round = r; live?.swing(r, s)
    }
    func putt(_ t: Date, _ again: Bool) {
        guard byGreen, taught == nil, var r = round, let h = here, h.horizontalAccuracy >= 0, h.horizontalAccuracy < 40, r.swings.contains(where: { $0.hole == r.hole && !$0.putt }) else { return }
        let s = Swing(t: Int(t.timeIntervalSince1970 * 1000), lat: h.coordinate.latitude, lon: h.coordinate.longitude, peak: 0, hole: r.hole, putt: true); let old = r.felt(s, again: again); round = r; if let old { live?.drop(r, old) }; live?.swing(r, s)
    }
    private func cents(_ v: Double) -> Double { (v * 100).rounded() / 100 }
    // Going back and coming down, over this round's full swings
    var tempo: (ratio: Double, back: Double, down: Double)? { let a = round?.swings.filter { $0.tempo > 0 } ?? []; if a.isEmpty { return nil }; let b = a.map(\.bt).reduce(0, +) / Double(a.count), d = a.map(\.dt).reduce(0, +) / Double(a.count); return (b / max(d, 0.05), b, d) }

    #if DEBUG
    // Fills the screens for a picture, using the real course files: -demo map, score, more or home
    var page = 0
    private func showcase(_ what: String) async {
        all = Course.rows(await fetch("data/courses.json") ?? Data()); here = CLLocation(coordinate: .init(latitude: -37.9695, longitude: 145.0325), altitude: 0, horizontalAccuracy: 4, verticalAccuracy: 4, timestamp: Date()); near(); if what == "home" { round = nil; return }
        guard let row = all.first(where: { $0.name.hasPrefix("Royal Melbourne") }), let c = await cards(row).first else { note = "No course file"; return }
        begin(row, c); workout = nil; guard var r = round, let k = course, let g = r.green(4), let t = r.tee(4) else { return }
        func place(_ p: Pt) -> CLLocation { CLLocation(coordinate: .init(latitude: k.lat + p.y / 110600, longitude: k.lon + p.x / (111320 * cos(k.lat * .pi / 180))), altitude: 0, horizontalAccuracy: 4, verticalAccuracy: 4, timestamp: Date()) }
        r.hole = 4; for i in 0..<4 { r.scores[i] = r.par[i] + (i % 2) }; let a = place(t); r.swings = [Swing(t: 1, lat: a.coordinate.latitude, lon: a.coordinate.longitude, peak: 17, hole: 4, tempo: 3.1, bt: 0.86, dt: 0.28)]; r.bag = Round.clubs("Driver|205;7 iron|140;5 iron|160;3 wood|185;Pitching wedge|105"); r.others = [Other(name: "Bob", gross: 19, toPar: 3, thru: 4)]; r.link = Link(rid: "x", code: "BN3FUD", pid: "p0"); var f = 0.25
        if what == "score" || what == "green" { let b = place(Pt(g.x, g.y - 25)); r.scores[2] = nil; r.swings += [Swing(t: 2, lat: b.coordinate.latitude, lon: b.coordinate.longitude, peak: 13, hole: 4), Swing(t: 3, lat: a.coordinate.latitude, lon: a.coordinate.longitude, peak: 13, hole: 2)]; r.reached = 4; f = 1 }
        round = r; here = place(Pt(t.x + (g.x - t.x) * f, t.y + (g.y - t.y) * f)); page = ["map": 0, "score": 1, "more": 2][what] ?? 0; objectWillChange.send()
    }
    #endif
}

extension Model: CLLocationManagerDelegate {
    nonisolated func locationManager(_ m: CLLocationManager, didUpdateLocations a: [CLLocation]) {
        guard let l = a.last else { return }
        Task { @MainActor in
            if demo { return }; here = l; if round == nil { near(); if !rows.isEmpty { loc.stopUpdatingLocation() }; return }
            guard var r = round else { return }; let was = (r.hole, r.reached)
            if let c = course, let g = r.green() { byGreen = l.horizontalAccuracy < 40 && c.at(l.coordinate.latitude, l.coordinate.longitude).to(c.green(g).mid) < 35 } else { byGreen = false }
            if l.horizontalAccuracy < 25 { let on = r.walkedOn(course, l.coordinate.latitude, l.coordinate.longitude); if (r.hole, r.reached) != was { round = r }; if on { WKInterfaceDevice.current().play(.directionUp) } }
        }
    }
    nonisolated func locationManager(_ m: CLLocationManager, didFailWithError e: Error) {}
    nonisolated func locationManagerDidChangeAuthorization(_ m: CLLocationManager) { let s = m.authorizationStatus; Task { @MainActor in if demo { return }; if s == .denied || s == .restricted { note = "Allow location for Golf atlas in the watch’s settings to find courses" } else if s != .notDetermined { loc.startUpdatingLocation() } } }
}
