#!/usr/bin/env bash
set -euo pipefail
# Harness-owned input, never implicitly discovered in agent output or the cwd.
: "${CRAFTMAX_HARBOR_OBSERVATION:?Select an independent saved observation file}"
root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../../../.." && pwd)"
exec node "$root/evals/harbor/reward.mjs" \
  --observation "$CRAFTMAX_HARBOR_OBSERVATION" \
  --output "${CRAFTMAX_HARBOR_REWARD:-/logs/verifier/reward.json}"
