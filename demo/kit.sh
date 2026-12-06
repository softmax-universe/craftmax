#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# Default is source-only packaging; qualification needs Docker and is explicit.
if [ "${1:-}" = --selftest ]; then
  shift
  exec bash "$ROOT/demo/kit-selftest.sh" "$@"
fi
exec node "$ROOT/driver/kit/build.mjs" "${1:-$ROOT/dist}"
