---
status: shipped
priority: high
issue: 51
source: docs/roadmap.md (M3); docs/launch.md
created: 2026-12-04
---

# Write the build skill: named shapes and a block list, from a stocked chest

- **Tracking issue:** [#51](https://github.com/softmax-universe/craftmax/issues/51)
- **Milestone:** M3, Allay mind ([roadmap](../roadmap.md))
- **Subsystem:** minds
- **Depends on:** [skill-haul](skill-haul.md)
- **Stories:** US-OWN-04, US-OWN-05, US-OWN-13 ([stories](../stories.md))
- **Tests it must make pass:** `T-JOB-build-shape`, `T-JOB-build-roof` ([tests](../tests.md))

## Problem / Motivation

Building is the job players will ask for most. The allay has to fetch blocks one stack at a time, place them in an order that always has support and reach, and cope with a missing material.

## Proposed Design

- Job `build {placements:[{x,y,z,block}], source}`. Named shapes (`floor`, `wall`, `hut`, `pillar`) expand to placements.
- Order placements bottom-up and nearest-first so each has a solid neighbour; group by block type to fill the hand.
- A missing material stops the job with a reply naming the block and the count, and resumes when the chest has it.
- A cell that is already correct is skipped, so a resumed or repeated build is safe.
- Uses `mc.fill_area` or `mc.blueprint` when reported and the shape fits.

## What Not to Take / Non-Goals

- Player-saved designs until a format is agreed with the server operator.
- Redstone, doors, beds and other multi-block or oriented items in the first version.

## Acceptance Criteria

- [x] `T-JOB-build-shape`: each named shape at three sizes matches its expected blocks exactly.
- [x] `T-JOB-build-roof`: a 200-block roof completes inside the build engineering regression budget below, not the launch work-rate gate.
- [x] Removing the material chest mid-build produces one reply naming what is missing, and restocking finishes the build without a new instruction.

## Build engineering regression budget

The #51 pass-2 engineering ruling sets this reference-fixture regression gate,
separate from David's still-unset launch work-rate gate: **200/200 placed**, **zero
rejected/failed actions or duplicate placement coordinates**, **wall <= 90000 ms**,
and **>= 130 blocks/min**. `driver/conformance/build-budget.mjs` pins the constants;
`T-JOB-build-roof` applies them to the real public core `step` run.

Use the existing notched roof block list within the 16x16 claim, at y=81 with
perimeter supports and source at (-6,78,7), required acts, four one-stack trips,
recorded-reply model port (no model requests), local Paper and no injected RTT.
Timing covers the outgoing action loop through terminal receipts, including paced wire calls,
not fixture setup or independent post-run observations. Baseline: 71894.824 ms,
166.910 blocks/min, 837 actions. Do not compare with #36's different scripted
258-action geometry or infer server staging/load or US-OWN-05 willingness-to-wait.

## Historical evidence (required-act slice, PR #147)

With disposable reference Paper running and `demo/server.sh env` loaded:

- `node evals/jobs/run.mjs --only build-shape`: **1 test / 1 pass / 0 fail**;
  all **12/12** named-shape/size combinations, **292 exact cells**, including
  hollow hut interiors and a one-cell halo, agree in wire receipts, owner block
  packets and server block queries. **0 claim/reach refusals**.
- `node evals/jobs/run.mjs --only build-restock`: **1 test / 1 pass / 0 fail**;
  **72/72** exact cells, chest removed after 64, one visible owner reply naming
  **8 minecraft:oak_planks**, two read polls, same job resumes after restocking.
  No replacement instruction or repeated placement.
- `node evals/jobs/run.mjs --only build-roof`: **1 measurement / 1 completed run**;
  **200/200** roof cells, **4 one-stack trips**, **837 actions**, **71060.658 ms**,
  **168.870 blocks/min** on the recorded local run. This is completion/timing
  evidence, **not a throughput-budget pass** at that time: #36 and `launch.md` had
  no numeric budget. The box was left open pending the ruling above. The roof uses a
  200-cell block list with a stock-access notch inside the existing 16x16 claim;
  a 20x10 rectangle would violate that claim. No speed/rule change.

The default `build` suite also checks a mixed-material list and a repeated build
with correct-cell skips. Offline tests freeze/double-run steps, replay receipts,
validate support-frontier selection and malformed evidence, retain stop/bans,
and compact diagnostic history before every receipt. `build.README.md` fixes the
typed API and externally timed `job.tick` material-wait contract. No model call
is needed; all other minds/evals retain the recorded-reply model port.

Independent conservation checks now observe source slots through owner inventory
packets and per-slot RCON, alongside empty hand/equipment, exact placed blocks and
absence of item entities. Each shape, roof, restock and mixed/repeated job compares
per-material totals; restock explicitly measures the eight removed and eight added
fixture items. A retained-source extra-item negative control is rejected. Actual
`npm --prefix driver run conformance -- --suite build`: **4/4 pass**, **0 fail**,
321698.525 ms; roof 200/200, four trips, 837 actions, 71991.910 ms, budget unset.

## Closeout evidence (build engineering gate)

`npm --prefix driver run conformance -- --suite build` on disposable local Paper:
**4 tests / 4 pass / 0 fail / 0 cancelled / 0 skipped**, 320270.440926 ms.
All helper actions came from public core `step` over the validated wire; RCON
only arranged/asserted fixtures. Independent owner/server conservation retained.

- Shapes: **12/12** cases, **292 exact cells**, **0 claim/reach refusals**;
  retained-source extra-item negative control rejected.
- Roof: **200/200**, **4 trips**, **837 actions**, **0 rejected/duplicate placements**,
  **71800.414 ms**, **167.130 blocks/min**: engineering budget **PASS**.
- Restock: **72/72** after removal at 64, exactly **one** visible reply naming
  **8 minecraft:oak_planks**, two read polls, same job/instruction resumes.
- Mixed block list: **8/8**, two material trips; repeat **8 skips / 0 mutations**.

`node evals/jobs/run.mjs --only build-roof` repeated at
`973685ef5156dce1e4650d4410a744732512a098` (SHA embedded in execution log):
**1 test / 1 pass / 0 fail/cancelled/skipped**, **200/200**, four trips,
837 actions, zero rejected/duplicate placements, **72037.057 ms**,
**166.581 blocks/min**, engineering budget PASS. Later closeout changes are docs only.

`node --test driver/test/build-budget.test.mjs`: **2/2 pass**; inclusive boundary,
slow/invalid timing, incomplete/extra/duplicate placements and refused actions.
Launch work rate stays David's decision. Optional-act specialization remains
separate; no chat/menu/saved-design/production-host or #56 reconnect claim.
