#!/bin/bash
# Build CraftMax.app (Flightdeck beside Minecraft, with push-to-talk). Installs nothing.
set -euo pipefail
cd "$(dirname "$0")"
[[ "$(uname -s)" == Darwin ]] || { printf '%s\n' 'macOS required' >&2; exit 1; }
app="${CRAFTMAX_APP_OUTPUT:-$PWD/build}/CraftMax.app"
tmp=$(mktemp -d "${TMPDIR:-/tmp}/craftmax-flightdeck.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$app/Contents/"{MacOS,Helpers,Resources} "$tmp/AppIcon.iconset"
cp Info.plist "$app/Contents/Info.plist"
cp status.html ensure_stack.py "$app/Contents/Resources/"
swiftc main.swift -o "$app/Contents/MacOS/CraftMax" -framework Cocoa -framework WebKit -framework ApplicationServices &
main=$!
swiftc ../macos-ptt/native.swift -o "$app/Contents/Helpers/craftmax-ptt" \
  -framework AppKit -framework AVFoundation -framework CoreGraphics -framework Speech \
  -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker ../macos-ptt/Info.plist &
ptt=$!
swiftc render-icon.swift -o "$tmp/render-icon"
wait "$main"; wait "$ptt"
"$tmp/render-icon" "$tmp/icon.png" >/dev/null
for size in 16 32 128 256 512; do
  sips -z $size $size "$tmp/icon.png" --out "$tmp/AppIcon.iconset/icon_${size}x${size}.png" >/dev/null
  sips -z $((size * 2)) $((size * 2)) "$tmp/icon.png" --out "$tmp/AppIcon.iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$tmp/AppIcon.iconset" -o "$app/Contents/Resources/AppIcon.icns"
codesign --force --sign "${CRAFTMAX_CODESIGN_IDENTITY:--}" "$app/Contents/Helpers/craftmax-ptt"
codesign --force --sign "${CRAFTMAX_CODESIGN_IDENTITY:--}" "$app"
"$app/Contents/Helpers/craftmax-ptt" --check
"$app/Contents/MacOS/CraftMax" --check
printf '%s\n' "$app"
