// swift-tools-version:5.9
// Lets the logic be tested on a Mac without a watch: swift test
import PackageDescription

let package = Package(name: "GolfCore", platforms: [.macOS(.v13), .watchOS(.v10)], targets: [
    .target(name: "GolfCore", path: "Core"),
    .testTarget(name: "GolfCoreTests", dependencies: ["GolfCore"], path: "Tests")
])
