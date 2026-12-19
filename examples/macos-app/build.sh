#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
[[ "$(uname -s)" == Darwin ]] || { printf '%s\n' 'macOS required' >&2; exit 1; }
out="${CRAFTMAX_APP_OUTPUT:-$PWD/build}"
mkdir -p "$out/CraftMax.app/Contents/MacOS"
cp Info.plist "$out/CraftMax.app/Contents/Info.plist"
# Swift requires the top-level entrypoint to be named main.swift with multiple sources.
tmp=$(mktemp -d "${TMPDIR:-/tmp}/craftmax-app.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
cp App.swift "$tmp/main.swift"
swiftc "$tmp/main.swift" Layout.swift Session.swift SingleInstance.swift ProcessIdentity.swift Admission.swift Services.swift -o "$out/CraftMax.app/Contents/MacOS/CraftMax" \
  -framework AppKit -framework WebKit -framework ApplicationServices
codesign --force --sign - "$out/CraftMax.app"
"$out/CraftMax.app/Contents/MacOS/CraftMax" --check
printf '%s\n' "$out/CraftMax.app"
