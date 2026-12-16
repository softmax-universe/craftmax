#!/usr/bin/env bash
set -euo pipefail
TASK_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
exec node "$TASK_DIR/verify.mjs" \
  --input "${CRAFTMAX_FOLLOW_OBSERVATION:-/logs/observer/follow-killed.json}" \
  --output "${CRAFTMAX_REWARD_PATH:-/logs/verifier/reward.json}"
