#!/usr/bin/env bash
set -euo pipefail
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
# Harbor injects this script at /tests/test.sh; local invocation stays repo-relative.
if [[ ! -f "$here/verify.mjs" ]]; then
  here=/opt/craftmax/evals/harbor/collect-killed
fi
# This fixed path must be supplied by the trusted evaluator, not the helper.
exec node "$here/verify.mjs" /logs/observed/collect-killed.json /logs/verifier/reward.json --harbor
