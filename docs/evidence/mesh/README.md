# Mesh membership and bearer rotation — Part of #45

This is an endpoint-facing host-component proof, not production runtime enrollment
or a runtime-image qualification. the host server's adapter and server remain host-owned; all
physical evidence is from the disposable reference Paper fixture.

## Reproduce

    npm --prefix driver ci && npm --prefix connector ci
    export JAVA_HOME="$(demo/jdk.sh home)"
    (cd adapter && ./gradlew --no-daemon test jar)
    CRAFTMAX_MESH_OUT=/absolute/evidence npm --prefix connector run paper:mesh
    node connector/paper/verify-mesh.mjs /absolute/evidence
    npm --prefix connector test
    npm --prefix driver test
    PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes --quiz

The harness allocates free loopback ports, creates private external state, owns and
stops its one Paper server, and keeps an actual owner online. No model/provider is
called. Source hashes, starting Git revision and the built adapter JAR hash are in
`capture/events.jsonl`'s provenance. That revision precedes uncommitted additions:
the source/JAR hashes, not Git HEAD alone, identify what actually ran.

## Captured result

`capture/summary.json`: 24 distinct admitted IDs / 24 adapter results; two actual
`mc.place` mutations; zero cancelled requests. Added membership to first successful
inventory result: 407.36696499999744 ms. Rotation activation to fresh-generation
successful inventory result: 213.94990400000097 ms. The old credential is refused
on a new hello after revocation. Both rotation and removal keep an already-applied
place receipt pending at the real proxy until explicitly released; no fake result
is substituted and no action is replayed. Inventory 2→1→0 and two separate placed
blocks are checked through adapter receipts, authoritative RCON, actual owner
block/equipment observations and one audit row per ID. All raw views are retained.

`capture/events.jsonl` includes redacted wire, terminal outcomes, status, four
independent world checks and two actual client observations. `actions.jsonl` is
the adapter's audit. `paper.log` is the server output. The verifier checks their
cross-consistency; unit tests reject missing results, duplicate applications and
corrupted world/client assertions. Historical verification is not a fresh server run.

Local integrated checks: driver750/750; connector92/92; integration16/16 (subset
of92); Java442 tests, zero failures/errors/skips; doctor96 checks. `TokenFileTest`
includes a separate real Java Endpoint + Node Connector integration with23
admitted/returned results and old-token denial; its game handler is synthetic,
not Paper. HTTPS request-boundary tests mock fetch and are not an external the host server URL
availability/authentication claim. `initial-units.tap` is the earlier six-case
focused pass, retained as development history, not the final suite count.

Earlier runs are not counted as passes: fixed test ports were occupied and the
fixture correctly refused to start; a following held-receipt assertion failed
because an undefined event ID consumed the proxy rule before the action. Fresh
ports and a string-ID hold predicate fixed the fixture. No acceptance assertion
was weakened. The first corrected capture passed24 results; this final capture
also records raw client/world views and passes the offline verifier.

## Independent-review corrections

The first review reproduced a withdrawn-removal/backoff race that cancelled the
only retry, and rotation admission blocked behind a valid >10-second receipt.
A withdrawn drain now restores dialing for a non-disabled disconnected server.
Credential-only changes mark rotating but keep OLD-session admission live until
an idle boundary, retaining all old receipts; only removal/URL changes drain.
The regression actually holds a valid20-second receipt for10.2 seconds, admits
and returns another helper action during that hold, then returns the old receipt
and switches to NEW. No shortened fake clock establishes this availability.
The corrected real Paper capture above was rerun with these semantics.
Gradle declares Node integration sources as inputs, so JS-only changes cannot
reuse a cached prior Java/Node integration result.

## Identity-bound qualification

`ops/image/qualify_secrets.py` consumes a retained actual saved image plus its
approved manifest pin/image ID, a fresh complete owned Paper mesh capture plus
its receipt pin, and the external private generated OLD/NEW bearer files used
by that capture. See [operator commands](../../../ops/image/README.md#read-only-image-and-mesh-log-secrecy-qualification-45).
Only digest/count metadata is publishable. The read-only qualifier never builds,
loads, enrolls, deploys or reconnects a runtime. Seeded unit fixtures establish
failure behavior, not an image or Paper pass. CI's actual retained-image/owned-
Paper qualification must pass before the final #45 box can be marked accepted.

## Remaining contract

The log canary check reads both actual OLD and NEW generated bearer values in the
collecting process and finds zero byte matches in wire, Paper and action logs.
No real/broker-vended secret is committed. Those generated credential files stay
outside the checkout; the capture contains only hello redaction markers.

The third acceptance box, image AND logs, now has a separate real CI-built runtime
image proof: [image/log harness, retained report and scope](image-scan.md). The
historical Paper capture above is unchanged; offline/source archives never count
as images. The authenticated
runtime binding still has an immutable supervisor snapshot; integrating dynamic
membership must preserve enrollment, grants, route incarnation, terminal custody
and the existing watchdog. Production certificate issuance is not implemented by
this bearer utility. No fleet-scale/the host server/launch claim. Keep #45 open.
