#!/usr/bin/env bash
set -euo pipefail
: "${CRAFTMAX_FOLLOW_STATIONARY_EVIDENCE:?Select a trusted complete saved capture}"
: "${CRAFTMAX_FOLLOW_STATIONARY_RUN_ID:?Select the trusted capture run}"
: "${CRAFTMAX_FOLLOW_STATIONARY_WORLD_ID:?Select the trusted capture world}"
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
exec node "$here/verify.mjs" \
  --evidence "$CRAFTMAX_FOLLOW_STATIONARY_EVIDENCE" \
  --output "${CRAFTMAX_FOLLOW_STATIONARY_REWARD:-/logs/verifier/reward.json}" \
  --run-id "$CRAFTMAX_FOLLOW_STATIONARY_RUN_ID" --world-id "$CRAFTMAX_FOLLOW_STATIONARY_WORLD_ID"
