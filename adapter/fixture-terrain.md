# Disposable reference terrain continuity (leaf C)

`FixtureTerrain` is an opt-in single-host test fixture, not a public wire
operation, production adapter feature, production world service or crash-recovery scheme.
The ordinary reference adapter behaves as before when `mesh.fixture-terrain` is
empty (default). `demo/server.sh` receives its absolute path through
`CRAFTMAX_FIXTURE_TERRAIN`; the owned mesh grader creates the file before either
JVM starts. Never enable it on a shared world.

## Scope and custody

Two independent disposable Paper worlds hold replicas of one small logical dirt
scene. The operator prepares both identically before the instruction. RCON is
only setup, owner-client orchestration and independent grading; it never excavates
runtime helper targets. Shadow changes are performed by the native fixture.
The fixture pins the first Paper world, an exact pair of server names, a fresh
fixture identity and 1..256 unique integer cells. Every allowed transition is
exact dirt -> air. Only one helper body and unique ordinary dig action IDs may
appear. Placements and optional composites are refused in this opt-in mode.
Containers are NOT replicated: the walkthrough stages and hauls only on the east
server, preserving exactly one real copy of each mined item.

A stable lock inode serializes reconciliation, preimage/uniqueness checks, the
ordinary protected `BlockWorld.commit`, and publication. All original claim,
reach, callback, task-generation and inventory checks still run. Only an actual
successful dig (local air and the ordinary inventory increment) produces one
journal row. Publication precedes delivery of its success result. It is never a
request for a dig, fabricated receipt, or second item source.

Each peer applies the confirmed row on its server thread after checking exact
loaded dirt preimage, verifies air and durably acknowledges its prefix. A shadow
sets the native block only: no inventory write, task, progress or action receipt.
Rows retain source server/body/action/cell/sequence; the source's own prefix and
the peer's applied prefix account separately for ONE real excavation and ONE
shadow. Reading an acknowledged prefix verifies its cells remain air.

## Arrival and failure fences

Synchronize before action admission (including immediate reads), publication of
state/appearance, and each task tick. Tick-start sync is not an arrival barrier:
a source can publish after it. The private existing mesh custody snapshot
therefore includes fixture identity + required terrain prefix. Reconcile and
acknowledge that exact prefix BEFORE changing destination claims, spawning the
entity, restoring cargo, accepting custody or emitting `body.arrived`. No nested
terrain/mesh locks or blocking peer-ack wait is used. Departure may precede shadow
application; destination activation may not.

Missing/corrupt/oversize journal, unknown server, gap, repeated cell/ID, changed
mask/fixture, local-ack forgery, history truncation/rewrite, acknowledged-world
change, publication/application failure or reentrant callback poisons the run.
A live instance retains the immutable row prefix and local applied acknowledgment,
so an in-range file rollback cannot silently restore admission. Reentrant access
is rejected before taking another file lock, and a caught nested exception still
invalidates the outer mutation. Uncertain local mutation never returns `broken`.
The Paper seam permanently stops navigation/tasks and gates reads/arrivals; stop
remains a safety operation. No retry, rollback, successful-item reconstruction or
silent journal recreation exists.

Failure poison is persisted when the filesystem remains writable. I/O failure
always latches locally even when recording poison is impossible. Per-server
single-use startup markers prohibit process restart/recovery: discard both
worlds and create a new fixture. There is no claim of atomic recovery across a
world mutation, inventory write and filesystem publication. A fault at that
boundary invalidates proof; it does not authorize repeating the action.

## Verification

`(cd adapter && ./gradlew --no-daemon test --tests '*FixtureTerrainTest')`
checks committed/shadow separation, exactly-once cells, source refusals, changed
preimages, stale-arrival watermark interleaving, key/ack/history faults, caught
reentrancy, mutation/publication uncertainty and single-use startup.

Candidate full exam (not original acceptance until integrated gates and review):

    export JAVA_HOME="$(demo/jdk.sh home)"
    (cd adapter && ./gradlew --no-daemon test jar)
    CRAFTMAX_GOLEM_PAPER=1 JAVA_TOOL_OPTIONS=-XX:ActiveProcessorCount=2 PAPER_XMX=1G node --test evals/jobs/golem-paper.test.mjs

It owns fresh loopback Paper/Velocity instances and teardown, uses the recorded
model port, and independently checks the actual underground job, loaded handoffs,
full cargo, unique dig/audit/journal rows, 3328 cells in EACH replica, chest/owner
views and reducer replay. Default discovery skips it. The movement-only
`basement-mesh-paper.test.mjs` is a separate mechanism/fault gate, not excavation.
Neither this document nor native unit tests tick `T-JOB-golem`.
