# Leaf D final physical acceptance

Part of #35; same PR232. Frozen tested source:
`866d1f390622342b73cb3a341c590035c2c7fdee`, integrating main
`df297e352393ea595ee3ecac53935c279ac42ff7`. Clean upstream pin:
`5effc0c6668f554775ab3b50255d4ef414305e9a`, its actual Mineflayer factory
and checked-in postinstall protocol fixes. Subsequent acceptance changes are
only documentation and captured evidence; executable inputs are hash-bound in
`source-run9.json`. All physical runs were serialized on owned disposable Paper
with bounded JVM worker pools and the separately installed pinned guard.

## Commands and actual aggregate output

    COWORLD_DIR=../coworld-minecraft bash driver/spike/client-conformance.sh --suite connection --suite results --suite movement --suite blocks --suite containers --suite reconnect
    # tests 77; pass 77; fail 0; cancelled 0; skipped 0; todo 0
    Client conformance exit=0

    COWORLD_DIR=../coworld-minecraft bash driver/spike/client-conformance.sh --reference --suite connection --suite results --suite movement --suite blocks --suite containers --suite reconnect
    # tests 77; pass 77; fail 0; cancelled 0; skipped 0; todo 0
    Client conformance exit=0

Both full TAP streams and all 77 unique test identities are retained in
`native-run9.{json,log.gz}` and `reference-run9.{json,log.gz}`. Per adapter:
blocks21, connection9, containers38, movement5, reconnect1, results3; all pass.

    COWORLD_DIR=../coworld-minecraft bash driver/spike/client-conformance.sh --example
    PASS unchanged fetch-a-block example: allay, source air / destination dirt / empty storage in three views
    PASS unchanged fetch-a-block example: player, source air / destination dirt / empty storage in three views
    Dual-adapter example: reference=0 client=0

Both actual subprocesses report SHA256
`5fa8403adf46e6d1590df4e7ac1d5e7499de932b0630042d12f88076ed27d2f0`.
Full output: `example-run9.log.gz`. No historical move-block success is claimed.

    npm --prefix driver test
    # tests 965; pass 965; fail 0; cancelled 0; skipped 0; todo 0
    export JAVA_HOME="$(demo/jdk.sh home)" JAVA_TOOL_OPTIONS=-XX:ActiveProcessorCount=4
    (cd adapter && ./gradlew --no-daemon test)
    BUILD SUCCESSFUL
    PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes --quiz
    [repopt doctor] PASS — 97 checks passed (softmax-universe/craftmax)

Java XML: 26 files, 454 tests, zero failures/errors/skips. Compressed full local
logs and enumerated driver identities are adjacent. Required-suite skips are
zero; the runner separately prints 20 optional classifications from its manifest.

## Boundaries and earlier outcomes

The earlier moving-follow failure is retained, not relabelled: the adapter-owned
dynamic goal now invalidates on each actual owner-cell change while preserving
the pinned heuristic/end radius and unchanged strict distance assertions.
Reconciled but unresolved cursor custody permanently fences actor reuse;
unsent optimistic clicks restore from authoritative packets before cleanup.
Native replacement assistance is explicitly transaction-consistent, not arbitrary
mid-click destructive replacement support. Partial pickup observer refresh takes
no expected count/item, asserts unchanged server custody, and requires a genuine
incoming metadata update; no cache overwrite or invented collect packet.

No protected partner document, production server, provider/model, pinned upstream
source or adapter/core dependency changed. All earlier failed/interrupted runs
remain historical evidence. The original leaf D acceptance boxes are now checked;
#35 and its rollup are not closed by this leaf.

Independent source review at866d1f3: APPROVE, no blocking findings; 244 focused
Node tests passed with zero failures/cancellations/skips/todo and diff check
passed. Final documentation/evidence head requires its own exact-head delta
approval and green hosted CI before a pinned squash merge.
