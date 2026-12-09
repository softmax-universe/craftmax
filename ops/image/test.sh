#!/usr/bin/env bash
# Complete config-only product smoke on owned real Paper. Not foundation checks.
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${AIDE_SOURCE:?supply clean pinned backend checkout (no inference)}"
engine="${CONTAINER_ENGINE:-docker}"
image="${RUNTIME_IMAGE:-craftmax-product:local}"
if [[ -z "${IMAGE_EVIDENCE_DIR:-}" ]]; then
    export IMAGE_EVIDENCE_DIR="$(mktemp -d "${TMPDIR:?}/product-image-XXXXXXXX")"
else
    mkdir -m 0700 "$IMAGE_EVIDENCE_DIR"
fi
export IMAGE_EVIDENCE_DIR="$(cd "$IMAGE_EVIDENCE_DIR" && pwd)"
export CONTAINER_ENGINE="$engine"
python3 ops/image/context.py | "$engine" build -f ops/image/Dockerfile --target product -t "$image" -
"$engine" save "$image" > "$IMAGE_EVIDENCE_DIR/image.tar"
pin="$(python3 ops/image/manifest.py create --archive "$IMAGE_EVIDENCE_DIR/image.tar" --manifest "$IMAGE_EVIDENCE_DIR/image.json" --version ops/image/product-version.json)"
export QUALIFIED_PRODUCT_IMAGE="$(python3 ops/image/manifest.py verify --archive "$IMAGE_EVIDENCE_DIR/image.tar" --manifest "$IMAGE_EVIDENCE_DIR/image.json" --pin "$pin")"
"$engine" load --input "$IMAGE_EVIDENCE_DIR/image.tar"
"$engine" run --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges "$QUALIFIED_PRODUCT_IMAGE" version
"$engine" run --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges --entrypoint python3 "$QUALIFIED_PRODUCT_IMAGE" -c \
 'import os,pathlib; assert os.getuid()==10001; assert all(not pathlib.Path(p).exists() for p in ("/app/adapter","/app/demo","/app/connector/test","/app/connector/runtime/paper_echo.mjs","/opt/aide/tests","/opt/aide/image")); assert pathlib.Path("/opt/aide/controller/controller.ts").is_file(); assert all(not pathlib.Path("/app/connector/runtime/"+n+".py").exists() for n in ("aide_shim","aide_session")); assert pathlib.Path("/app/connector/runtime/product/policy.mjs").is_file(); print("PASS genuine backend/product payload; no Paper/adapter/echo/test payload")'
export CRAFTMAX_STATE="$IMAGE_EVIDENCE_DIR/paper"
export JAVA_HOME="$(demo/jdk.sh home)"
(cd adapter && ./gradlew --no-daemon test jar)
trap 'demo/server.sh down' EXIT
demo/server.sh up
eval "$(demo/server.sh env)"
node --test ops/image/product-paper.test.mjs 2>&1 | tee "$IMAGE_EVIDENCE_DIR/paper-smoke.tap"
python3 -c 'import json,os; p=os.environ["IMAGE_EVIDENCE_DIR"]; d=json.load(open(p+"/smoke-summary.json")); assert len(d["results"])==3 and d["tests"]==4; print(json.dumps(d))'
printf 'Private image/smoke evidence retained: %s\nManifest pin: %s\n' "$IMAGE_EVIDENCE_DIR" "$pin"
