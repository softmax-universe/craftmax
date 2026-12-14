#!/usr/bin/env bash
# Owned disposable local six-WASM demonstration with native helper Surfaces.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
export CRAFTMAX_SERVER_ADAPTER="${CRAFTMAX_SERVER_ADAPTER:-fabric}"
case "$CRAFTMAX_SERVER_ADAPTER" in
  fabric) SERVER_SCRIPT=demo/fabric-server.sh; JAVA_MAJOR=25; ADAPTER_DIR=adapter/fabric ;;
  paper) SERVER_SCRIPT=demo/server.sh; JAVA_MAJOR=25; ADAPTER_DIR=adapter ;;
  *) printf '%s\n' 'CRAFTMAX_SERVER_ADAPTER must be fabric or paper' >&2; exit 2 ;;
esac
case "${1:-}" in
  --help|-h) printf '%s\n' 'Usage: demo/coglet-village.sh --recorded [--smoke] [--voice]' 'Or set CRAFTMAX_MODEL_MODULE to an absolute trusted local module exporting default async model(request).' 'Starts a fresh owned Fabric 26.3 world (CRAFTMAX_SERVER_ADAPTER=paper selects Paper 1.21.8) and six native WASM guests. Owner helper supports menu, follow, stop, status and come here through the shared Surface.' 'Requires Node22+, Rust/wasm32-wasip1, C/C++ tools, Java25 for Fabric / Java21 for Paper (auto via demo/jdk.sh).' '--voice: OpenAI Realtime browser companion; OPENAI_API_KEY stays server-side. Join as a human and spawn Pip or Dot; staff must set adult class. No fixture Owner is joined.' 'CRAFTMAX_VILLAGE_ROOT selects parent directory; each run is fresh, never adopts an existing server.'; exit 0;;
esac
if [[ " $* " != *' --recorded '* && -z "${CRAFTMAX_MODEL_MODULE:-}" ]]; then
  printf '%s\n' 'Choose --recorded explicitly or install CRAFTMAX_MODEL_MODULE; no silent model fallback.' >&2; exit 2
fi
umask 077
PARENT="${CRAFTMAX_VILLAGE_ROOT:-${TMPDIR:-$HOME/.cache}/craftmax-coglet-village}"
mkdir -p "$PARENT"
export CRAFTMAX_VILLAGE_RUN
CRAFTMAX_VILLAGE_RUN="$(mktemp -d "$PARENT/run.XXXXXXXX")"
export CRAFTMAX_STATE="$CRAFTMAX_VILLAGE_RUN/$CRAFTMAX_SERVER_ADAPTER-state"
export BIND=127.0.0.1 MC_HOST=127.0.0.1 CRAFTMAX_MAX_HELPERS_PER_OWNER=3
export FABRIC_MC_PORT="${FABRIC_MC_PORT:-25666}"
export MC_PORT="${MC_PORT:-25665}" RCON_PORT="${RCON_PORT:-25675}" ADAPTER_PORT="${ADAPTER_PORT:-25680}"
export CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-2}"
started=0
cleanup() {
  # Never touch somebody else's server: new private directory and server.sh
  # refuses occupied ports before launch. Set ownership before the up call so
  # partial startup failures are reaped as well.
  if (( started )); then bash "$SERVER_SCRIPT" down; fi
}
trap cleanup EXIT
trap 'exit 143' INT TERM
npm --prefix driver ci
npm --prefix minds ci --ignore-scripts
npm --prefix connector ci
JAVA_HOME="$(demo/jdk.sh --major "$JAVA_MAJOR" home)"
export JAVA_HOME
(cd "$ADAPTER_DIR" && ./gradlew --no-daemon check test jar)
rustup target add wasm32-wasip1
(cd coglets/minecraft-villager && CARGO_TARGET_DIR="$ROOT/coglets/minecraft-villager/target" RUSTFLAGS="-C link-arg=--max-memory=16777216" cargo build --locked --release --target wasm32-wasip1)
(cd coglets/minecraft-helper && CARGO_TARGET_DIR="$ROOT/coglets/minecraft-helper/target" RUSTFLAGS="-C link-arg=--max-memory=16777216" cargo build --locked --release --target wasm32-wasip1)
CARGO_TARGET_DIR="$ROOT/coglets/minecraft-villager/host/target" cargo build --locked --manifest-path coglets/minecraft-villager/local-runtime/Cargo.toml --bins
# Cargo resolves every workspace member even for a single-package build.
# Preserve the complete tracked workspace, not just the selected guest source.
git ls-files -z Cargo.toml Cargo.lock coglets connector/runtime examples/coglet-companion | tar --null -T - -cf "$CRAFTMAX_VILLAGE_RUN/villager-source.tar"
cp "$CRAFTMAX_VILLAGE_RUN/villager-source.tar" "$CRAFTMAX_VILLAGE_RUN/helper-source.tar"
printf '%s\n' 'cargo build --locked --release --target wasm32-wasip1 -p craftmax-minecraft-villager -p minecraft-helper; local native unsigned package' > "$CRAFTMAX_VILLAGE_RUN/recipe"
printf '%s\n' 'Owned local demo admission. Five body-bound villager grants; native owner-helper command seat and exact body-bound physical actuator grants. No managed enrollment.' > "$CRAFTMAX_VILLAGE_RUN/policy"
started=1
bash "$SERVER_SCRIPT" up
eval "$(bash "$SERVER_SCRIPT" env)"
printf 'Run evidence: %s\n' "$CRAFTMAX_VILLAGE_RUN"
node demo/coglet-village.mjs "$@" &
child=$!
terminate() {
  kill -TERM "$child" 2>/dev/null || true
  wait "$child" || true
  exit 143
}
trap terminate INT TERM
wait "$child"
trap - INT TERM
