#!/usr/bin/env bash
# Leaf C only: owned disposable Paper item/container proof, not six-suite acceptance.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
: "${COWORLD_DIR:?set COWORLD_DIR to the clean pinned upstream checkout}"
COWORLD_DIR="$(cd "$COWORLD_DIR" && pwd)"; export COWORLD_DIR
node --input-type=module -e 'import {loadUpstream} from "./client-adapter/upstream.mjs"; await loadUpstream(process.env.COWORLD_DIR)'
export JAVA_HOME="$(demo/jdk.sh home)"
adapter/gradlew --no-daemon -p "$COWORLD_DIR/server/plugins/cogent-guard" build
(cd adapter && ./gradlew --no-daemon jar)
export CRAFTMAX_STATE="$(mktemp -d "${TMPDIR:?}/craftmax-items.XXXXXXXX")"
export MC_PORT="${MC_PORT:-35665}" RCON_PORT="${RCON_PORT:-35675}" ADAPTER_PORT="${ADAPTER_PORT:-35680}"
trap 'demo/server.sh down' EXIT
mkdir -p "$CRAFTMAX_STATE/paper/plugins/CogentGuard"
cp "$COWORLD_DIR/server/plugins/cogent-guard/build/libs/cogent-guard.jar" "$CRAFTMAX_STATE/paper/plugins/"
printf '{"cogents":[{"name":"ClientProof","owner":"ClientOwner"}]}\n' > "$CRAFTMAX_STATE/roster.json"
printf 'cogent-files: ["%s/roster.json"]\ncogents: [ClientProof]\noffline-uuid-is-cogent: true\ndev-humans: [ClientOwner]\ncogents-open-containers: false\nchat-throttle-ms: 0\n' "$CRAFTMAX_STATE" > "$CRAFTMAX_STATE/paper/plugins/CogentGuard/config.yml"
printf 'Item fixture state/logs: %s\n' "$CRAFTMAX_STATE"
demo/server.sh up
eval "$(demo/server.sh env)"
CRAFTMAX_CLIENT_ITEMS_SMOKE=yes node driver/spike/client-items.mjs
