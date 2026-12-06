# Resume-from-state implementation slices (#56)

## Current closeout — supersedes historical requirements below

#56 is shipped within the [qualified acceptance mapping](../../ideas/resume-from-state.md#current-acceptance-reconciliation):
reference-adapter fixture host + recorded-reply port, nine typed families including
unsupported/no-effect give (#180). PR255/PR264 and the retained540/540 physical
diagnostics prove the two non-load boxes in that scope; follow proves bounded
renewal, not finite completion. Production exclusive-custody delivery is a separate
[host dependency #296](../../ideas/production-exclusive-custody-delivery.md);
product-host engineering remains #71. The callback seam stays product-unreachable.

T-LOAD-recovery / 300 helpers is **descoped by owner (removed load-soak cards)**,
not ticked, not a scale pass, not a remaining gate. Do not revive leaf C, run that
load proof or select a threshold. This owner decision plus the binding reference-only
scope ruling supersedes every older requirement below to keep #56 open, withhold
`shipped`/`Closes #56`, or require leaf C/300-helper evidence. Exact-head review,
green PR CI and verified squash merge still govern landing.

The numbered sections and slice progress reports below are HISTORICAL implementation
planning/capture context, retained for provenance, not current outstanding gates.
Leaf A (PR255) and leaf B (PR264) are merged; leaf C was removed.

## 1. Problem & Measurable Target

The completion contract remains [resume-from-state](../../ideas/resume-from-state.md):
each job interrupted at twenty random points by connection loss, runtime kill
and server restart must match an uninterrupted world's state with conserved
items; 300 helpers must return to work inside the recovery gate. No box is
weakened by this spec. `launch.md` currently leaves the numeric recovery gate
“To set”; do not select that launch threshold or a model/provider here.

## 2. Black-Box Behavioral Contract & Edge Cases

Slice 1 is opt-in typed build reconciliation through public core `step`.
`build.context` binds the original creation time and authoritative claim revision
at admission. Fresh route `body.appeared` carries host-normalized session/time/age
policy and current revision. See [the exact host contract](../../../minds/core/build-resume.README.md).
These fields are internal, not changes to the partner wire. Malformed/missing
context, old jobs, reversed clocks or changed claims cannot silently resume.

Discard old queued work, require a new successful stop barrier, read the actual
hand, return matching build materials to source, then inspect the ENTIRE design.
Previously completed cells are not privileged: observed correct cells skip and
removed cells rebuild. Conflicting blocks are preserved. Old receipts, duplicate
appearances and failed stops cannot advance work. IDs include a fresh host route
session, even when checkpoint sequence rolls back. Retain bans/seen IDs and the
terminal body latch. `body.gone` is permanent (kill/remove/death/withdrawal), NOT
transport disconnect. Owner-away/presence and admission remain host/adapter policy.

Non-goals of slice 1: mine/haul/other-job recovery, production Connector/shim or
claim-revision delivery, durable SIGKILL recovery, general owner-return behavior,
300-body physical recovery and launch clearance. JSON checkpoint reconstruction
and a one-fault Paper build are not substitutes for the complete matrix.

## 3. Executable Acceptance / Blind-Check Command

    node --test minds/test/build-resume.test.js
    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test
    npm --prefix driver test
    export JAVA_HOME="$(demo/jdk.sh home)"; (cd adapter && ./gradlew --no-daemon test)
    PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes --quiz

Owned disposable Paper, `demo/server.sh env` loaded:

    CRAFTMAX_BUILD_RESUME_PAPER=1 node --test evals/jobs/build-resume-paper.test.mjs
    npm --prefix driver run conformance -- --suite build

Offline uses twenty pinned seeded action boundaries, both committed/uncommitted
outcomes, and frozen/repeated pure steps. The narrow real Paper proof compares an
uninterrupted eight-cell build, dropped committed take and place result frames,
and a real server restart after a dropped place result. Independent owner/RCON
plot+halo/source/hand/drop checks require exactly eight unique placements and
12 initial items = 8 world + 4 source. It restores pre-result reducer JSON, not a
killed durable runtime. Heavy proof belongs only on the main/scheduled build/ws
shard; PR CI remains fast. All model ports retain recorded replies; zero requests
are necessary for this deterministic skill.

Full acceptance must add mine/haul and the other supported job families; actual
runtime process kills with durable checkpoints/outbox fences; twenty seeded
interruption points PER job and failure type; and the complete 300-helper
recovery measurement against an owner-decided gate. Do not mark deferrals as pass.

## 4. Subsystem Touch-Set

`minds` (`core/build.js`, public route, new build recovery tests/runbook), `evals`
(narrow Paper proof), `driver` (main-only workflow registration), and
`ideas_and_specs` (partial status). No adapter/server/rule or protected
`docs/integration.md`, `docs/interface.md`, `docs/demo/wire.md` changes. The
reference adapter stays a test fixture, not a production deliverable.

## 5. Decomposition Slices

1. Build-only pure state reconciliation and narrow real-Paper lost-result/restart
   proof, `Part of #56`; idea/index stay `in-progress`, every original acceptance
   box remains open. This is independently useful without pretending job memory
   or production route admission is solved.
2. Mine/haul and remaining job-family state reconcilers. Mine needs explicit
   observed-air evidence rather than treating omitted scan cells as air. Haul
   must derive fixed transfer goals from source+destination+hand conservation,
   never a receipt/cursor guess. Reuse merged skills and current wire contracts.
3. Wire into the durable host/Connector without replaying uncertain outbox work;
   prove actual process SIGKILL and server restart at twenty seeded interruption
   points per supported job/fault type. Preserve raw failed attempts and exact
   denominators. Finish the `--only resume` acceptance CLI only when complete.
4. Measure 300 mid-job helpers against the agreed recovery gate. Leave the box
   open if the gate is unset or a synthetic fixture lacks physical evidence.
   Only the final fully verified PR may say `Closes #56` and set `shipped`.

## Slice 2a — opt-in haul reconciliation

`minds/core/haul-resume.README.md` is the exact trusted-host contract. This is a
second partial slice, not completion of step 2 or the original acceptance boxes.
`haul.context` opts public core step into a separate controller; legacy haul is
unchanged. The host supplies immutable original age/claim/custody bindings and
must enforce exclusive access to two distinct inventories and the hand, spanning
all disconnects. Same-inventory aliases (including double-chest halves), concurrent
writers and missing custody are not supported. Neither the wire nor a production
host implements that lease authority in this slice.

Before any first take, persist complete initial source/destination item totals and
fixed item/count goals. After fresh-session stop and before every transfer, query
current hand and both containers. Destination delta is observed progress; require
source loss = destination gain + current hand, with each gain bounded by the
original goal. Unrelated totals must not change. Return remaining hand only to the
original destination. Partial take/store receipts are validated, but never summed
with historical progress to guess current work. Changed/unaccounted items stop.
No baseline regeneration or uncertain action replay is permitted.

    node --test minds/test/haul-resume.test.js
    CRAFTMAX_HAUL_RESUME_PAPER=1 node --test evals/jobs/haul-resume-paper.test.mjs

Offline: twenty pinned seeded action boundaries, committed/uncommitted outcomes,
frozen twice-execution, age/claim/custody/session/terminal/stop/bans/routing cases.
Paper: baseline, lost committed take/store, and owned restart after lost store;
65-dirt goal across two trips, preexisting destination dirt5/glass7, source66 dirt
and3 stone. Final source dirt1/stone3, destination dirt70/glass7, empty hand/no
drops; independent owner/RCON agreement on all81 original items and65 moved.
This reconstructs pre-result reducer JSON, NOT a durable process-kill proof.
Main-only build/ws shard runs the heavy check; no PR-smoke expansion.

Still open: mine/remaining-family reconciliation, production custody/claim and
owner-return wiring, actual durable-host SIGKILL, twenty REAL interruptions per
job/fault, full conservation matrix, and300 physical helpers against the unset
owner-decided recovery gate. All three original idea boxes remain unchecked.

Per the current repo closeout policy, an exact-head independently approved,
green-PR-CI and verified-merged slice may land. The original #56 card remains
open via a checkpoint with the unfinished acceptance boxes, not completion.

## Slice 2b — remaining families (leaf A)

The [remaining-family host contract](../../../minds/core/remaining-resume.README.md)
separates required authority/conservation invariants from the suggested event
mechanism. Public core and small-job entrypoints opt into immutable goal/baseline
reconciliation with `resume.context`; no legacy mutation queue is replayed.
Mine requires a complete initially visible <=96-cell source basis, then uses real
non-air-only scans plus current hand/destination conservation to prove missing
source cells removed under continuous exclusive custody; omission alone stops.
Move-block accounts for one block over source/destination/hand, requires positive
destination evidence and witnessed placement admission to complete; collect fixes original cells
and reconciles current hand gain. Come/follow use fresh owner/helper positions
after stop, not old arrival/path state. Wait has no remaining work; give remains
unsupported/no mutation pending#180. Original age/claim/custody and terminal/bans/ID
fences persist. Fly/allay item routes only; walking controllers remain separate.

    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test minds/test/remaining-resume.test.js

Twenty seeded active-action trials per running family with both uncertain outcomes
and terminal reconnect trials run on a recorded-only host (zero model requests).
Short jobs sample cuts with replacement. Tests are offline JSON simulations, not
real dropped connections, durable SIGKILLs, Paper restarts or300 helpers. All three
original acceptance boxes stay open; leaf B owns durable outbox/physical fault
matrix and leaf C owns physical recovery/scale. No model/provider/gate selection.

## Slice 3 — durable observed-job host (leaf B, in progress)

The [host contract](../../../minds/memory/recovery.README.md) reuses the atomic
bounded helper store but never replays its old route's outbox. It persists intent,
fixed goals, fresh session and stop barrier before dispatch; terminal safety and
write failures fence late receipts. Concurrent hazards and wait preemption send
an independent stop rather than queueing behind an unresolved task. Settled job
outcomes are distinct from reconnect lifecycle state. Existing legacy replay
semantics and reducers are unchanged. The callback host stays product-unreachable
in the static capability census pending real production authority/text wiring.

Actual child SIGKILL tests use an independent non-deduplicating deterministic
endpoint. The separate opt-in Paper harness uses the landed proxy, actual child
death and owned server down/up without restoring fabricated memory. Bounded
batches print family/fault/trial/cut/world evidence; a smoke is not the full
twenty-per-fault matrix. All original boxes stay open until that complete physical
evidence and leaf C's scale proof hold. No live inference or launch gate choice.
