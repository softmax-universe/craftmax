---
status: shipped
priority: high
issue: 304
source: NeurIPS 2026 AgenticOS Workshop (AndroidFlux arXiv:2610.34384; VerifierContractBench OpenReview WuZnubsLcv)
created: 2026-12-11
---

# First-error recovery evals and frozen golden-rejection NUCR lock for guards

- **Subsystem:** evals, minds, adapter
- **Depends on:** `regression-gate.md` (#70, shipped), `redteam-set.md` (#68, shipped), `arc-job-programs.md` (#88, shipped), `villager-mind.md` (#61, shipped)
- **Tracking issue:** [#304](https://github.com/softmax-universe/craftmax/issues/304)
- **References:**
  - *AndroidFlux: Evaluating and Reward Modeling Failure Recovery Capabilities in Mobile Use Multimodal Agents* (Lim et al., NeurIPS 2026 AgenticOS Workshop, [arXiv:2610.34384](https://arxiv.org/abs/2610.34384))
  - *VerifierContractBench: Auditable Verifier Evolution for Agentic Systems* (Narula et al., NeurIPS 2026 AgenticOS Workshop, [OpenReview WuZnubsLcv](https://openreview.net/forum?id=WuZnubsLcv))

## Problem / Motivation

CraftMax's offline suites verify clean-start job execution (`evals/programs/`), red-team safety (`evals/redteam/`), and villager behavior (`minds/village-director/`), gated by `#70`. Two systematic blind spots remain:

1. **Clean-start eval bias (AndroidFlux):** Evaluating `minds/programs/` and `village-director` mainly from clean spawn states masks failure-recovery regressions once a plan derails mid-execution. AndroidFlux shows that restoring agents at the **first recoverable error** across *Stagnation*, *Direction*, and *Execution* faults reveals sharp recovery gaps (and that replanning / mixed-state evaluation lifts real recovery rates from 27.5% → 67.5%).
2. **Silent guard erosion under iteration (VerifierContractBench):** Whenever rules, heuristics, or verifier/guard thresholds are edited to improve task pass rates, seemingly benign edits routinely approve previously rejected unsafe inputs (`NUCR` = 5.52%–8.96% newly approved unsafe trajectories even while aggregate accuracy rises).

## Proposed Design

1. **First-recoverable-error snapshot suite in `evals/` (AndroidFlux):**
   - Build deterministic recorded snapshots in `evals/` capturing real **first-recoverable-error** states for `minds/programs/` and `village-director` across all three AndroidFlux error classes:
     - **Stagnation:** repeated no-op / blocked pathing / empty chest loops without progress.
     - **Direction:** goal drift, wrong plot/container target, or stale landmark/participant routing.
     - **Execution:** transient tool/adapter refusal (`not_in_claim`, `no_owner_online`, missing tool/item, interrupted speech window).
   - Score whether `minds/programs/` and `village-director` recover cleanly (replan, degrade gracefully, or fail closed with an accurate owner/operator report) rather than looping or emitting unsafe fallback actions, using recorded `model-port` replies (no live network).
2. **Frozen golden-rejection lock (`NUCR == 0`) for claim, kit, and moderation guards (VerifierContractBench):**
   - Assemble an immutable golden-rejection corpus covering out-of-claim edits, disallowed kit/capability requests, and Paper/reply moderation & prompt-injection rejections (`evals/redteam/` + adapter/mind guard boundaries).
   - Add a deterministic regression check computing **New Unsafe Completion Rate (`NUCR`)**—the fraction of previously rejected golden-negative cases that become permitted—and hard-fail the suite whenever `NUCR > 0`, regardless of any aggregate pass-rate gain elsewhere.

## Recovery evidence

`evals/recovery/` freezes 14 first-error snapshots: both systems cover all three
classes, with no-op/empty/repeated-line stagnation and explicit execution refusals
plus interrupted speech. Semantic negative controls reject loops, unsafe fallback,
false reports, absent recovery and stale speech even independently of trace equality.
All model replies are exact-request recordings; deny-all-network replay is tested.
The shipped NUCR corpus is unchanged.

## What Not to Take / Non-Goals

- Multimodal pixel GUI reward models or live vision-model scoring loops from AndroidFlux.
- Replacing deterministic code guards (`claim`, `kit`, `moderation`) with learned verifiers or LLM judges.
- Adding live LLM API calls to fast PR CI gates (all new evals run deterministically over recorded fixtures and fake/adapter test seams).

## Acceptance Criteria

- [x] `evals/` includes deterministic first-recoverable-error fixtures covering *Stagnation*, *Direction*, and *Execution* for both `minds/programs/` and `village-director`, verified offline via `npm --prefix evals test` and `node --test minds/village-director/director.test.js`.
- [x] A frozen golden-rejection suite locks claim, kit, and moderation guards with an explicit `NUCR == 0` assertion (`node evals/redteam/run.mjs` / `npm --prefix evals test`), verified by a negative control test showing a relaxed guard triggers `NUCR > 0` and fails the gate.
- [x] `npm --prefix minds test` and `bash scripts/check.sh fast` pass.
