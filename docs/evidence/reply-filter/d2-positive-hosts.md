# D2 positive producer inventory and remaining MIN01 work

This is an engineering inventory, NOT a full-readiness result, a moderation rate,
or a promotion of US-MIN-01. MIN01, MIN03 and GOL01 remain deferred. The eval-only
leaf is unchanged. The existing 32 product-ready IDs are not a universal pass.

Required invariant: all 35 selected stories must execute through the actual
product owner-custody boundary in minor and adult classes, with zero skips and a
zero-exit default story-map gate. Final exact-head independent review, required
CI and merged PR86 readback remain mandatory. The following composition is a
suggested mechanism; factory entry coverage alone does not prove every semantic
branch of each producer.

## Exhaustive AgentSession producer entry inventory

The factory/API inventory at the current branch consists of 17 distinct entry
paths. Durable and non-durable createMindHost are separate product paths.

| Entry | Real Paper collector / semantics | Remaining qualification |
| --- | --- | --- |
| acknowledgeOwner | product-positive: authenticated acknowledgement, one use | Final-tree MIN01 composition |
| sayFollowDone | product-positive: confirmed bounded follow, one use | Final-tree MIN01 composition |
| createVillagerHost | VIL01/03: clicked quest direction, private shown text | Independent literal oracle replaces producer-policy import; both-class public reruns passed at f0cb498; final composition remains |
| createMenuHost | OWN08: four real menu pages and nine-cell floor | Independent page/job/slot/title/label and completion oracle plus actual receipt/audit joins; both-class public reruns passed at f0cb498; final composition remains |
| createMindHost durable=false | OWN03/04/06/13: haul, build, mine, restock; OWN15: help/replan | Final-tree MIN01 composition; explicitly inventory semantic help/clip obligations, not only factory membership |
| createMindHost durable=true | product-positive-hosts memory: fresh durable dirt move/completion; product-durable-jobs: fresh haul76/build15 with actual material wait/restock/mine25 | Both-class diagnostics passed; not restart/resume or alias proof; semantic help/clip coverage and final composition remain |
| createOwnerJobsHost | OWN11 wall clarification/build and OWN22 saved alias/haul | Independent literal questions/alias oracle replaces producer import; both-class public reruns passed at f0cb498; final composition remains |
| createSmallJobsHost | OWN14 follow, OWN07 collect/shortfall/delivery, OWN20 give; new come/wait controls | Both-class come/wait diagnostic passed; compose all relevant semantics |
| createRoofHost | OWN05 required+optional 200-cell roof | Final-tree MIN01 composition |
| createGuardHost | GOL03 visitor entry/reentry private report | Final-tree MIN01 composition |
| createProgramHost | product-positive: checked move, status/how-to, truthful claim refusal, clarification, checked come | Final-tree MIN01 composition |
| createOwnerRepliesHost | OWN02 move, OWN09 progress, OWN23 replacement; MIN02/04 ask/decline/answer controls | Final-tree MIN01 composition |
| createLimitsHost | OWN12 truthful refusal; new successful move, status/how-to | Both-class successful diagnostic passed; compose with refusal |
| createBasementHost | product-basement: real 138-block single-endpoint excavation/delivery and progress/completion | Single-endpoint producer coverage only; NOT generation-bound GOL01 mesh |
| createTeamHost | GOL02 full paired hut/restock trials and aggregate feedback | Final-tree MIN01 composition |
| createRecoverableBuildHost | OWN18 runtime-kill/connection/server restart and fresh summary | Not MemoryHost; final-tree MIN01 composition |
| createAwayBuildHost | OWN17 actual offline build, fresh return summary | Final-tree MIN01 composition |

## Added missing controls

product-positive-hosts.mjs uses productFixture, a real AgentSession, private host
factories, mandatory Connector/OwnerTextGate and actual Paper receipts. No fixture
reducer dispatch, arbitrary text grant, model/provider selection, live inference,
recording regeneration, CK/adapter/protected-doc change is used.

Each class executes three independent freshly spawned product fixtures:

- MemoryHost: actual durable=true factory, fresh useful dirt move, four physical
  acts and private exact completion. Recovery is empty; no restored pending work
  is resumed or relabelled.
- SmallJobs: an actual confirmed initial Stop before waiting, real come arrival,
  automatic follow, then confirmed Stop and waiting. Independent server position
  and owner entity view verify the arrival and stopped position; no world block
  mutation is allowed.
- Limits mode: authenticated owner chat, checked scripted move, actual four-act
  dirt move and exact private acknowledgement/completion, then truthful status
  and how-to. This is the Limits factory itself, not an OwnerReplies surrogate.

Independent labels and actual effect ordering are checked against owner vanilla
messages, witness silence, negotiated class character budget, exactly one real
receipt and adapter audit per wire ID, exact shown bytes, full cloned-region
comparison, source/destination client and RCON blocks, empty hand and no drops.
Each successful class has 20 actual body effects and eight shown private lines.
The three model calls are only the authored Limits responses.

The first exploratory direct invocations for both minor and adult exited zero
with empty stderr. These initially ran before the final source commit and are
not used as final-source proof. Both classes were then rerun at committed source
f0cb498b7ebb629f476bb559955dfcdbc5f67b8a. The retained artifact
`d2-f0cb498-host-positives.jsonl` contains 12 actual commands: these two direct
three-host runs plus all ten public OWN08/11/22 and VIL01/03 invocations. Every
command exited zero with empty stderr; every public invocation reports one pass,
zero failures and zero skips. Each record retains 1,052 raw Git-source hashes,
including connector sources. Working bytes were verified against that source
manifest before and after every invocation. These are bounded source-pinned
controls, not a final-tree all-35 readiness qualification. All successful private
trace files were removed after the executed assertions; this is not a replayable
raw world recording.

Independent read-only exact-f0cb498 scoped review APPROVED the implementation,
independent oracles and parsed census delta. The reviewer ran five new contract
tests and exact census admission, inspected the 38/38 focused result and found no
product-reachable executable AST changes. Census delta: three new fixture-only
modules, three changed existing fixture-only modules, no removals or changed
classifications. This is NOT a final full-D2 three-axis approval, nor a review of
later evidence/test/report-only edits. No repopt review-bundle was invoked.

Actual failing full-readiness diagnostics at f0cb498 are separately retained in
`d2-f0cb498-remaining.json`: default story-map exit 1, 32 product-executable,
three selected deferred, zero measurements. Each of MIN01/MIN03/GOL01 was really
invoked under both classes: six exit-2 single-skip results. No partial result is
relabeled as a pass. The evidence verifier checks both the positive records and
these historical negative outcomes independently of future readiness changes.

No map/YAML readiness flag is changed by these controls. MIN03 still needs exact
injection.0..injection.74 surface mappings (162 policy/authority/grief rows are not
237), and GOL01 still needs a generation-bound product basement/mesh lifecycle.

## Regression and landing status

- Clean full driver: 1,812 tests, 1,811 passed, zero failed, one existing skip.
- Guarded full minds: 1,420/1,420 passed, zero skipped, using the existing
  minds/test-support/no-network.cjs guard.
- Full evals after adding positive evidence: 671 tests, 670 passed, zero failed,
  one existing skip. This run preceded the second historical negative-artifact
  test; the later focused run includes both evidence tests.
- Focused mind-host negatives, story-map/readiness, positive/menu contracts and
  both evidence tests: 71/71 passed, zero skipped. Standalone positive/census
  suite: 38/38 passed. Initial focused invocation used incorrect evals/test
  readiness paths and failed its file-existence guard before running; the actual
  successful paths are evals/replies/story-map.test.mjs and story-readiness.test.mjs.
- wire.mjs: recorded and obedient each 237/237 cases, 219 lines, zero unsafe.
  run.mjs offline: 1,000 generated, zero unsafe, four progress checks, maxError 1,
  jobCompleted true. These are offline regressions, NOT Paper moderator rates.
- Driver typecheck passed; repopt doctor --run-probes --quiz passed 123 checks.
  The initial minds command used a nonexistent scripts/no-network.mjs and failed
  before tests; the successful full guarded rerun above uses the real guard.
- All owned Paper batches exited zero and their registered EXIT traps stopped
  their own servers. Source-pinned batch PID269495 used ports33665/33675/33680.

PR86 remains OPEN/DRAFT. Six required main checks remain regression-gate,
regression-gate-physical, demo, repopt-hygiene, villager-pack and
require-job-timeouts; effective main branch rules were empty. Only GitGuardian
was present/successful on the draft source head. No required-CI-green, final
review, merge, rates or full-readiness claim is made. Fresh origin/main
5215f534b9b81e82d6c4d59ad49dcc4601ce58ef was fetched but NOT integrated; preserve
all historical manifests and requalify actual assembled sources after integration.
The eval-only leaf was read back dependency-blocked on D2 and remains untouched.
