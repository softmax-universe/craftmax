---
status: in-progress
priority: high
issue: 47
source: docs/roadmap.md (M3); docs/launch.md
created: 2026-12-04
---

# Build the helper mind as a pure step: event and memory in, actions and memory out

- **Tracking issue:** [#47](https://github.com/softmax-universe/craftmax/issues/47)
- **Milestone:** M3, Allay mind ([roadmap](../roadmap.md))
- **Subsystem:** minds
- **Depends on:** [align-wire-names](align-wire-names.md), [model-port](model-port.md)
- **Stories:** US-OWN-02, US-OWN-15, US-DEV-02 ([stories](../stories.md))
- **Tests it must make pass:** `T-MIND-pure`, `T-MIND-escalate` ([tests](../tests.md))

## Problem / Motivation

The fast loop is the core of every helper and must port to a Wasm coglet later. coworld-minecraft's skills hold an `await` open across actions and call Mineflayer directly; neither survives the move. The mind has to be written in the portable shape from the start.

## Proposed Design

- `minds/core/`: `step(event, memory) → {actions, memory}` in plain JavaScript with no clock, random numbers, network or file access. Time and randomness arrive in the event.
- A job is data in memory: kind, parameters, plan, cursor, the result expected from the last action.
- Guarded controller: each action records a prediction; a result that contradicts it, or `mc.stuck`, bans that exact action, stops the job and asks the model once. If no plan fits, the helper tells its owner it needs help.
- One action in flight per helper; `mc.stop`, `mc.query` and `mc.reply` are exempt, as on the wire.
- A lint rule and a test harness that run each step twice and fail on any difference.

## What Not to Take / Non-Goals

- Porting coworld-minecraft's body or reflexes.
- Any skill beyond a single move-a-block job; skills are their own ideas.

## Acceptance Criteria

- [x] `T-MIND-pure`: 1,000 recorded steps replay to identical outputs, and the lint finds no `Date`, `Math.random`, `fetch`, `fs`, timers or dangling promises in the pure `minds/core/` boundary (host-side model-port and test I/O remain outside).
- [x] `T-MIND-escalate`: a blocked placement leads to exactly one model request, a new plan or a help message, and never the banned action again.
- [ ] The demo's move-a-block story passes with this mind in place of the fixed script.

## Evidence & Outcome (partial)

`npm --prefix minds ci && NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test`: **62 tests, 62 passed, 0 failed**. The pure suite checks a committed 1,000-step synthetic recording and two byte-identical replays; the escalation suite dispatches an authored fixture through the recorded model port. `repopt doctor . --run-probes`: **86 checks passed**. See `minds/core/README.md` for host envelopes, predictions and the stop barrier. These are unit/replay results, not a live-server story; acceptance item 3 waits for demo slice 6.
