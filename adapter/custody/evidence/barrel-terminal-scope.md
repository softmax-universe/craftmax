# Single-barrel terminal integration — incomplete production acceptance

Required invariant: continuous exclusive server-derived selected world, helper
equipment/reserve PDC and source/destination inventory custody; foreign equal or
retained-alias writes lose before effect; real helper resume/commit consumes the
original epoch, resource/lease generations and acknowledged sequence. This
increment does not satisfy the complete prerequisite. PR #80 remains draft.

## Implemented composition

At source commit `369fdb642bd22474b5f1dda2b3a24250f7a6f8e3`, the registered
`PaperCustodyBinder` joins original single-barrel item-list/component and PDC
storage with its selected chunk/section/membership candidate. Item/component
terminals reuse the stable item graph used by helper equipment. Container items
and PDC have separate resources from chunk palettes and from each other; all are
included in the dependent helper-registration resource set. No caller-selected
roots, alternate ledger, prototype replacement or qualification switch was added.

`PaperContainerTerminalPlan` pins barrel/randomizable/base/block-entity ancestry,
retains the original fields and fixes stack-limit/loot-table/loot-seed edges.
Unknown classes, either chest half, shulkers, loot alternatives, unsupported
item/component/PDC graphs and invalid capacities refuse the entire candidate.
This is storage composition, not complete container metadata/interpretation,
world/helper registration or native writer qualification. Production acquisition
and the candidate writer predicate remain independently false.

## Executed controls and their limits

- Forced adapter suite: 713 tests, zero failures/errors/skips after installing
  connector/driver/minds/evals dependencies. The first attempt without those
  prerequisites failed four adapter tests; that is not a product pass.
- Full custody suite: 467 tests, zero failures/errors/skips, including nine new
  terminal controls. They exercise assembled helper/item/PDC plans, equal edge
  writes, independent consumers, retained list aliases, original-receipt helper
  replacement, stale refusal, fixed-edge helper loss, atomic malformed/loot/
  unsupported rejection, pending alias admission, unsupported publication and
  unrelated storage. Native input field-layout fixtures explicitly strip server
  execution; these tests are not native or production qualification.
- Two initial assertions misunderstood existing loss reporting: fixed edges can
  revoke without throwing, and loss itself advances the receipt sequence. The
  corrected controls require LOST, invalid original receipt and no helper-write
  acknowledgement. Production enforcement was not changed.
- A later test-only input lookup was aligned with the existing system-property/
  environment fallback. The full suite above preceded that one-line fixture
  lookup change; no additional final-head full-suite pass is claimed.
- Complete Minds suite: 1468/1468 pass, zero failures/cancellations/skips, including
  the previously timing-out real SIGKILL checkpoint controls. Complete Connector
  suite: 307 total, 302 pass, five existing skips, zero failures/cancellations.
- Driver was interrupted during the runtime wrap-up without a final result;
  full Evals was not certified. Do not infer either result from earlier heads.
- Doctor: 146 checks pass. Fast gate: 135 metrics pass; jobs/stories notRun.
  Source-size ratchet: 1270 sources pass against integrated base `3c1f6f51`.
  Production adapter jar excludes custody/ASM/fixtures; production monitor jar
  contains the terminal composer and excludes TEST support classes.
- Read-only independent scoped delta review found no concrete correctness issue.
  It was not a full-card cold review or `repopt review-bundle`; no new approval
  or inline cold-review verdict is claimed.

## Real disposable native result

`native-barrel-terminal-paper.json` is an actual successful capture, not refreshed
hashes or synthesized execution. Command:

```
python3 adapter/custody/probe_events.py --native --prewarm --probe-seconds 180 \
  --output adapter/custody/evidence/native-barrel-terminal-paper.json
```

It records 296 observations and 123 source digests. All digests were independently
recomputed with zero mismatches. Ten new barrel observations cover original
readers/unrelated storage and original-receipt helper commit/stale denial (HELD),
plus equal item/component/PDC/limit/loot edges, retained list and original backing
attempts (LOST). Both original ProtectionFixture identical-content replacements
and all previous list/generator controls remain in the capture. No original
barrel list, default stack or ordinary prototype was stripped or replaced.

The fixture uses the SAME terminal/chunk/membership composers but a separate
partial TEST ledger, not MonitorRuntime or an authenticated production helper
session. `productionGrants=false` and `cleanupVerified=true` remain explicit.
Owned ports 46613/42785/37389 were independently closed (connection refusal).
Native slow-tick/shutdown warnings occurred; this is not performance, graceful
save, soak or full production-census qualification.

The first actual attempt failed BEFORE reaching new barrel controls at the
existing `ownerHelper` pre-entry receipt check. Its exact raw Paper log is
`native-barrel-terminal-preentry-failure.log`, captured at `369fdb64`, SHA256
`e449dafe5c67ce0c7a4ab9a452d280fce4d4f6be424a01af3079496e442857ce`.
Raw trailing whitespace is preserved. Owned ports 33731/46609/42615 closed.

The native-code delta in `2919e9d6` changes only TEST helper entry to retain `old`, the original
acknowledged receipt, and use the existing bounded quiescent-entry wrapper. The
wrapper checks/enters under one ledger lock, waits only BEFORE mutation, never
refreshes authority and never replays a failed setter. All thirteen maintained
reporter/entry controls passed, including real loss/stale/deadline denial and
setter-failure-never-retried. The fresh native capture then passed. Production
commit admission and qualification predicates were untouched.

## Remaining acceptance and CI

Complete continuous server/plugin/world/helper registration, ordinary item and
palette interpretation, both physical chest halves, exact private adapter writer
provenance and instruction/action association remain unfinished. The original
receipt consumer exists but still has no complete production-issued native
world/inventory grant-to-resume/commit proof. Do not flip predicates or promote
this TEST ledger to manufacture that result.

Main protection still requires regression-gate, regression-gate-physical, demo,
repopt-hygiene, villager-pack and require-job-timeouts; effective main rules were
empty at the read. Latest inspected old-head failures included Evals/demo's
merge-tree D1b source manifest, hygiene note caps and GitGuardian. Current-head CI
and security are NOT certified. Note compaction removes only duplicated wording;
merge-tree hygiene still needs verification. Main integration will require real
six-CLI source requalification, not hash-only evidence refresh. Shared REST quota
subsequently blocked PR metadata/body operations until after this run's deadline.

Keep the same PR/card draft until the actual production vertical slice, final
exact-head review and required CI/security pass, then merge to main before
completion. No new cards, frozen schema changes, deployment, signing or soak.
