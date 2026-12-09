# CB-2 palette qualification

Required invariant: construction uses the same supported full-cube IDs in the
pure validator and reference adapter, without granting stock, expanding dig loot,
or weakening per-action permission/reach/support checks. CK still owns policy.

The canonical table has 111 entries (99 additions): all 16 colours each of wool,
concrete and terracotta, common planks/stone variants, and the original 12.
Logs/slabs/pillars are not added because they need orientation/state contracts.
RGB values are reproducible pinned-vanilla texture averages, not biome/lighting
promises; see `minds/core/build.README.md` and `scripts/build_palette.py`.

## Integrated-source observations

After integrating main `736a658` into `a33984c`, using Node 22 and Java 21:

- Adapter `./gradlew --no-daemon --max-workers=2 test jar`: 660 tests, zero
  failures/errors/skips. Set JAVA_HOME for the existing certificate fixture.
- Guarded build/core/palette tests before integration: 151 passed. Extracted kit
  and reviewed send-site census: 51 passed. Only the three changed executable
  census entries were refreshed; the main integration retained unrelated entries.
- Pinned client texture regeneration exactly reproduced all 111 RGB entries.
- `npm --prefix driver run conformance -- --suite build` on owned disposable
  Paper: all five tests passed, zero failures/cancellations/skips, total
  678088.225 ms. Shape 12/12 (292 cells), roof, restock (72 cells), mixed/repeat
  and the full palette all passed. Selectors were cleared before execution.
- Paper CB-2: all 111/111 materials placed through the public reducer from a
  stocked chest; every batch passed owner block/chest/equipment packets, per-slot
  RCON and per-material source + hand + placements + drops conservation. Repeated
  designs consumed nothing; extra retained-source stock was correctly rejected.
  Palette test passed in 352802.666 ms, with zero skips.
- Roof: 200/200, four source trips, 837 actions, no rejected or duplicate
  placements; measured work 75426.667 ms / 159.095 blocks per minute, inside the
  unchanged <=90000 ms and >=130 engineering thresholds. Not launch clearance.
- Doctor: 126 checks passed, with two pre-existing section-budget warnings in
  the project note. Full exact-head hosted CI remains a landing gate.
- The bounded full local minds run had 1456 passes, zero assertion failures and
  one cancelled SIGKILL publication-boundary test after its 180000 ms timeout.
  That local run is not a full-suite pass; the integrated-head hosted minds-unit
  run passed. A separate local recovery retry was started without changing its
  deadline. Required final-head CI must still pass before merge.

Earlier failures are not erased: a prior full build invocation was 4/5 because
its completed roof measured 95008.793 ms under concurrent host load. The fresh
integrated run above passed without changing the budget, controller or fixture.
An earlier palette fixture failed before its conservation/owner-position fixes;
it was not counted as successful qualification.

## Packaging review and integration history

Independent cold review of `aeeaa7ef` found that adapter image stages omitted the
new mandatory palette resource. The fix adds the exact JSON COPY to both image
stages, admits palette Java/JS/data in the quickstart deny-all context, and carries
the JSON in the qualification archive. Exercising that exact quickstart layout
also exposed existing excluded adapter dependencies; the allowlist now includes
those tracked source/schema inputs without opening wildcard credential access.

`JAVA_HOME="$(demo/jdk.sh home)" python3 scripts/test-palette-packaging.py` built a
real shaded jar from the allowlisted layout and initialized its palette: 111
blocks, exact canonical JSON bytes. This is an offline source-layout/jar proof,
not a Docker daemon or Paper execution claim. Four packaging/usage tests passed.
The driver packaging tests keep both image COPYs and the explicit contexts tied
to these dependencies. Required invariant: every adapter distribution contains
the canonical palette; the standalone script is one suggested proof mechanism.

Main CB-3 (`2bd076ac`) was then integrated in `a48afa76`, preserving both CB-2 and
CB-3 build conformance cases. Only the merged kit tooling census entry was
refreshed. Its new `driver/src/creative-build-job.mjs` changed the D1b manifest;
the old 640-path recordings correctly failed current-source verification. An
initial bounded assembled driver retry timed out without a final TAP summary.
Neither was counted as successful qualification. The fresh assembled proof below
resolves this evidence gap without relabelling historical outputs or changing test expectations.

## Assembled-source qualification before owner-follow integration

After integrating main through `5fd43fa7` into `bdf42629`, using Node 22 and Java
21, the following were exercised against the assembled implementation:

- Adapter `./gradlew --no-daemon --max-workers=2 test jar`: 660 tests, zero
  failures/errors/skips.
- Guarded build/core/palette: 151/151 passed, no skips.
- Driver full suite with bounded concurrency: 1810 passed, zero failures or
  cancellations, one pre-existing optional skip (1811 discovered). Affected
  palette/packaging/kit/census suite separately passed 82/82, no skips.
- Real allowlisted-layout shaded-jar build and `BuildPalette` initialization:
  canonical JSON bytes agree and all 111 entries initialize successfully.
- Fresh owned Paper CB-2 test: 111/111 materials placed from survival chest stock,
  with independent owner/world observations, per-slot RCON, returned leftovers,
  repeat with zero new effects and retained-source duplication negative control.
  One selected test passed, no skips, in 388500.862 ms (409320.006 ms total).
  This is the palette gate, not a new full build/CB-3/roof qualification claim.
- Doctor: 148 checks pass; three existing untouched note-section budget advisories.

D1b was actually rerun, not rehashed. Suggested mechanism: build the current
adapter, launch owned loopback Paper with `CRAFTMAX_FILL_AREA=true`, then execute
serially:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

`reply-filter/d1b-product-stories.jsonl` contains all six fresh public CLI outputs,
all exit 0 with empty stderr and complete 641-path source identities. Source bytes
were checked before and after every execution. The unchanged D1b evidence tests
pass 5/5. Previous 640-path recordings remain unchanged in Git at `9980996d`;
main's independent prior recordings remain in its history as well.

Roof story rates at 150 ms added RTT (separate product fixture/thresholds):

| Class | Required blocks/min | Optional blocks/min |
| --- | ---: | ---: |
| minor | 144.266 | 196.628 |
| adult | 151.286 | 196.510 |

Owned Paper was stopped after both fresh capture and palette runs. Exact-head
independent approval and all six required CI checks remain mandatory before merge.
No live model/provider,
production-host, staging, load or launch claim is made. No runtime source, corpus
expectations or acceptance thresholds were changed for this requalification.

## Owner-follow integration: historical failed requalification

Independent exact-`cbd93385` cold review passed palette fidelity/impact and the
real packaged-jar checks, but requested changes for the assembled merge tree:
newer main `36b04cca` changed `TaskRunner.java`, so Actions correctly rejected
branch-valid D1b hashes at `evals/test/d1b-product-evidence.test.mjs:67`.
Main through `763ef6cd` has now been integrated without conflict. The six real
641-path captures retained above remain historical in `cbd93385`, not proof of
this latest tree. They have not been relabelled or rehashed.

Against this latest integration:

- Adapter test/jar: 668 tests, zero failures/errors/skips.
- Affected driver palette/packaging/schema/interface/census: 448 passed, no skips.
- Exact allowlisted-layout shaded jar again initializes all 111 palette entries.
- Doctor passes after compacting only our palette worker-note entry to keep the
  merged note under its unchanged 4000-token cap; section advisories remain.
- The earlier bounded full minds run completed 1471/1471, no skips, and full
  driver 1810 passed/one optional skip; those precede this latest main merge.
- Two genuine fresh D1b attempts each stopped at the first US-OWN-05/minor gate:
  required roof measured 98.607 and 102.832 blocks/min against unchanged >=120.
  Both returned exit 1, empty stderr and a failed story/summary, not six passes.
  The execution host measured load average 73.90 on 16 CPUs between attempts;
  this observation is not proof of the cause. No threshold, controller rule or
  unrelated process was changed. Owned Paper was stopped after both attempts.

These failures were not counted as passes or relabelled. The later captures below
resolve the current-source recording gap without changing acceptance thresholds.

## Current assembled qualification

Main `fab8928d` is integrated in `8be45686`; both census additions were retained.
Merged worker notes were compacted under the unchanged token cap, preserving
their linked contracts. No controller, fixture threshold or runtime policy was
changed for requalification.

- Adapter `./gradlew --no-daemon --max-workers=2 test jar`: 670 tests, zero
  failures/errors/skips.
- Guarded build/core/palette: 151/151 passed, no skips.
- Affected driver palette/packaging/kit/census: 84/84 passed, no skips.
- Doctor: 148 checks pass, three existing untouched note-section advisories.
- All six public CLI executions listed above were genuinely rerun serially on
  fresh owned Paper with the current jar. Every execution exited 0 with empty
  stderr. The current JSONL contains their exact outputs and complete 641-path
  manifests, checked before and after every execution. The unchanged D1b tests
  pass 5/5. Prior successful and failed qualification remains in Git/documented
  history, not substituted for this run.
- Before recording, the PR merge-ref and branch source manifests were compared;
  they agreed. Main was still `fab8928d` after recording.
- Product roof at 150 ms added RTT: minor required 135.477, optional 190.198;
  adult required 133.641, optional 188.482 blocks/min. All unchanged >=120/150
  product gates pass. These are not the separate engineering/launch gate.
- Owned Paper was stopped after capture; no live model/provider was used.

Required invariant: exact-head independent approval and all six required green
CI checks before matched-head squash merge. Those landing gates remain mandatory;
local qualification is not permission to bypass them.
