# Saved job exams (Part of #66)

The default runs 29 fixed scenes: ten haul, five mine, six build, three clean
collect/follow/mixed jobs and five killed-fault variants (one per family), against
the reference Paper adapter and landed public reducers. Give is explicitly
deferred by the #66 ruling until #180. All 29 scenes use parallel separate plots. No new skill implementation is hidden in
the grader. Existing `--only memory|haul|conservation|follow|collect|small-jobs`
gates remain available; small-job selections run the separate real Paper exam
from #53, not saved-suite scorecards. `--only give` fails explicitly while the required owner-transfer primitive #180
remains unavailable (the completed #26 deliberately did not enable give). Child gates clear stale inherited
selectors so a follow request cannot accidentally run a haul/collect subset.

`--only guard` is a separate Part-of-#63 passive-golem observer proof (see
`minds/core/guard.README.md`), not saved-job coverage or the `T-JOB-team` hut
comparison. It requires an explicit absolute `CRAFTMAX_STATE` and an owned
loopback reference server; it overwrites the fixture plot plus a temporary
2048-cell comparison copy at (100,77,100). It sets `CRAFTMAX_GUARD_PAPER=1`
only for that child; direct default test discovery skips the Paper test.

`--only basement` is a separate Part-of-#63 dirt-only underground excavation,
wide-ramp escape and walking-haul gate, plus real claim-revocation/stop checks.
It uses an explicit absolute state and owned loopback Paper, overwrites the
fixture plot y73..85 and its 3328-cell comparison copy at y110..122. See
`minds/core/basement.README.md`; no owner/mesh or T-JOB-golem completion.

## Run on an owned disposable server

`--only golem` is the integrated T-JOB-golem reference exam. Unlike the single-server gates below,
it provisions and tears down fresh loopback two-Paper/Velocity fixtures itself:

```sh
export JAVA_HOME="$(demo/jdk.sh home)"
(cd adapter && ./gradlew --no-daemon test jar)
JAVA_TOOL_OPTIONS=-XX:ActiveProcessorCount=2 PAPER_XMX=1G node evals/jobs/run.mjs --only golem
```

Do not supply a shared mesh manifest. It runs the integrated 138-block underground
recorded owner job, two loaded handoffs, stale-source and duplicate receipt
fences, full inventory/chest conservation and two independent 3328-cell oracles;
the separate movement/cargo-mismatch cases and native terrain mismatch are also
mandatory. Every case uses actual endpoints, not precomputed results. The native
single-use shadow mechanism is documented in `adapter/fixture-terrain.md`; shadow
clears never create items or successful dig receipts. Per-server real dig audit
rows must match the unique journal rows and exactly one peer shadow per row.
The full exam writes `evals/out/golem-candidate.json`. Heavy main/scheduled
`paper-golem` CI is separate from PR smoke and from existing team/A/B gates.

The previous `--only basement` and `--only basement-owner` gates remain required
regressions for claim revocation, in-flight stop and queued-recorded cancellation;
the original acceptance still requires their integrated proof and final cold
review/exact-head CI/landing, not merely a successful native unit test.

Install `driver`, `minds`, and `evals` dependencies (`npm --prefix <dir> ci`).
Build with `export JAVA_HOME="$(demo/jdk.sh home)"` and
`(cd adapter && ./gradlew --no-daemon test jar)`. From the repository root:

```sh
export CRAFTMAX_STATE="$PWD/../job-suite-paper"
export MC_PORT=45665 RCON_PORT=45675 ADAPTER_PORT=45680
demo/server.sh up
eval "$(demo/server.sh env)"
export CRAFTMAX_JOBS_DISPOSABLE=yes
node evals/jobs/run.mjs
node evals/jobs/run.mjs --repeat 10
CRAFTMAX_ISOLATION_PAPER=1 node --test evals/jobs/isolation-paper.test.mjs
demo/server.sh down
```

Choose unoccupied ports. Do not authorize an existing/shared world. The runner
requires explicit absolute state, loopback host, ports and destructive-test
consent. Endpoint/config overrides are rejected before acquisition. It connects
to a server; it does not provision one. Do not run any other conformance fixture,
MCP, demo runtime or suite against this endpoint concurrently: a second adapter
connector replaces the first.

## Opt-in reset-free five-task sequence

`node evals/jobs/run.mjs --no-reset` uses the same owned disposable server
setup above and writes `evals/out/no-reset.json`. It does not change the default
29 scenes or replace micro/unit fixtures. It runs the closest already-supported
isolated family: five cumulative haul legs (gather, deliver, redistribute,
expand-stock, restock), not a gather/build/repair architecture or resume test.

Required invariant: one fixture acquisition, one helper, one reducer memory and
unchanged world/inventory between tasks. Initial setup seeds 32 dirt in chest A;
independent expected A/B counts after the legs are 24/8, 16/16, 20/12, 8/24,
16/16. Only reducer-emitted actions move items. RCON edits only the comparison
copy after setup; the whole live plot and all chest/hand slots are graded after
each task. Correlation IDs and reducer replay span the entire sequence.

Each row reports task correctness, pass/fail and baseline-relative carry-over
hygiene. The owner packet census covers Allays and item drops in the fixture
footprint: added IDs and missing baseline IDs both fail hygiene (including loss
of the original helper). This is not an all-entity/server-global leak census.
Reservations and prompt/memory token counts are `null` (unmeasured) in this
legacy deterministic haul host: it has no reservation ledger, prompt or token
telemetry. Hosts exposing those signals can report baseline-relative growth;
token growth is diagnostic, not inferred model usage or a new memory budget.

A failed runtime/persistence prefix stops admission, preserves actual results,
uses all five requested tasks as the pass-rate denominator and closes the host
once. Cleanup failures fail the overall report. No live model/provider is used.
Offline checks: `node --test evals/test/jobs.test.mjs evals/test/no-reset.test.mjs`.
Offline orchestration is not Paper or production proof; an actual `--no-reset`
run is required to claim the disposable physical path.

## Saved collect/follow/mixed and faults

`small-saved-tasks.json` adds one claim log plus an unchanged foreign log,
a finite stationary-owner follow, and collection followed by a separate follow
intent. The host replaces intent at real follow deadlines and waits for the
public reducer's stop acknowledgement; it does not forge completion or race
wall-clock timers to pick an action count. Raw real receipts and three-view
follow positions accompany the bounded score. Expected actions are independently
saved (11/4/13); model requests are zero.

Five fault scenes cover build/haul/mine/collect/follow. Each kills the actual
helper immediately before its first mutating action (or first follow), observes
`body.gone`, then sends the already-emitted action and requires the real
`rejected/killed` receipt. This is admission-fault coverage, not in-flight
cancellation, disconnect, crash recovery or every fault mechanism. The complete
plot, container slots and empty hand must remain unchanged, with zero drops or
out-of-claim attempts. Both independent kill latches are released before grading
and cleanup. No operator command performs the requested work. The public reducer
is stepped twice with immutable inputs and replays its actual event/receipt tape.

The integrated default runs every family on the same isolated host. Saved world,
job and independent expected coordinates are relocated at the boundary; scored
world blocks are translated back only after real owner/server verification.
Faults target the persisted body ID, never the shared approved name `Pip`: killing
one slot cannot kill its neighbour. Global fixture policy is established once,
before admission. Follow agreement checks the leased plot, not the origin chunk.
Legacy origin-fixture hosts remain available for their serial regressions.


## Required invariant: independent plot custody under ONE connector

Every admitted task has an exclusive owner/body slot from setup through grading,
including all repeats. No task resets another slot, consumes its state messages,
uses its body or writes its comparison copy. Only one paced Connector is opened;
its existing negotiated connection/body admission limits still apply.

Mechanism: `isolated-paper.mjs` joins `JobOwner0..3`, claims separate actual
16x16 plots and verifies persisted owner/claim/body bindings. Slot centers are
`x=96*(slot+1), z=0`. Each slot owns its complete reset/grading footprint
`x=center±24, z=-24..24, y=77..89`, and comparison copy `y=110..122`.
These 49x49x13 volumes do not overlap, even beyond the claims. The fixture
force-loads only these chunks, checks readiness before setup, and removes those
chunk tickets during teardown. Destructive setup disables mob spawning and
clears fixture protection/kill policy once before any task, not per live job.
Per-task item cleanup is spatially scoped. Teardown dismisses only its owners.

Saved tasks stay in local coordinates. `plots.mjs` explicitly relocates saved
worlds, jobs and independently authored expectations at the host boundary;
observed build cells are translated back only after owner/server verification.
No adapter/claim rule is bypassed. All reducer inputs are stepped twice without
mutation; each actual receipt tape replays through the public reducer. Wire
receipt bodies and world coordinates remain in observation provenance.

## Required invariant: bounded parallel scheduling

`runSuite` reserves at most `host.capacity` slots (1..4). The CLI defaults to two;
set `CRAFTMAX_JOBS_CONCURRENCY=1..4` to choose a bound. It never replaces
connectors to simulate concurrency. Reports retain `scheduling.limit`,
`maxActive`, admitted/completed counts and zero active slots after drain.

On a runtime/persistence failure, stop new admission and await all already
admitted work before returning/closing. Missing repetitions never pass.
Persistence uses immutable snapshots and a serialized atomic-file writer, so
parallel workers cannot race `jobs.json.tmp` renames. Failed scores remain in the
report and exit nonzero. Results remain ordered by saved corpus, not completion.

`node --test evals/test/parallel-jobs.test.mjs` proves slot geometry, reversible
relocation, actual-host acquisition guards, overlapping barrier-controlled
admission, per-slot repeat exclusion, persistence serialization, failure drain
and invalid bounds. These offline tests are not physical-world proof.

The opt-in real Paper isolation test proves overlapping requests from two real
bodies through the same connector; four scored concurrent haul/mine/build runs;
an idle full plot/inventory unchanged while another slot resets/builds/mines;
and an actual foreign-claim dig rejection with the marker/world unchanged. It
writes raw receipts and the scorecard to `evals/out/isolation.json`. No synthetic
world or RCON helper work is substituted for this test.

## Independent saved-world grading

Haul worlds save source/destination chest slots, one-stack hand, typed jobs,
terminal status/progress and action/model/wall budgets. They cover single items,
full stacks, mixed items, empty source, requested count/filter, merging, occupied
hand, full destination and partial capacity. Failure/help uses authored empty-plan
recordings through #48; successful reply envelopes are required.

Mine worlds save dirt boxes of 1/3/8/27/75 cells and exact destination slots
(including 64+11). Builds save floor/wall/pillar/hollow hut, mixed block list and
pre-existing correct cells. Shape expectations are geometrically validated
independently of the tested planner. Every run grades the complete 31,213-block
plot, including air and tile data, against an independently edited clone.

Actual source/destination slots, equipment, wire inventory and expected cells
are observed through owner packets and RCON. No drops, per-item/material
conservation, actual receipt counts, claim attempts/refusals and budgets are
checked. Operator setup/observation is excluded from job action/wall metrics;
report wall time includes it. Determinism compares bounded semantic scores and
exact action/model counts, not bit-identical raw milliseconds.

`evals/out/jobs.json` is written after each run and at completion. Main/scheduled
advanced CI retains the historical `saved-haul-jobs-*` artifact name. PR smoke
stays fast; offline evals include the scheduler tests. Existing `--only`
selectors remain separate legacy exams, not default saved-corpus scorecards;
`--only guard` is the independent Part-of-#63 passive observer fixture, not team
construction. Those fixtures are serial and still must not share this endpoint.
Old `host.mjs`/category hosts remain available for their serial regression tests.
US-DEV-05 scorecard-diff/drop gating remains #70.
