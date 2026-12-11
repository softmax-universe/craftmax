#!/usr/bin/env bash
# Unified local Fabric 26.3 demo launcher (server + daytime/weather lock + client + Command Deck + macOS PTT).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODE="creative"
VERIFY=0
START_CLIENT=1
START_PTT=1
REBUILD=0
PLAYER="${CRAFTMAX_PLAYER:-daveeyb}"
MC_PORT="${MC_PORT:-25665}"
ADAPTER_PORT="${ADAPTER_PORT:-25680}"
RCON_PORT="${RCON_PORT:-25675}"
DECK_PORT="${COMMAND_DECK_PORT:-25800}"
# Opt into a multi-helper demo with CRAFTMAX_MAX_HELPERS_PER_OWNER=2 (or higher).
MAX_HELPERS_PER_OWNER="${CRAFTMAX_MAX_HELPERS_PER_OWNER:-1}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --mode) MODE="${2:?missing mode}"; shift 2 ;;
    --creative) MODE="creative"; shift ;;
    --survival) MODE="survival"; shift ;;
    --verify) VERIFY=1; shift ;;
    --no-client) START_CLIENT=0; shift ;;
    --no-ptt) START_PTT=0; shift ;;
    --rebuild) REBUILD=1; shift ;;
    -h|--help)
      echo "Usage: $0 [--mode creative|survival] [--no-client] [--no-ptt] [--rebuild]"
      echo "       $0 --verify [--creative]  # disposable headless creative loop; no client/PTT"
      exit 0 ;;
    *) echo "Unknown arg: $1" >&2; exit 2 ;;
  esac
done

if [[ "$MODE" != "creative" && "$MODE" != "survival" ]]; then
  echo "Invalid --mode '$MODE' (expected creative or survival)" >&2
  exit 2
fi

# The verifier owns the fresh Fabric/ViaProxy fixture, real Deck, and teardown.
# Dispatch before the installed-world, Docker, client, and macOS PTT path below.
# exec preserves its failure status and delivers shutdown signals directly.
if [[ "$VERIFY" == "1" ]]; then
  if [[ "$MODE" != "creative" ]]; then
    echo "--verify supports creative mode only" >&2
    exit 2
  fi
  cd "$ROOT"
  exec node "$ROOT/demo/verify-live-loop.mjs"
fi

CREATIVE_HELPER="false"
[[ "$MODE" == "creative" ]] && CREATIVE_HELPER="true"

JAVA25_HOME="$("$ROOT/demo/jdk.sh" --major 25 home)"
JAVA25="$JAVA25_HOME/bin/java"
CACHE="$HOME/.cache/craftmax"
SERVER="$CACHE/fabric-live"
SECRETS="$CACHE/server"
ADAPTER_JAR="$ROOT/adapter/fabric/build/libs/craftmax-fabric-adapter.jar"

if [[ "$REBUILD" == "1" || ! -f "$ADAPTER_JAR" ]]; then
  echo "[demo] Building Fabric 26.3 adapter jar..."
  (export JAVA_HOME="$JAVA25_HOME" && cd "$ROOT/adapter/fabric" && ./gradlew --no-daemon jar)
fi

mkdir -p "$SERVER/mods" "$SERVER/config/craftmax" "$SECRETS"
if [[ ! -f "$SECRETS/adapter.token" ]]; then python3 -c "import secrets; print(secrets.token_hex(24))" > "$SECRETS/adapter.token"; chmod 600 "$SECRETS/adapter.token"; fi
if [[ ! -f "$SECRETS/rcon.secret" ]]; then python3 -c "import secrets; print(secrets.token_hex(16))" > "$SECRETS/rcon.secret"; chmod 600 "$SECRETS/rcon.secret"; fi

# Stop existing Fabric server if running
if [[ -f "$SERVER/fabric.pid" ]]; then
  OLD_PID="$(cat "$SERVER/fabric.pid" || true)"
  if [[ -n "$OLD_PID" ]] && kill -0 "$OLD_PID" 2>/dev/null; then
    kill -TERM "$OLD_PID" 2>/dev/null || true
    for _ in $(seq 1 20); do kill -0 "$OLD_PID" 2>/dev/null || break; sleep 0.5; done
    kill -9 "$OLD_PID" 2>/dev/null || true
  fi
fi

# Update adapter jar & config (claims OFF by default, mode-matched creative-helper)
cp "$ADAPTER_JAR" "$SERVER/mods/craftmax-fabric-adapter.jar"
cp "$SECRETS/adapter.token" "$SERVER/config/craftmax/token"
chmod 600 "$SERVER/config/craftmax/token"
cat > "$SERVER/config/craftmax/adapter.properties" <<PROPS
bind=127.0.0.1
port=$ADAPTER_PORT
server-name=fabric-a
auth=token
transport=ws
token-file=token
enforce-claims=false
creative-helper=$CREATIVE_HELPER
max-helpers-per-owner=$MAX_HELPERS_PER_OWNER
optional-area-acts=true
area-max-cells=2000
demo-overlapping-claims=true
PROPS

# Update server.properties gamemode to match --mode
if [[ -f "$SERVER/server.properties" ]]; then
  python3 - "$SERVER/server.properties" "$MODE" "$MC_PORT" "$RCON_PORT" <<'PY'
import sys
from pathlib import Path
p, mode, mc_port, rcon_port = Path(sys.argv[1]), sys.argv[2], sys.argv[3], sys.argv[4]
lines = []
seen = set()
for line in p.read_text().splitlines():
    if line.startswith("gamemode="): lines.append(f"gamemode={mode}"); seen.add("gamemode")
    elif line.startswith("server-port="): lines.append(f"server-port={mc_port}"); seen.add("server-port")
    elif line.startswith("rcon.port="): lines.append(f"rcon.port={rcon_port}"); seen.add("rcon.port")
    elif line.startswith("max-tick-time="): lines.append("max-tick-time=-1"); seen.add("max-tick-time")
    else: lines.append(line)
if "gamemode" not in seen: lines.append(f"gamemode={mode}")
if "max-tick-time" not in seen: lines.append("max-tick-time=-1")
p.write_text("\n".join(lines) + "\n")
PY
fi

echo "[demo] Starting Fabric 26.3 server (mode=$MODE, claims=off, :$MC_PORT)..."
(cd "$SERVER" && nohup "$JAVA25" -Xms512M -Xmx2G -jar fabric-server-launch.jar --nogui >/dev/null 2>&1 </dev/null & echo $! > "$SERVER/fabric.pid")
for i in $(seq 1 45); do
  if lsof -iTCP:"$MC_PORT" -sTCP:LISTEN -P -n >/dev/null 2>&1 && lsof -iTCP:"$ADAPTER_PORT" -sTCP:LISTEN -P -n >/dev/null 2>&1 && lsof -iTCP:"$RCON_PORT" -sTCP:LISTEN -P -n >/dev/null 2>&1; then
    echo "[demo] Fabric 26.3 ready in ${i}s"
    break
  fi
  sleep 1
done

# Apply daytime, clear weather, op, and adult class via RCON
RCON_PASSWORD="$(tr -d '\r\n' < "$SECRETS/rcon.secret")"
(cd "$ROOT" && RCON_PASSWORD="$RCON_PASSWORD" RCON_PORT="$RCON_PORT" PLAYER="$PLAYER" MODE="$MODE" node -e '
import("./driver/src/rcon.mjs").then(async ({Rcon}) => {
  const rcon = await Rcon.connect({host:"127.0.0.1", port:Number(process.env.RCON_PORT), password:process.env.RCON_PASSWORD, timeoutMs:2000});
  try {
    for (const cmd of [
      "op " + process.env.PLAYER,
      "helper class " + process.env.PLAYER + " adult",
      "time set day",
      "weather clear",
      "gamerule advance_time false",
      "gamerule advance_weather false",
      "defaultgamemode " + process.env.MODE
    ]) { await rcon.run(cmd); }
  } finally { rcon.close(); }
});
')

# Discover existing Fabric Pip body & 32-hex owner hash if present
read -r BODY_ID OWNER_ID < <(python3 - "$SERVER/config/craftmax" <<'PY'
import hashlib, hmac, json, sys
from pathlib import Path
cfg = Path(sys.argv[1])
st_path = cfg / "state.json"
key_path = cfg / "player-key"
if st_path.exists() and key_path.exists():
    st = json.loads(st_path.read_text())
    key = key_path.read_bytes()
    helpers = list(st.get("helpers", {}).values())
    if helpers:
        h = helpers[0]
        pid = "p_" + hmac.new(key, h["owner"].encode("utf-8"), hashlib.sha256).hexdigest()[:32]
        print(h["id"], pid)
        sys.exit(0)
print("", "")
PY
)

if [[ ! -d "$ROOT/driver/node_modules/@softmax/craftmax-client" ]]; then
  echo "[demo] Installing driver dependencies..."
  npm --prefix "$ROOT/driver" install --no-audit --no-fund
fi
if [[ ! -d "$ROOT/connector/node_modules" ]]; then
  echo "[demo] Installing connector dependencies..."
  npm --prefix "$ROOT/connector" install --no-audit --no-fund
fi

if [[ -n "$BODY_ID" && -n "$OWNER_ID" ]]; then
  echo "[demo] Launching Command Deck (:$DECK_PORT) pinned to $BODY_ID ($OWNER_ID)..."
  docker rm -f craftmax-command-deck >/dev/null 2>&1 || true
  nohup token-broker exec --scope openrouter --reason "CraftMax Fabric demo Command Deck" -- \
    token-broker exec --scope user/openai-bb-phone --reason "CraftMax Fabric demo Voice" -- \
    sh -c "
      exec docker run --rm --name craftmax-command-deck --network host \
        --user \"\$(id -u):\$(id -g)\" --read-only --cap-drop ALL --security-opt no-new-privileges \
        --security-opt seccomp=unconfined --security-opt apparmor=unconfined \
        --tmpfs /tmp:exec --tmpfs /workspace:exec,mode=1777 \
        --mount \"type=bind,source=$ROOT,target=$ROOT,readonly\" \
        --mount \"type=bind,source=$SECRETS,target=$SECRETS,readonly\" \
        -e OPENROUTER_API_KEY -e OPENAI_API_KEY \
        -e VOICE_TTS_SPEED=1.25 -e RCON_PORT=$RCON_PORT -e RCON_PASSWORD=\"$RCON_PASSWORD\" \
        -e AIDE2_HARNESS_V4=/opt/aide -e AIDE_WORKSPACE=/workspace/deck \
        -e AIDE_SPEAKER_MODEL=openrouter/anthropic/claude-sonnet-5.5 -e AIDE_SPEAKER_THINKING=off \
        -e AIDE_PI_MODEL=openrouter/anthropic/claude-sonnet-5.5 \
        -e AIDE_SPEAKER_MODEL_CONFIG=/workspace/deck/model.json -e AIDE_BUILDER_MODEL_CONFIG=/workspace/deck/model.json \
        -e ADAPTER_TOKEN_FILE=\"$SECRETS/adapter.token\" -e ADAPTER_URL=ws://127.0.0.1:$ADAPTER_PORT \
        -e CRAFTMAX_BODY=$BODY_ID -e CRAFTMAX_OWNER=$OWNER_ID \
        -e COMMAND_DECK_PORT=$DECK_PORT -e DECK_ENTRY=\"$ROOT/examples/aide-command-deck/run-v4.mjs\" \
        --entrypoint sh aide-harness-v4:demo -c \"mkdir -p /workspace/deck && cp -r /opt/aide/seed/coglets.git /workspace/deck/coglets.git && ln -s /opt/aide/controller/node_modules /workspace/deck/node_modules && node -e \\\"const f=require(\\\\\\\"fs\\\\\\\"),r=JSON.parse(f.readFileSync(\\\\\\\"/opt/aide/seed/registry.json\\\\\\\",\\\\\\\"utf8\\\\\\\"));delete r.craftmax;f.writeFileSync(\\\\\\\"/workspace/deck/registry.json\\\\\\\",JSON.stringify(r));f.writeFileSync(\\\\\\\"/workspace/deck/model.json\\\\\\\",JSON.stringify({providers:{openrouter:{apiKey:process.env.OPENROUTER_API_KEY}}}),{mode:0o600})\\\" && exec node \\\"\\\$DECK_ENTRY\\\"\"
    " >/tmp/craftmax-deck.log 2>&1 </dev/null &
  sleep 3
  echo "[demo] Command Deck live at http://127.0.0.1:$DECK_PORT/"
else
  echo "[demo] No helper spawned yet in Fabric world; join 127.0.0.1:$MC_PORT, run /helper spawn Pip, then re-run $0 --no-client."
fi

if [[ "$START_CLIENT" == "1" ]] && ! pgrep -f "net.minecraft.client.main.Main.*--version 26.3" >/dev/null 2>&1; then
  echo "[demo] Launching Minecraft 26.3 client into 127.0.0.1:$MC_PORT..."
  python3 - "$JAVA25" "$PLAYER" "$MC_PORT" <<'PY'
import json, platform, subprocess, sys
from pathlib import Path
java, player, port = sys.argv[1], sys.argv[2], sys.argv[3]
mc = Path.home() / "Library/Application Support/minecraft"
meta = json.loads((mc / "versions/26.3/26.3.json").read_text())
arch = "arm64" if platform.machine() == "arm64" else "x86_64"
cp = []
for lib in meta.get("libraries", []):
    rules = lib.get("rules")
    if rules:
        allow = False
        for r in rules:
            os_rule = r.get("os", {})
            if not os_rule or (os_rule.get("name") == "osx" and ("arch" not in os_rule or os_rule["arch"] == arch)):
                allow = (r["action"] == "allow")
        if not allow: continue
    dl = lib.get("downloads", {}).get("artifact")
    if dl: cp.append(str(mc / "libraries" / dl["path"]))
cp.append(str(mc / "versions/26.3/26.3.jar"))
natives = mc / "bin/26.3-natives"
natives.mkdir(parents=True, exist_ok=True)
cmd = [java, "-XstartOnFirstThread", "-Xmx2G", f"-Djava.library.path={natives}",
       f"-Dorg.lwjgl.system.SharedLibraryExtractPath={natives}", "-cp", ":".join(cp),
       meta["mainClass"], "--username", player, "--version", "26.3", "--gameDir", str(mc),
       "--assetsDir", str(mc / "assets"), "--assetIndex", str(meta["assetIndex"]["id"]),
       "--uuid", "7790bd7d-0220-3ff5-b5f9-cf99f4c13f75", "--accessToken", "0",
       "--versionType", "release", "--quickPlayMultiplayer", f"127.0.0.1:{port}"]
subprocess.Popen(cmd, cwd=mc, stdout=open("/tmp/mc-26.3-client.log", "wb"), stderr=subprocess.STDOUT, start_new_session=True)
PY
fi

if [[ "$START_PTT" == "1" ]] && ! pgrep -f "craftmax-ptt" >/dev/null 2>&1; then
  echo "[demo] Starting single macOS PTT window..."
  osascript -e "tell application \"Terminal\" to do script \"cd '$ROOT' && CRAFTMAX_PTT_TTS=1 bash examples/macos-ptt/launch.sh\""
fi

echo "[demo] Done! Fabric 26.3 ($MODE, daytime, clear weather, claims off) + Command Deck http://127.0.0.1:$DECK_PORT/"
