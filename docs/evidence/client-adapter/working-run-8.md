# Leaf D run8 — final-head custody fencing and proof

Source candidate: `7cf32ae14b18712704564e21f5926db6e63a9370`.
Latest main integrated before testing: `5702d71`.
Upstream remains clean at `5effc0c6668f554775ab3b50255d4ef414305e9a`.
This is the same single PR232 / leaf D, Part of #35; the rollup owns issue closure.

## Custody regression, not an asserted historical root cause

Before the fix, an isolated slow native test passed1/1 and a complete native
containers run passed38/38. Temporary packet-state tracing showed one reconciled
first pickup with a real dirt32 cursor at cancellation and successful source
return. Those passes do not erase run7's intermittent76/77 result; its exact
physical root cause was not reproduced. The trace was removed before the frozen
source candidate. `slow-baseline.log.gz` and `containers-trace.log.gz` retain it.

The independent cold review found an additional concrete ownership violation:
a reconciled cursor in a detached window could release the actor unfenced.
See `review-attempt-8.md` (REQUEST_CHANGES, not final approval).
The fix rewinds unsent predictions from the last actual server frame on all
transaction failures, not only rejected writes, then makes a real source-return
click only in the narrow provably recoverable first-click case. Any unresolved
cursor/pending click permanently fences actor reuse, including source replacement,
occupied source, closed window and multi-click cancellation. No server inventory
repair or upstream patch is involved.

`node --test driver/test/client-window-reconciliation.test.mjs`:14/14 PASS.
The identical14-test regression file against the original integration-head module
returns exit1:9pass5fail (`reconciliation-red.log.gz`), including the newly strict
source-replaced fence and four new cancellation tests. This is a synthetic unit
negative control, not Paper evidence. Driver final:964pass0fail/cancel/skip/todo.
Java:454tests across26 XML files, zero failures/errors/skips, BUILD SUCCESSFUL. Doctor/probes/quiz:97PASS.

## Explicit fixture assistance boundaries

Native click replacement uses the permitted transaction-consistent fixture
contract: arm replacement at the actual native callback, then destructively
replace using post-default contents only when all native viewers release menu
custody. Reference ContainerView/open replacement remains separate. Strict
transferred-five and replacement-committed assertions are retained; this does not
claim an arbitrary server can destructively swap a menu mid-transaction safely.

The partial-pickup observer genuinely re-tracks the drop. When Paper still sends
cached count3 despite actual count2, the count-free fixture command republishes
only the server's current ItemStack. Exact Item SNBT equality before/after and an
actual incoming observer metadata count2 are required. This is explicitly assisted
observation, not unassisted vanilla tracking, expected-count injection or cache
fabrication. All36 real storage slots and opposite player gain remain asserted.

Literal custom-name components use real window prediction/codec support;
unsupported components are conservatively refused. Native callbacks retain
ClientProof identity; no action dispatch through the reference endpoint.

## Frozen native six-suite result

`COWORLD_DIR=../coworld-minecraft bash driver/spike/client-conformance.sh`
completed at the source candidate:77tests76pass1fail0cancel/skip/todo, exit1.
Blocks21/21, connection9/9, containers38/38, movement4/5, reconnect1/1, results3/3.
The strict slow-callback test now passes. The sole failure is `goto player and
follow track only the moving owner for the requested duration`, at the independent
owner-client distance assertion (`owner sees helper keeping up`). RCON's immediately
preceding strict bound passed; the failure did not include observed coordinates.
This is NOT77/77; the six-suite acceptance checkbox stays open.
Every identity and the complete compressed log are `native-final8.{json,log.gz}`.

The correctly enumerated serialized reference command:
`COWORLD_DIR=../coworld-minecraft bash driver/spike/client-conformance.sh --reference --suite connection --suite results --suite movement --suite blocks --suite containers --suite reconnect`
completed77/77, exit0. `--example` completed reference=0/client=0, with both three-view
source-air/destination-dirt/empty-storage checks and unchanged program SHA256
`5fa8403adf46e6d1590df4e7ac1d5e7499de932b0630042d12f88076ed27d2f0`.
The logs/JSON are retained alongside this file.

Source hashes in `source-run8.json` come from the frozen7cf32ae native candidate,
not from later working-tree bytes. After the native movement failure was already
reported, only its assertion diagnostic text was expanded (same3.6 bound) and a
separate opt-in follow diagnostic launcher branch was added. The ensuing reference
and example runs may include these diagnostic-only edits; neither adapter code nor
shared assertions changed during the serialized chain. They are regression/example
results, not a claim of final-head native acceptance.

## Follow cadence reproduction and candidate

The separate `--native-follow-diagnostic` repeats the same strict three-view
moving-owner checks eight times. Before the next fix it completed2pass6fail,
with actual sample RCONdistance3.098532 and observerdistance3.617539. The actual
helper is moving; ordinary observer packet lag exposes insufficient tracking
margin rather than licensing a wider assertion. The pinned GoalFollow uses its
ending radius1 as an invalidation threshold too, so it waits for two floored owner
cells before replanning. An adapter-owned GoalFollow subclass now invalidates on
each real floored cell change, retaining inherited heuristic/end radius and the
pinned pathfinder's real movement. No source/dependency/owner observation is patched.

Candidate `7de798fc83ee1a888ef3277a48b4a83890d8c894` passes the repeated physical
diagnostic8/8:48samples, maximum RCONdistance3.242824332488854 and maximum
observerdistance3.412671361422417, both below the unchanged3.6 bound.
The new native-goal regression compares the original one-cell non-invalidation
with the subclass and checks that the original stopping radius is retained.
Focused follow+window tests19/19 PASS. Full77-test acceptance is a separate run;
the repeated diagnostic is not substituted for it.

## Run settlement

The new full native run at7de798f was explicitly interrupted for the worker's
wrap-up signal before aggregate completion. Its raw partial output is preserved
as `native-cadence-final8-interrupted.log.gz`; it is NOT a77/77 verdict. The owned
Paper state was stopped and ports37665/37675/37680 verified closed. Current source
local driver check:965pass0fail/cancel/skip/todo; doctor97PASS. Java454/0 remains
valid for unchanged Java source; no new Java change followed its run.

Exact-source hosted CI probe found no Actions run: PR232 now reports CONFLICTING,
with only GitGuardian success on7de798f. Earlier aa27de1 required CI was green,
but is not current-head CI. Integrate freshly fetched main, preserve sibling
changes, then repeat complete native proof and exact-head checks/review/CI. No
approval or merge is authorized by this checkpoint.
