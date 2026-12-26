#!/usr/bin/env bash
# Foundation-only checks. This is NOT T-OPS-image/story or upgrade acceptance.
set -euo pipefail
cd "$(dirname "$0")/../.."
engine="${CONTAINER_ENGINE:-docker}"
image="${RUNTIME_IMAGE:-craftmax-runtime-foundation:local}"
python3 -m unittest discover -s ops/image -p test_context.py -v
python3 -m unittest discover -s ops/image -p test_manifest.py -v
python3 -m unittest discover -s ops/image -p test_boundary.py -v
python3 ops/image/boundary.py
python3 ops/image/context.py | "$engine" build -f ops/image/Dockerfile --target verification -t "$image-check" -
"$engine" run --rm --read-only --cap-drop ALL --security-opt no-new-privileges \
    --tmpfs /tmp:rw,noexec,nosuid,mode=1777 --tmpfs /run/helper:rw,noexec,nosuid,uid=10001,gid=10001,mode=0700 \
    "$image-check"
"$engine" run --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges \
    --entrypoint python3 "$image-check" -c \
    'import subprocess; r=subprocess.run(["craftmax-minecraft-body-surface"],capture_output=True); assert r.returncode==1 and r.stderr.startswith(b"usage: craftmax-minecraft-body-surface"), r; print("PASS packaged Surface 0.2 adapter runs")'
python3 ops/image/context.py | "$engine" build -f ops/image/Dockerfile --target runtime -t "$image" -
"$engine" run --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges "$image" version
"$engine" run --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges --entrypoint python3 "$image" -c \
    'import os,pathlib; assert os.getuid()==10001; assert all(not pathlib.Path(p).exists() for p in ("/app/adapter", "/app/demo", "/app/connector/runtime/fixture.mjs", "/app/connector/test", "/app/ops/image/test_service.py", "/usr/local/bin/craftmax-surface-peer")); print("PASS runtime payload: non-root, no reference server/adapter/test fixture")'
"$engine" run --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges --entrypoint node "$image" --input-type=module -e \
    'import assert from "node:assert/strict"; const catalog=await import("./connector/capability-catalog.mjs"); assert.equal(typeof catalog.toolName,"function"); const sdk=await import("@softmax/craftmax-client"); assert.equal(typeof sdk.Connector,"function"); const {ownerTextRoot}=await import("./driver/src/text-authority.mjs"); assert.equal(ownerTextRoot(),"/state/.craftmax-text-safety"); for (const p of ["core/index.js","model-port/index.js","instructions/index.js","limits/index.js","memory/index.js","menu/index.js","replies/index.js","reply-filter/index.js","villager/mind.js"]) await import("./minds/"+p); console.log("PASS Minecraft capability catalog, trusted endpoint authority and nine packaged mind modules import offline; persistent owner root under /state")'
image_id="$("$engine" image inspect "$image" --format '{{.Id}}')"
# Local content custody only: these pins are NOT publisher signatures. Retain
# explicitly requested private artifacts for the separate image/log scan owner.
if [[ -n "${IMAGE_EVIDENCE_DIR:-}" ]]; then
    mkdir -m 0700 "$IMAGE_EVIDENCE_DIR"
    evidence="$IMAGE_EVIDENCE_DIR"
else
    evidence="$(mktemp -d)"
    trap 'rm -rf "$evidence"' EXIT
fi
# Open the file in this shell so a rootful engine wrapper cannot make it unreadable
# to the unprivileged verifier (docker save --output would inherit wrapper UID).
"$engine" save "$image_id" > "$evidence/image.tar"
pin="$(python3 ops/image/manifest.py create --archive "$evidence/image.tar" --manifest "$evidence/image.json")"
verified_id="$(python3 ops/image/manifest.py verify --archive "$evidence/image.tar" --manifest "$evidence/image.json" --pin "$pin")"
if [[ "$verified_id" != "$image_id" ]]; then
    echo 'Verified archive ID differs from the local Docker ID. Check image store compatibility.' >&2
    exit 1
fi
# Only load AFTER verification. Deployment likewise uses this returned immutable
# local ID, not a mutable tag or a registry-manifest digest inferred from it.
"$engine" load --input "$evidence/image.tar"
"$engine" run --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges "$verified_id" version
printf 'PASS local archive custody: manifest=%s image=%s\n' "$pin" "$verified_id"