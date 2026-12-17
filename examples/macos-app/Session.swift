import Foundation

// Reconnect-only milestone: no server launch, world initialization, or process termination.
struct WorkspaceConfig: Decodable {
    let origin: URL
    let owner: String
    let body: String?
    let world: String
    let adapterUrl: String
    let tokenFingerprint: String
    let version: String
    let minecraftPid: Int32?
    let minecraftExecutablePath: String?
    let minecraftLaunchTime: Double?
    let launcherBundleId: String?
    let services: WorkspaceServicesConfig?

    static func load() throws -> WorkspaceConfig {
        let path = ProcessInfo.processInfo.environment["CRAFTMAX_WORKSPACE_CONFIG"]
            ?? NSHomeDirectory() + "/Library/Application Support/CraftMax/workspace.json"
        let config = try JSONDecoder().decode(WorkspaceConfig.self, from: Data(contentsOf: URL(fileURLWithPath: path)))
        guard config.origin.scheme == "http", ["127.0.0.1", "localhost", "[::1]", "::1"].contains(config.origin.host ?? ""),
              config.origin.user == nil, config.origin.password == nil, config.origin.query == nil,
              config.origin.fragment == nil, config.origin.path.isEmpty,
              !config.owner.isEmpty, !config.world.isEmpty, !config.adapterUrl.isEmpty,
              config.tokenFingerprint.count == 64, config.version == "0.1" else {
            throw NSError(domain: "CraftMax", code: 1, userInfo: [NSLocalizedDescriptionKey: "Invalid workspace identity or loopback origin"])
        }
        return config
    }
    func matches(_ value: [String: Any]) -> Bool {
        let observed = value["observed"] as? [String: Any] ?? [:]
        return observed["world"] as? String == world && observed["version"] as? String == version &&
            !(observed["session"] as? String ?? "").isEmpty &&
            value["owner"] as? String == owner && value["world"] as? String == world &&
            value["adapterUrl"] as? String == adapterUrl && value["tokenFingerprint"] as? String == tokenFingerprint &&
            value["version"] as? String == version
    }
}
