#!/usr/bin/env bash
# Local verifier entry point only; no model, scene bootstrap or scorer logic.
set -euo pipefail
ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
exec node "$ROOT/verify.mjs" "${1:-/logs/verifier/haul-count.json}" "${2:-/logs/verifier}" "${@:3}"
