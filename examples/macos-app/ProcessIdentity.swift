import Foundation
import Darwin

// A persisted PID is a lookup hint, not identity. Refuse incomplete pins and
// compare the OS-observed incarnation before touching any external window.
struct MinecraftProcessIdentity {
    static func matches(expectedPath: String?, expectedStart: Double?, actualPath: String?, actualStart: Double?) -> Bool {
        guard let path = expectedPath, path.hasPrefix("/"), !path.isEmpty,
              let start = expectedStart, start.isFinite, start > 0,
              let observedPath = actualPath, let observedStart = actualStart,
              observedStart.isFinite else { return false }
        return path == observedPath && abs(start - observedStart) < 0.001
    }
    // Java GUI processes can have no NSRunningApplication.launchDate. Query the
    // kernel's microsecond start time instead of treating their PID as identity.
    static func launchTime(pid: Int32) -> Double? {
        var info = proc_bsdinfo()
        let size = Int32(MemoryLayout<proc_bsdinfo>.size)
        guard proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, size) == size else { return nil }
        return Double(info.pbi_start_tvsec) + Double(info.pbi_start_tvusec) / 1_000_000
    }
    // Installed Mojang Java runtime only; a java basename or launcher window is not a game.
    static func supportedRuntime(path: String, home: String) -> Bool {
        let root = home + "/Library/Application Support/minecraft/runtime/"
        guard path.hasPrefix(root), !path.contains("/../") else { return false }
        return path.hasSuffix("/jre.bundle/Contents/Home/bin/java")
    }
    static func gameWindow(title: String) -> Bool {
        return title == "Minecraft" || title.hasPrefix("Minecraft ") || title.hasPrefix("Minecraft*")
    }
}
