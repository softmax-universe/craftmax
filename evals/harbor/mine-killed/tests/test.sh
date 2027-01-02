#!/usr/bin/env bash
set -eu
here="$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
# The host must provision the output directory and supply trusted observations.
exec node "$here/verify.mjs" "$@"
