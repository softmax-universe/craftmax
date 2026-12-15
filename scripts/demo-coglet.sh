#!/usr/bin/env bash
# Command Deck + native Coglet; the separate six-guest village demo remains in demo/.
set -euo pipefail
# Fast/Face priority routing only; Slow/Factory retain standard routing.
export CRAFTMAX_ULTRA_FAST="${CRAFTMAX_ULTRA_FAST:-1}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
case "${1:-}" in
  --help|-h)
    printf '%s\n' 'Usage: scripts/demo-coglet.sh [--preflight|--smoke]' \
      '--smoke boots a fresh Fabric + Deck, runs the live S0/S8 boot and UI gates headless, then exits non-zero on any failure.' \
      'Requires OPENAI_API_KEY (inference + voice), LLM_MODEL (optional with OPENROUTER_API_KEY: Slow defaults to openai/gpt-6.2-sol) and CRAFTMAX_PLAYER (offline login name).' \
      'Settings model catalog: LLM_MODEL plus gpt-5.4, gpt-5.4-nano, gpt-5.4-mini, gpt-6.3-astra (OPENAI_API_KEY) and OpenRouter frontier models openai/gpt-6.2-sol, openai/gpt-6.3-astra, openai/gpt-6-luna, anthropic/claude-sonnet-5.5, anthropic/claude-haiku-5.5, google/gemini-3.8-flash, google/gemini-4-neon (OPENROUTER_API_KEY); CRAFTMAX_MODELS overrides.' \
      'Fabric is default (current pinned release / Java25). CRAFTMAX_SERVER_ADAPTER=paper selects Paper 1.21.8.' \
      'Fabric interactive worlds default to populated; --smoke/CI/Paper default to flat. CRAFTMAX_WORLD_PRESET=flat|populated overrides.' \
      'CRAFTMAX_WORLD_SEED overrides the populated seed. CRAFTMAX_WORLD_SNAPSHOT=/path/to/world-or-backup.tar.gz imports a disposable copy (Fabric only).' \
      'Install: npm --prefix driver ci; npm --prefix connector ci; npm --prefix minds ci' \
      'Build runtime: bash examples/coglet-companion/build.sh --release' \
      'Ctrl-C stops the owned server and Deck; run evidence and world are retained.'
    exit 0 ;;
  ''|--preflight|--smoke) ;;
  *) printf 'Unknown argument: %s\n' "$1" >&2; exit 2 ;;
esac
case "${CRAFTMAX_SERVER_ADAPTER:-fabric}" in
  fabric) SERVER=demo/fabric-server.sh; ADAPTER=adapter/fabric; MAJOR=25 ;;
  paper) SERVER=demo/server.sh; ADAPTER=adapter; MAJOR=21 ;;
  *) echo 'CRAFTMAX_SERVER_ADAPTER must be fabric or paper' >&2; exit 2 ;;
esac
# Before downloads, builds, credentials on disk or server processes.
node scripts/demo-coglet-preflight.mjs
[[ "${1:-}" != --preflight ]] || exit 0
umask 077
PARENT="${CRAFTMAX_DEMO_ROOT:-${XDG_CACHE_HOME:-$HOME/.cache}/craftmax/coglet-demo}"
mkdir -p "$PARENT"
RUN="$(mktemp -d "$PARENT/run.XXXXXXXX")"
export CRAFTMAX_STATE="$RUN/server" CRAFTMAX_STATE_ROOT="$RUN/deck"
export CRAFTMAX_INIT=1 COMMAND_DECK_PORT="${COMMAND_DECK_PORT:-25800}"
export COGLET_BIN="${COGLET_BIN:-$ROOT/examples/coglet-companion/target/release/craftmax-coglet-companion}"
# Interactive Fabric demos explore normal terrain; smoke/CI retains the flat fixture.
if [[ "${1:-}" == --smoke || -n "${CI:-}" || "${CRAFTMAX_SERVER_ADAPTER:-fabric}" == paper ]]; then default_preset=flat; else default_preset=populated; fi
export CRAFTMAX_WORLD_PRESET="${CRAFTMAX_WORLD_PRESET:-$default_preset}"
if [[ "${CRAFTMAX_SERVER_ADAPTER:-fabric}" == paper && ( "$CRAFTMAX_WORLD_PRESET" != flat || -n "${CRAFTMAX_WORLD_SNAPSHOT:-}" ) ]]; then
  echo 'Populated/snapshot worlds require CRAFTMAX_SERVER_ADAPTER=fabric (use CRAFTMAX_WORLD_PRESET=flat for Paper).' >&2; exit 2
fi
export BIND=127.0.0.1 CRAFTMAX_FABRIC_PROFILE=creative-sandbox
# 128x128 selection/claim bounds, configurable for larger creative projects.
export CRAFTMAX_CLAIM_RADIUS="${CRAFTMAX_CLAIM_RADIUS:-64}"
# Several helpers per player by default (Pip, Dot, ...); an explicit CRAFTMAX_MAX_HELPERS_PER_OWNER wins (e.g. =1).
export CRAFTMAX_MAX_HELPERS_PER_OWNER="${CRAFTMAX_MAX_HELPERS_PER_OWNER:-8}"
export CRAFTMAX_CREATIVE_HELPER=true CRAFTMAX_FILL_AREA=true CRAFTMAX_CLEAR_AREA=true
export CRAFTMAX_AWAY_WORK="${CRAFTMAX_AWAY_WORK:-on}"
export JAVA_HOME="$(demo/jdk.sh --major "$MAJOR" home)"
export JAVA="$JAVA_HOME/bin/java"
export ADAPTER_JAR="$ROOT/$ADAPTER/build/libs/craftmax-${CRAFTMAX_SERVER_ADAPTER:-fabric}-adapter.jar"
if [[ "${CRAFTMAX_SERVER_ADAPTER:-fabric}" == paper ]]; then ADAPTER_JAR="$ROOT/adapter/build/libs/craftmax-adapter.jar"; fi
unset CRAFTMAX_BODY
(cd "$ADAPTER" && ./gradlew --no-daemon jar)
owned=0
deck=''
joiner=''
cleanup() {
  local result=$?
  trap - EXIT INT TERM
  if [[ -n "$joiner" ]]; then kill -TERM "$joiner" 2>/dev/null || true; wait "$joiner" 2>/dev/null || true; fi
  if [[ -n "$deck" ]]; then kill -TERM "$deck" 2>/dev/null || true; wait "$deck" || true; fi
  if [[ "$owned" == 1 ]]; then bash "$SERVER" down || result=1; fi
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
owned=1
bash "$SERVER" up
eval "$(bash "$SERVER" env)"
export CRAFTMAX_OWNER="$(node scripts/demo-coglet-owner.mjs)"
# Owner must be adult (else public-minor/strict-allowlist) and the world stays creative, day, clear.
node scripts/demo-coglet-setup.mjs
# Once the player joins: creative mode and an auto-spawned Pip, so Flightdeck binds without manual /helper commands.
node scripts/demo-coglet-setup.mjs --join &
joiner=$!
echo "Run: $RUN"
if [[ "${1:-}" == --smoke ]]; then
  # Fresh isolated world + Deck; assertions in scripts/smoke-coglet-demo.mjs (live mode, no fake adapter).
  node examples/flightdeck/run.mjs &
  deck=$!
  smoke_rc=0
  CRAFTMAX_SMOKE_ORIGIN="http://127.0.0.1:$COMMAND_DECK_PORT" node scripts/smoke-coglet-demo.mjs --mode live --scenario s0-boot,s8-ui-hygiene || smoke_rc=$?
  exit "$smoke_rc"
fi
echo "Join Minecraft at 127.0.0.1:$MC_PORT, claim/spawn a helper, then open http://127.0.0.1:$COMMAND_DECK_PORT"
node examples/flightdeck/run.mjs &
deck=$!
wait "$deck"