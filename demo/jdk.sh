#!/usr/bin/env bash
# Print the path of a Java 21 binary, downloading a pinned Temurin JDK into the cache if needed.
#
#   demo/jdk.sh          print JAVA (the java binary); exit 1 with a message on failure
#   demo/jdk.sh home     print JAVA_HOME instead
#
# Uses java from PATH (or $JAVA) when it is Java 21 exactly: Gradle 8.14 can't run on 25, which some CI images have. Otherwise downloads Temurin 21 once,
# checks it against the checksum Adoptium publishes, and unpacks it under ~/.cache/craftmax/jdk.
set -euo pipefail

WHAT="${1:-java}"
CACHE="${XDG_CACHE_HOME:-$HOME/.cache}/craftmax/jdk"
VERSION="21.0.13.1_2"
TAG="jdk-21.0.13.1%2B2"

major() { "$1" -XshowSettings:properties -version 2>&1 | awk -F'= ' '/java.specification.version/ {print $2; exit}'; }
emit() {  # $1 = java binary
  if [ "$WHAT" = home ]; then (cd "$(dirname "$1")/.." && pwd); else echo "$1"; fi
}

for cand in "${JAVA:-}" "$(command -v java || true)"; do
  [ -n "$cand" ] && [ -x "$cand" ] || continue
  m="$(major "$cand" || true)"
  [ "$m" = 21 ] && { emit "$(readlink -f "$cand" 2>/dev/null || echo "$cand")"; exit 0; }
done

case "$(uname -s)-$(uname -m)" in
  Linux-x86_64)  PKG="OpenJDK21U-jdk_x64_linux_hotspot_$VERSION.tar.gz";     SHA="bb8a93f9ae6e7a693b2b721e85dbeff26ae1a77447985a8d7afcdd9c7cf6222e" ;;
  Linux-aarch64) PKG="OpenJDK21U-jdk_aarch64_linux_hotspot_$VERSION.tar.gz"; SHA="8c72816a6b308842d5ed1f13e5826b69c567da4784f7238d7e800efa71fe54b1" ;;
  Darwin-arm64)  PKG="OpenJDK21U-jdk_aarch64_mac_hotspot_$VERSION.tar.gz";   SHA="48067f2b7c958ed104a9d8a5749be7d25220b0a356b4d2d1bcfaab3e16ad0b14" ;;
  Darwin-x86_64) PKG="OpenJDK21U-jdk_x64_mac_hotspot_$VERSION.tar.gz";       SHA="1b5eff1741bb83d32e2e19aade71452bb42e40f047c01d3e178d438304c9a26d" ;;
  *) echo "jdk.sh: no pinned JDK for $(uname -s)-$(uname -m); install Java 21 and set JAVA" >&2; exit 1 ;;
esac

DEST="$CACHE/$VERSION"
find_java() { find "$DEST" -path '*/bin/java' -type f 2>/dev/null | head -1; }
if [ -z "$(find_java)" ]; then
  mkdir -p "$CACHE"
  echo "jdk.sh: downloading $PKG" >&2
  curl -fsSL -o "$CACHE/$PKG.part" "https://github.com/adoptium/temurin21-binaries/releases/download/$TAG/$PKG" \
    || { echo "jdk.sh: download of $PKG failed" >&2; exit 1; }
  got="$(if command -v sha256sum >/dev/null; then sha256sum "$CACHE/$PKG.part"; else shasum -a 256 "$CACHE/$PKG.part"; fi | cut -d' ' -f1)"
  [ "$got" = "$SHA" ] || { rm -f "$CACHE/$PKG.part"; echo "jdk.sh: checksum mismatch for $PKG" >&2; exit 1; }
  rm -rf "$DEST.tmp" && mkdir -p "$DEST.tmp"
  tar -xzf "$CACHE/$PKG.part" -C "$DEST.tmp"
  rm -f "$CACHE/$PKG.part"
  rm -rf "$DEST" && mv "$DEST.tmp" "$DEST"
fi
emit "$(find_java)"
