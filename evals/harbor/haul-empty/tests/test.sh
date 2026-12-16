#!/usr/bin/env bash
# No scoring in shell: the bounded adapter imports the shipped job scorer.
set -euo pipefail
HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
exec node "$HERE/verify.mjs" "$@"
