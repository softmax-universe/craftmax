#!/usr/bin/env bash
# Own an isolated, disposable scenic village. Never targets a production server.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
export CRAFTMAX_STATE="${CRAFTMAX_STATE:-${XDG_CACHE_HOME:-$HOME/.cache}/craftmax/village}"
export MC_PORT="${MC_PORT:-25765}" RCON_PORT="${RCON_PORT:-25775}" ADAPTER_PORT="${ADAPTER_PORT:-25780}"
export BIND=127.0.0.1
export CRAFTMAX_MAX_HELPERS_PER_OWNER="${CRAFTMAX_MAX_HELPERS_PER_OWNER:-3}"
DIRECTOR=false
case "${1:-}" in
  --down|down) exec demo/server.sh down ;;
  up) DIRECTOR=true
      : "${OPENAI_API_KEY:?Set OPENAI_API_KEY for the village model}"
      : "${LLM_MODEL:?Choose LLM_MODEL for the village model}" ;;
  '') ;;
  *) echo 'usage: demo/village.sh [up|down|--down]' >&2; exit 2 ;;
esac
mkdir -p "$CRAFTMAX_STATE"
mkdir "$CRAFTMAX_STATE/village.lock" 2>/dev/null || { echo 'village builder already running' >&2; exit 1; }
OWN=false
cleanup() {
  local rc=$?
  trap - EXIT
  if { [ "$rc" -ne 0 ] || [ "$DIRECTOR" = true ]; } && [ "$OWN" = true ]; then demo/server.sh down; fi
  rmdir "$CRAFTMAX_STATE/village.lock"
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
STATUS="$(demo/server.sh status)"
if [[ "$STATUS" != *'paper: stopped'* || "$STATUS" == *': open'* ]]; then
  echo 'village: refusing an existing server or occupied ports; stop it first' >&2; exit 1
fi
export JAVA_HOME="$(demo/jdk.sh home)"
npm --prefix driver ci --no-audit --no-fund
if [ "$DIRECTOR" = true ]; then npm --prefix minds ci --ignore-scripts --no-audit --no-fund; fi
(cd adapter && ./gradlew --no-daemon jar)
OWN=true
demo/server.sh up
eval "$(demo/server.sh env)"
node packs/demo-town/build-village.mjs --disposable > "$CRAFTMAX_STATE/village.json"
echo "Village ready on 127.0.0.1:$MC_PORT (1.21.8 test-owner bridge); join vanilla Minecraft 26.4 at 127.0.0.1:$PAPER_MC_PORT."
echo "Stop with: CRAFTMAX_STATE=$CRAFTMAX_STATE demo/village.sh --down"
if [ "$DIRECTOR" = true ]; then
  export VILLAGE_ROSTER="$CRAFTMAX_STATE/village.json" VILLAGE_LEDGER="$CRAFTMAX_STATE/village-text-ledger"
  node examples/demo-village.mjs
fi
