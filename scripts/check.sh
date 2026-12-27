#!/usr/bin/env bash
# T-BOUNDARY-secrets. Deliberately no fallback on unknown modes or missing images.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
case "${1:-}" in
  fast|jobs|stories|full)
    tier="$1"; shift
    if [ "$tier" = fast ]; then
      python3 -m unittest discover -s scripts -p test_check_spec_delivery.py
      python3 scripts/check_spec_delivery.py
      # The report server and action-stall audit project every op schema on import.
      node --test ops/report/projected-survival.test.mjs
    fi
    node evals/gate/run.mjs --tier "$tier" "$@"
    ;;
  secrets)
    node --test connector/test/security.test.mjs
    python3 -m unittest discover -s connector/security -p 'test_*.py' -v
    if [ "$#" -gt 1 ]; then
      python3 connector/security/image_secrets.py "$2"
      python3 connector/security/scan.py
      python3 connector/security/scan.py --image "$2"
    else
      printf '%s\n' 'Image layers NOT checked; supply a docker-save archive as argument 2.'
    fi
    ;;
  *) printf 'usage: scripts/check.sh fast|jobs|stories|full [--base-ref REF] | secrets [docker-save.tar]\n' >&2; exit 2 ;;
esac
