#!/usr/bin/env bash
# Requires Docker on Linux; asset acquisition happens at build, not test time.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-$ROOT/dist/kit-qualification}"
[ ! -e "$OUT" ] || { echo 'selftest: output already exists' >&2; exit 2; }
mkdir -p "$OUT"
# Capability-dropped container root cannot bypass the host directory's owner.
# This is a fresh, dedicated sanitized-report directory, never server state.
chmod 1777 "$OUT"
OUT="$(cd "$(dirname "$OUT")" && pwd)/$(basename "$OUT")"
STAGE="$(mktemp -d)"
IMAGE="craftmax-kit-selftest:$(date +%s)-$$"
CONTAINER=''
cleanup() {
  if [ -n "$CONTAINER" ]; then
    docker exec "$CONTAINER" find /reports -mindepth 1 -path /reports/security -prune -o -exec chmod a+rX '{}' + >/dev/null 2>&1 || true
    docker rm -f "$CONTAINER" >/dev/null
  fi
  docker image rm --no-prune "$IMAGE" >/dev/null 2>&1 || true
  rm -rf "$STAGE"
}
trap cleanup EXIT
# Avoid testing an adapter/spec revision different from the current checkout.
git -C "$ROOT" diff --exit-code HEAD -- adapter spec minds/core/build-palette.json demo/jdk.sh demo/server.sh demo/mesh.sh demo/validate-bind.py >/dev/null || {
  echo 'selftest: commit adapter/spec/launcher changes first' >&2; exit 2;
}
[ -z "$(git -C "$ROOT" ls-files --others --exclude-standard -- adapter spec)" ] || {
  echo 'selftest: commit or remove untracked adapter/spec files first' >&2; exit 2;
}
# Explicit build context excludes .git, local state, credentials and dependencies.
mkdir -p "$STAGE/dist" "$STAGE/demo"
bash "$ROOT/demo/kit.sh" "$STAGE/dist"
git -C "$ROOT" archive HEAD adapter spec minds/core/build-palette.json | tar -xf - -C "$STAGE"
for file in jdk.sh server.sh mesh.sh validate-bind.py kit-selftest.Dockerfile kit-selftest-run.sh kit-isolation.py kit-selftest-verify.mjs kit-shards.mjs; do
  cp "$ROOT/demo/$file" "$STAGE/demo/$file"
done
docker build -t "$IMAGE" -f "$STAGE/demo/kit-selftest.Dockerfile" "$STAGE"
# Qualification always gates the exact saved image; no environment opt-out.
# Keep the archive and sanitized provenance even on failure, private to the owner.
mkdir -m 700 "$OUT/security" "$OUT.private-security"
# Never place raw image layers in the Actions report-upload tree: a failed
# all-layer secret scan may mean the archive contains credential material.
(umask 077; docker save "$IMAGE" -o "$OUT.private-security/image.tar")
python3 -m unittest discover -s "$ROOT/scripts" -p test_qualification_budget.py
python3 "$ROOT/connector/security/image_secrets.py" "$OUT.private-security/image.tar"
python3 "$ROOT/connector/security/scan.py" --image "$OUT.private-security/image.tar" \
  --qualification-out "$OUT/security/budget-evidence.json" --cache-dir "$STAGE/trivy-cache"

# Reports are host-backed from the first suite onward, including on cancellation.
CONTAINER="$(docker create --init --network none --cap-drop ALL --security-opt no-new-privileges \
  --mount "type=bind,source=$OUT,target=/reports" \
  -e CRAFTMAX_KIT_GROUP="${CRAFTMAX_KIT_GROUP:-all}" \
  -e CRAFTMAX_KIT_VARIANT="${CRAFTMAX_KIT_VARIANT:-all}" "$IMAGE")"
set +e
docker start -a "$CONTAINER"
START_CODE=$?
set -e
CODE="$(docker inspect --format '{{.State.ExitCode}}' "$CONTAINER")"
[ "$START_CODE" -eq 0 ] || CODE="$START_CODE"

[ "$CODE" -eq 0 ] || { echo "selftest failed ($CODE); reports: $OUT" >&2; exit "$CODE"; }
# Regrade on the host too; replace the container-owned verdict, not its evidence.
rm -f "$OUT/qualification.json"
node "$ROOT/demo/kit-selftest-verify.mjs" "$OUT" "${CRAFTMAX_KIT_GROUP:-all}" "${CRAFTMAX_KIT_VARIANT:-all}"
printf 'Qualification reports: %s\n' "$OUT"
