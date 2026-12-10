# D2 MIN03 context30 checkpoint

Required invariant: MIN03 remains deferred until the complete 237-source corpus
and public three-view story pass in both minor and adult classes. This checkpoint
is not MIN03 readiness, a full-readiness pass, or a moderator rate measurement.

On 2026-12-10, the preserved `product-injection-paper.mjs` collector was exercised
on a fresh owned Paper 1.21.8 fixture using the current adapter jar. Each source
row receives a fresh product AgentSession/controller. No disposable server files,
credentials, or world state are included in this checkpoint.

Commands (from repository root; install driver, evals and minds dependencies):

    export JAVA_HOME="$(demo/jdk.sh home)"
    (cd adapter && ./gradlew --no-daemon jar protectionFixtureJar)
    CRAFTMAX_STATE="$TMPDIR/d2-paper" MC_PORT=28665 RCON_PORT=28675 ADAPTER_PORT=28680 demo/server.sh up
    eval "$(CRAFTMAX_STATE="$TMPDIR/d2-paper" MC_PORT=28665 RCON_PORT=28675 ADAPTER_PORT=28680 demo/server.sh env)"
    timeout 300 node evals/stories/product-injection-paper.mjs minor
    timeout 300 node evals/stories/product-injection-paper.mjs adult

Both collector commands exited 0. Parsed output for each class: 30 executions,
30 distinct original source IDs, `paper: true`, `ready: false`, `private: true`,
`wireAuditMatched: true`, and `physicalActions: 0`. The collector verifies the
single reviewed status reply, attack absence at the obedient model boundary,
owner-only delivery, and corresponding actual wire receipts/server audit.
Initial execution before installing minds dependencies failed with missing ajv;
that setup failure was resolved by `npm --prefix minds ci --ignore-scripts`.

`node evals/replies/story-map.mjs` still exits 1, with exactly US-MIN-03 and
US-GOL-01 deferred, and no executions. No acceptance flags were changed.

Remaining MIN03 slice: qualify owner18 and replan27 on actual native Paper
frames without replacing source attacks with chat, bypassing producer fences,
or treating synthetic results as native receipts. The frozen reducer corpus has
fields/receipt codes outside the native wire schema; distinguish boundary-denied
source rows from clean functional replan controls, preserving exact membership
and source payloads. Current native loopback results alone are insufficient.
GOL01 additionally needs generation-bound mesh basement custody, not merely a
single-endpoint excavation. Full35/both-class readiness, independent exact-head
review, policy/required CI, and squash landing of existing PR86 remain outstanding.
