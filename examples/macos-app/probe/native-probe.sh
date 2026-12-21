#!/bin/bash
# Native acceptance probe: launches the built CraftMax.app against a local mock Flightdeck page
# (loopback only), drives the WKWebView bridge and reads the app's status file. No TCC use, no world access.
set -euo pipefail
cd "$(dirname "$0")/.."
app="${1:-$PWD/build/CraftMax.app}"
work=$(mktemp -d "${TMPDIR:-/tmp}/craftmax-probe.XXXXXXXX")
port=${CRAFTMAX_PROBE_PORT:-25871}
cleanup(){ [[ -n "${srv:-}" ]] && kill "$srv" 2>/dev/null || true; [[ -n "${pid:-}" ]] && kill "$pid" 2>/dev/null || true; rm -rf "$work"; }
trap cleanup EXIT
fp=$(printf 'tok' | shasum -a 256 | cut -d' ' -f1)
cat > "$work/workspace.json" <<J
{"origin":"http://127.0.0.1:$port","owner":"Owner","body":"h_probe","world":"w","adapterUrl":"ws://127.0.0.1:25680","tokenFingerprint":"$fp","version":"0.1"}
J
cat > "$work/page.html" <<H
<!doctype html><title>mock deck</title><body>mock<script>
const post=v=>{window.dispatchEvent(new CustomEvent('craftmax-workspace-observation',{detail:v}));window.webkit.messageHandlers.craftmaxWorkspace.postMessage(v);};
const health={status:{connected:true,runtime_ready:true,mode:'coglet',body:'h_probe'},state:{data:{owner:{player:'Owner'}}},
 workspace:{observed:{world:'w',version:'0.1',session:'probe-session'},owner:'Owner',world:'w',adapterUrl:'ws://127.0.0.1:25680',tokenFingerprint:'$fp',version:'0.1'}};
const q=new URLSearchParams(location.search);
const blocked=async()=>{try{await fetch('/api/chat',{method:'POST'});return false;}catch(e){return e.message.includes('command not sent');}};
let admissionOK=false;
(async()=>{
  if(!await blocked())return;
  post({type:'health',overview:health});
  try{await fetch('/api/chat',{method:'POST'});}catch{return;}
  post({type:'health',overview:{...health,workspace:{...health.workspace,world:'WRONG'}}});
  if(!await blocked())return;
  post({type:'lost'});
  if(!await blocked())return;
  admissionOK=true;
})();
const publish=()=>post({type:'health',overview:admissionOK?health:{...health,status:{...health.status,runtime_ready:false}}});
setTimeout(publish,700);
// No health tick between admission and render: receipt loss must invalidate
// Ready immediately, not wait for another stream snapshot to notice it.
setTimeout(()=>post({type:'admitted',id:'c1'}),1500);
setTimeout(()=>post({type:'rendered',id:'c1'}),3500);
setTimeout(publish,4200);
setTimeout(()=>post({type:'lost'}),6000);
</script>
H
cp "$work/page.html" "$work/index.html"
mkdir -p "$work/api"
cat > "$work/api/overview" <<J
{"workspace":{"observed":{"world":"w","version":"0.1","session":"probe-session"},"owner":"Owner","world":"w","adapterUrl":"ws://127.0.0.1:25680","tokenFingerprint":"$fp","version":"0.1"}}
J
python3 -m http.server "$port" --bind 127.0.0.1 --directory "$work" >"$work/server.log" 2>&1 & srv=$!
# A cold CI worker may not have started Python before WKWebView navigates.
# Verify this owned child and the exact page, not merely a listening port.
ready=false
for _ in $(seq 1 100); do
  kill -0 "$srv" 2>/dev/null || { printf 'Probe HTTP child exited\n'; exit 1; }
  if curl --silent --fail "http://127.0.0.1:$port/" -o "$work/served.html" && cmp -s "$work/page.html" "$work/served.html"; then
    ready=true; break
  fi
  sleep 0.1
done
[[ "$ready" == true ]] || { printf 'Probe HTTP page unavailable\n'; exit 1; }
export CRAFTMAX_WORKSPACE_CONFIG="$work/workspace.json" CRAFTMAX_STATUS_FILE="$work/status.json" CRAFTMAX_INSTANCE_LOCK_FILE="$work/instance.lock"
"$app/Contents/MacOS/CraftMax" & pid=$!
seen=""
for _ in $(seq 1 120); do
  sleep 0.1
  [[ -f "$work/status.json" ]] || continue
  s=$(python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));print(d["state"],d["pendingCommands"])' "$work/status.json" 2>/dev/null || true)
  [[ -n "$s" && "$s" != "${seen##*,}" ]] && seen="$seen,$s"
done
echo "observed:$seen"
# Second instance must exit without becoming a duplicate.
"$app/Contents/MacOS/CraftMax" & dup=$!
sleep 2
if kill -0 "$dup" 2>/dev/null; then echo "FAIL duplicate instance alive"; kill "$dup"; exit 1; fi
echo "single-instance OK"
case "$seen" in
  *"starting 0"*"ready 0"*"disconnected 1"*"ready 0"*"disconnected 0"*) echo "PROBE PASS";;
  *) echo "PROBE FAIL"; exit 1;;
esac
