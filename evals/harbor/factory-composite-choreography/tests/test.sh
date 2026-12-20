#!/usr/bin/env bash
set -euo pipefail
: "${CRAFTMAX_CURRICULUM_SCORECARD:?Set CRAFTMAX_CURRICULUM_SCORECARD to a trusted observer scorecard.json}"
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
exec node "$here/../_shared/score-curriculum-episode.mjs" \
  --episode "factory-composite-choreography" \
  --scorecard "$CRAFTMAX_CURRICULUM_SCORECARD" \
  --output-dir "${HARBOR_VERIFIER_LOG_DIR:-/logs/verifier}"
