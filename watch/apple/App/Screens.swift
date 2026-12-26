import SwiftUI

struct Home: View {
    @EnvironmentObject var m: Model

    var body: some View {
        if m.round != nil { PlayView() } else {
            NavigationStack {
                List {
                    if !m.note.isEmpty { Text(m.note).font(.footnote).foregroundStyle(Color.quiet) }
                    ForEach(m.rows) { r in NavigationLink { PickCard(row: r) } label: { VStack(alignment: .leading) { Text(r.name).font(.headline).lineLimit(2); Text(m.away(r) + (r.mapped ? "" : ", no map")).font(.footnote).foregroundStyle(Color.quiet) } } }
                    if m.online { NavigationLink("Join with a code") { JoinView() } }
                    if !m.past.isEmpty { Section("Finished") { ForEach(m.past.indices, id: \.self) { i in NavigationLink { PastView(i: i) } label: { VStack(alignment: .leading) { Text(m.past[i].course).lineLimit(1); Text("\(m.past[i].gross) (\(signed(m.past[i].toPar))), \(m.past[i].thru) holes").font(.footnote).foregroundStyle(Color.quiet) } } } } }
                }.navigationTitle("Golf atlas")
            }
        }
    }
}

func signed(_ v: Int) -> String { v > 0 ? "+\(v)" : v < 0 ? "−\(-v)" : "E" }

struct PickCard: View {
    @EnvironmentObject var m: Model
    let row: Row
    @State private var cards: [Card] = []

    var body: some View {
        List {
            Text(row.name).font(.headline)
            if cards.isEmpty { ProgressView() }
            ForEach(cards.indices, id: \.self) { i in Button { m.begin(row, cards[i]) } label: { VStack(alignment: .leading) { Text(cards.count > 1 ? cards[i].name : "Start round"); Text("\(cards[i].par.count) holes, par \(cards[i].par.reduce(0, +))").font(.footnote).foregroundStyle(Color.quiet) } } }
        }.task { cards = await m.cards(row) }
    }
}

struct JoinView: View {
    @EnvironmentObject var m: Model
    @State private var code = ""
    @State private var found: Shared?
    @State private var err = ""
    @State private var busy = false

    var body: some View {
        List {
            if let s = found {
                Text("Who are you?").font(.headline)
                ForEach(s.people, id: \.pid) { p in Button(p.name) { go { try await m.sit(s, p.pid) } } }
            } else {
                Text("Type the code from your phone’s live round").font(.footnote).foregroundStyle(Color.quiet)
                TextField("ABC 234", text: $code).textInputAutocapitalization(.characters).autocorrectionDisabled().onSubmit(find)
                Button("Join", action: find).disabled(busy || code.isEmpty)
            }
            if busy { ProgressView() }
            if !err.isEmpty { Text(err).foregroundStyle(.orange) }
        }
    }
    private func find() { go { found = try await m.open(code) } }
    private func go(_ f: @escaping () async throws -> Void) { if busy { return }; busy = true; err = ""; Task { do { try await f() } catch { err = error.localizedDescription }; busy = false } }
}

struct PastView: View {
    @EnvironmentObject var m: Model
    let i: Int

    var body: some View {
        if m.past.indices.contains(i) {
            let r = m.past[i]
            List { VStack(alignment: .leading) { Text(r.course).font(.headline); Text("\(r.gross), \(signed(r.toPar))").font(.title2.bold()) }; PhoneLink(round: r) }
        }
    }
}

// The way a round started on the watch reaches the phone
struct PhoneLink: View {
    @EnvironmentObject var m: Model
    let round: Round
    @State private var err = ""
    @State private var busy = false

    var body: some View {
        if let l = round.link { VStack(alignment: .leading) { Text("Code for your phone").font(.footnote).foregroundStyle(Color.quiet); Text(l.code.prefix(3) + " " + l.code.suffix(3)).font(.title2.bold().monospaced()); Text("On the phone: Friends, then Join a round").font(.footnote).foregroundStyle(Color.quiet) } }
        else if m.online { Button(busy ? "Sending…" : "Send to phone") { busy = true; Task { do { _ = try await m.sendToPhone(round) } catch { err = error.localizedDescription }; busy = false } }.disabled(busy); if !err.isEmpty { Text(err).foregroundStyle(.orange) } }
        else { Text("Sending to your phone needs live scoring switched on in the web app").font(.footnote).foregroundStyle(Color.quiet) }
    }
}

struct PlayView: View {
    @EnvironmentObject var m: Model
    @State private var page = 0

    var body: some View {
        TabView(selection: $page) { Distances(page: $page).tag(0); ScoreView(page: $page).tag(1); MoreView().tag(2) }.tabViewStyle(.page)
        #if DEBUG
            .onReceive(m.objectWillChange) { DispatchQueue.main.async { if m.page > 0 { page = m.page } } }
        #endif
    }
}

struct Distances: View {
    @EnvironmentObject var m: Model
    @Environment(\.isLuminanceReduced) private var dim
    @Binding var page: Int

    var body: some View {
        if let r = m.round {
            VStack(spacing: 0) {
                HStack { Text("Hole \(r.label(r.hole))").font(.headline); Spacer(); Text("Par \(r.par[r.hole])").foregroundStyle(Color.quiet) }.padding(.trailing, 44).padding(.top, 2)
                Spacer(minLength: 0)
                if let y = m.yards {
                    if let b = y.back { side("Back", b) }
                    Text("\(y.middle)").font(.system(size: 66, weight: .heavy, design: .rounded)).monospacedDigit().foregroundStyle(dim ? .white : Color.flag).minimumScaleFactor(0.6).accessibilityLabel("\(y.middle) metres to the middle")
                    if let f = y.front { side("Front", f) }
                } else { Text(r.green() == nil || m.course == nil ? "No map for this hole" : m.here == nil ? "Finding you…" : "You’re not near this hole").multilineTextAlignment(.center).foregroundStyle(Color.quiet) }
                Spacer(minLength: 0)
                Button { withAnimation { page = 1 } } label: { HStack { Text(foot(r)).lineLimit(1).minimumScaleFactor(0.8); Spacer(); Text(r.scores[r.hole].map { "\($0)" } ?? "Score").bold() }.font(.footnote) }.buttonStyle(.bordered).controlSize(.small)
            }.padding(.horizontal, 4)
        }
    }
    private func side(_ n: String, _ v: Int) -> some View { HStack(spacing: 6) { Text(n).foregroundStyle(Color.quiet); Text("\(v)").bold().monospacedDigit() }.font(.title3) }
    private func foot(_ r: Round) -> String { if let d = m.lastShot { return "Last shot \(d) m" }; let n = r.shots(m.course).count; return n > 0 ? "\(n) \(n == 1 ? "shot" : "shots") felt" : m.feel ? "Feeling for swings" : "\(r.gross) (\(signed(r.toPar)))" }
}

struct ScoreView: View {
    @EnvironmentObject var m: Model
    @Binding var page: Int

    var body: some View {
        if let r = m.round {
            let s = r.scores[r.hole], par = r.par[r.hole]
            ScrollView {
                VStack(spacing: 6) {
                    HStack { Button { m.turn(-1) } label: { Image(systemName: "chevron.left") }.disabled(r.hole == 0).accessibilityLabel("Previous hole"); Spacer(); VStack(spacing: 0) { Text("Hole \(r.label(r.hole))").font(.headline); Text("Par \(par)").font(.footnote).foregroundStyle(Color.quiet) }; Spacer(); Button { m.turn(1) } label: { Image(systemName: "chevron.right") }.disabled(r.hole + 1 >= r.idx.count).accessibilityLabel("Next hole") }.buttonStyle(.plain).font(.title3).padding(.horizontal, 6)
                    HStack { step("minus", "One less") { m.setScore((s ?? par + 1) - 1) }; Text(s.map { $0 < 0 ? "P" : "\($0)" } ?? "–").font(.system(size: 46, weight: .heavy, design: .rounded)).monospacedDigit().frame(maxWidth: .infinity).foregroundStyle(s == nil ? Color.quiet : .white); step("plus", "One more") { m.setScore((s ?? par - 1) + 1) } }
                    if s == nil, let n = r.likely(m.course) { Button("Felt \(r.shots(m.course).count), so \(n)?") { m.setScore(n) }.buttonStyle(.borderedProminent).foregroundStyle(.black).controlSize(.small) }
                    Text("Putts").font(.footnote).foregroundStyle(Color.quiet)
                    HStack(spacing: 4) { ForEach(0..<5) { n in Button { m.setPutts(n) } label: { Text("\(n)").frame(maxWidth: .infinity, minHeight: 34).background(r.putts[r.hole] == n ? Color.flag : Color(white: 0.18), in: RoundedRectangle(cornerRadius: 8)).foregroundStyle(r.putts[r.hole] == n ? .black : .white) }.buttonStyle(.plain) } }
                    if s != nil, r.hole + 1 < r.idx.count { Button("Next hole") { m.turn(1); withAnimation { page = 0 } }.buttonStyle(.borderedProminent).foregroundStyle(.black) }
                }
            }
        }
    }
    private func step(_ i: String, _ l: String, _ f: @escaping () -> Void) -> some View { Button(action: f) { Image(systemName: i).font(.title2.bold()).frame(width: 46, height: 46).background(Color.sea, in: Circle()) }.buttonStyle(.plain).accessibilityLabel(l) }
}

struct MoreView: View {
    @EnvironmentObject var m: Model
    @State private var sure = false

    var body: some View {
        if let r = m.round {
            List {
                VStack(alignment: .leading) { Text("\(r.gross), \(signed(r.toPar))").font(.title3.bold()); Text("after \(r.thru) \(r.thru == 1 ? "hole" : "holes")").font(.footnote).foregroundStyle(Color.quiet) }
                ForEach(r.others.indices, id: \.self) { i in HStack { Text(r.others[i].name); Spacer(); Text("\(signed(r.others[i].toPar)) (\(r.others[i].thru))").bold() } }
                PhoneLink(round: r)
                Toggle("Feel my swings", isOn: $m.feel)
                if let a = m.taught { VStack(alignment: .leading) { Text("Swing \(a.count + 1) of 3").bold(); Text("Make your normal swing. A tap on the wrist means it was felt").font(.footnote).foregroundStyle(Color.quiet) }; Button("Stop") { m.stopTeaching() } } else if m.feel { Button("Teach it my swing") { m.teach() } }
                Button("Finish round", role: .destructive) { sure = true }
            }.confirmationDialog("Finish this round?", isPresented: $sure) { Button("Finish") { m.finish() } }
        }
    }
}
