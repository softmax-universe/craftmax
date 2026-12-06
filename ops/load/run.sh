#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
if [[ "$*" == "--scenario alerts" ]]; then
  exec node --test ops/metrics/*.test.mjs
fi
exec node ops/load/fleet.mjs "$@"
