#!/usr/bin/env bash
# Disposable Paper 26.4 server with the reference adapter loaded. Adapted from coworld-minecraft's
# server/disposable.sh. This world is meant to be destroyed: tests reset terrain and inventories in it.
#
#   demo/server.sh up       download Paper once (checksum verified), install the adapter jar, start, wait for the ports
#   demo/server.sh down     stop the server this script started
#   demo/server.sh wipe     down, then delete the world (keeps the jar cache and the secrets)
#   demo/server.sh env      print the exports the driver reads (MC_PORT, RCON_PORT, RCON_PASSWORD, ADAPTER_PORT, ...)
#   demo/server.sh status
#
# Env: BIND (127.0.0.1; any other address turns the whitelist on), MC_PORT (25665), RCON_PORT (25675),
#      ADAPTER_PORT (25680), PAPER_MC_PORT (MC_PORT+1: direct native Paper 26.4 endpoint), JAVA (default: demo/jdk.sh), ADAPTER_JAR (default: adapter/build/libs/craftmax-adapter.jar),
#      CRAFTMAX_STATE (default ~/.cache/craftmax/server), PAPER_XMX (2G), WHITELIST (space-separated names for BIND mode).
#      SERVER_NAME (demo-a), CRAFTMAX_MESH_REGISTRY/SIDE/PEER and CRAFTMAX_PLAYER_KEY (disabled when registry empty).
#      CRAFTMAX_MAX_HELPERS_PER_OWNER (1; shared Allay/Golem cap, including unloaded helpers).
#      CRAFTMAX_STARTUP_SECONDS (240; bounded 30..600, startup only, not a soak window).
#      CRAFTMAX_DECK_SPAWN (1 enables the local Flightdeck console hook).
# Add --mesh to up|down|env|status for the isolated two-Paper + Velocity fixture (see mesh.sh).
# MC_PORT is the loopback-style test-owner bridge (pinned ViaProxy translating Mineflayer's 1.21.8 to Paper 26.4).
# Real 26.4 players join PAPER_MC_PORT directly.
# The world is flat: bedrock at y=-64, stone up to y=76, so the ground surface is y=77.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
CMD="${1:-status}"
if [ "${2:-}" = --mesh ]; then exec "$HERE/mesh.sh" "$CMD"; fi
CACHE_ROOT="${XDG_CACHE_HOME:-$HOME/.cache}/craftmax"
DIR="$(mkdir -p "${CRAFTMAX_STATE:-$CACHE_ROOT/server}" && cd "${CRAFTMAX_STATE:-$CACHE_ROOT/server}" && pwd)"
CACHE="$(mkdir -p "$CACHE_ROOT/cache" && cd "$CACHE_ROOT/cache" && pwd)"
BIND="${BIND:-127.0.0.1}"
MC_PORT="${MC_PORT:-25665}"; RCON_PORT="${RCON_PORT:-25675}"; ADAPTER_PORT="${ADAPTER_PORT:-25680}"
PAPER_MC_PORT="${PAPER_MC_PORT:-$((MC_PORT + 1))}"
ADAPTER_JAR="${ADAPTER_JAR:-$ROOT/adapter/build/libs/craftmax-adapter.jar}"
# PaperMC-published ALPHA build; Java 25 required. Native players use 26.4.
# Mineflayer 4.39.0 (latest) speaks 1.21.8, so test owners go through ViaProxy 3.5.0, the first
# public release with 26.4 support (checksum from its GitHub release asset digest).
PAPER_NAME="paper-26.4-53.jar"
PAPER_SHA="1972d2686263cb3419436c0bf3f3a688c7ea870cd415afdee46acc6d52d0af58"
PAPER_URL="https://fill-data.papermc.io/v1/objects/$PAPER_SHA/$PAPER_NAME"
PAPER_JAR="${PAPER_JAR:-$CACHE/$PAPER_NAME}"
PROXY_NAME="ViaProxy-3.5.0.jar"
PROXY_SHA="41ca52f09358684ba4d32d91cf8e18ff336e0888085f3aac22f453eb17c27ce3"
PROXY_URL="https://github.com/ViaVersion/ViaProxy/releases/download/v3.5.0/$PROXY_NAME"
PROXY_JAR="${PROXY_JAR:-$CACHE/$PROXY_NAME}"

listening() { (exec 3<>"/dev/tcp/$BIND/$1") 2>/dev/null; }
alive() { [ -f "$DIR/paper.pid" ] && kill -0 "$(cat "$DIR/paper.pid")" 2>/dev/null; }
sha() { if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1; }
die() { echo "server.sh: $*" >&2; exit 1; }
stop() {
  # Bridge first: owners disconnect before Paper saves and exits.
  if [ -f "$DIR/proxy.pid" ] && kill -0 "$(cat "$DIR/proxy.pid")" 2>/dev/null; then
    pid="$(cat "$DIR/proxy.pid")"; kill "$pid"
    for _ in $(seq 20); do kill -0 "$pid" 2>/dev/null || break; sleep 0.5; done
    kill -0 "$pid" 2>/dev/null && kill -9 "$pid"
    echo "stopped owner bridge ($pid)"
  fi
  rm -f "$DIR/proxy.pid"
  if alive; then
    pid="$(cat "$DIR/paper.pid")"; kill "$pid"
    for _ in $(seq 60); do kill -0 "$pid" 2>/dev/null || break; sleep 0.5; done
    kill -0 "$pid" 2>/dev/null && kill -9 "$pid"
    echo "stopped paper ($pid)"
  fi
  rm -f "$DIR/paper.pid"
}
fetch() {  # $1 jar $2 url $3 sha $4 name: download once, verify before publishing
  [ -f "$1" ] && return 0
  echo "downloading $4"
  # Unique temp per process: concurrent shards sharing one cache must not clobber each other's .part.
  local tmp="$1.part.$$"
  curl -fsSL -o "$tmp" "$2" || { rm -f "$tmp"; die "download of $4 failed"; }
  [ "$(sha "$tmp")" = "$3" ] || { rm -f "$tmp"; die "checksum mismatch for $4"; }
  mv -f "$tmp" "$1"
}
secret() {  # $1 = file; created once, owner-readable only
  [ -f "$1" ] || (umask 077 && head -c 24 /dev/urandom | base64 | tr -d '/+=\n' > "$1")
}

case "$CMD" in
up)
  startup_seconds=${CRAFTMAX_STARTUP_SECONDS:-240}
  [[ "$startup_seconds" =~ ^[0-9]{1,3}$ ]] || die "CRAFTMAX_STARTUP_SECONDS must be an integer from 30 to 600"
  if (( 10#$startup_seconds < 30 || 10#$startup_seconds > 600 )); then
    die "CRAFTMAX_STARTUP_SECONDS must be an integer from 30 to 600"
  fi
  [[ "${CRAFTMAX_MAX_HELPERS_PER_OWNER:-1}" =~ ^[1-9][0-9]*$ ]] || die "CRAFTMAX_MAX_HELPERS_PER_OWNER must be a positive integer"
  # Offline-mode players can impersonate names: permit loopback or an explicit
  # tailnet address only. A whitelist is an extra fence, not authentication.
  python3 "$HERE/validate-bind.py" "$BIND" "${WHITELIST:-}" || exit 1
  alive && { echo "already running ($(cat "$DIR/paper.pid")); state in $DIR"; exit 0; }
  for p in "$MC_PORT" "$PAPER_MC_PORT" "$RCON_PORT" "$ADAPTER_PORT"; do listening "$p" && die "port $p on $BIND is already in use"; done
  [ -f "$ADAPTER_JAR" ] || die "no adapter jar at $ADAPTER_JAR; run (cd adapter && ./gradlew jar) first"
  JAVA="${JAVA:-$("$HERE/jdk.sh")}" || die "no Java 25 (demo/jdk.sh failed)"
  fetch "$PAPER_JAR" "$PAPER_URL" "$PAPER_SHA" "$PAPER_NAME"
  fetch "$PROXY_JAR" "$PROXY_URL" "$PROXY_SHA" "$PROXY_NAME"
  # Capture before this launch truncates paper.log (opening/away restart in one suite run).
  if [ -n "${CRAFTMAX_CLOSE_EVIDENCE:-}" ]; then
    python3 "$HERE/capture-close.py" "$DIR" "$CRAFTMAX_CLOSE_EVIDENCE" pre-start || echo "close capture failed" >&2
  fi
  mkdir -p "$DIR/paper/plugins/CraftmaxAdapter"
  secret "$DIR/rcon.secret"; secret "$DIR/adapter.token"
  WHITE=false; [ "$BIND" = 127.0.0.1 ] || WHITE=true
  echo "eula=true" > "$DIR/paper/eula.txt"   # accepted by the operator who set this demo up, as in coworld-minecraft
  GENERATOR='{"layers":[{"block":"minecraft:bedrock","height":1},{"block":"minecraft:stone","height":140}],"biome":"minecraft:plains"}'
  cat > "$DIR/paper/server.properties" <<EOF
server-ip=$BIND
server-port=$PAPER_MC_PORT
online-mode=false
white-list=$WHITE
enforce-whitelist=$WHITE
enable-rcon=true
rcon.port=$RCON_PORT
rcon.password=$(cat "$DIR/rcon.secret")
broadcast-rcon-to-ops=false
enable-query=false
motd=craftmax reference demo
max-players=20
view-distance=8
simulation-distance=6
difficulty=peaceful
gamemode=survival
pvp=false
spawn-protection=0
level-type=minecraft\:flat
level-seed=1
generator-settings=$GENERATOR
generate-structures=false
max-tick-time=-1
enforce-secure-profile=false
pause-when-empty-seconds=0
EOF
  # Disposable fixture clients reconnect rapidly from one tailnet address. Bukkit's
  # default 4 s throttle exempts loopback only; do not mistake that throttle for
  # a whitelist refusal. This generated demo config is not a production policy.
  printf 'settings:\n  connection-throttle: 0\n' > "$DIR/paper/bukkit.yml"
  chmod 600 "$DIR/paper/server.properties"
  if [ "$WHITE" = true ]; then
    # Offline-mode UUIDs: a version-3 UUID of "OfflinePlayer:<name>", as the server computes them.
    python3 - ${WHITELIST:-} > "$DIR/paper/whitelist.json" <<'PY'
import hashlib, json, sys, uuid
def offline(n):
    b = bytearray(hashlib.md5(("OfflinePlayer:" + n).encode()).digest())
    b[6] = (b[6] & 0x0F) | 0x30; b[8] = (b[8] & 0x3F) | 0x80
    return str(uuid.UUID(bytes=bytes(b)))
print(json.dumps([{"uuid": offline(n), "name": n} for n in sys.argv[1:]]))
PY
  fi
  cp "$ADAPTER_JAR" "$DIR/paper/plugins/craftmax-adapter.jar"
  # Conformance-only protection callbacks live in a separate jar, never the adapter.
  if [ -f "$ROOT/adapter/build/libs/craftmax-protection-fixture.jar" ]; then
    cp "$ROOT/adapter/build/libs/craftmax-protection-fixture.jar" "$DIR/paper/plugins/craftmax-protection-fixture.jar"
  fi
  TRANSPORT="${CRAFTMAX_TRANSPORT:-ws}"; AUTH="${ADAPTER_AUTH:-token}"
  case "$TRANSPORT/$AUTH" in ws/token|wss/token|tls/token|wss/mtls|tls/mtls) ;; *) die "invalid transport/auth" ;; esac
  if [ "$TRANSPORT" != ws ]; then
    JAVA_HOME="$("$HERE/jdk.sh" home)" bash "$HERE/certs.sh" "$DIR/tls"
  fi
  flightdeck_spawn=false
  if [ "${CRAFTMAX_DECK_SPAWN:-0}" = 1 ]; then flightdeck_spawn=true; fi
  cat > "$DIR/paper/plugins/CraftmaxAdapter/config.yml" <<EOF
bind: $BIND
port: $ADAPTER_PORT
token-file: $DIR/adapter.token
server-name: ${SERVER_NAME:-demo-a}
max-helpers-per-owner: ${CRAFTMAX_MAX_HELPERS_PER_OWNER:-1}
flightdeck-spawn: $flightdeck_spawn
claim-radius: ${CRAFTMAX_CLAIM_RADIUS:-8}
default-class: ${CRAFTMAX_DEFAULT_CLASS:-minor}
area-max-cells: ${CRAFTMAX_AREA_MAX_CELLS:-96}
mesh:
  registry: '${CRAFTMAX_MESH_REGISTRY:-}'
  fixture-terrain: '${CRAFTMAX_FIXTURE_TERRAIN:-}'
  side: '${CRAFTMAX_MESH_SIDE:-}'
  peer: '${CRAFTMAX_MESH_PEER:-}'
  player-key: '${CRAFTMAX_PLAYER_KEY:-}'
transport: $TRANSPORT
auth: $AUTH
tls:
  key-store: $DIR/tls/server.p12
  trust-store: $DIR/tls/trust.p12
  password-file: $DIR/tls/password
away-work:
  default: '${CRAFTMAX_AWAY_WORK:-off}'
  minutes: ${CRAFTMAX_AWAY_MINUTES:-15}
  actions: ${CRAFTMAX_AWAY_ACTIONS:-100}
creative-helper: ${CRAFTMAX_CREATIVE_HELPER:-false}
enforce-claims: ${CRAFTMAX_ENFORCE_CLAIMS:-true}
optional-acts:
  interact: ${CRAFTMAX_INTERACT:-${CRAFTMAX_CREATIVE_HELPER:-false}}
  clear_area: ${CRAFTMAX_CLEAR_AREA:-false}
  fill_area: ${CRAFTMAX_FILL_AREA:-false}
  blueprint: ${CRAFTMAX_BLUEPRINT:-false}
  collect: ${CRAFTMAX_COLLECT:-false}
  torch: ${CRAFTMAX_TORCH:-false}
  harvest: ${CRAFTMAX_HARVEST:-false}
  till_sow: ${CRAFTMAX_TILL_SOW:-false}
  explore: ${CRAFTMAX_EXPLORE:-false}
  craft: ${CRAFTMAX_CRAFT:-false}
  smelt: ${CRAFTMAX_SMELT:-false}
EOF
  printf '%s\n%s\n' "$TRANSPORT" "$AUTH" > "$DIR/transport"
  ( cd "$DIR/paper" && exec nice -n 10 "$JAVA" -Xms1G "-Xmx${PAPER_XMX:-2G}" -XX:+UseG1GC -jar "$PAPER_JAR" --nogui > "$DIR/paper.log" 2>&1 ) &
  echo $! > "$DIR/paper.pid"
  # Ports and plugin initialization are independent observations. Keep waiting
  # for their conjunction; an open MC/RCON socket is not an adapter-load failure.
  # One shared deadline also covers a delayed adapter endpoint, without an inner
  # wait that could miss an exited child or extend the startup budget.
  ready_deadline=$((SECONDS + 10#$startup_seconds))
  while (( SECONDS < ready_deadline )); do
    alive || { echo "paper exited early; tail of $DIR/paper.log:" >&2; tail -20 "$DIR/paper.log" >&2; exit 1; }
    if listening "$PAPER_MC_PORT" && listening "$RCON_PORT" && listening "$ADAPTER_PORT" &&
       grep -q 'CraftmaxAdapter enabled' "$DIR/paper.log"; then
      break
    fi
    sleep 1
  done
  alive || die "paper exited before the owner bridge started; see $DIR/paper.log"
  (( SECONDS < ready_deadline )) || { stop; die "paper did not become ready (MC/RCON/adapter ports and CraftmaxAdapter enabled) in $startup_seconds s; see $DIR/paper.log"; }
  # Loopback test-owner bridge: Mineflayer 1.21.8 -> Paper 26.4. Frontend compression is off
  # (ViaProxy compression/login callbacks race on auto-read); no checks, retries or physics are relaxed.
  mkdir -p "$DIR/proxy"
  ( cd "$DIR/proxy" && exec nice -n 10 "$JAVA" -Xms128M -Xmx512M -jar "$PROXY_JAR" cli \
      --bind-address "$BIND:$MC_PORT" --backend-address "$BIND:$PAPER_MC_PORT" --backend-version '"26.4"' \
      --auth-method NONE --frontend-online-mode false --chat-signing false --compression-threshold=-1 \
      < /dev/null > "$DIR/proxy.log" 2>&1 ) &
  echo $! > "$DIR/proxy.pid"
  bridge_deadline=$((SECONDS + 60))
  while (( SECONDS < bridge_deadline )); do
    kill -0 "$(cat "$DIR/proxy.pid")" 2>/dev/null || { echo "owner bridge exited; tail of $DIR/proxy.log:" >&2; tail -20 "$DIR/proxy.log" >&2; stop; exit 1; }
    if listening "$MC_PORT"; then
      printf '%s\n' "$PAPER_MC_PORT" > "$DIR/paper-port"
      echo "up: paper 26.4 $PAPER_MC_PORT (native), owner bridge $MC_PORT, rcon $RCON_PORT, adapter $ADAPTER_PORT on $BIND (whitelist $WHITE); state in $DIR"
      exit 0
    fi
    sleep 1
  done
  stop; die "owner bridge did not listen on $BIND:$MC_PORT in 60 s; see $DIR/proxy.log"
  ;;
down) stop ;;
wipe)
  stop
  rm -rf "$DIR/paper"
  echo "wiped $DIR/paper"
  ;;
env)
  [ -f "$DIR/rcon.secret" ] || die "no server state in $DIR; run up first"
  if [ -f "$DIR/transport" ]; then
    MODE=()
    while IFS= read -r line; do MODE+=("$line"); done < "$DIR/transport"
    printf 'export CRAFTMAX_TRANSPORT=%q ADAPTER_AUTH=%q\n' "${MODE[0]}" "${MODE[1]}"
    if [ "${MODE[0]}" != ws ]; then printf 'export ADAPTER_CA_FILE=%q\n' "$DIR/tls/ca.pem"; fi
    if [ "${MODE[1]}" = mtls ]; then printf 'export ADAPTER_CERT_FILE=%q ADAPTER_KEY_FILE=%q\n' "$DIR/tls/client.pem" "$DIR/tls/client.key"; fi
  fi
  printf 'export MC_HOST=%q MC_PORT=%q RCON_PORT=%q RCON_PASSWORD=%q ADAPTER_PORT=%q ADAPTER_TOKEN_FILE=%q CRAFTMAX_STATE=%q PAPER_MC_PORT=%q\n' "$BIND" "$MC_PORT" "$RCON_PORT" "$(cat "$DIR/rcon.secret")" "$ADAPTER_PORT" "$DIR/adapter.token" "$DIR" "$PAPER_MC_PORT"
  ;;
status)
  alive && echo "paper: running ($(cat "$DIR/paper.pid"))" || echo "paper: stopped"
  [ -f "$DIR/proxy.pid" ] && kill -0 "$(cat "$DIR/proxy.pid")" 2>/dev/null && echo "owner bridge: running ($(cat "$DIR/proxy.pid"))" || echo "owner bridge: stopped"
  for p in "$MC_PORT" "$PAPER_MC_PORT" "$RCON_PORT" "$ADAPTER_PORT"; do listening "$p" && echo "port $p: open" || echo "port $p: closed"; done
  ;;
*) echo "usage: server.sh up|down|wipe|env|status"; exit 2 ;;
esac
