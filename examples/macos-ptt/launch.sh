#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
[[ "$(uname -s)" == Darwin ]] || { printf '%s\n' 'macOS required' >&2; exit 1; }
command -v swiftc >/dev/null || { printf '%s\n' 'Install Xcode Command Line Tools: xcode-select --install' >&2; exit 1; }
command -v node >/dev/null || { printf '%s\n' 'Install Node.js 22 or newer' >&2; exit 1; }
node -e 'if(Number(process.versions.node.split(".")[0])<22)process.exit(1)'
build=$(mktemp -d "${TMPDIR:-/tmp}/craftmax-ptt-build.XXXXXXXX")
child=''
cleanup() {
  if [[ -n "$child" ]]; then
    # Signal our bash job, never an unchecked PID read from a stale lock file.
    kill -TERM %1 2>/dev/null || true
    for unused in {1..80}; do
      case " $(jobs -pr) " in *" $child "*) ;; *) break ;; esac
      sleep 0.1
    done
    kill -KILL %1 2>/dev/null || true
    wait "$child" 2>/dev/null || true
  fi
  rm -rf "$build"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP
swiftc native.swift -o "$build/craftmax-ptt" -framework AppKit -framework AVFoundation -framework CoreGraphics -framework Speech \
  -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker Info.plist
if [[ "${1:-}" == --check ]]; then
  "$build/craftmax-ptt" --check
  CRAFTMAX_PTT_CHECK_NATIVE="$build/craftmax-ptt" node --test test/native-pipe.test.mjs
  exit
fi
export CRAFTMAX_PTT_NATIVE="$build/craftmax-ptt"
# --check deliberately bypasses the production instance lock and takeover.
node instance.mjs &
child=$!
status=0
wait "$child" || status=$?
child=''
exit "$status"
