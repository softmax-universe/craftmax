#!/usr/bin/env bash
# Owned Paper + separately installed pinned guard; preserve real suite failures.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
: "${COWORLD_DIR:?set COWORLD_DIR to the clean pinned upstream checkout}"
COWORLD_DIR="$(cd "$COWORLD_DIR" && pwd)"; export COWORLD_DIR
node --input-type=module -e 'import {loadUpstream} from "./client-adapter/upstream.mjs"; await loadUpstream(process.env.COWORLD_DIR)'
export JAVA_HOME="$(demo/jdk.sh home)"
# Bound the owned test JVM's worker pools on large shared worker hosts.
export JAVA_TOOL_OPTIONS="${JAVA_TOOL_OPTIONS:-} -XX:ActiveProcessorCount=${CRAFTMAX_TEST_CPUS:-4}"
adapter/gradlew --no-daemon -p "$COWORLD_DIR/server/plugins/cogent-guard" build
(cd adapter && ./gradlew --no-daemon jar)
export CRAFTMAX_STATE="$(mktemp -d "${TMPDIR:?}/craftmax-conformance.XXXXXXXX")"
export MC_PORT="${MC_PORT:-37665}" RCON_PORT="${RCON_PORT:-37675}" ADAPTER_PORT="${ADAPTER_PORT:-37680}"
trap 'demo/server.sh down' EXIT
mkdir -p "$CRAFTMAX_STATE/paper/plugins/CogentGuard"
cp "$COWORLD_DIR/server/plugins/cogent-guard/build/libs/cogent-guard.jar" "$CRAFTMAX_STATE/paper/plugins/"
printf '{"cogents":[{"name":"ClientProof","owner":"Owner"}]}\n' > "$CRAFTMAX_STATE/roster.json"
printf 'cogent-files: ["%s/roster.json"]\ncogents: [ClientProof]\noffline-uuid-is-cogent: true\ndev-humans: [Owner]\ncogents-open-containers: false\nchat-throttle-ms: 0\n' "$CRAFTMAX_STATE" > "$CRAFTMAX_STATE/paper/plugins/CogentGuard/config.yml"
printf 'Client conformance state/logs: %s\n' "$CRAFTMAX_STATE"
demo/server.sh up
eval "$(demo/server.sh env)"
export CRAFTMAX_CLIENT_CONFORMANCE=yes CLIENT_UPSTREAM_DIRECTORY="$COWORLD_DIR"
export CRAFTMAX_ACTION_LOG="$CRAFTMAX_STATE/client-actions.jsonl"
touch "$CRAFTMAX_ACTION_LOG"
# Each test owns a real Mineflayer actor/endpoint; never use the reference endpoint
# exported above for client actions. The connection preload sets its actual URL.
set +e
if [[ "${1:-}" == --native-follow-diagnostic ]]; then
  CRAFTMAX_CONFIG="$ROOT/driver/conformance/config.client.json" node --test --test-concurrency=1 driver/spike/native-follow-diagnostic.mjs 2>&1 | tee "$CRAFTMAX_STATE/native-follow-diagnostic.log"
  exit "${PIPESTATUS[0]}"
fi
if [[ "${1:-}" == --native-custody-diagnostic ]]; then
  # Successful reproduction of a defect is NOT a six-suite acceptance pass.
  CRAFTMAX_CONFIG="$ROOT/driver/conformance/config.client.json" node --test --test-concurrency=1 driver/spike/native-custody-diagnostic.mjs 2>&1 | tee "$CRAFTMAX_STATE/native-custody-diagnostic.log"
  exit "${PIPESTATUS[0]}"
fi
if [[ "${1:-}" == --example ]]; then
  # One unchanged checked-in example, with only endpoint/body environment changed.
  CRAFTMAX_CONFIG="$ROOT/driver/conformance/config.demo.json" node driver/spike/client-example.mjs 2>&1 | tee "$CRAFTMAX_STATE/example-reference.log"
  reference_status=${PIPESTATUS[0]}
  CRAFTMAX_CONFIG="$ROOT/driver/conformance/config.client.json" node driver/spike/client-example.mjs 2>&1 | tee "$CRAFTMAX_STATE/example-client.log"
  client_status=${PIPESTATUS[0]}
  printf 'Dual-adapter example: reference=%s client=%s; evidence=%s\n' "$reference_status" "$client_status" "$CRAFTMAX_STATE"
  (( reference_status == 0 && client_status == 0 ))
  exit $?
fi
config=conformance/config.client.json
if [[ "${1:-}" == --reference ]]; then
  shift
  config=conformance/config.demo.json
  unset CRAFTMAX_ACTION_LOG
fi
npm --prefix driver run conformance -- --config "$config" "$@" 2>&1 | tee "$CRAFTMAX_STATE/conformance.log"
status=${PIPESTATUS[0]}
set -e
printf 'Client conformance exit=%s; evidence=%s/conformance.log\n' "$status" "$CRAFTMAX_STATE"
exit "$status"
