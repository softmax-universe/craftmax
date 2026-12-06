---
status: shipped
priority: medium
issue: 58
source: docs/roadmap.md (M3); docs/launch.md
created: 2026-12-04
---

# Limit each owner's chat rate, model budget and job queue

- **Tracking issue:** [#58](https://github.com/softmax-universe/craftmax/issues/58)
- **Milestone:** M3, Allay mind ([roadmap](../roadmap.md))
- **Subsystem:** minds
- **Depends on:** [instruction-grounding](instruction-grounding.md)
- **Stories:** US-OPS-07 ([stories](../stories.md))
- **Tests it must make pass:** `T-MIND-limits` ([tests](../tests.md))

## Problem / Motivation

One owner spamming instructions can run up model cost and starve others. Limits must be per owner, visible to the owner in plain words, and enforced before the model is called.

## Proposed Design

- Token buckets per owner for instructions per minute and model calls per hour; a daily model budget; one job at a time with a queue of zero (a new instruction replaces the job).
- Over a limit: a template reply ("give me a moment") at most once a minute, and no model call.
- Limits are configuration, reported in metrics per owner by pseudonymous ID.

## What Not to Take / Non-Goals

- Billing or paid tiers.
- Production connector/shim, persistent restart/shard migration and full capacity-cost model (US-OPS-07) remain their existing work items.

## Acceptance Criteria

- [x] `T-MIND-limits`: 100 instructions in a minute cause at most the configured number of model requests and at most two limit replies.
- [x] One owner at the limit does not delay another owner's reply (p95 unchanged within 10%).

## Evidence & Outcome

- `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node evals/limits/run.mjs`: `T-MIND-limits` passed; 100 instructions over 59.4 s, 5 model requests (configured hourly burst 5), 1 limit reply. Fixture configuration: 4 instructions/minute, 5 requests/hour, 6 reserved model calls/day. These are test settings, not production gate decisions. Both token buckets refill continuously; they are not strict rolling-window counters.
- Same command: 100 samples per variant, 200 denied instructions per flooded sample (100 before admission, 100 during service), baseline p95 28.377994 ms, flooded p95 28.111382 ms, ratio 0.990605 <= 1.10. Real wall-clock host scheduling with a controlled 20 ms service-delay fixture around shipped recorded replies; noisy-owner requests remain unanswered. This is not a production/provider latency or Paper/AIDE scale claim.
- `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test minds/test/limits.test.js`: 20/20 pass. Includes zero/refill/hour/day/rollback boundaries, config inheritance refusal, shared-helper owner quotas/cooldown, clarification/replan accounting path, one physical owner job, cross-helper successful/failed/stale stop and disappearance/context fences, denied receipt dedupe and fail-closed receipt capacity. Only the latest checked replacement can release; there is no FIFO.
- `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test`: 131/131 pass; existing recorded grounding eval remains 22 cases, 5/5 exact, 9 unsafe proposals, zero unsafe jobs.
- `npm --prefix driver test`: 332/332 pass. `export JAVA_HOME="$(demo/jdk.sh home)"; (cd adapter && ./gradlew --no-daemon test)`: BUILD SUCCESSFUL, JUnit XML 273 tests / 0 failures / 0 errors / 0 skipped.
- `PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes`: PASS — 93 checks.

Implementation and host/config/metrics/lifecycle contract: [minds/limits](../../minds/limits/README.md). Budgets count requests, not currency/tokens. One serialized runtime must own an owner's helpers; recreating it per chat/connection is invalid. This in-memory boundary does not claim persistent restart recovery, production shim integration or completion of the existing capacity-cost story. No model/provider was chosen or called live; the server operator's adapter rules and partner documents are unchanged.
