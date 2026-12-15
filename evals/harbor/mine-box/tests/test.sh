#!/usr/bin/env bash
set -euo pipefail
: "${CRAFTMAX_MINE_EVIDENCE:?Select a trusted complete saved capture}"
: "${CRAFTMAX_MINE_RUN_ID:?Select the trusted capture run}"
: "${CRAFTMAX_MINE_WORLD_ID:?Select the trusted capture world}"
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
exec node "$here/verify.mjs" \
  --evidence "$CRAFTMAX_MINE_EVIDENCE" \
  --output "${CRAFTMAX_MINE_REWARD:-/logs/verifier/reward.json}" \
  --run-id "$CRAFTMAX_MINE_RUN_ID" --world-id "$CRAFTMAX_MINE_WORLD_ID"
