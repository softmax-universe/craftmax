#!/usr/bin/env bash
# Local evidence only; scorer and atomic publication live in verify.mjs.
set -euo pipefail
HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)"
exec node "$HERE/verify.mjs" "$@"
