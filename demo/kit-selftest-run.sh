#!/usr/bin/env bash
# Internal fixture: runs only the extracted kit, never repository test imports.
set -euo pipefail
python3 - <<'PY'
import socket
from pathlib import Path
names = sorted(p.name for p in Path('/sys/class/net').iterdir())
assert names == ['lo'], f'not loopback-only: {names}'
s = socket.socket()
s.settimeout(1)
try:
    s.connect(('192.0.2.1', 443))
except OSError:
    pass
else:
    raise SystemExit('external networking unexpectedly available')
finally:
    s.close()
print('isolation PASS: interfaces=lo; external connection refused', flush=True)
PY
mkdir -p /reports
export CRAFTMAX_KIT_PUBLIC_REPORTS=1
cp /kit/MANIFEST.json /reports/MANIFEST.json
sha256sum /fixture/jars/craftmax-adapter.jar /fixture/jars/version-check-disabled.jar > /reports/adapter-builds.sha256
node driver/kit/run.mjs --list > /reports/checks.jsonl
cleanup() {
  /fixture/demo/server.sh down --mesh
  /fixture/demo/server.sh down
  # The mounted sanitized reports must be readable by the host artifact uploader.
  find /reports -mindepth 1 -exec chmod a+rX '{}' +
}
trap cleanup EXIT
group="${CRAFTMAX_KIT_GROUP:-all}"
variant_selection="${CRAFTMAX_KIT_VARIANT:-all}"
suite_args=()
variants=(reference version-check-disabled)
if [ "$group" != all ] || [ "$variant_selection" != all ]; then
  node /fixture/kit-shards.mjs "$group" "$variant_selection" > /reports/selected-suites.txt
  while IFS= read -r suite; do suite_args+=(--suite "$suite"); done < /reports/selected-suites.txt
  variants=("$variant_selection")
fi
for variant in "${variants[@]}"; do
  export CRAFTMAX_STATE="/state/$variant"
  export ADAPTER_JAR="/fixture/jars/craftmax-adapter.jar"
  if [ "$variant" != reference ]; then export ADAPTER_JAR="/fixture/jars/version-check-disabled.jar"; fi
  mkdir -p "$CRAFTMAX_STATE/paper"
  cp -a /fixture/paper-assets/. "$CRAFTMAX_STATE/paper/"
  /fixture/demo/server.sh up
  # The archive contains no server launchers. Supply the border suite's portable
  # manifest from a separate, fresh, loopback-only two-Paper/Velocity fixture.
  export CRAFTMAX_MESH_STATE="/state/$variant-mesh" MESH_BASE_PORT=27665
  if [ "$group" = all ] || [ "$group" = border ]; then
  for side in a b; do
    mkdir -p "$CRAFTMAX_MESH_STATE/$side/paper"
    cp -a /fixture/paper-assets/. "$CRAFTMAX_MESH_STATE/$side/paper/"
  done
  /fixture/demo/server.sh up --mesh
  export CRAFTMAX_MESH_MANIFEST="$CRAFTMAX_MESH_STATE/mesh.json"
  fi
  # Credential values never appear in argv, output or the durable evidence.
  python3 - <<'PY'
import json, os
from pathlib import Path
s = os.environ['CRAFTMAX_STATE']
cfg = json.loads(Path('/kit/driver/kit/config.sample.json').read_text())
cfg.update({
 'host':'127.0.0.1', 'url':'ws://127.0.0.1:25680', 'token_file':s+'/adapter.token',
 'minecraft':{'port':25665}, 'rcon':{'port':25675,'password_file':s+'/rcon.secret'},
 'action_log':s+'/paper/plugins/CraftmaxAdapter/actions.jsonl',
 'restart':{'stop':['bash','/fixture/demo/server.sh','down'],'start':['bash','/fixture/demo/server.sh','up']}
})
p=Path('/state/config.json'); p.write_text(json.dumps(cfg)); p.chmod(0o600)
PY
  set +e
  node driver/kit/run.mjs --config /state/config.json --out "/reports/$variant" "${suite_args[@]}"
  code=$?
  set -e
  printf '%s\n' "$code" > "/reports/$variant.exit"
  /fixture/demo/server.sh down
  cp "$CRAFTMAX_STATE/paper.log" "/reports/$variant-paper.log"
  if [ "$group" = all ] || [ "$group" = border ]; then
  /fixture/demo/server.sh down --mesh
  for side in a b; do
    cp "$CRAFTMAX_MESH_STATE/$side/paper.log" "/reports/$variant-mesh-$side-paper.log"
  done
  cp "$CRAFTMAX_MESH_STATE/velocity.log" "/reports/$variant-velocity.log"
  fi
done
node /fixture/kit-selftest-verify.mjs /reports "$group" "$variant_selection"
