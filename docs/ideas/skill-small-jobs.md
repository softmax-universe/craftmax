---
status: in-progress
priority: medium
issue: 53
source: docs/roadmap.md (M3); docs/launch.md
created: 2026-12-04
---

# Write the small jobs: follow, collect, give, come here, wait

- **Tracking issue:** [#53](https://github.com/softmax-universe/craftmax/issues/53)
- **Milestone:** M3, Allay mind ([roadmap](../roadmap.md))
- **Subsystem:** minds
- **Depends on:** [mind-pure-step-loop](mind-pure-step-loop.md), [container-ops](container-ops.md)
- **Stories:** US-OWN-07, US-OWN-14, US-OWN-20 ([stories](../stories.md))
- **Tests it must make pass:** `T-JOB-follow`, `T-JOB-collect`, `T-JOB-give` ([tests](../tests.md))

## Problem / Motivation

Between big jobs an owner expects the helper to follow, fetch a few logs, hand something over and stay put. Each is small but each has an edge: follow never ends on the wire, collect must stay in the claim.

## Proposed Design

- `follow`: repeat `mc.follow` at each deadline until told otherwise or the owner leaves.
- `collect {block, count}`: find visible matching blocks in the claim from `mc.state.scan` and `mc.query`, dig, pick up; say how many it found if fewer.
- `give {item, count}`: capability-gated on optional `mc.give`; transfer remains deferred to [owner-transfer-primitive (#180)](owner-transfer-primitive.md). There is no authorized drop operation, so no fly-and-drop fallback is implemented.
- `wait` and `come`: the idle default is to follow at a distance.

## What Not to Take / Non-Goals

- Collecting outside the claim.
- Farming, crafting or smelting.

## Acceptance Criteria

- [x] `T-JOB-follow`: the helper stays within 6 blocks of an owner who walks 100 blocks, across at least three task deadlines.
- [x] `T-JOB-collect`: asked for 16 logs with 10 available in the claim, it brings 10 and says so.
- [ ] `T-JOB-give`: the owner client's inventory gains exactly the count.

## Evidence & Remaining Work (Part of #53)

`eval "$(demo/server.sh env)"; node evals/jobs/run.mjs --only small-jobs`:
2 tests, 2 passed, 0 failed/skipped. Real Paper follow measured 100.204 blocks,
5 completed deadlines, maximum wire/server/client distances 3.162/3.212/3.426
blocks (460 independent server/client samples); wait then stays stationary. Collect's wire inventory rises 0→10, Mineflayer and RCON
agree on 10 carried logs and all 10 removed claim blocks, the visible foreign
log stays untouched, and the owner sees the 10-of-16 shortfall. This means
bringing the carried stack back, not giving it into the owner's inventory.

The pure entrypoint, trusted claim precondition, fixture-only host, offline
regressions and exact commands are documented in [minds/small-jobs.md](../../minds/small-jobs.md).
No model/provider is selected; deterministic jobs make no completions and the
host retains the existing recorded-only port. Production chat grounding,
claim acquisition and reconnect/resume are separately owned work.

Remaining: [owner-transfer-primitive (#180)](owner-transfer-primitive.md) owns
`T-JOB-give`: freeze the required owner-transfer contract with the server operator before any
implementation, then prove exact owner inventory gain and helper loss with three
views. #26 is complete without give. Follow, collect, come here and wait landed
in #125; give remains unsupported/no mutation and this idea stays in-progress. `node evals/jobs/run.mjs --only give` exits 2 until that proof exists.
No drop operation or substitute success is invented.
