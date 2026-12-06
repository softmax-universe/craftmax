---
status: shipped
priority: low
issue: 84
source: docs/roadmap.md (M9); docs/launch.md
created: 2026-12-04
---

# Run one allay skill as a Wasm coglet and measure it (transition stage 1)

- **Tracking issue:** [#84](https://github.com/softmax-universe/craftmax/issues/84)
- **Milestone:** M9, Wasm coglets ([roadmap](../roadmap.md))
- **Subsystem:** minds
- **Depends on:** [skill-haul](skill-haul.md)
- **Stories:** none ([stories](../stories.md))
- **Tests it must make pass:** `T-WASM-spike` ([tests](../tests.md))

## Problem / Motivation

The target is the coglet architecture. The transition's first stage is to show the JavaScript mind runs as a Wasm guest inside the runtime's per-step limits. The cost of booting an interpreter every step is unmeasured (coglet issue #373).

## Proposed Design

- Bundle `minds/core` and the haul skill with QuickJS into a Wasm guest; run it under `coglet run` on a wire log recorded from the AIDE mind.
- Measure step time and memory with and without build-time pre-initialisation.
- Report against the budgets the coglet repo sets in #373.

## What Not to Take / Non-Goals

- Moving any live helper.
- Rewriting skills in Rust unless the measurement forces it.

## Acceptance Criteria

- [x] The Wasm guest's actions match the AIDE mind's on the recorded haul job.
- [x] Numbers committed under `docs/evidence/wasm-spike/` and linked from design.md's transition table.
- [x] Stage 1 in design.md is marked done or the blocking cost is filed in the coglet repo.

## Evidence & Outcome

`minds/wasm/spike.sh` on the named pool worker passes 44/44 steps and 43/43
staged actions in each of two real native Wasm packages (cold QuickJS and Wizer
pre-initialized); 88/88 records commit and independently replay exact state hashes.
Actual AIDE `surface.event`/bubblewrap replay of the real Paper 640/640 receipt
tape passes 44/44 outputs and 44 exit-0 policies. Two real native refusal controls
pass. Commands, pins, every sample and scope limits are in the
[evidence](../evidence/wasm-spike/README.md) and [runbook](../../minds/wasm/README.md).

Both variants fit the unchanged existing coglet fast-loop example envelope
(100M compute, 256 pages, 4 MiB host copies, 5 s); actual linear memory is 64
pages. Coglet #373 has not set an interpreted-guest performance budget, so this
is packaging proof, not a claim against an unpublished latency/scale target.
Stage 1 is done experimentally; no live helper, model, production snapshot
publication, stage 2 connector or fleet/cross-engine acceptance is implied.
