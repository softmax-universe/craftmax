import Foundation
import Darwin

// Opt-in launch of an already installed persistent server and the supported Deck
// entry point. No installer, demo initialization, credentials, or PID adoption.
struct WorkspaceServicesConfig: Decodable {
    let serverDirectory: String
    let worldDirectory: String
    let javaExecutable: String
    let serverJar: String
    let serverPort: UInt16
    let adapterPort: UInt16
    let repository: String
    let nodeExecutable: String
    let daemonExecutable: String?
    let daemonStateDirectory: String?
    let daemonPort: UInt16?
}

enum WorkspaceServiceError: LocalizedError {
    case refused(String)
    var errorDescription: String? { if case .refused(let text) = self { return text }; return nil }
}

final class WorkspaceServices {
    private(set) var server: Process?
    private(set) var deck: Process?
    private(set) var daemon: Process?
    private var console: Pipe?
    private var logs: [FileHandle] = []
    private(set) var stopping = false
    private(set) var didStart = false
    var didExit: ((String) -> Void)?
    private var launchRuntime: (() throws -> Void)?
    func advanceStartup() throws { try launchRuntime?() }

    static func listening(_ port: UInt16) -> Bool {
        let fd = socket(AF_INET, SOCK_STREAM, 0)
        guard fd >= 0 else { return true } // inability to inspect is not absence
        defer { close(fd) }
        var address = sockaddr_in()
        address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        address.sin_family = sa_family_t(AF_INET)
        address.sin_port = port.bigEndian
        address.sin_addr.s_addr = inet_addr("127.0.0.1")
        return withUnsafePointer(to: &address) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                connect(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) == 0
            }
        }
    }

    static func validate(_ config: WorkspaceServicesConfig) throws {
        let fm = FileManager.default
        let paths = [config.serverDirectory, config.worldDirectory, config.javaExecutable,
                     config.serverJar, config.repository, config.nodeExecutable]
        guard paths.allSatisfy({ $0.hasPrefix("/") }),
              fm.isExecutableFile(atPath: config.javaExecutable), fm.isExecutableFile(atPath: config.nodeExecutable),
              fm.fileExists(atPath: config.serverJar),
              fm.fileExists(atPath: config.worldDirectory + "/level.dat"),
              fm.fileExists(atPath: config.repository + "/examples/flightdeck/run.mjs"),
              Set([config.serverPort, config.adapterPort]).count == 2,
              config.serverPort != 0, config.adapterPort != 0 else {
            throw WorkspaceServiceError.refused("Select an installed server, existing world, Java, Node and CraftMax checkout. No disposable demo or world initialization is supported.")
        }
        // Read raw bytes: String(contentsOfFile:) silently drops a UTF-8 BOM that Java keeps in the first key.
        let propertyBytes = try Data(contentsOf: URL(fileURLWithPath: config.serverDirectory + "/server.properties"))
        guard propertyBytes.allSatisfy({ $0 == 0x0A || $0 == 0x0D || ($0 >= 0x20 && $0 < 0x7F) }),
              let properties = String(data: propertyBytes, encoding: .ascii) else {
            throw WorkspaceServiceError.refused("server.properties must be plain ASCII (no BOM or non-ASCII bytes); no files were changed.")
        }
        // Java Properties has many spellings (separators, escapes, continuations, \\f/CR line ends, Unicode
        // whitespace) that Paper honors differently from Foundation. Accept only a strict subset where the
        // effective value is exactly what is checked here; anything else is refused before launch.
        let refusal = WorkspaceServiceError.refused("server.properties must use plain ASCII key=value lines (no duplicates, escapes, continuations, padding, tabs or CR-only line ends); no files were changed.")
        var values: [String: String] = [:]
        let scalars = Array(properties.unicodeScalars)
        var lines: [[Unicode.Scalar]] = [[]]
        for (index, scalar) in scalars.enumerated() {
            if scalar == "\r" { guard index + 1 < scalars.count, scalars[index + 1] == "\n" else { throw refusal }; continue }
            if scalar == "\n" { lines.append([]) } else { lines[lines.count - 1].append(scalar) }
        }
        // Backslash only as the standard generated escapes (e.g. level-type=minecraft\:normal).
        func validValue(_ value: ArraySlice<Unicode.Scalar>) -> Bool {
            var iterator = value.makeIterator()
            while let scalar = iterator.next() {
                guard scalar.value >= 0x20 && scalar.value < 0x7F else { return false }
                if scalar == "\\" { guard let next = iterator.next(), ":=#!".unicodeScalars.contains(next) else { return false } }
            }
            return true
        }
        let keyScalars = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.-_")
        for line in lines where !line.isEmpty {
            if line[0] == "#" { continue } // comments run to LF; "!" comments are refused below as unknown syntax
            guard let equals = line.firstIndex(of: "="), equals > 0,
                  line[..<equals].allSatisfy({ keyScalars.contains($0) }),
                  validValue(line[(equals + 1)...]),
                  line.count == equals + 1 || (line[equals + 1] != " " && line[line.count - 1] != " ")
            else { throw refusal }
            let key = String(String.UnicodeScalarView(line[..<equals]))
            guard values[key] == nil else { throw refusal }
            values[key] = String(String.UnicodeScalarView(line[(equals + 1)...]))
        }
        // Deliberately support plain level-name only, not Java-properties escaping.
        guard let level = values["level-name"], !level.isEmpty, !level.contains("\\"),
              values["server-port"] == String(config.serverPort),
              values["server-ip"] == "127.0.0.1",
              URL(fileURLWithPath: config.serverDirectory).appendingPathComponent(level).standardizedFileURL.resolvingSymlinksInPath().path ==
                URL(fileURLWithPath: config.worldDirectory).standardizedFileURL.resolvingSymlinksInPath().path else {
            throw WorkspaceServiceError.refused("Persistent server properties must pin the selected existing world and loopback game port; no files were changed.")
        }
    }

    private func child(executable: String, arguments: [String], directory: String, label: String, environment: [String: String]) throws -> Process {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: executable)
        process.arguments = arguments
        process.currentDirectoryURL = URL(fileURLWithPath: directory)
        process.environment = environment
        let logDirectory = NSHomeDirectory() + "/Library/Logs/CraftMax"
        try FileManager.default.createDirectory(atPath: logDirectory, withIntermediateDirectories: true)
        let logPath = logDirectory + "/" + label + ".log"
        if !FileManager.default.fileExists(atPath: logPath) { FileManager.default.createFile(atPath: logPath, contents: nil, attributes: [.posixPermissions: 0o600]) }
        let log = try FileHandle(forWritingTo: URL(fileURLWithPath: logPath))
        try log.seekToEnd(); logs.append(log)
        process.standardOutput = log; process.standardError = log
        process.terminationHandler = { [weak self] _ in
            DispatchQueue.main.async { [weak self] in
                guard let self = self, !self.stopping else { return }
                self.didExit?("\(label) exited. No commands replayed; inspect ~/Library/Logs/CraftMax then Retry.")
            }
        }
        return process
    }

    func start(_ config: WorkspaceServicesConfig, origin: URL, environment: [String: String] = ProcessInfo.processInfo.environment) throws {
        guard !stopping else { throw WorkspaceServiceError.refused("Shutdown in progress") }
        if didStart { return } // a failed/uncertain session is never implicitly relaunched
        try Self.validate(config)
        guard let daemonExecutable = config.daemonExecutable, let daemonState = config.daemonStateDirectory,
              let daemonPort = config.daemonPort, daemonPort > 0,
              daemonExecutable.hasPrefix("/"), daemonState.hasPrefix("/"),
              FileManager.default.isExecutableFile(atPath: daemonExecutable),
              FileManager.default.fileExists(atPath: daemonState + "/runtime.wal") else {
            throw WorkspaceServiceError.refused("Select the installed resident daemon and an explicitly initialized existing state directory; CraftMax never bootstraps or replaces runtime state.")
        }
        let deckPort = UInt16(origin.port ?? 80)
        guard Set([config.serverPort, config.adapterPort, deckPort, daemonPort]).count == 4,
              !Self.listening(daemonPort),
              !Self.listening(config.serverPort), !Self.listening(config.adapterPort), !Self.listening(deckPort) else {
            throw WorkspaceServiceError.refused("A configured server/adapter/Deck port is occupied. Reconnect requires verified identity; unknown listeners are left untouched. Start missing components through the installed session, then Retry.")
        }
        // Minecraft's own session.lock remains the final exclusion for the save.
        let server = try child(executable: config.javaExecutable, arguments: ["-jar", config.serverJar, "nogui"], directory: config.serverDirectory, label: "server", environment: environment)
        let input = Pipe(); server.standardInput = input
        try server.run()
        self.server = server; console = input; didStart = true
        launchRuntime = { [weak self] in
        guard let self = self, !self.stopping, Self.listening(config.adapterPort) else { return }
        self.launchRuntime = nil
        var env = environment
        env["COMMAND_DECK_PORT"] = String(deckPort)
        env["COGLET_DAEMON_URL"] = "http://127.0.0.1:\(daemonPort)"
        env["CRAFTMAX_FABRIC_URL"] = environment["ADAPTER_URL"]
        // The resident daemon owns the only Fabric connection, never the UI.
        let daemon = try self.child(executable: daemonExecutable, arguments: ["--daemon", daemonState, "127.0.0.1:\(daemonPort)"], directory: config.repository, label: "runtime", environment: env)
        try daemon.run(); self.daemon = daemon
        let deck = try self.child(executable: config.nodeExecutable, arguments: ["examples/flightdeck/run.mjs"], directory: config.repository, label: "flightdeck", environment: env)
        try deck.run(); self.deck = deck
        }
    }

    // Only live Process children are addressed, never persisted numeric PIDs.
    // Vanilla `stop` saves the world. No timeout force-kill or foreign RCON.
    func shutdown(completion: @escaping () -> Void) {
        guard !stopping else { return }
        stopping = true
        if let deck = deck, deck.isRunning { deck.terminate() }
        if let daemon = daemon, daemon.isRunning { daemon.terminate() }
        if let server = server, server.isRunning {
            try? console?.fileHandleForWriting.write(contentsOf: Data("save-all flush\nstop\n".utf8))
        }
        DispatchQueue.global().async { [self] in
            deck?.waitUntilExit(); daemon?.waitUntilExit(); server?.waitUntilExit()
            for log in logs { try? log.close() }
            DispatchQueue.main.async(execute: completion)
        }
    }
}
