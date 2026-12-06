---
status: shipped
priority: high
issue: 88
source: danielsig/ArcDirector (Arcs, Impact, Reaching a goal, Laws)
created: 2026-12-04
---

# Arc-style job programs for golem and allay plans

- **Tracking issue:** [#88](https://github.com/softmax-universe/craftmax/issues/88)
- **Reference:** [danielsig/ArcDirector](https://github.com/danielsig/ArcDirector) at [`fb97490`](https://github.com/danielsig/ArcDirector/tree/fb974903bc79e055389d2f460044204aef4cbd6a): [Arcs](https://github.com/danielsig/ArcDirector/blob/master/arc-director/README.md#arcs), [Impact](https://github.com/danielsig/ArcDirector/blob/master/arc-director/README.md#impact), [Reaching a goal](https://github.com/danielsig/ArcDirector/blob/master/arc-director/README.md#reaching-a-goal), [`src/arc/`](https://github.com/danielsig/ArcDirector/tree/master/arc-director/src/arc). Every idea we took is listed in the [catalog](arcdirector-catalog.md). The product-neutral half is in coglet [`arc-plan-programs.md`](https://github.com/softmax-universe/coglet/blob/main/docs/ideas/arc-plan-programs.md).

- **Related work items:** [mind-pure-step-loop](mind-pure-step-loop.md) ([#47](https://github.com/softmax-universe/craftmax/issues/47)) holds the job as data with a cursor, and this gives that plan a form. [instruction-grounding](instruction-grounding.md) ([#54](https://github.com/softmax-universe/craftmax/issues/54)) produces the `job`. The [skill-*](skill-mine.md) items (#50–#53) are the leaves.

## Problem / Motivation

[design.md](../design.md) says a chat instruction goes to the model once, "which turns it into a job in the skill vocabulary". It doesn't say what that job looks like. Three questions are open:

1. **What the model writes.** A single act wastes the model call. Free code can't be checked or replayed and isn't safe to run.
2. **When a new instruction may replace a running job.** Today the answer is always, which can stop a golem in the middle of `place` or with a full hand.
3. **When a job is done.** If the model decides, it can claim a basement it never dug.

ArcDirector answers all three for NPCs on small local models (4–12B), and the source and README record its tuning.

## Proposed Design

1. **A job is a short program over `mc.*` acts.** It uses ArcDirector's joins (`&&` runs the next step on success, `||` on failure, `;` always) plus `if` / `else`, `loop`, `when(cond, times=, until=)` and `let`. Leaves are acts with the arguments and result shape of [`bot/sdk/schema.js`](https://github.com/softmax-universe/coworld-minecraft/blob/main/bot/sdk/schema.js) (`goto`, `dig`, `place`, `collect`, `craft`, `transfer`, `fill_area`, `blueprint`, `store`, `take`). The model may write text or JSON: one tree, one schema for every helper. The kit check happens after parsing, so the bytes of the prompt prefix stay the same.
   ```text
   loop {
     let ok = dig(region=Basement, max=64)
     if (!ok) { goto(Owner) && reply(fail.reason) ; stop() }
     isCarryingFull(me) && goto(Chest) && store(Chest)
   } until regionEmpty(Basement)
   ```
2. **The fast loop runs the program.** The interpreter, its program counter and its `let` bindings live in the coglet state (coglet idea). The model is called again only on a new instruction, a failed step it can't handle, or a watch (next point).
3. **Failure reasons go back to the model.** the server operator's `result.code` and evidence fill `fail.reason`. The next plan sees "dig failed: `claim_denied` at 12,64,-3", not just "failed".
4. **Impact-gated preemption.** Each act gets an impact: `place` and `transfer` 0.8, `dig` 0.6, `goto` 0.3, `follow` 0.1. A new chat instruction is queued until what's left of the job is below the threshold, or until the current act ends. A stop or kill always preempts, with no gate. This changes [instruction-grounding](instruction-grounding.md) ("a new instruction replaces it"): the replacement still happens, but at a safe point, and the reply says when.
5. **Jobs end on a world check.** A job's `until` is an expression over `mc.state` (`regionEmpty(Basement)`, `blocksPlaced(Wall) >= 40`), and only that check closes the job. The model can `drop` a job but can't mark it done. "Bolt, how's it going?" reads progress from the same check.
6. **The server operator's rules as pinned laws.** Laws the host pins, and the model can't remove, cover a few things: stop and `ack` when the owner says stop, return when outside the claim, refuse at the minor or short-line limits. The server operator's adapter still enforces every rule. The pinned laws only keep refusals rare and explain them.

## What Not to Take / Non-Goals

- ArcDirector's code, its game verb sets (combat, formations, stealing) or its prompt text.
- Free chat. Helpers still only `ack` and `reply`, through the server operator's moderation.
- New job-level `mc.*` operations. Programs compose existing acts; composite acts remain the server operator's optional tier.

## Acceptance Criteria

- [x] A grammar subset and its JSON form are written down in `docs/design.md`. Every leaf is a `schema.js` act.
- [x] Twenty instructions from the [evals](counterfactual-helper-evals.md) instruction set each have a hand-written program that runs on the reference adapter.
- Deferred: needs owner-selected recorded model replies. Model parse/one-repair measurement moved to [arc-program-model-measurement](arc-program-model-measurement.md) ([#139](https://github.com/softmax-universe/craftmax/issues/139)) by the Repo Manager ruling; it is not satisfied by authored fixtures.
- [x] Preemption test: a "come here" during `place` waits for the act to finish, and "stop" never waits. The real-Paper test holds the actual terminal receipt to exercise the controller's unresolved-act boundary; it does not claim physical chat/mutation overlap.
- [x] A job with `until` can't be closed by the model in a test where the model claims done early.

## Evidence & Outcome (first slice; Part of #88)

`NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test minds/test/programs.test.js`:
22 tests pass. Grammar/schema/actual-wire-leaf checks prove box 1; the world-goal
regression delivers an early model `done`, stale/missing/false/conflicting state
and finally a fresh matching state, proving box 5. All reducer inputs are frozen
and stepped twice; serialization, joins on success/failure, loops/let/if,
claim/kit/material gates, late receipts, stop/kill/revocation and ledger/fuel
bounds are covered. This is an opt-in host seam; existing #54 grounding is unchanged.

`NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test`:
111 tests, 111 passed, 0 failed/skipped. After integrating main #116,
`npm --prefix driver test`: 332 tests, 332 passed, 0 failed/skipped. `export JAVA_HOME="$(demo/jdk.sh home)"; (cd adapter && ./gradlew --no-daemon test)`:
BUILD SUCCESSFUL; JUnit XML 273 tests, 0 failures/errors/skips.
`PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes`:
PASS — 93 checks. No partner/server/wire change, provider/model selection or live call.

At the first-slice checkpoint the remaining engineering box was grounded-chat preemption. Twenty labelled
instructions now execute on reference Paper (evidence below). Model measurements are deferred to #139
(needs owner-selected recorded model replies), not claimed complete. A bounded
offline corpus harness has five passing authored-fixture tests, not model rates.
The initial unit preemption test waited during place and bypassed the wait for
owner stop; the final slice below adds the owner-chat path on Paper. Broader
leaves, watches/`when`, the default grounding integration and failure-to-model
replanning were not implemented in that foundation. Its PR correctly left #88 open.

## Evidence & Outcome (Paper20 slice; Part of #88)

`CRAFTMAX_PROGRAM_PAPER=1 node --test evals/programs/paper.test.mjs`:
1 test passed, 0 failed/skipped; `programs:20`, `actions:80`, `failed:0`,
`modelCalls:0` (244,198.755 ms test duration). All twenty named cases from
`plain`/`typos`/`slang`/`children` 01–05 completed real goto/dig/goto/place with
correlated wire receipts, owner-client and RCON checks, one-item conservation,
and a fresh post-result `mc.state` satisfying `until`. See the
[actual-run summary and source hashes](../evidence/arc-programs/paper20.json)
and [reproducer / fixture relocation limits](../../evals/programs/README.md).
Named source/target aliases are relocated into the disposable plot, not guessed
literal/ray coordinates. The original corpus instruction bytes remain unchanged.
No models run; this is hand-written program execution, not model accuracy.

Paper exposed a legitimate `arrived` receipt at a diagonal floored cell whose
lower corner lies outside radius one. Program receipt checks now use half-open
cell/sphere intersection; regressions reject impossible cells, excluded-face
only tangency and fractional/missing positions. No adapter/wire rule changed.

`NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test minds/test/program-paper-catalog.test.js minds/test/programs.test.js`:
43 tests passed, 0 failed/skipped. Full guarded minds: 225/225 passed;
`npm --prefix driver test`: 473/473 passed;
`export JAVA_HOME="$(demo/jdk.sh home)"; (cd adapter && ./gradlew --no-daemon test jar)`:
BUILD SUCCESSFUL; XML 302 tests, 0 failures/errors/skips.

At the Paper20 checkpoint only box 4 remained: checked owner-chat grounding into program offers and the
"come here"/stop preemption path. Fixture selection after actual chat is NOT that
integration. That PR kept the idea `in-progress`; measurements remain deferred to #139.

## Evidence & Outcome (grounded preemption; Closes #88)

`NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test minds/test/program-owner.test.js minds/test/programs.test.js`:
37 tests passed, 0 failed/skipped. Checked #54 semantic resolution compiles
move-block/come to programs, preserves one clarification, rejects raw program
bypasses and rechecks current capabilities/aliases/claim before queued dispatch.
Exact owner stop bypasses model latency, the place gate and full admission ledger;
kill, failed stop, late reply/receipt and fresh observed-goal fences are covered.

`CRAFTMAX_PROGRAM_PAPER=1 node --test evals/programs/owner-paper.test.mjs`:
1 test passed, 0 failed/skipped; 2 scenarios, 4 recorded calls, 0 live calls,
`comeWaitedForExactReceipt:true`, `stopBeforeHeldPlaceReceipt:true`,
`stopModelCalls:0`, `latePlaceIgnored:true`, `threeViews:true` (26,566.274007 ms).
See [actual output and source hashes](../evidence/arc-programs/grounded-preemption.json).
Real owner whispers pass through `ownerInstruction`, the recorded model port,
#54 place/intent checks and the pure program controller, then actual connector
actions. Owner-client and independent RCON views check movement, changed blocks
and one-item hand conservation; a fresh post-arrival state closes come's goal.

The reference place is approximately instantaneous. This fixture holds delivery
of the real terminal placement receipt, not the physical block mutation. It
proves conservative unresolved-slot ordering and immediate stop emission, not
physical overlap of chat and atomic mutation (`physicalOverlapClaimed:false`).
No partner/server rule or wire method is changed to stretch placement time.

Full guarded minds: 258/258; `npm --prefix driver test`: 531/531;
`(cd adapter && ./gradlew --no-daemon test jar)` with pinned Java21:
BUILD SUCCESSFUL, XML342 tests / 0 failures / 0 errors / 0 skips;
`npm --prefix evals test`: 55 passed, 1 existing explicit Paper opt-in skip;
`PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes --quiz`:
PASS — 94 checks. Main-only stories CI adds the grounded Paper test; no heavy
PR trigger or timeout is expanded. This ships the acceptance subset, not broader
skills, watches, failure-to-model replanning, production/golem integration or
measured model accuracy. The default #54 controller is unchanged; #139 remains
proposed and needs David's model decision.
