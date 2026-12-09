#!/usr/bin/env bash
# Reproduce against an old jar, or qualify the fix, on an owned disposable Paper.
# Usage: bash connector/paper/area-cap.sh /absolute/fresh/output [duration_ms]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
OUT="${1:?fresh absolute output directory required}"; DURATION="${2:-600000}"
[[ "$OUT" = /* && ! -e "$OUT" ]] || { printf 'Output must be a fresh absolute directory\n' >&2; exit 2; }
[[ "$DURATION" =~ ^[0-9]+$ ]] || exit 2
mkdir -p "$OUT"
export CRAFTMAX_STATE
CRAFTMAX_STATE="$(mktemp -d "${TMPDIR:?}/craftmax-area-cap.XXXXXX")"
export MC_PORT="${MC_PORT:-26665}" RCON_PORT="${RCON_PORT:-26675}" ADAPTER_PORT="${ADAPTER_PORT:-26680}"
export CRAFTMAX_CLEAR_AREA=true CRAFTMAX_FILL_AREA=true CRAFTMAX_BLUEPRINT=true CRAFTMAX_AREA_MAX_CELLS=4096
finish() {
  local code=$?
  trap - EXIT
  demo/server.sh down >> "$OUT/server-status.log" 2>&1 || true
  python3 - "$CRAFTMAX_STATE" "$OUT" "$code" <<'PY'
import json,pathlib,re,sys
state,out,code=pathlib.Path(sys.argv[1]),pathlib.Path(sys.argv[2]),int(sys.argv[3])
p=state/'paper.log'
lines=p.read_text(errors='replace').splitlines() if p.exists() else []
# No player names/chat, network addresses, credentials or private sessions.
(out/'paper-connections.log').write_text('\n'.join(l for l in lines if re.search(r'conn [0-9]+ (said hello|closed)',l))+'\n')
(out/'exit.json').write_text(json.dumps({'exitCode':code})+'\n')
PY
  exit "$code"
}
trap finish EXIT
export JAVA_HOME="$(demo/jdk.sh home)"
# ADAPTER_JAR may select a separately built unchanged-main jar for the negative control.
if [[ -z "${ADAPTER_JAR:-}" ]]; then (cd adapter && ./gradlew --no-daemon jar) > "$OUT/build.log" 2>&1; fi
JAR="${ADAPTER_JAR:-$ROOT/adapter/build/libs/craftmax-adapter.jar}"
git rev-parse HEAD > "$OUT/source-head.txt"
sha256sum "$JAR" > "$OUT/jar.sha256"
demo/server.sh up > "$OUT/server-status.log" 2>&1
eval "$(demo/server.sh env)" # never print secrets
CRAFTMAX_AREA_SOAK_MS="$DURATION" CRAFTMAX_RECONNECT_EVIDENCE="$OUT/capture" 
export CRAFTMAX_AREA_SOAK_MS CRAFTMAX_RECONNECT_EVIDENCE
node --test connector/paper/area-cap.test.mjs 2>&1 | tee "$OUT/test.tap"
