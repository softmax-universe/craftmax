#!/usr/bin/env bash
# Primary Fabric demo; CRAFTMAX_SERVER_ADAPTER=paper retains compatibility.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
exec bash "$ROOT/demo/coglet-village.sh" "$@"
