#!/usr/bin/env bash
# Disposable Velocity + PicoLimbo parking fixture. NOT a production restart plan.
# Opt-in only: CRAFTMAX_RESTART_DISPOSABLE=yes
#   demo/restart-profile.sh up|down|env|status|restart-paper [parking]
# parking: proxy+limbo only (Paper unavailable). State: ~/.cache/craftmax/restart
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
CMD="${1:-status}"
MODE="${2:-}"
CACHE_ROOT="${XDG_CACHE_HOME:-$HOME/.cache}/craftmax"
DIR="$(mkdir -p "${CRAFTMAX_RESTART_STATE:-${CRAFTMAX_STATE:-$CACHE_ROOT/restart}}" && cd "${CRAFTMAX_RESTART_STATE:-${CRAFTMAX_STATE:-$CACHE_ROOT/restart}}" && pwd)"
BASE="${RESTART_BASE_PORT:-28665}"
die() { echo "restart-profile.sh: $*" >&2; exit 1; }
[[ "$BASE" =~ ^[0-9]{1,5}$ ]] || die 'RESTART_BASE_PORT must be an integer of at most five digits'
BASE=$((10#$BASE))
(( BASE > 0 && BASE + 200 <= 65535 )) || die 'RESTART_BASE_PORT must be between 1 and 65335'
[ "${BIND:-127.0.0.1}" = 127.0.0.1 ] || die 'restart fixture requires BIND=127.0.0.1'
require_opt_in() {
  [ "${CRAFTMAX_RESTART_DISPOSABLE:-}" = yes ] || die 'set CRAFTMAX_RESTART_DISPOSABLE=yes; this fixture is opt-in and disposable'
}
MC=$BASE; PAPER_MC=$((BASE + 1)); RCON=$((BASE + 10)); ADAPTER=$((BASE + 15)); LIMBO=$((BASE + 50)); PROXY=$((BASE + 200))
READY="$DIR/paper.ready"
CACHE="$(mkdir -p "$CACHE_ROOT/cache" && cd "$CACHE_ROOT/cache" && pwd)"
VELOCITY_NAME=velocity-3.5.1-615.jar
VELOCITY_SHA=b4e3164df5377346854dc6cb9e6a78022b1946ff69e89676313f5f6f1c6f0fb3
VELOCITY_JAR="${VELOCITY_JAR:-$CACHE/$VELOCITY_NAME}"
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) PL_NAME=pico_limbo_linux-x86_64-musl.tar.gz; PL_SHA=20a1576bd61fbd0df40857d227f1e75a18e327e040a6b8914fbbba56463240d2 ;;
  Linux-aarch64) PL_NAME=pico_limbo_linux-aarch64-musl.tar.gz; PL_SHA=4173fa69b900f7e03369073a23b28be015ad8ac6e3c3e8ee637597535ddb1a2e ;;
  Darwin-arm64) PL_NAME=pico_limbo_macos-aarch64.tar.gz; PL_SHA=f11407d8e2b3bfe67d73a81ea27925bb0da6865751f4867395eb6388f3126255 ;;
  *) die "no PicoLimbo pin for $(uname -s) $(uname -m)" ;;
esac
PL_TAG='v1.5.2+mc1.21.8'
PL_URL="https://github.com/Quozul/PicoLimbo/releases/download/${PL_TAG}/${PL_NAME}"
PL_ARCHIVE="${PL_ARCHIVE:-$CACHE/$PL_NAME}"
sha() { if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1; }
listening() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
alive() { [ -f "$1" ] && kill -0 "$(cat "$1")" 2>/dev/null; }
backend() {
  BIND=127.0.0.1 CRAFTMAX_STATE="$DIR/paper" SERVER_NAME=demo-a \
    MC_PORT="$MC" PAPER_MC_PORT="$PAPER_MC" RCON_PORT="$RCON" ADAPTER_PORT="$ADAPTER" \
    ADAPTER_JAR="$DIR/adapter.jar" CRAFTMAX_TRANSPORT=ws ADAPTER_AUTH=token \
    "$HERE/server.sh" "$1"
}
stop_pid() {
  local file="$1"
  if alive "$file"; then
    local pid; pid="$(cat "$file")"; kill "$pid"
    for _ in $(seq 40); do kill -0 "$pid" 2>/dev/null || break; sleep 0.5; done
    kill -0 "$pid" 2>/dev/null && kill -9 "$pid"
  fi
  rm -f "$file"
}
stop_all() {
  rm -f "$READY"
  stop_pid "$DIR/velocity.pid"
  stop_pid "$DIR/limbo.pid"
  if [ -d "$DIR/paper" ]; then backend down; fi
}
fetch() {
  [ -f "$1" ] && [ "$(sha "$1")" = "$3" ] && return 0
  local part="$1.part.$$"
  curl --connect-timeout 15 --max-time 180 -fsSL -o "$part" "$2" || { rm -f "$part"; die "download of $4 failed"; }
  [ "$(sha "$part")" = "$3" ] || { rm -f "$part"; die "checksum mismatch for $4"; }
  mv "$part" "$1"
}
render() {
  mkdir -p "$DIR/velocity/plugins" "$DIR/limbo" "$DIR/paper"
  chmod 700 "$DIR"
  python3 - "$DIR" "$MC" "$RCON" "$ADAPTER" "$LIMBO" "$PROXY" "$PAPER_MC" <<'PY'
import json, pathlib, sys
root=pathlib.Path(sys.argv[1]); mc,rcon,adapter,limbo,proxy,paper_mc=map(int,sys.argv[2:])
paper=root/'paper'
manifest=dict(
  host='127.0.0.1', minecraft=mc, rcon=rcon, adapter=adapter, paper_minecraft=paper_mc,
  state=str(paper), token_file=str(paper/'adapter.token'), rcon_password_file=str(paper/'rcon.secret'),
  proxy=dict(host='127.0.0.1', port=proxy), limbo=dict(host='127.0.0.1', port=limbo),
  ready_file=str(root/'paper.ready'))
(root/'restart.json').write_text(json.dumps(manifest, indent=2)+'\n')
PY
  cat > "$DIR/velocity/velocity.toml" <<EOF
config-version = "2.7"
bind = "127.0.0.1:$PROXY"
motd = "craftmax disposable restart parking"
show-max-players = 20
online-mode = false
force-key-authentication = false
player-info-forwarding-mode = "none"
announce-forge = false
kick-existing-players = false
ping-passthrough = "DISABLED"
enable-player-address-logging = false
[servers]
paper = "127.0.0.1:$MC"
limbo = "127.0.0.1:$LIMBO"
try = ["paper", "limbo"]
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
  cat > "$DIR/limbo/server.toml" <<EOF
bind = "127.0.0.1:$LIMBO"
welcome_message = ""
action_bar = "craftmax parking"
default_game_mode = "spectator"
hardcore = false
fetch_player_skins = false
[forwarding.velocity]
enabled = false
secret = ""
[forwarding.bungee_cord]
enabled = false
bungee_guard = false
tokens = []
[server_list]
reply_to_status = true
max_players = 20
message_of_the_day = "craftmax disposable parking"
EOF
}
compile_plugin() {
  local java javac jar
  java="$("$HERE/jdk.sh")"
  javac="$(dirname "$java")/javac"
  jar="$(dirname "$java")/jar"
  [ -x "$javac" ] || die "javac missing at $javac"
  mkdir -p "$DIR/plugin-build"
  "$javac" --release 21 -cp "$VELOCITY_JAR" -d "$DIR/plugin-build" \
    "$HERE/reconnect/src/main/java/com/craftmax/demo/ReconnectPlugin.java"
  cp "$HERE/reconnect/src/main/resources/velocity-plugin.json" "$DIR/plugin-build/"
  (cd "$DIR/plugin-build" && "$jar" cf "$DIR/velocity/plugins/craftmax-reconnect.jar" .)
}
limbo_bin() {
  local bin
  bin="$(find "$DIR/limbo" -maxdepth 2 -type f \( -name pico_limbo -o -name 'pico_limbo*' \) ! -name '*.toml' | head -n 1)"
  [ -n "$bin" ] || die "PicoLimbo binary missing after extract"
  chmod +x "$bin"
  printf '%s\n' "$bin"
}
start_parking() {
  fetch "$VELOCITY_JAR" "https://fill-data.papermc.io/v1/objects/$VELOCITY_SHA/$VELOCITY_NAME" "$VELOCITY_SHA" Velocity
  fetch "$PL_ARCHIVE" "$PL_URL" "$PL_SHA" PicoLimbo
  tar -xzf "$PL_ARCHIVE" -C "$DIR/limbo"
  compile_plugin
  local java bin
  java="${JAVA:-$("$HERE/jdk.sh")}"
  bin="$(limbo_bin)"
  (cd "$DIR/limbo" && exec "$bin" < /dev/null > "$DIR/limbo.log" 2>&1) &
  echo $! > "$DIR/limbo.pid"
  export CRAFTMAX_RESTART_READY_FILE="$READY"
  (cd "$DIR/velocity" && exec nice -n 10 "$java" -Xms128M "-Xmx${VELOCITY_XMX:-384M}" -jar "$VELOCITY_JAR" < /dev/null > "$DIR/velocity.log" 2>&1) &
  echo $! > "$DIR/velocity.pid"
  for _ in $(seq 60); do
    listening "$LIMBO" && listening "$PROXY" && break
    alive "$DIR/limbo.pid" || die "PicoLimbo exited; see $DIR/limbo.log"
    alive "$DIR/velocity.pid" || die "Velocity exited; see $DIR/velocity.log"
    sleep 1
  done
  listening "$LIMBO" || die "PicoLimbo failed to listen; see $DIR/limbo.log"
  listening "$PROXY" || die "Velocity failed to listen; see $DIR/velocity.log"
}
case "$CMD" in
up)
  require_opt_in
  [ "$MODE" = parking ] || [ "$MODE" = '' ] || die 'usage: restart-profile.sh up [parking]'
  for pidfile in "$DIR/paper/paper.pid" "$DIR/velocity.pid" "$DIR/limbo.pid"; do
    alive "$pidfile" && die "existing process in $pidfile; down this fixture first"
  done
  for port in "$MC" "$PAPER_MC" "$RCON" "$ADAPTER" "$LIMBO" "$PROXY"; do
    listening "$port" && die "loopback port $port is already in use"
  done
  render
  trap 'result=$?; trap - EXIT; if [ "$result" != 0 ]; then stop_all; fi; exit "$result"' EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  if [ "$MODE" != parking ]; then
    [ -f "${ADAPTER_JAR:-$ROOT/adapter/build/libs/craftmax-adapter.jar}" ] || die 'build the reference adapter jar first'
    cp "${ADAPTER_JAR:-$ROOT/adapter/build/libs/craftmax-adapter.jar}" "$DIR/adapter.jar"
  fi
  start_parking
  if [ "$MODE" != parking ]; then
    backend up
    : > "$READY"
  fi
  echo "restart parking up: proxy 127.0.0.1:$PROXY limbo $LIMBO; manifest $DIR/restart.json"
  ;;
restart-paper)
  require_opt_in
  [ -f "$DIR/restart.json" ] || die 'no restart manifest; run up first'
  alive "$DIR/velocity.pid" || die 'proxy is not running; up first'
  rm -f "$READY"
  [ -f "${ADAPTER_JAR:-$ROOT/adapter/build/libs/craftmax-adapter.jar}" ] || die 'build the reference adapter jar first'
  [ -f "$DIR/adapter.jar" ] || cp "${ADAPTER_JAR:-$ROOT/adapter/build/libs/craftmax-adapter.jar}" "$DIR/adapter.jar"
  backend down
  backend up
  : > "$READY"
  echo "paper restarted; readiness $READY"
  ;;
down) stop_all ;;
env)
  [ -f "$DIR/restart.json" ] || die 'no restart manifest; run up first'
  printf 'export CRAFTMAX_RESTART_STATE=%q CRAFTMAX_STATE=%q CRAFTMAX_RESTART_MANIFEST=%q RESTART_BASE_PORT=%q\n' "$DIR" "$DIR/paper" "$DIR/restart.json" "$BASE"
  printf 'export MC_HOST=127.0.0.1 MC_PORT=%q RCON_PORT=%q ADAPTER_PORT=%q ADAPTER_TOKEN_FILE=%q RCON_PASSWORD_FILE=%q PAPER_MC_PORT=%q\n' "$MC" "$RCON" "$ADAPTER" "$DIR/paper/adapter.token" "$DIR/paper/rcon.secret" "$PAPER_MC"
  printf 'export VELOCITY_PORT=%q LIMBO_PORT=%q CRAFTMAX_RESTART_READY_FILE=%q\n' "$PROXY" "$LIMBO" "$READY"
  ;;
status)
  if [ -d "$DIR/paper" ]; then backend status; else echo 'paper: not started'; fi
  if alive "$DIR/velocity.pid"; then echo "velocity: running ($(cat "$DIR/velocity.pid"))"; else echo 'velocity: stopped'; fi
  if alive "$DIR/limbo.pid"; then echo "picolimbo: running ($(cat "$DIR/limbo.pid"))"; else echo 'picolimbo: stopped'; fi
  if listening "$PROXY"; then echo "proxy port $PROXY: open"; else echo "proxy port $PROXY: closed"; fi
  if [ -f "$READY" ]; then echo "readiness: present"; else echo "readiness: absent"; fi
  ;;
*) echo 'usage: restart-profile.sh up|down|env|status|restart-paper [parking]' >&2; exit 2 ;;
esac
