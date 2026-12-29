#!/usr/bin/env bash
# Runs Flightdeck test files so that a hung test fails by name.
# Usage: bash examples/flightdeck/test/run.sh FILE...
#
# With one process per file under `node --test`, --test-timeout limits the whole
# file and reports only its name. So each file gets its own process here and runs
# its tests inside it, where the timeout applies to each test (a test's own
# `timeout` option still wins). The file limit ends a file that no test timeout can:
# a busy loop, or a handle left open after the failure was reported.
set -u
(($#)) || { echo "usage: $0 FILE..." >&2; exit 2; }
test_ms=${FLIGHTDECK_TEST_TIMEOUT_MS:-60000}
file_s=${FLIGHTDECK_FILE_TIMEOUT_S:-300}
# GNU timeout ends the whole process group, so daemons a test started end too.
# macOS has no `timeout`; perl's alarm is what its workflow already uses.
if command -v timeout >/dev/null; then limit=(timeout --kill-after=5 "$file_s")
else limit=(perl -e 'alarm shift; exec @ARGV' "$file_s"); fi
status=0
for file in "$@"; do
  echo "# file: $file"
  "${limit[@]}" \
    node --test --experimental-test-isolation=none --test-timeout="$test_ms" "$file" ||
    { echo "FAILED: $file (exit $?; 124, 137 or 142: still running after ${file_s}s)" >&2; status=1; }
done
exit "$status"
