#!/bin/sh
set -eu
HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec node "$HERE/../verify.mjs" "${1:-/logs/verifier/observation.json}" "${2:-/logs/verifier}"
