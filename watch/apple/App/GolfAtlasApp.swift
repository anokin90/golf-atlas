import SwiftUI

@main struct GolfAtlasApp: App {
    @StateObject private var m = Model()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup { Home().environmentObject(m).tint(.flag).task { await m.start() } }
            .onChange(of: phase) { _, p in if p == .active { Task { await m.wake() } } }
    }
}

extension Color {
    static let flag = Color(red: 1, green: 0.84, blue: 0.04)
    static let sea = Color(red: 0.05, green: 0.46, blue: 0.51)
    static let quiet = Color(white: 0.68)
}
