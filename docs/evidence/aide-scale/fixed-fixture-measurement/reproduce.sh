#!/usr/bin/env bash
# Real AIDE/reference measurement; not a capacity or launch gate.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../../../.." && pwd)"
cd "$ROOT"
WORK="${1:?supply an unused absolute directory outside the repository}"
[[ "$WORK" = /* && ! -e "$WORK" ]] || exit 2
mkdir -p "$WORK"
export JAVA_HOME="$(demo/jdk.sh home)"
export CRAFTMAX_REAL_JAVA="$JAVA_HOME/bin/java" PAPER_XMX=5G
export MC_PORT="${MC_PORT:-29765}" RCON_PORT="${RCON_PORT:-29775}" ADAPTER_PORT="${ADAPTER_PORT:-29780}"
printf '#!/bin/sh\nexec "$CRAFTMAX_REAL_JAVA" "$@" --max-players 400\n' > "$WORK/java"
chmod +x "$WORK/java"
export JAVA="$WORK/java"
# Before this script: npm --prefix driver ci; npm --prefix evals ci;
# (cd adapter && ./gradlew --no-daemon test jar).
# Install the clean pinned sibling AIDE per ops/aide-scale/README.md; verify bwrap.
failed=0
server_active=0
cleanup() {
  local status=$?
  if (( server_active )); then
    demo/server.sh down >> "$WORK/$count/server-down.log" 2>&1 || status=1
  fi
  exit "$status"
}
trap cleanup EXIT
for count in 100 300; do
  mkdir "$WORK/$count"
  export CRAFTMAX_STATE="$WORK/$count/world"
  server_active=1
  demo/server.sh up > "$WORK/$count/server-up.log" 2>&1 || exit $?
  eval "$(demo/server.sh env)"
  AIDE_SCALE_DISPOSABLE_WORLD=yes taskset -c "${AIDE_SCALE_CPUS:-0-3}" \
    node --max-old-space-size=7168 ops/aide-scale/run.mjs \
    --adapter=reference --harness=../aide-harness --populations="$count" \
    --rounds=3 --period-ms=60000 --setup-ms=1200000 \
    --preparation-ms=30000 --teardown-ms=30000 \
    --instance-type=existing-shared-pool-worker-slot-4cpu-quota \
    --work="$WORK/$count" --out="$WORK/$count/result.json" \
    > "$WORK/$count/console.log" 2>&1
  status=$?
  printf '%s\n' "$status" > "$WORK/$count/exit-status"
  (( status == 0 )) || failed=1
  demo/server.sh down > "$WORK/$count/server-down.log" 2>&1
  status=$?
  printf '%s\n' "$status" > "$WORK/$count/shutdown-status"
  # Never switch away from a server whose shutdown failed; EXIT retries it.
  (( status == 0 )) || exit 1
  server_active=0
  node ops/aide-scale/verify-reference.mjs "$WORK/$count/result.json" \
    > "$WORK/$count/audit.log" 2>&1
  status=$?
  printf '%s\n' "$status" > "$WORK/$count/audit-status"
  (( status == 0 )) || failed=1
done
exit "$failed"
