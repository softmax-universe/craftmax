#!/usr/bin/env bash
# Fixture-only proof; no AIDE, provider, model, or capacity verdict.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../../.." && pwd)"
cd "$ROOT"
WORK="${1:?supply an unused absolute operator-owned evidence directory (outside the repo)}"
[[ "$WORK" = /* && ! -e "$WORK" ]] || { echo 'work directory must be absolute and unused' >&2; exit 1; }
mkdir -p "$WORK"
export JAVA_HOME="$(demo/jdk.sh home)"
export CRAFTMAX_REAL_JAVA="$JAVA_HOME/bin/java" PAPER_XMX=5G
export MC_PORT="${MC_PORT:-29665}" RCON_PORT="${RCON_PORT:-29675}" ADAPTER_PORT="${ADAPTER_PORT:-29680}"
printf '#!/bin/sh\nexec "$CRAFTMAX_REAL_JAVA" "$@" --max-players 400\n' > "$WORK/java"
chmod +x "$WORK/java"
export JAVA="$WORK/java"
# evals installs a COPY of driver. Install it after updating driver source.
npm --prefix driver ci
npm --prefix evals ci
(cd adapter && ./gradlew --no-daemon test jar)
trap 'demo/server.sh down' EXIT
for count in 2 100 300; do
  mkdir "$WORK/$count"
  export CRAFTMAX_STATE="$WORK/$count/world"
  demo/server.sh up
  eval "$(demo/server.sh env)"
  if [ "$count" = 2 ]; then
    AIDE_SCALE_DISPOSABLE_WORLD=yes CRAFTMAX_REAL_REFERENCE_BRIDGE=1 \
      node --test ops/aide-scale/reference.test.mjs > "$WORK/2/smoke.log" 2>&1
  else
    AIDE_SCALE_DISPOSABLE_WORLD=yes node --max-old-space-size=7168 \
      --cpu-prof --cpu-prof-interval=10000 --cpu-prof-dir="$WORK/$count" \
      --cpu-prof-name=fixture.cpuprofile \
      docs/evidence/aide-scale/loaded-fixture-profile/profile.mjs "$WORK/$count/result.json" "$count" \
      > "$WORK/$count/console.log" 2>&1
    python3 docs/evidence/aide-scale/loaded-fixture-profile/analyze.py \
      "$WORK/$count/fixture.cpuprofile" "$WORK/$count/profile-summary.json"
  fi
  demo/server.sh down
done
