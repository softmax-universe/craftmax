---
status: in-progress
priority: high
issue: 66
source: docs/roadmap.md (M4); docs/launch.md
created: 2026-12-04
---

# Build the job suite: fixed build, mine and haul tasks on saved worlds

- **Tracking issue:** [#66](https://github.com/softmax-universe/craftmax/issues/66)
- **Milestone / subsystem:** M4 / evals
- **Depends on:** [simulated-owner](simulated-owner.md), [skill-haul](skill-haul.md)
- **Stories / tests:** US-DEV-05; `T-JOB-*`

## Problem / Motivation

Skills need fixed saved-world exams with independently authored expected world
and inventory results, conservation checks and wall/action/model budgets.

## Proposed Design

`evals/jobs/` reconstructs 29 versioned declarative scenes against disposable
Paper: ten haul, five mine, six builds (named shapes/block lists/prebuilt cells),
collect/follow/mixed and five killed-admission faults. All work executes landed
public reducers through actual mc.* requests and receipts, never operator work
masquerading as a skill. Model requests use recorded replies only.

## What Not to Take / Non-Goals

Open-ended creative building, model grading, live provider/model selection,
production routing, every fault mechanism and #70's score-diff/story gate.

## Acceptance Criteria

- [x] `node evals/jobs/run.mjs` exits 0 and writes `evals/out/jobs.json`: all 29 final saved scenes pass on the tested main-based head.
- [x] The full CLI runs in under 20 minutes on a pool worker, with tasks in parallel on separate claimed owner/body plots under ONE connector.
- [x] Every final task is deterministic: ten actual runs give the same bounded semantic score and exact action/model counts.
- [ ] **Explicitly deferred:** saved give awaits partner-owned #180 being frozen and implemented. Parent ruling 38126 accepts unsupported/no-mutation as the interim deliverable; never substitute chest delivery for owner inventory gain.

## Evidence & Outcome

The campaign below was freshly executed after integrating main
#217/#222/#234/#210, at executable `9a23d67`; the final evidence/docs-only
commit does not change any exercised implementation.

**Outcome: shipped-with-deferral.** The three measured suite criteria hold;
`status: in-progress` and the index stay unchanged as requested while the explicit
partner-gated give checkbox remains open. #180 does not block this scoped #66
closeout. The saved give scene is a small follow-up after that primitive lands.

Actual pool-worker commands, executable commit
`9a23d67d5f2fb2c5d030f90fb636753e0b3abf57`:

- `CRAFTMAX_JOBS_DISPOSABLE=yes node evals/jobs/run.mjs`: exit **0**, **29/29** passes; report wall **118229.81351 ms**. Full process wall, including host acquisition and shutdown, **137157.77482301928 ms**, measured around the actual CLI process. Two slots, max active **2**, admitted/completed **29/29**, active after drain **0**.
- `CRAFTMAX_JOBS_CONCURRENCY=4 CRAFTMAX_JOBS_DISPOSABLE=yes node evals/jobs/run.mjs --repeat 10`: exit **0**, **290/290** actual Paper passes, **29/29** deterministic, report wall **935748.765478 ms**. Full subprocess wall **958181.1953930301 ms**. Four slots, max active **4**, admitted/completed tasks **29/29**, active after drain **0**. Exactly **30** successful recorded model replies; no live inference.
- `CRAFTMAX_ISOLATION_PAPER=1 node --test evals/jobs/isolation-paper.test.mjs`: **1/1** passes, peak **2** actual overlapping bodies, four scored concurrent jobs, then **10** scored reruns (build/mine and all eight added scenes) with another same-named helper's full 31,213-block/tile world and inventory unchanged. Actual foreign dig returns `not_in_claim` and causes no mutation.
- `node evals/jobs/run.mjs --only give`: exit **2**, explicitly no inventory-gain proof; parent reducer probes remain unsupported/reply-only/zero mutation.

All bounded scores have correct/conserved/zeroOutOfClaim/withinBudget/passed
true; the ten repeat scores also equal the final two-slot default score per task.
Raw milliseconds may vary and are not substituted for the bounded semantic score.
Exact counts below are **per run**, repeated identically ten times:

| Task | Actual runs | Actions/run | Recorded model requests/run |
| --- | ---: | ---: | ---: |
| haul-single | 10 | 7 | 0 |
| haul-stack | 10 | 7 | 0 |
| haul-mixed | 10 | 11 | 0 |
| haul-empty | 10 | 4 | 0 |
| haul-count | 10 | 7 | 0 |
| haul-filter | 10 | 7 | 0 |
| haul-merge | 10 | 7 | 0 |
| haul-held | 10 | 3 | 1 |
| haul-full | 10 | 8 | 1 |
| haul-partial | 10 | 9 | 1 |
| mine-single | 10 | 9 | 0 |
| mine-column | 10 | 17 | 0 |
| mine-plate | 10 | 37 | 0 |
| mine-cube | 10 | 113 | 0 |
| mine-full-hand | 10 | 309 | 0 |
| build-floor | 10 | 26 | 0 |
| build-wall | 10 | 26 | 0 |
| build-pillar | 10 | 26 | 0 |
| build-hut | 10 | 114 | 0 |
| build-mixed | 10 | 50 | 0 |
| build-prefilled | 10 | 51 | 0 |
| collect-one | 10 | 11 | 0 |
| follow-stationary | 10 | 4 | 0 |
| mixed-collect-follow | 10 | 13 | 0 |
| collect-killed | 10 | 5 | 0 |
| follow-killed | 10 | 2 | 0 |
| haul-killed | 10 | 4 | 0 |
| mine-killed | 10 | 5 | 0 |
| build-killed | 10 | 8 | 0 |

Required local checks: driver **863/863**; evals **121 tests, 120 pass, 1 explicit
opt-in real-owner skip**; network-guarded minds **522/522**; connector **108/108**;
Gradle test **BUILD SUCCESSFUL**, **443** JUnit tests, zero failures/errors/skips;
`repopt doctor . --run-probes --quiz` **97** checks pass. Focused family/parallel
controls **37/37**, including actual-executor origin and named-kill regressions.
These offline checks are not substituted for the 290 real runs.

Raw default/repeat/isolation reports, real receipts, timing, executable provenance
and parsed counts are retained in
[`job-suite-campaign.json.gz`](../../evals/evidence/job-suite-campaign.json.gz).
The readable machine summary is
[`job-suite-campaign-summary.json`](../../evals/evidence/job-suite-campaign-summary.json).
Earlier clean slices: PR145 (haul), PR204 (mine), PR205 (build); leaf B PR225
(isolation) and leaf A PR223 (families/faults). The final campaign supersedes their
partial timing/ten-repeat claims. US-DEV-05 score-diff/drop gating remains #70.

## Custody and proof limits

Every slot owns a disjoint reset/clone footprint and persisted owner/body claim.
All saved coordinates and independent expectations relocate at the host boundary.
Faults kill/release the actual body ID, never shared `Pip` or `all`; global fixture
policy is set once before admission. Follow verifies three-view positions and
support in the leased plot, not origin. Full reducer tapes replay without input
mutation. Faults are killed-before-admission, not in-flight cancellation/recovery.
Stationary follow is finite and receipt-boundary stopped; walking-owner coverage
remains the separate legacy follow gate. No partner contract or model is chosen.
