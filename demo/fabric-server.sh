#!/usr/bin/env bash
# Disposable loopback-only Fabric 26.3 server and 1.21.8 test-owner proxy.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
exec python3 "$HERE/fabric-server.py" "$@"
