# Product fast-policy guard

Required invariant: every emitted operation pins an SDK ExpectedResult. Only a
matching authenticated receipt with terminal done and a verified predicate can
advance a queued Fast action. A mismatch records SDK Surprise, drops the queue,
and requests Slow. Operation + canonical JSON arguments remain forbidden across
replanning, new jobs, installation and rollback. At the ban bound, fail closed.
Receipt verification is not independent physical-world proof.

The default prediction is Equals /result/status = done. Trusted installations can
provide per-operation predicates (Equals, Changed, Present, ObservationHash) over
the complete receipt. Changed compares the previous full receipt, not compressed
prompt history. Invalid-source receipts retain the existing fail-closed pause.

Suggested control mechanism: USER-source fast_policy.install with policy_json:

    {"version":1,"policy":{"expected":{"mc.query":{"predicate":"Present","pointer":"/result/evidence/answer"}}},"slow_required":[],"set_aside":[]}

Only USER controls are admitted, and only while idle. Version must exceed the
persisted high-water mark. Model results never install policy. Operation names
are rule IDs; set_aside forces abstention and Slow escalation before emission.
slow_required likewise denies Fast admission. All parcel members are checked
before any group emission. Missing policy retains the conservative done contract.

USER-source fast_policy.rollback needs no payload and calls SDK rollback()
offline. It consumes the previous policy, never oscillates back into the bad
version, and preserves the version high-water mark and surprised-action bans.
Three consecutive surprises followed by a model error also attempt rollback.
Policy installation, admission, Surprise/nonrepeat decisions and automatic rollback
run through SDK GuardedLoop::wake. The product Host bridge maps SDK private files
to persisted policy/surface fields and presents only owner-admitted controls. SDK
effect proposals never emit a second world action or invoke a second model: the
existing product dispatcher and Slow request path remain the only writers.
Fractional receipt numbers are projected as decimal text for the integer-only SDK
ABI; original Minecraft receipts and planner evidence retain their numbers.

Verification:

    cargo +1.100.0 test --locked --manifest-path coglets/minecraft-product/Cargo.toml

Native admission records with a bounded 32 MiB pool. Rehearsal is independent
and fail-closed; recording success alone is not admission proof. The old
coglet@8314234 rehearsal pool was 8 MiB and rejected the real product with
ReplayFailure/MemoryExhausted (2026-12-17).

Tests use an in-memory host and authored receipts. Zero Slow calls means zero
additional calls between planned batch actions, not zero initial natural-language
planning. The root Cargo workspace supplies the pinned SDK revision; the companion
build includes the guard in the product source-tree digest.
