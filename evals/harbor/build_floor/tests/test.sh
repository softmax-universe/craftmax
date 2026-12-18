#!/usr/bin/env bash
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "${1:-}" = --exam ]; then
  shift
if [ "${CRAFTMAX_HARBOR_FIXTURE:-}" = 1 ]; then
  export CRAFTMAX_HARBOR_ROOT=/opt/craftmax
  cd "$CRAFTMAX_HARBOR_ROOT"
  export CRAFTMAX_STATE=/state/build-floor MC_HOST=127.0.0.1
  export MC_PORT=45665 PAPER_MC_PORT=45666 RCON_PORT=45675 ADAPTER_PORT=45680
  export CRAFTMAX_JOBS_DISPOSABLE=yes PAPER_XMX=1G
  demo/server.sh up
  trap 'demo/server.sh down' EXIT
  eval "$(demo/server.sh env)"
fi
  node "$HERE/run-exam.mjs" "$@"
else
  exec node "$HERE/verify.mjs"
fi
