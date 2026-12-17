#!/bin/bash
# Device-free native concurrency/recovery proof using the production lock.
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d "${TMPDIR:-/tmp}/craftmax-instance.XXXXXXXX")
pids=()
cleanup(){ for pid in ${pids[@]+"${pids[@]}"}; do kill "$pid" 2>/dev/null || true; done; rm -rf "$work"; }
trap cleanup EXIT
cat > "$work/main.swift" <<'SWIFT'
import Foundation
let lock = WorkspaceInstance()
do {
    if try lock.acquire() {
        print("OWNER"); fflush(stdout)
        Thread.sleep(forTimeInterval: 2)
        exit(0)
    }
    print("DUPLICATE"); exit(0)
} catch { print("ERROR: \(error)"); exit(1) }
SWIFT
swiftc "$work/main.swift" SingleInstance.swift -o "$work/probe"
export CRAFTMAX_INSTANCE_LOCK_FILE="$work/instance.lock"
# Simultaneous cold contenders: precisely one owner, all others clean losers.
for n in $(seq 1 12); do "$work/probe" > "$work/$n.out" & pids+=("$!"); done
for pid in "${pids[@]}"; do wait "$pid"; done
pids=()
python3 - "$work" <<'PY'
import pathlib,sys
rows=[(pathlib.Path(sys.argv[1])/f'{n}.out').read_text().strip() for n in range(1,13)]
assert rows.count('OWNER')==1, rows
assert rows.count('DUPLICATE')==11, rows
print('PASS: 12 concurrent native contenders, one owner and eleven duplicates')
PY
# Exit releases ownership without unlinking or deleting state.
"$work/probe" > "$work/reopen.out"
[[ $(<"$work/reopen.out") == OWNER ]]
printf '%s\n' 'PASS: lock reacquired after owner exit'
# Failed lock creation must never be treated as primary ownership.
CRAFTMAX_INSTANCE_LOCK_FILE="$work/missing-parent/file/lock" mkdir -p "$work/missing-parent"
touch "$work/missing-parent/file"
if CRAFTMAX_INSTANCE_LOCK_FILE="$work/missing-parent/file/lock" "$work/probe"; then
  printf '%s\n' 'FAIL: invalid lock accepted'; exit 1
fi
printf '%s\n' 'INSTANCE PROBE PASS'
