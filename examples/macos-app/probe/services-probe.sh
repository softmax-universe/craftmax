#!/bin/bash
# Native child-process lifecycle proof; fixtures are not a Minecraft acceptance run.
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d "${TMPDIR:-/tmp}/craftmax-services.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
cat > "$work/main.swift" <<'SWIFT'
import Foundation
import Darwin
let root = CommandLine.arguments[1]
let fm = FileManager.default
func put(_ path: String, _ text: String) throws { try Data(text.utf8).write(to: URL(fileURLWithPath: path)) }
try fm.createDirectory(atPath: root + "/world", withIntermediateDirectories: true)
try fm.createDirectory(atPath: root + "/examples/flightdeck", withIntermediateDirectories: true)
try put(root + "/world/level.dat", "existing-world-marker")
try put(root + "/examples/flightdeck/run.mjs", "fixture")
try put(root + "/server.jar", "fixture")
try put(root + "/runtime.wal", "fixture")
try put(root + "/server.properties", "level-name=world\nserver-ip=127.0.0.1\nserver-port=25981\n")
// Executable fixtures record real console shutdown and a real SIGTERM handler.
try put(root + "/java", "#!/bin/bash\nwhile IFS= read -r line; do printf '%s\\n' \"$line\" >> console; [[ $line != stop ]] || exit 0; done\n")
try put(root + "/node", "#!/bin/bash\ntrap 'printf stopped > deck-stopped; exit 0' TERM\nwhile true; do sleep 0.1; done\n")
for executable in ["java", "node"] { try fm.setAttributes([.posixPermissions: 0o700], ofItemAtPath: root + "/" + executable) }
let config = WorkspaceServicesConfig(serverDirectory: root, worldDirectory: root + "/world", javaExecutable: root + "/java", serverJar: root + "/server.jar", serverPort: 25981, adapterPort: 25982, repository: root, nodeExecutable: root + "/node", daemonExecutable: root + "/node", daemonStateDirectory: root, daemonPort: 25984)
try WorkspaceServices.validate(config)
try put(root + "/server.properties", "level-name=wrong-world\nserver-ip=127.0.0.1\nserver-port=25981\n")
do { try WorkspaceServices.validate(config); fatalError("wrong world accepted") } catch { }
// Java Properties lets a later ":"/whitespace entry override level-name; ambiguous syntax is refused.
try put(root + "/server.properties", "\u{FEFF}level-name=world\nserver-ip=127.0.0.1\nserver-port=25981\n")
do { try WorkspaceServices.validate(config); fatalError("BOM accepted") } catch { }
for hostile in ["level-name=world\nlevel-name:other\nserver-ip=127.0.0.1\nserver-port=25981\n",
                "level-name=world\nlevel-name other\nserver-ip=127.0.0.1\nserver-port=25981\n",
                "level-name=world\nlevel-name=other\nserver-ip=127.0.0.1\nserver-port=25981\n",
                "level-name=world\nmotd=a\\\nserver-ip=127.0.0.1\nserver-port=25981\n",
                "#c\u{0C}server-ip=127.0.0.1\nlevel-name=world\nserver-port=25981\n",
                "level-name=world \nserver-ip=127.0.0.1\nserver-port=25981\n",
                "level-name= world\nserver-ip=127.0.0.1\nserver-port=25981\n",
                "level-name=world\n\u{00A0}server-ip=127.0.0.1\nserver-port=25981\n",
                "level-name=world\nmotd=\\uZZZZ\nserver-ip=127.0.0.1\nserver-port=25981\n",
                "level-name=world\rserver-ip=127.0.0.1\nserver-port=25981\n",
                "level-name=world\n\tmotd=a\nserver-ip=127.0.0.1\nserver-port=25981\n",
                "level-name=world\n!comment\nserver-ip=127.0.0.1\nserver-port=25981\n"] {
    try put(root + "/server.properties", hostile)
    do { try WorkspaceServices.validate(config); fatalError("ambiguous properties accepted") } catch { }
}
try put(root + "/server.properties", "level-name=world\nserver-ip=127.0.0.1\nserver-port=25981\n")
try put(root + "/server.properties", "#Minecraft server properties\r\nmotd=A Minecraft Server\r\nresource-pack-prompt=\r\nlevel-type=minecraft\\:normal\r\nlevel-name=world\r\nserver-ip=127.0.0.1\r\nserver-port=25981\r\n")
try WorkspaceServices.validate(config)
try put(root + "/server.properties", "level-name=world\nserver-ip=127.0.0.1\nserver-port=25981\n")
// A foreign listening process refuses the entire launch, even if no adapter exists.
let fd = socket(AF_INET, SOCK_STREAM, 0)
var address = sockaddr_in(); address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
address.sin_family = sa_family_t(AF_INET); address.sin_port = UInt16(25981).bigEndian
address.sin_addr.s_addr = inet_addr("127.0.0.1")
let bound = withUnsafePointer(to: &address) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) } }
precondition(bound == 0 && listen(fd, 2) == 0)
let services = WorkspaceServices()
do { try services.start(config, origin: URL(string:"http://127.0.0.1:25983")!); fatalError("occupied port accepted") } catch { }
precondition(!services.didStart && services.server == nil)
close(fd)
try services.start(config, origin: URL(string:"http://127.0.0.1:25983")!)
let first = services.server!.processIdentifier
try services.start(config, origin: URL(string:"http://127.0.0.1:25983")!)
precondition(services.server!.processIdentifier == first)
// Port availability schedules the single runtime launch; it is never Ready.
address.sin_port = UInt16(25982).bigEndian
let adapter = socket(AF_INET, SOCK_STREAM, 0)
let adapterBound = withUnsafePointer(to: &address) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(adapter, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) } }
precondition(adapterBound == 0 && listen(adapter, 2) == 0)
try services.advanceStartup()
try services.advanceStartup()
close(adapter)
// Let the fixture install its signal handler before graceful shutdown.
Thread.sleep(forTimeInterval: 0.3)
services.shutdown {
    precondition(!services.server!.isRunning && !services.deck!.isRunning)
    precondition((try? String(contentsOfFile: root + "/console", encoding:.utf8)) == "save-all flush\nstop\n")
    precondition(fm.fileExists(atPath: root + "/deck-stopped"))
    precondition((try? String(contentsOfFile: root + "/world/level.dat", encoding:.utf8)) == "existing-world-marker")
    print("SERVICES PROBE PASS: occupied port refused, world pin checked, duplicate start suppressed, owned children saved/stopped, level.dat unchanged")
    exit(0)
}
dispatchMain()
SWIFT
swiftc "$work/main.swift" Services.swift -o "$work/probe"
"$work/probe" "$work"
