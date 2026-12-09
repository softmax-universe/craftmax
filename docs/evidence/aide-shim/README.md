# Real AIDE/Paper block move (Part of #42)

> Historical AIDE 1.0.0 evidence only. The legacy shim and harness fixtures are
> retired; commands below require the recorded historical source revision, not
> current main. Raw captures and hashes are unchanged. Current integration is
> [AIDE 2 0.6.0](../../../connector/README.md#aide-2-app-bridge);
> retained native guest commands are in the runtime README. These captures are
> not current AIDE 2 qualification.

Only the first original shim acceptance box is complete. A fixed published echo
policy on unmodified AIDE `c0e0b2830e883209122df6639c81f1424459fea2` receives the
actual adapter's `body.appeared` through the shim, then emits two actions:
`mc.dig {expectedBlock: minecraft:dirt}` and `mc.place`. No provider/model.

`paper.json` retains two succeeded AIDE outcomes, identical persisted SDK
outcomes, two matching single-change adapter audit rows and raw independent
RCON/owner-client final source/destination/empty-hand observations. Source and
jar SHA-256 hashes identify the exercised artifacts. `paper.tap`: 1 test passed,
0 failed/skipped. The helper is already within reach of both cells; this is not
a navigation/whole-job skill proof. No observations are rounded to fit CBOR.

## Reproduce

From the repository root, install driver/connector dependencies and hashed Python
requirements following `connector/runtime/README.md`. Clone the private pinned
AIDE checkout and run its `npm ci --ignore-scripts --no-audit --no-fund`; working
bubblewrap and its existing `/opt/node-compile-cache` mount are prerequisites.
Use only an owned disposable reference fixture:

    export JAVA_HOME="$(demo/jdk.sh home)"
    (cd adapter && ./gradlew --no-daemon test jar)
    CRAFTMAX_STATE="$PWD/.shim-paper" demo/server.sh up
    eval "$(CRAFTMAX_STATE="$PWD/.shim-paper" demo/server.sh env)"
    AIDE_SHIM_HARNESS=../aide-harness AIDE_SHIM_CAPTURE=/absolute/new-paper.json node --test connector/runtime/paper.test.mjs
    demo/server.sh down

Do not print the environment exports: they contain fixture credentials. The
fixture host provisions a fresh private UID/PID-authenticated runtime socket,
SQLite receipts and the real Connector child. The setup driver is closed before
helper actions. Owner/RCON only prepare and independently observe the plot;
they never supply the tested helper actions or fabricate results. Backend policy
exit 0 and byte-equal durable results are required before test success. The host
is test scaffolding, not a production AIDE supervisor. Heavy fixture is excluded
from PR smoke.

## Other local gates and failure provenance

- `npm --prefix driver test`: 863 passed, 0 failed/skipped.
- `export JAVA_HOME="$(demo/jdk.sh home)"; (cd adapter && ./gradlew --no-daemon test)`:
  BUILD SUCCESSFUL; parsed JUnit 443 tests, 0 failures/errors/skips.
- `AIDE_SHIM_HARNESS=../aide-harness .runtime-venv/bin/python -m unittest discover -s connector/runtime -p 'test_*.py' -v`:
  67 passed, no skips. First attempt failed inherited
  `test_grant_expiry_during_child_wire_fsync_prevents_send` at the accepted-admission
  assertion; unchanged repeat passed. Cause unverified, no assertions weakened.
- `PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes`:
  97 checks passed.

Initial new fixture attempts failed setup's misuse of `setHand(air,0)`, then a
cleanup-only stub lacking `close`; both fixed before the retained passing capture.
The first Java invocation accidentally used `demo/jdk.sh` from adapter cwd and
continued on ambient Java; `SecureEndpointTest` failed (441 completed/1 failed).
The corrected root-relative pinned-Java invocation passes 443/0. One combined
180s tool call timed out during driver tests after Java success; the standalone
full driver rerun exited 0 with 863/863. Those attempts are not counted as passes.

Actual shim-free coglet-runtime guest scheduling on this same fixture and
adapter-origin kill timing within one second remain OPEN. This does not approve
#43's stand-in scale bar or provide runtime/launch clearance.
