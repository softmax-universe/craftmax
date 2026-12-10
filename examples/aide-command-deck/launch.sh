#!/bin/sh
# Canonical entrypoint; inference credentials stay in caller-owned model files.
set -eu
DECK_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec node "$DECK_DIR/launcher.mjs"
