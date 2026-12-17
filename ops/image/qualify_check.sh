#!/usr/bin/env bash
# Owned disposable reference proof, never production enrollment or deployment.
set -euo pipefail
cd "$(dirname "$0")/../.."
proof="$(mktemp -d)"
chmod 700 "$proof"
trap 'rm -rf "$proof"' EXIT
export IMAGE_EVIDENCE_DIR="$proof/image"
bash ops/image/check.sh
node connector/credentials.mjs issue "$proof/old" >/dev/null
node connector/credentials.mjs issue "$proof/new" >/dev/null
export CRAFTMAX_MESH_OLD="$proof/old" CRAFTMAX_MESH_NEW="$proof/new" CRAFTMAX_MESH_OUT="$proof/mesh"
# Raw fixture diagnostics stay external/private and are not uploaded, including
# failure paths. The operator can inspect them locally without publishing values.
if ! npm --prefix connector run paper:mesh >"$proof/mesh-run.log" 2>&1; then
    printf 'owned mesh capture failed (diagnostics suppressed)\n' >&2
    exit 1
fi
python3 - "$proof" <<'PY'
import importlib.util
import json
from pathlib import Path
import sys
spec = importlib.util.spec_from_file_location('qualification', 'ops/image/qualify_secrets.py')
q = importlib.util.module_from_spec(spec)
spec.loader.exec_module(q)
p = Path(sys.argv[1])
try:
    pin = q.sha(p / 'image/image.json')
    image_id = q.manifest.verify(p / 'image/image.tar', p / 'image/image.json', pin)
    result = q.qualify(p / 'image/image.tar', p / 'image/image.json', pin, image_id,
                       p / 'mesh', q.sha(p / 'mesh/qualification.json'), p / 'old', p / 'new')
except Exception:
    raise SystemExit('secrecy qualification failed (details suppressed)')
Path('mesh-secrecy-proof.json').write_text(json.dumps(result, indent=2) + '\n')
print(json.dumps(result, sort_keys=True))
PY
