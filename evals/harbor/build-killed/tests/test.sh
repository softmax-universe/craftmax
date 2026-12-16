#!/usr/bin/env bash
set -euo pipefail
HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
# Observation must be provisioned by the trusted harness, outside agent control.
exec node "$HERE/../verify.mjs" "${1:-/logs/observations/build-killed.json}" --reward-dir "${2:-/logs/verifier}"
