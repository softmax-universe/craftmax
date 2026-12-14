# Generated-array destination boundary (partial implementation)

## Required invariant

Continuous exclusive original world, helper inventory and container custody must
lose before a foreign write, including equal-content writes. Original production
receipts must be consumed with epoch/generation/sequence fencing through actual
helper commit/resume. Unknown coverage must refuse admission. This same card/PR
owns that deliverable; these partial controls are not production acceptance.

## Actual failure attributed

`native-generated-array-diagnostic.log` retains an actual instrumented pinned
Paper failure. Retaining the first ledger stop reason identifies the original
stop at `CustodyEventProbe.replacement` calling
`Stream.toArray(IntFunction)`, not a conjectured Paper event deficiency. The
previous opaque fence stopped the entire epoch even for fresh unrelated arrays.
The diagnostic is a FAILED run, not qualification or a fabricated passing capture.

## Replacement mechanism

`StoreTransformer` preserves the original virtual call and passes a scoped
IntFunction wrapper. Each actual returned destination receives the existing
native identity barrier BEFORE bootstrap code receives it. No speculative
pre-invocation, allocation assumption, source-collection mutation fence or
namespace-based write permission is used. Pending destination scopes remain live
through the original method's return/unwind. Retained method references use the
existing visible bridge. Reflection clones only its operand array; Method.invoke
remains at its original caller so its access context is not changed.

Callbacks are not serialized: concurrent generators may coordinate. Cleanup
ownership can transfer from the generating worker to the terminal-call owner;
helper write authority does NOT transfer. A retained wrapper refuses use after
completion. Scope count is bounded and every retained scope is unwound on error.

Exceptional return is NOT proof that parallel writers joined. A scoped independent
review found that Java21 CountedCompleter can propagate one callback exception
while a sibling still holds the generated destination and will execute a bootstrap
array store. Any failed generated-array call that exposed destinations therefore
stops the epoch before releasing pending scopes. This applies even before the
first resource binding: otherwise a later first admission could overlap that
sibling. A generator failure before exposing any destination need not poison the
epoch. No uncertain-worker recovery is claimed.

## Executed controls

At production implementation `e5204561`, forced integrated Java
`:test :custody:test check jar --rerun-tasks` completed successfully in 3m41s with
all three original pinned inputs. Parsed XML: adapter713 and custody458; zero
failures, errors or skips. Thirteen generated-array controls execute real
transformed calls and bootstrap collection/stream writers:

- Equal destinations revoke two consumers through direct, reflective, retained
  method-reference and stream calls; fresh arrays preserve source custody and
  later admission.
- Original-receipt helper writes consume the sequence; stale receipts refuse.
- Pending destinations refuse overlapping admission until the virtual call ends.
- Multiple destinations, exception cleanup, null results, scope limits, retained
  wrappers, concurrent callbacks and first-stop attribution are exercised.
- Real parallel streams propagate an exception while a sibling is deliberately
  stalled, both with and without any initial binding; future admission refuses.

An isolated scratch-worktree mutant removed ONLY the exceptional-writer epoch
stop. Actual result: 13 tests, 4 assertion failures, zero errors/skips. Both real
parallel-overlap controls then incorrectly allowed admission; the other failures
cover exception cleanup and scope-limit unwind. Exact restoration passed all13.
No mutant source ships and the worktree was removed. Complete original full-Java
counts were saved before scoped runs could overwrite them.

A later assertion strengthens both parallel controls by joining actual worker
quiescence and checking the late bootstrap store after admission denial. The
second full forced rerun containing those assertions was stopped on runtime
wrap-up before its final summary; it is NOT a second passing full-suite claim.

## Native verification and broader-suite limits

The actual current native recapture completed with exit0:
`probe_events.py --native --prewarm --probe-seconds 180`. Artifact
`native-container-list-paper.json` contains286 observations and121 source digests;
every digest was independently recomputed with zero mismatches. All14 original
EMPTY-container-list observations passed, including both generated destination
losses, fresh-array reader non-revocation and actual original-receipt helper
commit/stale denial. Both ProtectionFixture identical-content replacements remain
present. `productionGrants=false`; no ordinary nonempty-item or production grant
is inferred. All three owned ports59045/47071/52779 independently closed.

A preceding actual30s fixture run timed out during instrumented generation of a
fresh non-spawn chunk. Its shutdown subsequently triggered an opaque Netty Unsafe
stop; that is NOT relabeled as a successful fixture. The explicit bounded180s
allowance changes neither production fences nor assertions. Prewarming uses ONLY
the fresh owned world, and is setup, not a soak. Slow-tick and shutdown warnings
were observed; no performance or graceful-world-persistence qualification is
claimed.

The complete minds run finished1468 tests:1467pass/0fail/1timeout cancellation at
`recovery-runtime.test.js:54` (180s checkpoint-publication test). An unchanged
isolated retry also hit180s. No full minds green claim. Connector's independent
complete run passed302/307 with5existing skips; a duplicate run later failed a
runtime-text-authority timing assertion, also retained rather than hidden. These
unchanged-suite failures are not cleared by the custody controls. The later
independent driver/evals chain was stopped on runtime wrap-up (driver exit1 was
reported during unwind; no final assertion attribution or green claim). The
separate final evals run was also interrupted. No completed full driver/evals pass
is claimed for this increment.

The latest source/evidence increment was pushed to the same PR. GitHub's shared
REST quota guard then refused the metadata/body read; its reset was reported as
2026-12-09T11:17:35Z. Git remote branch readback succeeded, but no current PR-body
update or final-head hosted/security green is claimed. The prior GitGuardian
finding's TokenFile.java value was independently reproduced as that public source
file's SHA256; this is not detector clearance or permission to suppress it.

## Scope and remaining work

Production MonitorRuntime admission remains hard-false. PaperCustodyBinder still
refuses container terminals and its native writer policy still denies. This
change does not qualify ordinary nonempty item defaults, both chest halves,
complete server/plugin/world/helper lifecycle cut-sets, instruction/action
generation association, or actual production-issued helper resume/commit.

No deployment, signing, soak or frozen configVersion2/job schemaVersion1 changes.
This was a scoped delta review, NOT a new full-card blind cold review; no
`repopt review-bundle` ran and no new full-card approval is claimed. The prior
REQUEST_CHANGES verdict remains. Required exact-head review, CI/security and merge
to main are still prerequisites to card completion.
