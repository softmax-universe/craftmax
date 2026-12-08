#!/usr/bin/env bash
# Owned disposable local six-WASM demonstration with native helper Surfaces.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
case "${1:-}" in
  --help|-h) printf '%s\n' 'Usage: demo/coglet-village.sh --recorded [--smoke] [--voice]' 'Or set CRAFTMAX_MODEL_MODULE to an absolute trusted local module exporting default async model(request).' 'Starts a fresh owned Paper 1.21.8 world and six native WASM guests. Owner helper supports menu, follow, stop, status and come here through the shared Surface.' 'Requires Node22+, Rust/wasm32-wasip1, C/C++ tools, Java21 (auto via demo/jdk.sh).' '--voice: OpenAI Realtime browser companion; OPENAI_API_KEY stays server-side. Join as a human and spawn Pip or Dot; staff must set adult class. No fixture Owner is joined.' 'CRAFTMAX_VILLAGE_ROOT selects parent directory; each run is fresh, never adopts existing Paper.'; exit 0;;
esac
if [[ " $* " != *' --recorded '* && -z "${CRAFTMAX_MODEL_MODULE:-}" ]]; then
  printf '%s\n' 'Choose --recorded explicitly or install CRAFTMAX_MODEL_MODULE; no silent model fallback.' >&2; exit 2
fi
umask 077
PARENT="${CRAFTMAX_VILLAGE_ROOT:-${TMPDIR:-$HOME/.cache}/craftmax-coglet-village}"
mkdir -p "$PARENT"
export CRAFTMAX_VILLAGE_RUN
CRAFTMAX_VILLAGE_RUN="$(mktemp -d "$PARENT/run.XXXXXXXX")"
export CRAFTMAX_STATE="$CRAFTMAX_VILLAGE_RUN/paper-state"
export BIND=127.0.0.1 MC_HOST=127.0.0.1 CRAFTMAX_MAX_HELPERS_PER_OWNER=3
export MC_PORT="${MC_PORT:-25665}" RCON_PORT="${RCON_PORT:-25675}" ADAPTER_PORT="${ADAPTER_PORT:-25680}"
export CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-2}"
started=0
cleanup() {
  # Never touch somebody else's server: new private directory and server.sh
  # refuses occupied ports before launch. Set ownership before the up call so
  # partial startup failures are reaped as well.
  if (( started )); then bash demo/server.sh down; fi
}
trap cleanup EXIT
trap 'exit 143' INT TERM
npm --prefix driver ci
npm --prefix minds ci --ignore-scripts
npm --prefix connector ci
export JAVA_HOME="$(demo/jdk.sh home)"
(cd adapter && ./gradlew --no-daemon jar)
rustup target add wasm32-wasip1
(cd coglets/minecraft-villager && cargo build --locked --release --target wasm32-wasip1)
(cd coglets/minecraft-helper && RUSTFLAGS="-C link-arg=--max-memory=16777216" cargo build --locked --release --target wasm32-wasip1)
CARGO_TARGET_DIR="$ROOT/coglets/minecraft-villager/host/target" cargo build --locked --manifest-path coglets/minecraft-villager/local-runtime/Cargo.toml --bins
git ls-files -z coglets/minecraft-villager/src coglets/minecraft-villager/Cargo.toml coglets/minecraft-villager/Cargo.lock coglets/minecraft-villager/.cargo coglets/minecraft-villager/personas | tar --null -T - -cf "$CRAFTMAX_VILLAGE_RUN/villager-source.tar"
git ls-files -z coglets/minecraft-helper | tar --null -T - -cf "$CRAFTMAX_VILLAGE_RUN/helper-source.tar"
printf '%s\n' 'cargo build --locked --release --target wasm32-wasip1; local native unsigned package' > "$CRAFTMAX_VILLAGE_RUN/recipe"
printf '%s\n' 'Owned local demo admission. Five body-bound villager grants; native owner-helper command seat and exact body-bound physical actuator grants. No managed enrollment.' > "$CRAFTMAX_VILLAGE_RUN/policy"
started=1
bash demo/server.sh up
eval "$(bash demo/server.sh env)"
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
