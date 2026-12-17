#!/usr/bin/env bash
# Disposable reference fixture, NOT a production deliverable or production proxy policy.
# Two offline Paper adapters behind an offline Velocity proxy, loopback ONLY.
# server.sh up|down|env|status --mesh; state defaults to ~/.cache/craftmax/mesh.
# MESH_BASE_PORT defaults to 26665. CRAFTMAX_STATE selects the entire mesh root.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
CMD="${1:-status}"
CACHE_ROOT="${XDG_CACHE_HOME:-$HOME/.cache}/craftmax"
DIR="$(mkdir -p "${CRAFTMAX_MESH_STATE:-${CRAFTMAX_STATE:-$CACHE_ROOT/mesh}}" && cd "${CRAFTMAX_MESH_STATE:-${CRAFTMAX_STATE:-$CACHE_ROOT/mesh}}" && pwd)"
BASE="${MESH_BASE_PORT:-26665}"
die() { echo "mesh.sh: $*" >&2; exit 1; }
[[ "$BASE" =~ ^[0-9]+$ ]] || die 'MESH_BASE_PORT must be an integer'
BASE=$((10#$BASE))
(( BASE > 0 && BASE + 200 <= 65535 )) || die 'MESH_BASE_PORT must be between 1 and 65335'
[ "${BIND:-127.0.0.1}" = 127.0.0.1 ] || die 'mesh fixture requires BIND=127.0.0.1'
PROXY=$((BASE + 200))
REGISTRY="$DIR/registry.json"; PLAYER_KEY="$DIR/player.key"
CACHE="$(mkdir -p "$CACHE_ROOT/cache" && cd "$CACHE_ROOT/cache" && pwd)"
# Pin from https://fill.papermc.io/v3/projects/velocity/versions/4.4.1/builds/1
# Upstream artifact bundles netty-handler 4.2.22.Final (CVE-2026-75595 fixed).
VELOCITY_NAME=velocity-4.4.1-1.jar
VELOCITY_SHA=b42e65870c967e066c4ec464fcebfa115658facb676e0cce6077116b094e0b78
VELOCITY_JAR="${VELOCITY_JAR:-$CACHE/$VELOCITY_NAME}"
sha() { if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1; }
listening() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
alive() { [ -f "$1" ] && kill -0 "$(cat "$1")" 2>/dev/null; }
backend() {
  local side="$1" command="$2" offset=0 peer=demo-b mesh_side=west
  if [ "$side" = b ]; then offset=100; peer=demo-a; mesh_side=east; fi
  BIND=127.0.0.1 CRAFTMAX_STATE="$DIR/$side" SERVER_NAME="demo-$side" \
    MC_PORT=$((BASE + offset)) PAPER_MC_PORT=$((BASE + offset + 1)) \
    RCON_PORT=$((BASE + offset + 10)) ADAPTER_PORT=$((BASE + offset + 15)) \
    CRAFTMAX_MESH_REGISTRY="$REGISTRY" CRAFTMAX_MESH_SIDE="$mesh_side" CRAFTMAX_MESH_PEER="$peer" \
    CRAFTMAX_PLAYER_KEY="$PLAYER_KEY" ADAPTER_JAR="$DIR/adapter.jar" CRAFTMAX_TRANSPORT=ws ADAPTER_AUTH=token \
    "$HERE/server.sh" "$command"
}
stop_proxy() {
  if alive "$DIR/velocity.pid"; then
    local pid; pid="$(cat "$DIR/velocity.pid")"; kill "$pid"
    for _ in $(seq 40); do kill -0 "$pid" 2>/dev/null || break; sleep 0.5; done
    kill -0 "$pid" 2>/dev/null && kill -9 "$pid"
    echo "stopped velocity ($pid)"
  fi
  rm -f "$DIR/velocity.pid"
}
stop_all() { stop_proxy; backend b down; backend a down; }
render() {
  mkdir -p "$DIR/velocity" "$DIR/a" "$DIR/b"
  chmod 700 "$DIR"
  python3 - "$DIR" "$BASE" <<'PY'
import json, os, pathlib, sys
root = pathlib.Path(sys.argv[1]); base = int(sys.argv[2])
key = root / 'player.key'
if not key.exists():
    fd = os.open(key, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, 'wb') as f: f.write(os.urandom(32))
if key.stat().st_size != 32: raise SystemExit('player.key must contain exactly 32 bytes')
key.chmod(0o600)
manifest = {}
for side, offset in [('a', 0), ('b', 100)]:
    state = root / side
    manifest[side] = dict(host='127.0.0.1', minecraft=base+offset,
        rcon=base+offset+10, adapter=base+offset+15, state=str(state),
        token_file=str(state/'adapter.token'), rcon_password_file=str(state/'rcon.secret'))
manifest.update(proxy=dict(host='127.0.0.1', port=base+200),
    registry=str(root/'registry.json'), player_key=str(key))
(root/'mesh.json').write_text(json.dumps(manifest, indent=2)+'\n')
PY
  cat > "$DIR/velocity/velocity.toml" <<EOF
config-version = "2.7"
bind = "127.0.0.1:$PROXY"
motd = "craftmax disposable mesh"
show-max-players = 20
online-mode = false
force-key-authentication = false
player-info-forwarding-mode = "none"
announce-forge = false
kick-existing-players = false
ping-passthrough = "DISABLED"
enable-player-address-logging = false
[servers]
a = "127.0.0.1:$BASE"
b = "127.0.0.1:$((BASE + 100))"
try = ["a"]
[forced-hosts]
[advanced]
compression-threshold = 256
compression-level = -1
login-ratelimit = 0
connection-timeout = 5000
read-timeout = 30000
haproxy-protocol = false
bungee-plugin-message-channel = true
log-command-executions = false
log-player-connections = false
accepts-transfers = false
[query]
enabled = false
EOF
}
case "$CMD" in
up)
  # Refuse partial/running state instead of adopting or stopping a sibling process.
  for pidfile in "$DIR/a/paper.pid" "$DIR/b/paper.pid" "$DIR/velocity.pid"; do
    alive "$pidfile" && die "existing process in $pidfile; down this fixture first"
  done
  for port in "$BASE" "$((BASE+1))" "$((BASE+10))" "$((BASE+15))" "$((BASE+100))" "$((BASE+101))" "$((BASE+110))" "$((BASE+115))" "$PROXY"; do
    listening "$port" && die "loopback port $port is already in use"
  done
  [ -f "${ADAPTER_JAR:-$HERE/../adapter/build/libs/craftmax-adapter.jar}" ] || die 'build the reference adapter jar first'
  JAVA="${JAVA:-$("$HERE/jdk.sh")}"; export JAVA
  if [ ! -f "$VELOCITY_JAR" ]; then
    curl -fsSL -o "$VELOCITY_JAR.part" "https://fill-data.papermc.io/v1/objects/$VELOCITY_SHA/$VELOCITY_NAME" || { rm -f "$VELOCITY_JAR.part"; die 'Velocity download failed'; }
    [ "$(sha "$VELOCITY_JAR.part")" = "$VELOCITY_SHA" ] || { rm -f "$VELOCITY_JAR.part"; die 'Velocity checksum mismatch'; }
    mv "$VELOCITY_JAR.part" "$VELOCITY_JAR"
  fi
  [ "$(sha "$VELOCITY_JAR")" = "$VELOCITY_SHA" ] || die 'Velocity checksum mismatch'
  render
  # Pin one validated artifact for BOTH servers; never copy a rebuilding Gradle jar twice.
  cp "${ADAPTER_JAR:-$HERE/../adapter/build/libs/craftmax-adapter.jar}" "$DIR/adapter.jar"
  "$(dirname "$JAVA")/jar" tf "$DIR/adapter.jar" >/dev/null || die 'invalid adapter jar (build must finish before mesh up)'
  trap 'result=$?; trap - EXIT; if [ "$result" != 0 ]; then stop_all; fi; exit "$result"' EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  backend a up
  backend b up
  (cd "$DIR/velocity" && exec nice -n 10 "$JAVA" -Xms128M "-Xmx${VELOCITY_XMX:-384M}" -jar "$VELOCITY_JAR" < /dev/null > "$DIR/velocity.log" 2>&1) &
  echo $! > "$DIR/velocity.pid"
  for _ in $(seq 60); do
    listening "$PROXY" && break
    alive "$DIR/velocity.pid" || die "Velocity exited; see $DIR/velocity.log"
    sleep 1
  done
  listening "$PROXY" || die "Velocity failed to listen; see $DIR/velocity.log"
  echo "mesh up: proxy 127.0.0.1:$PROXY (/server a|b); manifest $DIR/mesh.json"
  ;;
down) stop_all ;;
env)
  [ -f "$DIR/mesh.json" ] || die 'no mesh manifest; run up first'
  # Paths only: do not export model settings, tokens, passwords, or key bytes.
  printf 'export CRAFTMAX_MESH_STATE=%q CRAFTMAX_STATE=%q CRAFTMAX_MESH_MANIFEST=%q MESH_BASE_PORT=%q\n' "$DIR" "$DIR/a" "$DIR/mesh.json" "$BASE"
  printf 'export MC_HOST=127.0.0.1 MC_PORT=%q RCON_PORT=%q ADAPTER_PORT=%q ADAPTER_TOKEN_FILE=%q RCON_PASSWORD_FILE=%q\n' "$BASE" "$((BASE+10))" "$((BASE+15))" "$DIR/a/adapter.token" "$DIR/a/rcon.secret"
  printf 'export EAST_MC_HOST=127.0.0.1 EAST_MC_PORT=%q EAST_RCON_PORT=%q EAST_ADAPTER_PORT=%q EAST_ADAPTER_TOKEN_FILE=%q EAST_RCON_PASSWORD_FILE=%q EAST_CRAFTMAX_STATE=%q\n' "$((BASE+100))" "$((BASE+110))" "$((BASE+115))" "$DIR/b/adapter.token" "$DIR/b/rcon.secret" "$DIR/b"
  printf 'export VELOCITY_PORT=%q CRAFTMAX_MESH_REGISTRY=%q CRAFTMAX_PLAYER_KEY=%q\n' "$PROXY" "$REGISTRY" "$PLAYER_KEY"
  ;;
status)
  backend a status; backend b status
  if alive "$DIR/velocity.pid"; then echo "velocity: running ($(cat "$DIR/velocity.pid"))"; else echo 'velocity: stopped'; fi
  if listening "$PROXY"; then echo "proxy port $PROXY: open"; else echo "proxy port $PROXY: closed"; fi
  ;;
*) echo 'usage: mesh.sh up|down|env|status' >&2; exit 2 ;;
esac
