#!/usr/bin/env bash
set -euo pipefail
here="$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
exec node "$here/verify.mjs" "${1:-/logs/observations/mine-full-hand.json}" "${2:-/logs/verifier}"
