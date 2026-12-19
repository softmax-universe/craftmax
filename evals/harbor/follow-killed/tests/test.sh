#!/bin/sh
# Transport only: all validation, scoring and publication live in verify.mjs.
set -eu
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec node "$here/../verify.mjs" "$@"
