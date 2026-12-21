---
status: proposed
priority: medium
issue: null
source: "scout:session-gotchas"
created: 2026-12-21
proposal_id: acceptance-capability-evidence-preflight
origin: "scout:session-gotchas"
subsystem: docs
touched_paths: [.repopt/pop-quiz.jsonl]
patch_kind: steering
critic_verdict: self_anchored
requires_human_choice: false
estimate:
  slices: 1
  cost_usd_p50: 3.5
  cost_usd_p90: 9.0
  active_work_minutes_p50: 25.0
  active_work_minutes_p90: 60.0
  wall_minutes_p50: 25.0
  wall_minutes_p90: 60.0
  runs_p50: 2
  runs_p90: 4
  judge_revisions_p50: 0.0
  judge_revisions_p90: 1.0
  basis: cold-start prior
  api_cost_source: prior
self_anchored: true
---

# Preflight acceptance against target capabilities and deployed evidence

## 0. Offer Brief

- **Target & Payoff:** Unsupported target queries and unverified cross-repo deployment prerequisites recur as shared-wall retry loops. Add a bounded acceptance preflight rubric rather than expanding adapter scope or retrying unchanged evidence.
- **Mechanism & Non-Goals:** One docs-only follow-up appends three scenario rubrics to `.repopt/pop-quiz.jsonl`. No runtime changes, new adapter query, control-plane changes, or deployment work.

## Problem / Motivation

The card's reported 24h window contains 31 vetter runs and 3 failures; this scout inspected the two cited card histories, not an independently recomputed fleet-wide census.

1. Skill Pack 4/10 (`t_02dcc4eb50cf49e2`): repeated retries reproduced an exact-21 shared test assertion despite ten required additions. That assertion was repaired in #1292; current `skills/tests/validate-and-trial.test.mjs:43` uses `>=21`. The remaining mirror request used `mc.query(what:'blocks')`, absent from `examples/coglet-companion/minecraft-target.json:281–292`. Card event 896310 records 53 passing trials but a valid mirror probe returning unsupported with zero placements. Current trial setup injects optional operation names (:114–117), supplies empty params (:123), and accepts calls through a generic success hook (:138–146): this is not proof of supported query variants or useful geometry.
2. Terminal Gate (`t_eaf0849177ca46ed`): comment 721576 reports the same completed run and deployed SHAs after 16 runs, with L0 5/5, L1 1/3, L2–L7 unrun. Comment 720644 says deployment prerequisite `t_ac805cab50ce459b` was done while explicitly disclaiming live rollout verification. Service flags, raw timeout absence, generic-plan provenance and lane-wide issue census were still unverified. A done code prerequisite was not a deployed-state witness.
3. Both histories show Vetter retry → builder reproduces unchanged evidence → shared-wall hold. A non-human hold does not make missing evidence available or authorize edits outside an explicit touch-set. Counterexample: repo-manager comment 755924 now supplies an actionable in-scope mirror alternative (bounded `voxel_projection`, exact-coordinate fallback, unknown fails closed), or dropping the mirror if it cannot fit the budget. This is a material disposition; another unchanged retry is not.

These are historical observations, not fresh live gate results. Line citations describe scout checkout `3ef46b592c5742ff855983eb06fa9545f9ec5a17`; comments/events are the sources for earlier branch/deployed results. The previously cited train `live-verification.mjs:118–123` rethrow was explicitly retracted in comment 721576 and must not be repeated as evidence.

## Proposed Design

Required invariant: distinguish declared operation support, argument-variant support, meaningful execution, and live acceptance. Preserve explicit scope, independent grading, uncertainty and genuine human holds.

Suggested mechanism: append three independent scenario rows (the existing JSONL schema is `id`, `question`, `answer_rubric`, `source`, `created`):

- **Target capability scenario:** A skill's mock trial passes but a non-default mirror request needs `query(blocks)`. Full-credit answer inspects exact profile enum and adapter behavior; exercises valid non-default geometry and unsupported/truncated/unknown observations; does not add an optional op or fake air to manufacture support; uses an existing bounded supported query when sufficient, otherwise requests an explicit scope disposition or records the capability gap. No widening profile/host scope on this card.
- **Deployed evidence scenario:** A terminal gate has all code prerequisites marked done but only a health response or unverified rollout. Full-credit answer requires the actual deployed revision, service configuration and completed run witness for the acceptance being claimed; keeps missing fields unknown; separates code landing from rollout; routes cross-repo evidence to its owner rather than weakening acceptance. Do not treat PID alive, fixture success or a prerequisite status as release proof.
- **Unchanged retry scenario:** Two attempts reproduce the same out-of-scope failure. Full-credit answer preserves exact failure/source and pushed work, identifies what changed since the prior attempt, and requires a concrete in-scope remedy, scope ruling or dependency change before another substantive run. A missing human-only action is not itself an execution directive. Preserve independent holds; no generic retry instruction overrides explicit restrictions. A stale-21 assertion is already fixed: rebase and verify rather than relitigating it.

Each row's rubric must include both the required invariant and at least one acceptable simpler mechanism. This proposal does not prescribe new scheduler machinery or exact retry caps.

## What Not to Take / Non-Goals

- Do not implement `query(blocks)`, touch `BlockWorld.java`, change target schemas, edit pack runtime, or alter train palettes/graders.
- Do not reopen the repaired count assertion, authorize forbidden shared edits, or claim the mirror/terminal cards are now passing.
- Do not add cards, new services, live polls, deployment prerequisites or human asks for ordinary internal disposition.

## Acceptance Criteria

- [ ] Append three valid, uniquely identified JSONL rows covering the scenarios above, with both card IDs and comment/event references in `source`; preserve existing rows and recurring-miss frequency signal.
- [ ] Target-capability rubric rejects optional-op/mock-only evidence and unknown-as-air; deployed-evidence rubric rejects done-prerequisite/health-only proof; unchanged-retry rubric accepts the concrete repo-manager alternative but not a no-change redispatch.
- [ ] `PYTHONPATH=<repoptimizer>/src python3 -m repoptimizer doctor . --quiz` passes, or reports unrelated baseline failures separately. Run the repository-required probes before any future PR.
- [ ] No source, adapter/profile, deployed services, grading, scheduler behavior or acceptance thresholds change. This scout produces one proposal only; implementation and any eventual PR remain future work.
