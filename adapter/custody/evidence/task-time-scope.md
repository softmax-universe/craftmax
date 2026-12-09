# Task-time original receipt custody (partial hardening)

Required invariant: continuously exclusive, server-derived selected world,
equipment/PDC and source/destination inventory custody, including equal writes
and retained aliases, with original epoch/generations/acknowledged sequence
consumed by actual helper commit/resume. This increment does not complete it.

## Connected adapter change

Previously the adapter captured a `CustodyTransaction` only when a later block
or container commit began. A task submitted before a mapping changed could
therefore take its first observation from the later mapping. Capturing again on
each step also did not bind a multi-tick action to one original observation.

`HelperBodies.handle` now submits through `HelperTaskCustody`. It captures the
original transaction before runner admission callbacks and retains it across
all physical steps. `TaskRunner` keeps the exact host authority on the task and
includes it in retained host `active` callbacks. `HelperInventory.transaction`
reuses that task transaction; its own acknowledged native commits alone advance
its expected receipt. A late first grant, a successor mapping or an external
helper-sequence advance cannot authorize already-submitted work. Missing custody
still supports ordinary legacy operation, never resume.

Suggested mechanism: a host-captured task authority plus exception-safe retirement
hook. Completion retires before external result callbacks. Busy requests cannot
replace the executing scope; queries do not acquire one; Stop remains available
after loss. Retired transaction references cannot write, and old cleanup cannot
clear a reentrantly installed successor scope.

## Review corrections

A scoped independent delta review found two real problems in the initial version:

- Closing authority from a synchronous Stop callback prevented the actual
  `BlockWorld` placement-preview `finally` from restoring its own temporary
  placement. Cancellation now denies further work immediately but defers task
  cleanup/result/retirement until the current synchronous tick unwinds. The
  original receipt can compensate the preview; foreign loss still cannot restore.
- Host cancellation cleanup could throw before result delivery, orphaning the
  retained inventory scope. Runner retirement now runs in `finally` even when
  cleanup throws. During cleanup the old task slot stays busy; only after
  retirement may a new task be admitted. Cleanup exceptions still propagate.

The original 74-control scoped command passed after these corrections, including
actual `BlockWorld` preview -> protection callback -> reentrant Stop/cancel ->
restoration -> task retirement, cleanup failure/reentrancy, first-tick grants,
old mappings, external helper sequences, original acknowledgement consumption,
busy, Stop and legacy controls. These execute real adapter/core consumers with a
TEST boundary ledger and mocked Bukkit, not production native admission.

Command:

    adapter/gradlew -p adapter --no-daemon --max-workers=2 :test \
      --tests '*HelperTaskCustodyTest' --tests '*TaskAuthorityTest' \
      --tests '*CustodyTransactionTest' --tests '*BlockCustodyTest' \
      --tests '*TaskRunnerTest' --tests '*HelperBodiesCommandTest'

## Explicit limits

This is not instruction-to-delayed-wire-arrival association: `beginFirst` must
continue to refuse unassociated successors. It does not complete authoritative
server/plugin/world/helper registration, ordinary item interpretation, both
chest halves/chunks, or exact production native-writer qualification.
`MonitorRuntime` production admission and the candidate writer policy remain
false. No production grant, native completion, full-card cold approval or merge
is claimed. Existing native artifacts retain their original source identities;
none is relabeled as evidence of this task-time integration. No frozen schema,
deployment, signing or soak change is introduced.
