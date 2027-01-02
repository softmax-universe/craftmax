#!/bin/sh
# Transport only. The Node verifier owns validation, scoring and publication.
set -eu
HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec node "$HERE/../verify.mjs" "${1:-/logs/observations/build-prefilled.json}" "${2:-/logs/verifier}"
