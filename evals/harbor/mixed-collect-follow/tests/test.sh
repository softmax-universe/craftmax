#!/usr/bin/env bash
set -euo pipefail
HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
# Host must mount/provision independent evidence and an existing verifier dir.
exec node "$HERE/../verify.mjs" "${CRAFTMAX_HARBOR_EVIDENCE:?independent evidence file required}" "${CRAFTMAX_HARBOR_OUTPUT:-/logs/verifier}"
