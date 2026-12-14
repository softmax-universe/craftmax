# Task-time original receipt custody (partial hardening)

Required invariant: continuously exclusive, server-derived selected world,
equipment/PDC and source/destination inventory custody, including equal writes
and retained aliases, with original epoch/generations/acknowledged sequence
consumed by actual helper commit/resume. This increment does not complete it.

## Verification source identity and concurrent rewrite

The executions below describe source `7b18a725` in the original checkout,
integrated onto main `44ce5a83`. While that checkout was source-frozen for product
capture, another writer force-replaced the PR branch with `e2b66359`, squashing
earlier work and integrating main `5badb1aa`. The final task corrections were
cherry-picked as `596250b5` and duplicate notes removed in `651aa02d`, using only a
normal fast-forward push. The rewritten-base head has NOT had full suites or
current-source physical requalification certified here. Do not relabel the
original-base passing counts as exact-head rewritten-base CI or acceptance.

Current-source D1b capture was interrupted, not completed; no new six-row product
artifact or native production grant is claimed. Owned servers were stopped and
ports independently checked closed. Existing D1b rows must be requalified by six
actual CLI executions after source integration stabilizes, never hash-refreshed.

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
  cleanup/result/retirement until the current synchronous tick unwinds. Stop
  acknowledgement also waits for compensation and cleanup, not just its task's
  cancellation result. The original receipt can compensate the preview; foreign
  loss still cannot restore.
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

Prepared inventory proposals now also retain their original task identity BEFORE
cloning/serialization callbacks. Closing only retained transaction references
would leave a different route: a proposal from retired work could call the default
`commitNative(prepared)` and borrow a later task's transaction when the lease and
receipt had not changed. Three additional controls require denial for a retired
proposal with the same unchanged lease, retirement without a successor, and an
unscoped legacy proposal attempting to enter an admitted task. Fresh proposals
from the actual current task remain usable. This is task association, not a new
generation or receipt refresh.

Command:

    adapter/gradlew -p adapter --no-daemon --max-workers=2 :test \
      --tests '*HelperTaskCustodyTest' --tests '*TaskAuthorityTest' \
      --tests '*CustodyTransactionTest' --tests '*BlockCustodyTest' \
      --tests '*TaskRunnerTest' --tests '*HelperBodiesCommandTest'

A forced full `:test :custody:test check jar --rerun-tasks` before the final three
prepared-proposal controls completed
successfully with all three pinned Paper/concurrentutil/fastutil inputs. Parsed
JUnit XML totals: adapter743, custody467; zero failures, errors or skips in either
project. Earlier no-input custody results had142 skips and are not that full pass.
An initial filtered command accidentally selected the custody subproject with
adapter-only test names and exited1 (`No tests found`); explicit `:test` fixes the
invocation, not the enforcement. The first full adapter run also exposed a mock
that still expected the old two-argument submission overload; it now observes the
actual authority/retirement overload without weakening its cadence/busy assertions.

The final complete `:test :custody:test check jar` after the three proposal tests
and explicit Stop-acknowledgement count assertion also passed: adapter746,
custody467, zero failures/errors/skips. Adapter tests reran; unchanged custody
tests were up-to-date from the forced all-input run above. Total1213 is the parsed
JUnit case count, not1213 new tests or a production qualification claim. The
adapter jar contains `HelperTaskCustody` but no custody/ASM/fixture classes; the
production monitor jar excludes the TEST/native-probe support.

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
