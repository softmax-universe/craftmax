---
status: shipped
priority: high
issue: 153
source: docs/roadmap.md (M6); docs/launch.md
created: 2026-12-04
---

# Replay a recorded session: into a mind offline, and against the reference adapter

- **Tracking issue:** [#153](https://github.com/softmax-universe/craftmax/issues/153), the replacement for historical #74 after public migration. Public [PR74](https://github.com/softmax-universe/craftmax/pull/74) is unrelated; do not auto-close it.
- **Milestone:** M6, Safety, debugging, views and operations ([roadmap](../roadmap.md))
- **Subsystem:** evals, connector
- **Depends on:** [wire-log-trace-id](wire-log-trace-id.md), [mind-pure-step-loop](mind-pure-step-loop.md)
- **Stories:** US-OPS-04, US-SRV-05 ([stories](../stories.md))
- **Tests it must make pass:** `T-REPLAY-offline`, `T-REPLAY-adapter` ([tests](../tests.md))

## Problem / Motivation

AIDE gives no deterministic replay. Because the mind is a pure step and the wire log is complete, we can still reproduce any helper's decisions exactly, which is the main debugging tool until the Wasm transition.

## Proposed Design

- `replay mind <log> --body <id>`: feed the logged events (including `llm.reply`) to the mind and compare its actions with the logged ones; print the first divergence.
- `replay world <log>`: load the session's starting world, replay the logged actions against the reference adapter, and compare results.
- A failing story run saves its log and the exact replay command.

## What Not to Take / Non-Goals

- Replaying against the server operator's servers.

## Acceptance Criteria

- [x] `T-REPLAY-offline`: all 30 executable IDs at qualification source `73433c2`, both classes: 60 real successful captures and exact guarded offline replays with zero divergence after owned Paper shutdown/independently closed ports. Census: 25 mind + five script, zero unsupported; 45 manual deferrals remain non-execution. Script probes recheck actual observations, not fabricated reducer steps. [Current source, exact commands and counts](../evidence/replay-rollup-2026-12-09.md).
- [x] `T-REPLAY-adapter`: replayed actions give the same results and the same final world.
- [x] A mind change that alters a decision shows up as a divergence at the right step.

## Current rollup and delivery state

The [2026-12-09 rollup](../evidence/replay-rollup-2026-12-09.md) supersedes
historical census counts below. All 30 current executable IDs have genuine
both-class capture/offline proof; the old 27-ID aggregate remains
[source-bound historical evidence](../evidence/replay-aggregate-b6.md).
The original bounded reference-world acceptance below is retained; the fresh
full world exam and delivery gates are reported separately, without counting
an interrupted run as a pass. All acceptance boxes are complete; this closeout
lands only after independent exact-head review and required CI. No production-world
claim is added.

## Historical implementation evidence (source/counts not relabeled)

The following slices describe their original qualification denominators, not
the current executable set.


First slice: [private mind tape and offline CLI](../../evals/replay/README.md).
`NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test evals/test/replay.test.mjs`: 20 tests, 20 passed, 0 failed/skipped.
The unchanged 1,000-step synthetic core recording matches every action and full-memory
hash. A deliberate reducer decision mutation first diverges at step 2 (`actions`);
a memory-only mutation diverges at step 1 (`memory`). A seven-event blocked-placement
tape includes an actual recorded-port `llm.reply` and replays with zero divergence.
`node evals/replay/run.mjs mind TAPE --body helper-pure` exits 0 with
`{"status":"passed","steps":7}` for the authored example, not a Paper session.

The landed #44 wire format hashes private inputs and cannot be replayed losslessly.
This separate opt-in 0600/fsynced host tape preserves inputs/actions plus memory
hashes, explicit completion and a checksum; incomplete/corrupt/foreign tapes fail
closed. Replay never dispatches a model or adapter action. No projected hashes
are fabricated back into text.

Second slice: opt-in US-OWN-08 menu host capture (`--replay-tape NEW_PRIVATE_PATH`)
uses the real allowlisted `helper-menu` reducer. An owned isolated Paper run passed
all three views (9 cells, five clicks, zero model requests), captured 55 inputs /
50 actions, then replayed with `{"status":"passed","steps":55}` with networking
disabled and Paper stopped. Failure/timeout teardown seals only the observed
host-input prefix and returns an exact safely quoted replay command; poisoned or
empty captures cannot pass. `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs
node --test evals/test/replay.test.mjs evals/test/replay-story.test.mjs`:
33 tests, 33 passed, 0 failed/skipped. Checkout/aliased artifact paths are refused
before connection; overwritten/substituted captures fail digest-bound final validation and cannot issue
replay commands. Private tapes are not committed or uploaded.

Third slice: opt-in US-VIL-01–04 capture uses the fixed demo-town villager binding
and the actual runtime's pre-effect observer. All four owned Paper three-view
stories passed. After stopping Paper, replay under the no-network guard passed
3/3/3/4 inputs respectively (2/1/2/1 actions), including each actual model-port
reply and the slow story's deadline tick before its late reply. Binding parity,
observer/timer write-failure fencing and exact decision/memory divergence have
unit regressions (including teardown with model work outstanding); no server
fallback is invented as a reducer event.

Advancing-main integration retains #262's mandatory private product hosts and
minor/adult selection. The separate fixed `demo-villager-product` binding uses
the product's content-pinned policy (legacy tapes keep their original binding).
Fresh owned Paper capture passed all four villagers in both classes (8/8 stories,
three views each). After Paper stopped, all eight tapes replayed under the
no-network guard: inputs3/3/3/4, actions2/1/2/1 per class. Six product-host
regressions cover actual recorded replies, isolated observer values, pre-effect
failure fencing, late success/rejection after close, and deadline/timer failures.

Fourth slice (leaf A) originally inventoried all 75 entries: 17 executable
(seven supported, ten explicitly unsupported) and 58 manual deferrals. The
current catalog has 21 executable IDs and 54 manual deferrals. The current
README names each remaining missing binding; unsupported capture
fails with its ID before connection, without breaking ordinary execution. Unknown
executable hosts fail closed in census/capture. The two
scripted probes now opt into private lossless observation tapes and a separate
`node evals/replay/run.mjs script TAPE` diagnostic mode; they never invent reducer
inputs/actions or claim adapter/world replay. Current assertions recheck each
actual saved observation, retaining failed assertions and incomplete prefixes.

Prior owned Paper qualification captured the seven supported executable IDs (11 successful
runs including both villager classes), then stopped Paper (all ports closed).
Executing every saved, individually shell-quoted absolute command from `/` under
the no-network guard returned zero divergence: script observations4/6; menu
inputs97/actions50; villagers inputs3/3/3/4, actions2/1/2/1 per class, each with
its actual recorded reply. Two additional real scripted runs injected a transport
failure after the first real observation: both stayed failed, and both diagnostic
commands matched their one-observation prefixes with `complete: false` offline.
`NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test
evals/test/replay*.test.mjs`: 59 passed, zero failed/skipped. See the
[census, commands, counts and scope](../../evals/replay/README.md#executable-story-census-and-script-only-diagnostics).
Private tapes are not committed or uploaded; authored unit negatives do not replace them.

Product-job follow-up (Part of #74): DirectMindHost captures normalized pre-effect
inputs with complete output parity using the fixed helper-core binding. Actual
owned Paper US-OWN-03/04/06/13 passed all three views (minor); after Paper stopped
and all three ports closed, every saved command executed from `/` under the
absolute no-network guard with zero divergence: 37/136/204/144 inputs and
15/70/105/74 actions respectively. Mining context and the real restock tick are
retained; no live model or synthetic tape. The current census has twelve supported
bindings (ten reducer, two script) and nine named unsupported IDs. New unit
negatives cover observer isolation/failure, first divergence and post-close late
success/rejection; the offline replay suite passes 80/80. See the README for
[commands and count breakdown](../../evals/replay/README.md#recorded-product-job-story-capture-bounded-follow-up).
This bounded slice does not claim every-story acceptance.

Reference-world slice: `node --test evals/replay/world-paper.test.mjs`
passed 3/3 tests (two actual owned Paper scenes, no failures/skips). Content-pinned
`build-floor` and `haul-single` starting scenes restore before dispatch; CLI replay
matches all 12/6 complete results respectively. Independent equality covers all
31,213 plot blocks, container/helper inventory, helper server/client pose and server
health, no drops, and a TRUE authored final-clone comparison including tile NBT.
Valid-checksum action/result/start/final-world mutants fail at the expected step.
Real off-target block, chest-NBT-only and helper-health mutations also fail despite
identical receipts; a final pristine replay passes after each case's negatives.
Linux PID/cwd/socket ownership and a shared isolated-exam lease fence acquisition.
`NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test
evals/test/replay-world.test.mjs`: 9/9 passed, no failures/skips.
See the [bounded reference profile and commands](../../evals/replay/README.md#owned-reference-world-replay-t-replay-adapter).
This is not arbitrary/failed-world backup or production replay: unsupported cases
and false/false final-clone comparisons fail closed. No live model/provider or
runtime deployment is required; reference adapter remains a fixture.


At the reference-world slice's original qualification, every-story offline
acceptance remained open for nine named product/away hosts. That historical
remaining set is superseded by the current rollup above. Manual/deferred stories
remain non-execution; no production replay is claimed.
