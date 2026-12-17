#!/bin/bash
# Executes production Swift identity predicates; no GUI or TCC use.
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d "${TMPDIR:-/tmp}/craftmax-identity.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
cat > "$work/main.swift" <<'SWIFT'
import Foundation
func matches(_ path: String?, _ start: Double?, _ actualPath: String?, _ actualStart: Double?) -> Bool {
    MinecraftProcessIdentity.matches(expectedPath: path, expectedStart: start, actualPath: actualPath, actualStart: actualStart)
}
precondition(matches("/jdk/bin/java", 100, "/jdk/bin/java", 100))
precondition(!matches("/jdk/bin/java", 100, "/jdk/bin/java", 101), "reused PID")
precondition(!matches("/jdk/bin/java", 100, "/other/bin/java", 100), "same basename")
precondition(!matches(nil, 100, "/jdk/bin/java", 100))
precondition(!matches("/jdk/bin/java", nil, "/jdk/bin/java", 100))
precondition(!matches("java", 100, "java", 100))
precondition(!matches("/jdk/bin/java", .nan, "/jdk/bin/java", .nan))
precondition(!matches("/jdk/bin/java", 100, "/jdk/bin/java", nil))
precondition(MinecraftProcessIdentity.gameWindow(title: "Minecraft 1.21.8"))
precondition(MinecraftProcessIdentity.gameWindow(title: "Minecraft* 1.21.8"))
precondition(!MinecraftProcessIdentity.gameWindow(title: "Java Settings"))
precondition(!MinecraftProcessIdentity.gameWindow(title: "Not Minecraft"))
let home = "/Users/example"
let runtime = home + "/Library/Application Support/minecraft/runtime/java-runtime-epsilon/mac-os-arm64/java-runtime-epsilon/jre.bundle/Contents/Home/bin/java"
precondition(MinecraftProcessIdentity.supportedRuntime(path: runtime, home: home))
precondition(!MinecraftProcessIdentity.supportedRuntime(path: "/opt/jdk/bin/java", home: home))
precondition(!MinecraftProcessIdentity.supportedRuntime(path: runtime, home: "/Users/other"))
precondition(!MinecraftProcessIdentity.supportedRuntime(path: home + "/Library/Application Support/minecraft/runtime/../fake/jre.bundle/Contents/Home/bin/java", home: home))
print("IDENTITY PROBE PASS: incarnation/path/window guards (16 assertions)")
SWIFT
swiftc "$work/main.swift" ProcessIdentity.swift -o "$work/probe"
"$work/probe"
