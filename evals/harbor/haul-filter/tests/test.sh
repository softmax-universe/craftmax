#!/usr/bin/env bash
set -euo pipefail
# Output directory must already exist. This wrapper contains no scoring logic.
exec node "$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)/test/verify.mjs" "$@"
