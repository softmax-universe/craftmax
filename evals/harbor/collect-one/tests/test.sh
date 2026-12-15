#!/usr/bin/env bash
# Owned disposable host only. No shell scorer or caller-supplied observations.
set -euo pipefail
HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
exec node "$HERE/../verifier.mjs" "${CRAFTMAX_COLLECT_ONE_OUTPUT_DIR:-/logs/verifier}"
