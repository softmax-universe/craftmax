#!/usr/bin/env bash
# Explicit, owned disposable player lifecycle proof; no production server.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
: "${COWORLD_DIR:?set COWORLD_DIR to the clean pinned upstream checkout}"
COWORLD_DIR="$(cd "$COWORLD_DIR" && pwd)"; export COWORLD_DIR
node --input-type=module -e 'import {loadUpstream} from "./client-adapter/upstream.mjs"; await loadUpstream(process.env.COWORLD_DIR)'
export JAVA_TOOL_OPTIONS="${JAVA_TOOL_OPTIONS:-} -XX:ActiveProcessorCount=4"
export JAVA_HOME="$(demo/jdk.sh home)"
adapter/gradlew --no-daemon -p "$COWORLD_DIR/server/plugins/cogent-guard" build
(cd adapter && ./gradlew --no-daemon jar)
export CRAFTMAX_STATE="$(mktemp -d "${TMPDIR:?}/craftmax-player.XXXXXXXX")"
export MC_PORT="${MC_PORT:-44665}" RCON_PORT="${RCON_PORT:-44675}" ADAPTER_PORT="${ADAPTER_PORT:-44680}"
trap 'demo/server.sh down' EXIT
mkdir -p "$CRAFTMAX_STATE/paper/plugins/CogentGuard"
cp "$COWORLD_DIR/server/plugins/cogent-guard/build/libs/cogent-guard.jar" "$CRAFTMAX_STATE/paper/plugins/"
printf '{"cogents":[{"name":"ClientProof","owner":"ClientOwner"}]}\n' > "$CRAFTMAX_STATE/roster.json"
printf 'cogent-files: ["%s/roster.json"]\ncogents: [ClientProof]\noffline-uuid-is-cogent: true\ndev-humans: [ClientOwner]\ncogents-open-containers: false\nchat-throttle-ms: 0\n' "$CRAFTMAX_STATE" > "$CRAFTMAX_STATE/paper/plugins/CogentGuard/config.yml"
demo/server.sh up
eval "$(demo/server.sh env)"
CRAFTMAX_CLIENT_TRADE=yes node driver/spike/client-trade.mjs "$@"
printf 'Player fixture state/logs: %s\n' "$CRAFTMAX_STATE"