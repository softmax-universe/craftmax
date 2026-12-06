# Connector against real Paper: physical fault acceptance (Part of #41)

Base: craftmax `7afdead6484daba12bfdbecc3f4561e8c49fe09b` (Paper 1.21.8-60,
Temurin 21, Node 22.23.5). Reference fixture only, never a production deliverable.
No provider, model or runtime protocol substitute is used.

The committed [raw TAP](faults.tap) is the second complete local invocation,
7 passed / 0 failed / 0 skipped, 89899.758438 ms. The actual slow case takes
71797.554366 ms and asserts at least 70000 ms elapsed. The first invocation also
passed 7/7; its observation facade preceded the explicit unexpected-protocol-failure
diagnostic and is not substituted for this final-source capture.

Commands (from repository root, isolated owned state and ports):

    npm --prefix driver ci --no-audit --no-fund
    npm --prefix connector ci --no-audit --no-fund
    export JAVA_HOME="$(demo/jdk.sh home)"
    (cd adapter && ./gradlew --no-daemon test jar)
    export CRAFTMAX_STATE="$PWD/.paper-connector"
    export MC_PORT=26665 RCON_PORT=26675 ADAPTER_PORT=26680
    demo/server.sh up
    eval "$(demo/server.sh env)"
    npm --prefix connector run paper:faults
    demo/server.sh down

The test file sends every helper action through the unmodified
`connector/index.mjs`. Shared driver fixtures set up the owner/helper, then their
driver connection is closed before Connector starts. RCON is only operator
setup and independent observation, never helper control. Assertions compare
adapter results or explicit local uncertainty with actual block/equipment,
owner-client observations and fresh-baseline authoritative action-log rows.

| Fault | Required observation |
| --- | --- |
| Duplicate place | One item consumed, one changed block, one audit row, one outbound request |
| Running dig drop | Actual running task before drop, cancelled audit, intact block/empty hand, fresh routes, no resend |
| 70 s held timeout | Actual deadline/progress audit, no early receipt, eventual identical adapter receipt, stable owner/server position |
| Missing receipt (default grace) | Local disconnected, fresh generation/routes, original audit and stable world, no replay/old receipt |
| State reorder | Two changed/query states trigger sequence failure; fresh routes and unchanged world/inventory |
| Kill mid-dig | Cancelled/killed audit, gone route, intact block/empty hand, identical released receipt, no post-kill send |
| Truncated place | No admission/audit row, new session, unchanged block and item |

The 70 s observation uses an explicit 85 s receipt grace. A separate check runs
the production default deadline + 5 s uncertainty path; it does not fake the
held receipt from an audit row. Unlike the raw driver, the connector deliberately
fences reordered notifications and does not send an action for a gone/killed body.

SHA-256 of tested source/artifact:

    2b518b3244cb8d428f691373b879ec3978c2f8be72a7f9218bd10891090e168b  connector/index.mjs
    f39e0f5c2a2da864a1e7556eaf2bea812750b5022070c43ee0ec9b88936a62c8  connector/paper/faults.test.mjs
    d556c37949e2a364ccd89158a01aaabfb11b653e45ed307629586d9bb896e95c  driver/src/faultproxy.mjs
    6e19aee99e6abc4427029c5f8da6153fe1623ee33f3d0b496910d39d9dc4a160  adapter/build/libs/craftmax-adapter.jar
    18a8c82307dbb1b3ac821c42ed6f279ad3831f7120cd1f2bc282e05fe1de246a  faults.tap

Other local gates on this base: connector unit 30/30; reconnect subset 6/6;
driver 526/526; Java 342 tests / 0 failures / 0 errors / 0 skips, BUILD SUCCESSFUL;
repoptimizer doctor PASS 94 checks. Hosted evidence belongs to the PR head, not
this historical local transcript.

This closes only acceptance box 1 of #41. Still open: actual coglet adapter
conformance; 100 real helpers across two restarted reference servers; negotiated
admission in the multi-server connector and an actual one-hour run with zero
rate_limited. No single-server fault test is relabeled as those results.
