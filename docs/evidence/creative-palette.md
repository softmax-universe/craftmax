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

## Packaging review and latest integration (not final qualification)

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
refreshed. Doctor passed. Final qualification is still outstanding: adding
`driver/src/creative-build-job.mjs` changed the D1b complete-source manifest, so
the retained 640-path recordings below are historical, not current-head proof.
The unchanged evidence test correctly fails until six real CLI captures are
rerun. The latest bounded assembled driver retry timed out without a final TAP
summary and is not claimed green. Exact-head independent approval and all six
required CI checks remain mandatory; this PR has not been merged.

## Source-bound product recordings (historical before CB-3 integration)

Main integration changes adapter/spec source identities, so D1b was actually
rerun again, not rehashed. Suggested mechanism: build the current adapter, launch
owned loopback Paper with `CRAFTMAX_FILL_AREA=true`, then execute serially:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

`reply-filter/d1b-product-stories.jsonl` contains all six fresh public CLI outputs,
all exit 0 with empty stderr and complete 640-path source identities. Bytes were
checked again after execution. The unchanged D1b evidence tests pass. Previous
recordings remain unchanged in Git at `f69afed8421b9baf6c0c6708018060d346276a03`;
main's independent prior recordings remain in its history as well.

Roof story rates at 150 ms added RTT (separate product fixture/thresholds):

| Class | Required blocks/min | Optional blocks/min |
| --- | ---: | ---: |
| minor | 146.593 | 196.571 |
| adult | 147.596 | 195.774 |

Both owned Paper servers were stopped after qualification. No live model/provider,
production-host, staging, load or launch claim is made. No runtime source, corpus
expectations or acceptance thresholds were changed for this requalification.
