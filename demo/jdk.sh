#!/usr/bin/env bash
# Print a Java binary, downloading a checksum-pinned Temurin JDK if needed.
#
#   demo/jdk.sh          print JAVA (the java binary); exit 1 with a message on failure
#   demo/jdk.sh home     print JAVA_HOME instead
#   demo/jdk.sh --major 25 home   opt into Java 25 (default remains 21)
#
# Uses java from PATH (or $JAVA) when it is Java 21 exactly: Gradle 8.14 can't run on 25, which some CI images have. Otherwise downloads Temurin 21 once,
# checks it against the checksum Adoptium publishes, and unpacks it under ~/.cache/craftmax/jdk.
set -euo pipefail

MAJOR=21
if [ "${1:-}" = --major ]; then
  [ "$#" -ge 2 ] || { echo 'jdk.sh: --major requires 21 or 25' >&2; exit 2; }
  MAJOR="$2"; shift 2
fi
case "$MAJOR" in 21|25) ;; *) echo 'jdk.sh: --major must be 21 or 25' >&2; exit 2 ;; esac
WHAT="${1:-java}"
[ "$#" -le 1 ] && { [ "$WHAT" = java ] || [ "$WHAT" = home ]; } \
  || { echo 'usage: jdk.sh [--major 21|25] [java|home]' >&2; exit 2; }
CACHE="${XDG_CACHE_HOME:-$HOME/.cache}/craftmax/jdk"
VERSION="21.0.13.1_2"
TAG="jdk-21.0.13.1%2B2"
if [ "$MAJOR" = 25 ]; then VERSION="25.0.5.1_2"; TAG="jdk-25.0.5.1%2B2"; fi

major() { "$1" -XshowSettings:properties -version 2>&1 | awk -F'= ' '/java.specification.version/ {print $2; exit}'; }
is_jdk() {
  local compiler="$(dirname "$1")/javac"
  [ -x "$compiler" ] && "$compiler" -version 2>&1 | awk -v major="$MAJOR" '$1 == "javac" && ($2 == major || index($2, major ".") == 1) {ok=1} END {exit !ok}'
}
emit() {  # $1 = java binary
  if [ "$WHAT" = home ]; then (cd "$(dirname "$1")/.." && pwd); else echo "$1"; fi
}

for cand in "${JAVA:-}" "$(command -v java || true)"; do
  [ -n "$cand" ] && [ -x "$cand" ] || continue
  m="$(major "$cand" || true)"
  resolved="$(readlink -f "$cand" 2>/dev/null || echo "$cand")"
  [ "$m" = "$MAJOR" ] && is_jdk "$resolved" && { emit "$resolved"; exit 0; }
done

case "$(uname -s)-$(uname -m)" in
  Linux-x86_64)  PKG="OpenJDK21U-jdk_x64_linux_hotspot_$VERSION.tar.gz";     SHA="bb8a93f9ae6e7a693b2b721e85dbeff26ae1a77447985a8d7afcdd9c7cf6222e" ;;
  Linux-aarch64) PKG="OpenJDK21U-jdk_aarch64_linux_hotspot_$VERSION.tar.gz"; SHA="8c72816a6b308842d5ed1f13e5826b69c567da4784f7238d7e800efa71fe54b1" ;;
  Darwin-arm64)  PKG="OpenJDK21U-jdk_aarch64_mac_hotspot_$VERSION.tar.gz";   SHA="48067f2b7c958ed104a9d8a5749be7d25220b0a356b4d2d1bcfaab3e16ad0b14" ;;
  Darwin-x86_64) PKG="OpenJDK21U-jdk_x64_mac_hotspot_$VERSION.tar.gz";       SHA="1b5eff1741bb83d32e2e19aade71452bb42e40f047c01d3e178d438304c9a26d" ;;
  *) echo "jdk.sh: no pinned JDK for $(uname -s)-$(uname -m); install Java $MAJOR and set JAVA" >&2; exit 1 ;;
esac

if [ "$MAJOR" = 25 ]; then
  case "$(uname -s)-$(uname -m)" in
    Linux-x86_64) PKG="OpenJDK25U-jdk_x64_linux_hotspot_$VERSION.tar.gz"; SHA="760f91b22c3efc9bd1b64ff950598231be82928cc807e30691a0e7a2995a62c0" ;;
    Linux-aarch64) PKG="OpenJDK25U-jdk_aarch64_linux_hotspot_$VERSION.tar.gz"; SHA="c37879e0d08eeb1baa69fcbb7758cd455b7b1c0ceab1e2a136ccb1713c530984" ;;
    Darwin-x86_64) PKG="OpenJDK25U-jdk_x64_mac_hotspot_$VERSION.tar.gz"; SHA="b4b96fb7b9babd1b4faab1238e1835d0d7dd77b0690d220643c749a9ac00db36" ;;
    Darwin-arm64) PKG="OpenJDK25U-jdk_aarch64_mac_hotspot_$VERSION.tar.gz"; SHA="248353ea41be39d5d2c1c67c7ce0ae4d1668966aacd0c5308464bc1be42f677b" ;;
  esac
fi

DEST="$CACHE/$VERSION"
find_java() { find "$DEST" -path '*/bin/java' -type f 2>/dev/null | head -1; }
if [ -z "$(find_java)" ]; then
  mkdir -p "$CACHE"
  echo "jdk.sh: downloading $PKG" >&2
  curl -fsSL -o "$CACHE/$PKG.part" "https://github.com/adoptium/temurin$MAJOR-binaries/releases/download/$TAG/$PKG" \
    || { echo "jdk.sh: download of $PKG failed" >&2; exit 1; }
  got="$(if command -v sha256sum >/dev/null; then sha256sum "$CACHE/$PKG.part"; else shasum -a 256 "$CACHE/$PKG.part"; fi | cut -d' ' -f1)"
  [ "$got" = "$SHA" ] || { rm -f "$CACHE/$PKG.part"; echo "jdk.sh: checksum mismatch for $PKG" >&2; exit 1; }
  rm -rf "$DEST.tmp" && mkdir -p "$DEST.tmp"
  tar -xzf "$CACHE/$PKG.part" -C "$DEST.tmp"
  rm -f "$CACHE/$PKG.part"
  rm -rf "$DEST" && mv "$DEST.tmp" "$DEST"
fi
java="$(find_java)"
is_jdk "$java" || { echo "jdk.sh: cached Java $MAJOR has no usable compiler" >&2; exit 1; }
emit "$java"
