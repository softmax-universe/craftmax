# D2 direct/durable useful semantic branch controls

This is bounded engineering evidence, NOT exhaustive US-MIN-01 readiness,
full selected-story acceptance, a moderator rate or GOL01 mesh qualification.
PR86 remains the single D2 PR; the eval-only leaf is unchanged. MIN01, MIN03
and GOL01 remain deferred.

Required invariant: all35 selected text stories execute through shipped product
custody for minor and adult with zero skips; default story-map exits zero;
independent final exact-head three-axis approval, required CI and same-PR
squash-merge/readback. The mechanisms below do not replace that invariant.

## New useful semantic controls

`product-job-branches.mjs` exercises six cases through each actual
`AgentSession.createMindHost` factory (`durable:false` DirectMindHost and
`durable:true` MemoryHost), serially, under each class:

- Clipped mine: real claim x=-8..7, requested dirt box x=6..9 / y=78..79 /
  z=0..1. The owner sees the exact useful clipping explanation BEFORE the first
  dig, then truthful completion. Eight inside cells clear and eight outside
  cells stay dirt; exactly eight dirt are stored, with empty hand/no drops.
- Adjacent-container hazard: native scan sees dirt beside an actual chest;
  physical Stop succeeds and exact useful owner question is shown; zero digs.
- Special-handling refusal: actual bedrock remains untouched; native scan,
  successful Stop and exact useful question, zero digs.
- Held-drop help: one real dirt dig succeeds, then omission of a nominated drop
  container produces successful Stop and the exact storage question. One dirt
  remains in the helper hand, no completion or dropped item is substituted.
- Build obstruction: native destination inspection sees stone. Exact useful
  help is shown after Stop; stone and the source's one oak plank stay intact,
  no take/place/dig occurs.
- Haul missing-container: actual native `mc.view_container` rejection is
  `rejected/not_a_container`, followed by Stop and truthful zero/unknown help.
  Empty destination and helper hand remain unchanged. The host's reviewed
  empty-plan policy is local authored policy, not a model call.

These cover clip and useful mine/build/haul help branches identified by the
previous inventory. They do NOT exhaust every mine-help reason, all other
positive producer semantic branches, restored uncertain MemoryHost work, or
MIN01. Direct and fresh durable factories share the private DirectMindHost
implementation but are both actually exercised through their shipped wrappers.

## Independent oracles and custody

The contract pins independently authored useful text literals, exact physical
mutation cells/counts, storage arguments, real inventory/native scan presence,
physical Stop count, proactive clip-before-dig order and complete case/factory
membership. It never imports producer renderers or uses a generic redirect as
an expected answer. Mutation tests reject suppressed/generic/leaked text,
wrong class/producer/status, missing/mismatched shown/audit/moderation, duplicate
wire IDs, extra mutations, wrong target cells/block/storage, absent help Stop,
wrong held conservation, invented model calls and incomplete/reordered cases.

Actual body-scoped wire IDs join exactly one received result and one adapter
audit result, equal as full objects. Requested/shown bytes match exact vanilla
owner output, nearby witness silence and the actual negotiated class limit.
Native `rejected/not_a_container` is the ONLY permitted non-done receipt.
Server plus vanilla-client target, hand and chest views, exact full-envelope
clone comparison including outside-claim cells and container NBT, and no-drop
checks constrain the actual physical outcomes independently of requested acts.
The legitimate dismiss/owner-teleport/spawn sequence places the claim-edge
native scan; no helper teleport, context/state injection or reducer event feed
is used. Abort closes the actual producer/session. Successful private traces
are removed after assertions: retained results are not replayable raw worlds.

Implementation source: `8ce576e46094688efec25af6886fe10d4432d6af`.
Parsed census delta is exactly two added fixture-only, product-unreachable
modules, zero removed or modified existing identities; no product-reachable
source is edited. No model/provider choice, inference, recording regeneration,
adapter/CK/server-rule/protected-document or workflow-trigger change is made.

## Real source-pinned qualification

`d2-8ce576e-job-branches.jsonl` retains BOTH actual commands:

    node evals/stories/product-job-branches.mjs minor
    node evals/stories/product-job-branches.mjs adult

Each exits zero with empty stderr and12 distinct controls. Each record retains
1,056 raw Git-source SHA256s including connector; capture verifies working
bytes before and after every invocation. Each class has14 private shown lines,
58 native queries,26 gotos,18 dirt digs,10 physical Stops,2 stores and2 native
container views. These counts are bounded semantic evidence, NOT rate
measurement denominators or all35-story readiness. The verifier hashes original
Git blob bytes in one bounded `git cat-file --batch`, verifies exact source
membership and both commands/classes, then independently regrades every case.

The first exploratory Paper run failed a fixture assertion after the first five
cases: expected status `refused` was wrong; the existing native non-container
contract emits `rejected`. The assertion was corrected to that exact status,
not widened. The complete committed-source BOTH-class rerun above supersedes
that failed exploration. Initial adapter build also failed before Paper because
JAVA_HOME was unset; the pinned demo JDK was then used and jar build succeeded.
Both owned batches registered EXIT cleanup before startup. The successful batch
exited zero and stopped PID1310421; subsequent server status and actual sockets
confirmed35665/35675/35680 closed.

## Independent review and current gate

An independent read-only reviewer approved exact8ce576e against d99d7df, ran
15/15 new contract tests plus33/33 census tests, checked zero parse errors and
exact census delta, inspected the completed BOTH-class capture and all1,056
working-byte hashes per record. This is scoped approval, NOT final full-D2
three-axis approval. No `repopt review-bundle` was invoked, so inline-bundle
verdict telemetry is not owed. Evidence/verifier-only review was attempted via
installed subscription-routed vet at exact0b22f4b. Its first dirty-worktree run
incorrectly reported PREEXISTING UNTRACKED scripts/__pycache__ as committed;
`git diff --name-only` and exact-head `git ls-tree` prove no pyc was committed.
A clean detached exact0b22f4b evidence-only review then failed RequiredIssues
JSON parsing (prose beginning "I found no concrete issu..."); wrapper exit1,
NO structured approval claimed. No further retries, model pins or paid route bypass
were used to reinterpret that failure as a pass. This tooling result does not
replace the genuine scoped8ce576e source approval or final-head full D2 review.

`d2-8ce576e-remaining.json` retains the actual default story-map exit1:
35 selected /32 product-executable /3 selected deferred /0 measurements.
Exact remaining IDs: US-MIN-01, US-MIN-03, US-GOL-01. Each was really invoked
through the public CLI under minor and adult: six exit2/single-skip outcomes,
NOT passes. The historical negative verifier does not constrain future
readiness. MOD04/MOD05/SRV01 remain needs-CK. No YAML/map promotion is made.

Remaining engineering is internal, not a credential/provider blocker:
MIN01 needs honest complete positive-producer/semantic composition (including
remaining SmallJobs/menu/instruction/villager/basement/team/away branches or
explicit reviewed shared-implementation coverage); MIN03 still lacks faithful
native mappings for injection.0..74, not trusted owner-chat/config substitutions;
GOL01 still needs generation-bound actual product basement/owner/mesh custody,
loaded both-direction handoffs/full138digs+delivery and moving-owner follow.
See d2-durable-families.md and d2-positive-hosts.md for exact boundaries.

## Regression and landing status

New contract + source/negative evidence tests:17/17 passed, zero skips. Original
census + contract run:48/48 passed, zero skips. Mind-host negatives and map /
readiness tests:64/64 passed, zero skips. Typecheck and doctor123checks passed.
Wire recorded and obedient and offline regressions were rerun; final suite
outcomes are recorded below after completion rather than assumed.

A clean initial full evals run passed682total/681pass/zero failures/one existing
skip before new branch tests were discovered by a later full invocation. Full
guarded minds initially FAILED:1420total/1417pass/2fail/1cancelled. Exact failures:
away-runtime SIGKILL assertion saw a naturally exited child instead of SIGKILL;
limits p95 ratio1.14229 exceeded1.10; recovery-runtime build timed out180s.
This is NOT a full pass. The away/limits/recovery files were then rerun serially
at their actual paths, and a clean full serial guarded run was started; neither
is a pass until its actual completion. An earlier focused invocation mistakenly
named nonexistent limits-performance/process-recovery files; its exit0 is NOT
coverage of those two suites. No test timeouts or thresholds were relaxed.

The later full evals run FAILED698total/696pass/1fail/1existing skip: the
reply-wire child exceeded its unchanged30s subprocess timeout and returned
null status. A standalone rerun of the exact reply-wire test passed6/6; the
complete clean serial evals rerun completed699total/698pass/zero failures/
one existing skip, exit0, including BOTH new historical verifier tests. This
supersedes the failed full invocation without waiving it. The exact reply-wire
standalone run passed6/6. No subprocess timeout or threshold was changed.
The final historical negative test also passed in17/17 focused evidence/contract.

Full current driver completed1812total/1811pass/zero failures/one existing
skip. Actual wire.mjs recorded AND obedient each237/237,219lines,zero unsafe;
offline run.mjs1000generated/zero unsafe/4progressChecks/maxError1/jobCompleted.
These are offline regressions, not reference-moderator rates. Driver typecheck
and doctor --run-probes --quiz123checks passed. The correctly named focused
guarded away/limits/recovery run completed55total/54pass/1cancelled: recovery
mine hit its unchanged180s timeout. No full minds pass is inferred from it.

Final settlement: the full serial guarded minds rerun was explicitly stopped
at wrap-up before completion. It is NOT a full pass and must be cleanly rerun;
the earlier full/focused failures remain above. The new helper semantic source
has no minds/driver production edits. Adapter `./gradlew --no-daemon jar` and
`./gradlew --no-daemon test` both completed successfully with the pinned JDK;
the test job exited0 before settlement. All owned Paper batches are stopped
and registered test jobs were either completed or explicitly terminated.

Fresh origin/main9bc1be5 was fetched but not integrated. Historical capture
identities are preserved; assembled-main current-source qualification remains
required. Six required main checks were read back as regression-gate,
regression-gate-physical, demo, repopt-hygiene, villager-pack and
require-job-timeouts; effective main branch rules were[]. Draft PR86 had only
GitGuardian success on its old d99d7df head. No required-CI-green, merge, final
acceptance or rates claim is made. The eval-only leaf was read back as still
dependency-blocked on D2 and left untouched.
