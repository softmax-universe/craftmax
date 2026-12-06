# Leaf D integration with trusted product text hosts

Part of #35; PR232. Integrates main `ccae6b9` (#238), after the previously
reviewed `3a98bd8` head. The hard part is retaining the real six-suite player
custody proof while admitting only this leaf's already-reviewed module/call/import
identities into the newly landed AST census, without weakening its graph rules.

The first hosted run (`47547507543`) failed: the census snapshot from main did
not yet describe this leaf's changed/new modules, and Java's independent
`actualConnectorDiscoversDrainsAndRotatesAgainstLiveJavaEndpoint` failed its
immediate draining-state assertion at `connector/test-support/mesh-java.mjs:60`.
No Java/connector test or production behavior was changed to hide that failure.
The new exact-head hosted run must pass before landing.

The census audit/classification/reachability code and mutation tests are unchanged.
The explicit review-aid refresh changes 24 module records: existing leaf D client
modules, their isolated conformance/diagnostic fixtures, and fetch-a-block. It does
not authorize a new text sender or product-to-fixture route. Independent final-head
review must inspect these identities against the actual sources, not treat a
snapshot refresh alone as safety evidence.

## Fresh local verification

    npm --prefix driver test
    # tests 1043; pass 1043; fail 0; cancelled 0; skipped 0; todo 0
    export JAVA_HOME="$(demo/jdk.sh home)" JAVA_TOOL_OPTIONS=-XX:ActiveProcessorCount=4
    (cd adapter && ./gradlew --no-daemon test jar)
    BUILD SUCCESSFUL
    # XML: 454 tests; failures=0 errors=0 skipped=0
    PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes --quiz
    [repopt doctor] PASS — 98 checks passed (softmax-universe/craftmax)
    bash scripts/check.sh fast
    T-EVAL-gate PASS tier=fast metrics=135 notRun=jobs,stories

The 162-entry historical source manifest has exactly one mismatch:
`driver/conformance/mcp.test.mjs`, inherited unchanged from #238. MCP is outside
the six required suites and was not executed in the retained 77-test runs. The
other 161 recorded inputs, including all required suite sources and adapter
sources, remain byte-identical; do not relabel the old manifest as 162 matches.
The final native/reference six-suite evidence remains `native-run9` and
`reference-run9`: 77/77 each, zero failures/cancellations/skips/todo.

Main also changed AgentSession (not in that historical input manifest), so the
example was freshly re-executed on the integrated tree, not just inferred from
the unchanged example file. An owned Paper server used isolated ports
49665/49675/49680 and was stopped by the harness afterwards. Upstream checkout
was clean at `5effc0c6668f554775ab3b50255d4ef414305e9a`, with its own actual
Mineflayer factory and postinstall fixes.

    MC_PORT=49665 RCON_PORT=49675 ADAPTER_PORT=49680 COWORLD_DIR=../coworld-minecraft bash driver/spike/client-conformance.sh --example
    PASS unchanged fetch-a-block example: allay, source air / destination dirt / empty storage in three views
    PASS unchanged fetch-a-block example: player, source air / destination dirt / empty storage in three views
    Dual-adapter example: reference=0 client=0

Both subprocesses reported unchanged example SHA256
`5fa8403adf46e6d1590df4e7ac1d5e7499de932b0630042d12f88076ed27d2f0`.
Full raw output is `example-run15.log.gz`. The reference actor held the dig drop;
the player required a real pickup; neither branch fabricated inventory success.
No new six-suite physical rerun is claimed. Both original acceptance boxes remain
checked; none remain open. #35 and its acceptance rollup stay open.
