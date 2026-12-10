#!/usr/bin/env bash
# Acceptance owns its server; --hold transfers teardown to the operator only on success.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
HOLD=false
case "${1:-}" in
  '') ;;
  --hold) HOLD=true ;;
  *) echo 'usage: demo/run.sh [--hold]' >&2; exit 2 ;;
esac
[ "$#" -le 1 ] || { echo 'usage: demo/run.sh [--hold]' >&2; exit 2; }
command -v setsid >/dev/null || { echo 'demo/run.sh: util-linux setsid is required' >&2; exit 1; }
command -v timeout >/dev/null || { echo 'demo/run.sh: coreutils timeout is required on the Linux demo host' >&2; exit 1; }
export CRAFTMAX_STATE="${CRAFTMAX_STATE:-${XDG_CACHE_HOME:-$HOME/.cache}/craftmax/server}"
mkdir -p "$CRAFTMAX_STATE"
LOCK="$CRAFTMAX_STATE/run.lock"
mkdir "$LOCK" 2>/dev/null || { echo 'demo/run.sh: another run owns this state (or a stale run.lock needs inspection)' >&2; exit 1; }
OWN=false
ACTIVE=''
# Wait on an asynchronous, isolated process group so shell-only signals interrupt
# wait immediately. EXIT always reaps the whole tree before stopping Paper.
run_step() {
  # Keep installs/tests bounded separately from the expanded physical catalog.
  local budget=15m
  if [ "${1:-}" = --budget ]; then budget="$2"; shift 2; fi
  setsid timeout --foreground --kill-after=10s "$budget" "$@" &
  ACTIVE=$!
  local rc=0
  wait "$ACTIVE" || rc=$?
  # On failure, reap leaked descendants. On success, conformance may have
  # intentionally restarted the owned Paper daemon in this group; retain it.
  if [ "$rc" -ne 0 ]; then kill -KILL -- "-$ACTIVE" 2>/dev/null || true; fi
  ACTIVE=''
  return "$rc"
}
cleanup() {
  local rc=$?
  trap - EXIT INT TERM
  if [ -n "$ACTIVE" ]; then
    kill -TERM -- "-$ACTIVE" 2>/dev/null || true
    kill -KILL -- "-$ACTIVE" 2>/dev/null || true
    wait "$ACTIVE" 2>/dev/null || true
  fi
  if [ "$OWN" = true ]; then demo/server.sh down || rc=1; fi
  rmdir "$LOCK"
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
STATUS="$(demo/server.sh status)"
if [[ "$STATUS" != *'paper: stopped'* || "$STATUS" == *': open'* ]]; then
  echo 'demo/run.sh: refusing an existing server/occupied port; use isolated CRAFTMAX_STATE and ports' >&2; exit 1
fi
# Fixture accounts are explicit in whitelist mode; never add the human as an operator.
if [ "${BIND:-127.0.0.1}" != 127.0.0.1 ]; then
  [ -n "${WHITELIST:-}" ] || { echo 'demo/run.sh: tailnet mode needs WHITELIST with your Minecraft name' >&2; exit 1; }
  # Exact accounts used by the complete catalog, including away/neighbor/opening
  # observers. Keep arbitrary login names denied; offline whitelist is not auth.
  export WHITELIST="$WHITELIST Owner Stranger AwayWitness OpeningPeer Neighbor"
fi
# Assignment must stand alone: `export VAR="$(...)"` hides download/checksum failures.
JAVA_HOME="$(demo/jdk.sh home)" || { echo 'demo/run.sh: JDK preflight failed; nothing started' >&2; exit 1; }
export JAVA_HOME
run_step npm --prefix driver ci --no-audit --no-fund
run_step npm --prefix minds ci --ignore-scripts --no-audit --no-fund
run_step npm --prefix connector ci --ignore-scripts --no-audit --no-fund
run_step npm --prefix driver test
run_step bash -c 'cd adapter && ./gradlew --no-daemon test jar'
OWN=true
demo/server.sh up
eval "$(demo/server.sh env)"
# Bound leaked fixture sockets as well as individual action deadlines. Linux/CI
# uses coreutils timeout; kill the entire npm/Node group before tearing Paper down.
# All 26 shipped suites remain selected. A measured serial run took 30 minutes
# through check 159 (27.5 minutes in checks, the rest in fixture overhead), with
# six checks still pending. Allow 40 minutes for the complete catalog and host
# variance; individual action deadlines and the other 15-minute bounds stay put.
run_step --budget 40m npm --prefix driver run conformance -- --config conformance/config.demo.json
run_step node driver/demo/allay-demo.mjs
if [ "$HOLD" = true ]; then
  OWN=false
  echo "PASS: server held on ${BIND:-127.0.0.1}:${MC_PORT:-25665}; stop with CRAFTMAX_STATE=$CRAFTMAX_STATE demo/server.sh down"
  echo 'Load eval "$(demo/server.sh env)" in this shell, then driver/bin/craftmax-drive helpers.'
else
  echo 'PASS: demo acceptance complete; stopping owned server'
fi
