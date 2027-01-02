#!/usr/bin/env bash
# Command Deck + native Coglet; the separate six-guest village demo remains in demo/.
set -euo pipefail
# Fast/Face priority routing only; Slow/Factory retain standard routing.
export CRAFTMAX_ULTRA_FAST="${CRAFTMAX_ULTRA_FAST:-1}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
isolated=0
smoke=0
with_softmax=0
preflight_only=0
for arg in "$@"; do
  case "$arg" in
    --isolated) isolated=1 ;;
    --smoke) smoke=1 ;;
    --with-softmax) with_softmax=1 ;;
    --preflight) preflight_only=1 ;;
    --help|-h)
    printf '%s\n' 'Usage: scripts/demo-coglet.sh [--isolated] [--smoke] [--with-softmax] [--preflight] [--help]' \
      '--smoke boots a fresh Fabric + Deck, runs the live S0/S8 boot and UI gates headless, then exits non-zero on any failure.' \
      'Requires OPENAI_API_KEY (inference + voice), LLM_MODEL (optional with OPENROUTER_API_KEY: Slow defaults to openai/gpt-6.2-sol) and CRAFTMAX_PLAYER (offline login name).' \
      'Settings model catalog: LLM_MODEL plus gpt-5.4, gpt-5.4-nano, gpt-5.4-mini, gpt-6.3-astra (OPENAI_API_KEY) and OpenRouter frontier models openai/gpt-6.2-sol, openai/gpt-6.3-astra, openai/gpt-6-luna, anthropic/claude-sonnet-5.5, anthropic/claude-haiku-5.5, google/gemini-3.8-flash, google/gemini-4-neon (OPENROUTER_API_KEY); CRAFTMAX_MODELS overrides.' \
      'Fabric is default (current pinned release / Java25). CRAFTMAX_SERVER_ADAPTER=paper selects Paper 26.4 (Java25).' \
      'Fabric interactive worlds default to populated; --smoke/CI/Paper default to flat. CRAFTMAX_WORLD_PRESET=flat|populated overrides.' \
      'CRAFTMAX_WORLD_SEED overrides the populated seed. CRAFTMAX_WORLD_SNAPSHOT=/path/to/world-or-backup.tar.gz imports a disposable copy (Fabric only).' \
      'Install: npm --prefix driver ci; npm --prefix connector ci; npm --prefix minds ci' \
      'Build runtime: bash examples/coglet-companion/build.sh --release' \
      'COGLET_DAEMON_PORT defaults to 25801 (loopback); a fresh resident daemon is initialized per run.' \
      'Ctrl-C stops the owned server, daemon and Deck; run evidence and world are retained.'
      printf '%s\n' '--isolated allocates free loopback ports; --smoke also allocates unpinned ports.' \
        '--with-softmax pairs Softmax.app directly with the owned coglet runtime through SOFTMAX_DEVICE_ID (interactive only).'
      exit 0 ;;
    *) printf 'Unknown argument: %s\n' "$arg" >&2; exit 2 ;;
  esac
done
case "${CRAFTMAX_SERVER_ADAPTER:-fabric}" in
  fabric) SERVER=demo/fabric-server.sh; ADAPTER=adapter/fabric; MAJOR=25 ;;
  paper) SERVER=demo/server.sh; ADAPTER=adapter; MAJOR=25 ;;
  *) echo 'CRAFTMAX_SERVER_ADAPTER must be fabric or paper' >&2; exit 2 ;;
esac
# Select all ports together before preflight or server startup. Keep reservations
# open during selection so ephemeral allocations cannot collide with each other
# or a pinned port. Like any port probe, release-to-start is not an OS lease.
if [[ "$isolated" == 1 || "$smoke" == 1 ]]; then
  port_exports="$(node --input-type=module <<'NODE'
import { createServer } from 'node:net';
const native = process.env.CRAFTMAX_SERVER_ADAPTER === 'paper' ? 'PAPER_MC_PORT' : 'FABRIC_MC_PORT';
const names = ['COMMAND_DECK_PORT', 'COGLET_DAEMON_PORT', 'MC_PORT', native, 'RCON_PORT', 'ADAPTER_PORT'];
const ports = new Map();
const sockets = [];
try {
  for (const name of names) {
    const value = process.env[name];
    if (!value) continue;
    if (!/^[0-9]{1,5}$/.test(value) || +value < 1024 || +value > 65535) throw Error(`${name} must be 1024..65535`);
    if ([...ports.values()].includes(+value)) throw Error('Demo ports must be distinct');
    ports.set(name, +value);
  }
  // Reserve pins first: an ephemeral choice must not steal a later pinned port.
  for (const name of [...ports.keys(), ...names.filter(name => !ports.has(name))]) {
    const server = createServer();
    sockets.push(server);
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(ports.get(name) ?? 0, '127.0.0.1', resolve);
    });
    const port = server.address().port;
    if (port < 1024) throw Error('Allocated demo port is below 1024');
    ports.set(name, port);
  }
  console.log([...ports].map(([name, port]) => `export ${name}=${port}`).join('\n'));
} catch (error) {
  console.error(`Demo port allocation: ${error.message}`);
  process.exitCode = 2;
} finally {
  for (const server of sockets) if (server.listening) await new Promise(resolve => server.close(resolve));
}
NODE
)" || exit $?
  eval "$port_exports"
fi
# A live shared Hub takes precedence over standalone pairing, even with --with-softmax.
# Isolated/smoke runs must never register with a developer's live Hub.
softmax_hub_root="${SOFTMAX_HUB_ROOT:-$HOME/Library/Application Support/Softmax/hub}"
hub_sock="${COGLET_HUB_DOMAINS_SOCK:-$softmax_hub_root/domains.sock}"
hub_configured=0
[[ -z "${COGLET_HUB_DOMAINS_SOCK:-}" && ! -S "$hub_sock" && ! -f "$softmax_hub_root/config.json" ]] || hub_configured=1
# Live means a listener accepts: config.json or a leftover socket file is not enough.
hub_live=0
if [[ "$smoke" == 0 && "$isolated" == 0 && -S "$hub_sock" ]] && node -e 'const s=require("node:net").connect(process.argv[1]);s.setTimeout(1000,()=>process.exit(1));s.on("connect",()=>process.exit(0));s.on("error",()=>process.exit(1))' "$hub_sock"; then
  hub_live=1
fi
if [[ "$smoke" == 1 || "$isolated" == 1 ]]; then
  with_softmax=0
  unset COGLET_HUB_DOMAINS_SOCK SOFTMAX_DEVICE_ID SOFTMAX_FACE_BIND SOFTMAX_FACE_KEY_PATH
# A configured Hub may not have bound its socket yet; the companion retries.
# An explicit SOFTMAX_DEVICE_ID asks for direct pairing unless the Hub is live.
elif [[ "$hub_live" == 1 || ( "$hub_configured" == 1 && -z "${SOFTMAX_DEVICE_ID:-}" ) ]]; then
  if [[ "$hub_live" == 0 ]]; then
    echo "Softmax Hub is configured but nothing listens on $hub_sock; waiting for it (start Softmax.app's Hub, or set SOFTMAX_DEVICE_ID to pair directly)." >&2
  fi
  export COGLET_HUB_DOMAINS_SOCK="$hub_sock"
  unset SOFTMAX_DEVICE_ID SOFTMAX_FACE_BIND SOFTMAX_FACE_KEY_PATH
  with_softmax=0
elif [[ "$with_softmax" == 1 || -n "${SOFTMAX_DEVICE_ID:-}" ]]; then
  with_softmax=1
  if [[ "$hub_configured" == 1 ]]; then
    echo "Softmax Hub is configured but nothing listens on $hub_sock; pairing directly with SOFTMAX_DEVICE_ID." >&2
    unset COGLET_HUB_DOMAINS_SOCK
  fi
  if [[ ! "${SOFTMAX_DEVICE_ID:-}" =~ ^[0-9a-f]{64}$ ]]; then
    echo 'SOFTMAX_DEVICE_ID must be 64 lowercase hex characters' >&2; exit 2
  fi
  if [[ "$isolated" == 1 ]]; then export SOFTMAX_FACE_BIND="127.0.0.1:0"; else export SOFTMAX_FACE_BIND="${SOFTMAX_FACE_BIND:-127.0.0.1:0}"; fi
else
  with_softmax=0
  # Ambient pairing settings never leak into smoke/unpaired runs.
  unset SOFTMAX_DEVICE_ID SOFTMAX_FACE_BIND SOFTMAX_FACE_KEY_PATH
fi
# Before downloads, builds, credentials on disk or server processes.
node scripts/demo-coglet-preflight.mjs
[[ "$preflight_only" == 0 ]] || exit 0
umask 077
PARENT="${CRAFTMAX_DEMO_ROOT:-${XDG_CACHE_HOME:-$HOME/.cache}/craftmax/coglet-demo}"
mkdir -p "$PARENT"
# A killed launcher cannot run cleanup, and its detached servers keep the ports.
if [[ "${CRAFTMAX_SERVER_ADAPTER:-fabric}" == fabric ]]; then python3 demo/demo_runs.py reclaim "$PARENT"; fi
RUN="$(mktemp -d "$PARENT/run.XXXXXXXX")"
python3 demo/demo_runs.py record "$RUN" launcher $$
export CRAFTMAX_STATE="$RUN/server" CRAFTMAX_STATE_ROOT="$RUN/deck"
export CRAFTMAX_INIT=1 COMMAND_DECK_PORT="${COMMAND_DECK_PORT:-25800}"
export COGLET_BIN="${COGLET_BIN:-$ROOT/examples/coglet-companion/target/release/craftmax-coglet-companion}"
# Interactive Fabric demos explore normal terrain; smoke/CI retains the flat fixture.
if [[ "$smoke" == 1 || -n "${CI:-}" || "${CRAFTMAX_SERVER_ADAPTER:-fabric}" == paper ]]; then default_preset=flat; else default_preset=populated; fi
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
export CRAFTMAX_AREA_MAX_CELLS="${CRAFTMAX_AREA_MAX_CELLS:-625}"
export CRAFTMAX_AWAY_WORK="${CRAFTMAX_AWAY_WORK:-on}"
export JAVA_HOME="$(demo/jdk.sh --major "$MAJOR" home)"
export JAVA="$JAVA_HOME/bin/java"
export ADAPTER_JAR="$ROOT/$ADAPTER/build/libs/craftmax-${CRAFTMAX_SERVER_ADAPTER:-fabric}-adapter.jar"
if [[ "${CRAFTMAX_SERVER_ADAPTER:-fabric}" == paper ]]; then ADAPTER_JAR="$ROOT/adapter/build/libs/craftmax-adapter.jar"; fi
unset CRAFTMAX_BODY
(cd "$ADAPTER" && ./gradlew --no-daemon jar)
owned=0
deck=''
daemon=''
joiner=''
cleanup() {
  local result=$?
  trap - EXIT
  # Ignored signals stay ignored in children: a second Ctrl-C, or a quit that
  # signals the whole process group twice, must not kill the server's own stop.
  trap '' HUP INT TERM
  if [[ -n "$joiner" ]]; then kill -TERM "$joiner" 2>/dev/null || true; wait "$joiner" 2>/dev/null || true; fi
  if [[ -n "$deck" ]]; then
    kill -TERM "$deck" 2>/dev/null || true
    wait "$deck" || true
  fi
  if [[ -n "$daemon" ]]; then kill -TERM "$daemon" 2>/dev/null || true; wait "$daemon" 2>/dev/null || true; fi
  if [[ "$owned" == 1 ]]; then bash "$SERVER" down || result=1; fi
  exit "$result"
}
trap cleanup EXIT
trap 'exit 129' HUP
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
# This run owns a fresh native deployment; Flightdeck is only its HTTP/UI client.
export COGLET_DAEMON_PORT="${COGLET_DAEMON_PORT:-25801}"
if [[ ! "$COGLET_DAEMON_PORT" =~ ^[0-9]{1,5}$ ]] || (( 10#$COGLET_DAEMON_PORT < 1 || 10#$COGLET_DAEMON_PORT > 65535 )); then
  echo 'COGLET_DAEMON_PORT must be 1..65535' >&2; exit 2
fi
export COGLET_DAEMON_URL="http://127.0.0.1:$((10#$COGLET_DAEMON_PORT))"
export CRAFTMAX_FABRIC_URL="${CRAFTMAX_FABRIC_URL:-ws://127.0.0.1:$ADAPTER_PORT}"
export ADAPTER_TOKEN_FILE
"$COGLET_BIN" --init --approve-bootstrap "$CRAFTMAX_STATE_ROOT"
"$COGLET_BIN" --daemon "$CRAFTMAX_STATE_ROOT" "${COGLET_DAEMON_URL#http://}" >"$RUN/daemon.log" 2>&1 &
daemon=$!
python3 demo/demo_runs.py record "$RUN" daemon "$daemon" "$((10#$COGLET_DAEMON_PORT))" 2>/dev/null || true
# Bound readiness and require our child's PID, not another daemon on this port.
node --input-type=module - "$daemon" <<'NODE'
const pid = Number(process.argv[2]);
const deadline = Date.now() + 30_000;
while (Date.now() < deadline) {
  try { process.kill(pid, 0); } catch { throw Error('Coglet daemon exited before health readiness; see daemon.log'); }
  try {
    const response = await fetch(`${process.env.COGLET_DAEMON_URL}/health`, { signal: AbortSignal.timeout(1000) });
    const health = await response.json();
    if (response.ok && health.ok === true && health.result?.pid === pid && health.result?.state === 'ready') process.exit(0);
  } catch { /* startup can precede the HTTP listener */ }
  await new Promise(resolve => setTimeout(resolve, 100));
}
throw Error('Coglet daemon health timed out; see daemon.log');
NODE
if [[ "$smoke" == 1 ]]; then
  # Fresh isolated world + Deck; assertions in scripts/smoke-coglet-demo.mjs (live mode, no fake adapter).
  node examples/flightdeck/run.mjs &
  deck=$!
  smoke_rc=0
  CRAFTMAX_SMOKE_ORIGIN="http://127.0.0.1:$COMMAND_DECK_PORT" node scripts/smoke-coglet-demo.mjs --mode live --scenario s0-boot,s8-ui-hygiene || smoke_rc=$?
  exit "$smoke_rc"
fi
native_mc_port="${FABRIC_MC_PORT:-$((MC_PORT + 1))}"
if [[ "${CRAFTMAX_SERVER_ADAPTER:-fabric}" == paper ]]; then native_mc_port="${PAPER_MC_PORT:-$((MC_PORT + 1))}"; fi
echo "Join Minecraft at 127.0.0.1:$native_mc_port (native), test-owner proxy 127.0.0.1:$MC_PORT; then open http://127.0.0.1:$COMMAND_DECK_PORT"
if [[ "$with_softmax" == 1 ]]; then
  # Runtime-owned pairing: print the daemon's face_pairing JSON for Softmax.app.
  node scripts/softmax-pip.mjs || { echo 'Softmax pairing unavailable; see daemon.log' >&2; exit 1; }
fi
node examples/flightdeck/run.mjs &
deck=$!
python3 demo/demo_runs.py record "$RUN" deck "$deck" "$COMMAND_DECK_PORT" 2>/dev/null || true
# Bash 3.2 (macOS) has no wait -n. A daemon exit is always unexpected here,
# including status 0; stop the Deck/bridge and owned server through cleanup.
while kill -0 "$daemon" 2>/dev/null; do
  if ! kill -0 "$deck" 2>/dev/null; then
    wait "$deck"
    exit 0
  fi
  sleep 0.2
done
echo 'Coglet daemon exited unexpectedly; see daemon.log' >&2
exit 1