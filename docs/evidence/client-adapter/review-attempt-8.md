# Run8 independent cold correctness review

Reviewed HEAD: `1d3115e8d6a933d88242330e0c6c4a9b5eb1ab3d` (latest-main integration, before custody fix).
Verdict: REQUEST_CHANGES; not final acceptance approval.

The reviewer read acceptance/boundaries before author evidence, inspected the full
feature delta, and independently ran focused tests and doctor. Serial focused
run: 239 pass, zero failures/skips. Initial parallel run: 238 pass / one cleanup
budget failure in client-guard; isolated and serial reruns passed. Doctor:97 PASS.
No Paper was run by the reviewer.

P1: Failed native transfers could clear the transaction and release the actor
with a reconciled but unresolved carried stack. Cleanup covered only an attached
window's first click with an empty original source. Detached windows, occupied
sources and multiple clicks skipped cleanup; only `pending` forced the permanent
fence. A read-only in-memory reproduction acknowledged pickup, detached the
window, then threw: cursor dirt32, transaction=null, fenced=false. This proves the
missing fence, not the exact cause of run7's physical intermittent slow failure.

Correction in `7cf32ae14b18712704564e21f5926db6e63a9370`: unresolved cursor or
unacknowledged input permanently fences actor reuse, including the source-replaced
case. Failed primitives rewind unsent prediction from the last actual server
snapshot even when they reject before entering the write hook. No server items
are injected or repaired; recoverable first-click cleanup still uses a genuine
source-return click. Four new regressions cover detached/occupied/multi-click
custody and a prediction rejected before write. Reconciliation tests:14/14 PASS.

The reviewer found transaction-consistent native replacement consistent with the
explicit fixture contract and separate reference path; this is not arbitrary
mid-click replacement support. Literal custom-name support is conservative and
unsupported/mixed components remain refused. Count-free tracker re-publication
is disclosed assisted observation, not unassisted vanilla tracking: unchanged
server custody plus an actual incoming observer metadata packet are required.

Fresh exact-final-head acceptance review is still required after complete physical
proof and evidence commits. This file is not an approval.
