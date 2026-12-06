---
status: shipped
priority: medium
issue: 26
source: docs/roadmap.md (M1); docs/launch.md
created: 2026-12-04
---

# Add the optional whole-job actions as capabilities, with a fallback path that gives the same world

- **Tracking issue:** [#26](https://github.com/softmax-universe/craftmax/issues/26)
- **Milestone:** M1, Complete contract and rig ([roadmap](../roadmap.md))
- **Subsystem:** spec, adapter, driver
- **Depends on:** [container-ops](container-ops.md)
- **Stories:** US-SRV-03, US-OWN-06, US-OWN-07, US-OWN-20 ([stories](../stories.md))
- **Tests it must make pass:** `T-CONF-optional`, `T-JOB-equivalence` ([tests](../tests.md))

## Problem / Motivation

interface.md lets an adapter report `mc.collect`, `mc.clear_area`, `mc.fill_area`, `mc.blueprint` and `mc.give` to save a round trip per block. Nothing defines them precisely or proves that a helper without them produces the same result with single steps.

## Proposed Design

- Schemas, examples and reason codes for the four executable operations (give deferred to #180), including the 96-block box limit, top-down order for `clear_area`, `hollow` for `fill_area`, and the named shapes (`floor`, `wall`, `hut`, `pillar`).
- Reference adapter config switch per operation, so the same server can report all, some or none in `body.appeared`.
- A task that hits its deadline reports progress in `evidence`, and resending it carries on from there.
- An equivalence test: the same job run with and without the optional acts ends in the same blocks.

## What Not to Take / Non-Goals

- Player-saved designs (an open point with the server operator).
- Any optional act becoming required.

## Area slice (Part of #26)

Implemented: independently disabled-by-default `clear_area`, `fill_area` and four
named blueprint shapes, strict schemas/examples, bounded deterministic planners,
one-task protected per-block execution, partial-progress receipts and a driver
required-step fallback. No navigation, automatic inventory management or durable
cursor is implied; see `docs/demo/wire.md` for exact semantics. A new action ID
resumes from observed world state; the original ID only replays.

Collect now composes the same protected dig lifecycle from one ordinary visible
query snapshot, with a required query/dig fallback, count bound and explicit
shortfall. Count is blocks removed, not an inferred item gain. Assembled acceptance
evidence is recorded below. Per the Repo Manager engineering ruling, give retains
#53 semantics: `unsupported` with no mutation while no required owner-transfer
primitive exists. Do not advertise an executable give capability.

Deferred-to-idea: US-OWN-20 / `T-JOB-give` exact owner inventory gain, and native
give versus required-fallback inventory equivalence, move to
[owner-transfer-primitive](owner-transfer-primitive.md) ([#180](https://github.com/softmax-universe/craftmax/issues/180)).
Those story requirements remain unpassed; #26 closes only its remaining scope.
The frozen partner interface/integration documents are unchanged.

## Verification of the area slice

- `npm --prefix driver test`: 635 tests, 635 pass, 0 failures/skips.
- `export JAVA_HOME="$(demo/jdk.sh home)"; (cd adapter && ./gradlew --no-daemon test check jar)`: BUILD SUCCESSFUL; XML 384 tests, 0 failures/errors/skips.
- `PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes`: PASS, 94 checks.
- `demo/server.sh up; eval "$(demo/server.sh env)"; npm --prefix driver run conformance -- --suite optional`: 9 tests, 9 pass, 0 failures/skips. Five restart configurations (none, each area op independently, all), required-step/native equivalence for all three ops, claim-edge exclusions, timeout progress/resume/replay, Stop/busy and all four named shapes; actual Paper, owner client and RCON. The score is area-slice coverage only, not collect/give or production host integration.

## Final executable-scope verification

The give-only deferral was authorized and landed separately in PR #182. No
owner-inventory-gain or production-host acceptance is claimed.

- `npm --prefix driver test`: 690 tests / 690 pass / 0 failures/skips (integrated main3a08814).
- `export JAVA_HOME="$(demo/jdk.sh home)"; (cd adapter && ./gradlew --no-daemon test check jar)`: BUILD SUCCESSFUL; XML 410 tests / 0 failures/errors/skips; platform import fence passes.
- `PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes --quiz`: PASS — 95 checks.
- `demo/server.sh up; eval "$(demo/server.sh env)"; node evals/jobs/run.mjs --only equivalence`: 11 tests / 11 pass / 0 failures/skips (247216 ms). This job entrypoint runs the registered `optional` suite: six restart configurations (none, each of four operations, all), padded 48-cell area world diffs, collect native/fallback mutation and hand-inventory equality with explicit shortfall, give unsupported/no dispatch with unchanged hand, per-block claim exclusions, deadline progress/resume/replay, Stop/busy and four shapes.
- New Java collect regressions first failed 5/5 with unsupported, then passed 5/5; the combined collect/area regression run passed 13/13. New JS collect/give checks passed 9/9. Full driver initially caught stale action-name/task catalogs; corrected without weakening their drift guards.
- A subsequent direct `--suite optional` rerun exposed a fixture race (9 pass / 2 fail including the aggregate): the Stop test consumed a queued idle state. It now waits for the exact active `collect-stop` observation before injecting Stop; corrected direct `npm --prefix driver run conformance -- --suite optional` rerun passes 11/11, zero failures/skips (269741 ms).

## Acceptance Criteria

- [x] `--suite optional` passes with each executable operation on and off; give is unsupported/no mutation pending [#180](owner-transfer-primitive.md), not an executable capability.
- [x] `T-JOB-equivalence`: for `clear_area`, `fill_area` and `blueprint`, the world diff between the two paths is empty.
- [x] Every block an optional act touches is checked against the claim; a box that straddles the claim edge changes only the inside and reports the rest as `not_in_claim` in evidence.
