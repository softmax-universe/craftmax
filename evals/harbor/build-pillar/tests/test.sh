#!/bin/sh
# Transport only; validation, scoring and publication belong to verify.mjs.
set -eu
HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
# Forward all explicit arguments so invalid CLI arity is not silently ignored.
if [ "$#" -eq 0 ]; then
  set -- /logs/observations/build-pillar.json /logs/verifier
fi
exec node "$HERE/../verify.mjs" "$@"
