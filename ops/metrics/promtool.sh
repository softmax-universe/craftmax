#!/usr/bin/env bash
set -euo pipefail
# Pinned upstream tool, downloaded only into the owned cache, never the repository.
version=3.5.0
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) platform=linux-amd64; hash=e811827af26d822afb09a4f28314f61b618b12cff5369835a67f674d8b46f39a ;;
  Darwin-arm64) platform=darwin-arm64; hash=c17bc2c992f0b5515eebe2b4ccd626214f8e309a0fe6ec40ed13c42ec13d05fb ;;
  *) echo 'Unsupported tool platform; use Linux x86_64 or macOS arm64' >&2; exit 2 ;;
esac
cache="${CRAFTMAX_METRICS_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/craftmax/metrics}"
archive="prometheus-$version.$platform.tar.gz"
root="$cache/prometheus-$version.$platform"
mkdir -p "$cache"
if [[ ! -x "$root/promtool" ]]; then
  stage=$(mktemp -d "$cache/stage.XXXXXX")
  part="$stage/download.tar.gz"
  trap 'rm -rf "$stage"' EXIT
  curl --fail --location --silent --show-error "https://github.com/prometheus/prometheus/releases/download/v$version/$archive" -o "$part"
  python3 -c 'import hashlib,sys; assert hashlib.sha256(open(sys.argv[1],"rb").read()).hexdigest()==sys.argv[2],"Prometheus checksum mismatch"' "$part" "$hash"
  tar -xzf "$part" -C "$stage"
  # Publish only a complete directory. Concurrent cold callers must never
  # overwrite an executable which another caller has already started.
  python3 -c '
import errno, os, sys
try:
    os.rename(sys.argv[1], sys.argv[2])
except OSError as e:
    if e.errno not in (errno.EEXIST, errno.ENOTEMPTY) or not os.access(os.path.join(sys.argv[2], "promtool"), os.X_OK):
        raise
' "$stage/prometheus-$version.$platform" "$root"
  rm -rf "$stage"
  trap - EXIT
fi
exec "$root/promtool" "$@"
