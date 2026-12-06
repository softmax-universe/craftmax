#!/usr/bin/env bash
# Requires Docker on Linux; asset acquisition happens at build, not test time.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-$ROOT/dist/kit-qualification}"
[ ! -e "$OUT" ] || { echo 'selftest: output already exists' >&2; exit 2; }
mkdir -p "$(dirname "$OUT")"
OUT="$(cd "$(dirname "$OUT")" && pwd)/$(basename "$OUT")"
STAGE="$(mktemp -d)"
IMAGE="craftmax-kit-selftest:$(date +%s)-$$"
CONTAINER=''
cleanup() {
  [ -z "$CONTAINER" ] || docker rm -f "$CONTAINER" >/dev/null
  docker image rm --no-prune "$IMAGE" >/dev/null 2>&1 || true
  rm -rf "$STAGE"
}
trap cleanup EXIT
# Avoid testing an adapter/spec revision different from the current checkout.
git -C "$ROOT" diff --exit-code HEAD -- adapter spec demo/jdk.sh demo/server.sh demo/mesh.sh demo/validate-bind.py >/dev/null || {
  echo 'selftest: commit adapter/spec/launcher changes first' >&2; exit 2;
}
[ -z "$(git -C "$ROOT" ls-files --others --exclude-standard -- adapter spec)" ] || {
  echo 'selftest: commit or remove untracked adapter/spec files first' >&2; exit 2;
}
# Explicit build context excludes .git, local state, credentials and dependencies.
mkdir -p "$STAGE/dist" "$STAGE/demo"
bash "$ROOT/demo/kit.sh" "$STAGE/dist"
git -C "$ROOT" archive HEAD adapter spec | tar -xf - -C "$STAGE"
for file in jdk.sh server.sh mesh.sh validate-bind.py kit-selftest.Dockerfile kit-selftest-run.sh kit-selftest-verify.mjs; do
  cp "$ROOT/demo/$file" "$STAGE/demo/$file"
done
docker build -t "$IMAGE" -f "$STAGE/demo/kit-selftest.Dockerfile" "$STAGE"
if [ "${CRAFTMAX_SCAN_IMAGE:-0}" = 1 ]; then
  docker save "$IMAGE" -o "$STAGE/image.tar"
  python3 "$ROOT/connector/security/image_secrets.py" "$STAGE/image.tar"
  python3 "$ROOT/connector/security/scan.py" --image "$STAGE/image.tar"
  rm "$STAGE/image.tar"
fi
CONTAINER="$(docker create --init --network none --cap-drop ALL --security-opt no-new-privileges "$IMAGE")"
set +e
docker start -a "$CONTAINER"
START_CODE=$?
set -e
CODE="$(docker inspect --format '{{.State.ExitCode}}' "$CONTAINER")"
[ "$START_CODE" -eq 0 ] || CODE="$START_CODE"
docker cp "$CONTAINER:/reports" "$OUT"
[ "$CODE" -eq 0 ] || { echo "selftest failed ($CODE); reports: $OUT" >&2; exit "$CODE"; }
node "$ROOT/demo/kit-selftest-verify.mjs" "$OUT"
printf 'Qualification reports: %s\n' "$OUT"
