# D2: GOL01 transport and routed-reply prerequisites

This is prerequisite engineering on the same draft PR86, Part of #71. It does
not qualify US-GOL-01 or US-MIN-03, release the eval-only leaf, or measure
moderator rates. No story YAML/map classification, recording, model/provider,
CK/server rule, adapter moderation or protected partner document changes.

## Required invariant

All 35 selected text stories must have reviewed positive semantics through the
shipped filter/owner custody path and actual public CLI runs for both classes,
exit 0 with zero skips. Default story-map must exit 0 with no selected deferrals.
Final exact-head independent review, required CI and same-PR squash merge with
MERGED/head/merge-SHA readback remain required. Source-pinned historical proof
is not requalification of an assembled current tree.

## Implemented boundary changes

Implementation began at 1362c118cb8e1ded3dd73db7b8bfe29b90ad87e9 and independent
review corrections are in 4603354c9cba38b9a1a0d38165871a86e1f542ec.

- AgentSession accepts an explicit trusted endpoint address/token/TLS tuple as
  its third constructor argument. It still constructs the mandatory product
  Connector, TextAuthority, pacing and private socket observer. Only those three
  endpoint fields are selected: supplied policy/transport/pacing overrides are
  ignored. Injected Connector plus explicit endpoint is rejected. Process-global
  environment routing need not point both sessions to the same server.
- NativeTasks can privately bind an exact method/body/detached-argument payload
  and one-use synchronous commitment callback. This is an observer, not a new
  sender, authorization grant, retry mechanism or remote-receipt proof. Existing
  private wire/logical stuck correlation remains goto-only.
- Commitment requires the real ws successful write callback. OPEN state and a
  successful return from ws.send alone are insufficient: underlying writes or
  compression can still fail. Write/observer failures close correlation and
  terminate the socket; asynchronous observer rejection is consumed and fails
  closed. This transport uncertainty is never called a successful remote effect.
- Callback-bearing registration requires an expected payload. Clone accessors
  run before final closed/duplicate/capacity insertion guards. The commitment
  callback is invoked without the private registry entry as its receiver.
- Basement mesh private reply.unsent translates only a retained unsent OUTER
  routed string ID and exact text, endpoint and session. Both pending ledgers
  retire without invented receipt/work credit or text ban. Sent uncertainty,
  inner IDs, arrays/coercible IDs and inherited object keys cannot retire it.

## Independent review and real controls

The first independent subscription-routed Codex vet review of 1362c11 returned
REQUEST_CHANGES (five correctness findings plus one pacing-test coverage gap),
not approval. Its probes found premature send-return commitment, missing
expected arguments, mutable callback receiver exposure, clone-time reentrancy,
and coercible/inherited unsent IDs. All have dedicated correction controls.
The extra coverage control measures receiver-side non-text action cadence;
text alone would not distinguish the SDK's unconditional text pacing.

Post-correction executed controls:

- NativeTasks: 32/32 tests, zero failures/skips. Real loopback sockets and actual
  underlying stream destruction while WebSocket still reports OPEN; exact
  method/body/arguments, premature notification/terminal, retirement, callback
  error/thenable, undefined receiver, clone-time close/duplicate/capacity and
  goto-only stuck controls. These are synthetic endpoint receipts, not Paper.
- Basement mesh reducer: 27/27 tests, zero failures/skips, including 64 repeated
  private unsent retirements, malformed/inherited ID controls, all crossing
  observation orders, cargo equality, offline/Stop/revocation and 138-dirt pure
  lifecycle regressions. The pure lifecycle is not native excavation evidence.
- Actual product session sockets: 10/10 tests, zero failures/skips: explicit
  two-endpoint routing, both-class private positive text and shared owner-wide
  moderation-drop custody, hostile override rejection and measured non-text
  pacing; plus existing minor/adult Direct/Memory stuck and mining controls.
- Driver TypeScript check passes.

Snapshot generation was compared structurally: exactly three existing module
identities changed (AgentSession, NativeTasks and basement-mesh), no module was
added/removed/reclassified, and imports/send-site identities were preserved.
Generating the snapshot is not safety approval. No fixture/legacy route became
product-reachable. Whole-PR/final-story approval is still required.

The corrected-head follow-up vet report named only generated Python bytecode.
Exact git ls-files, git ls-tree at 4603354 and the 1362c11..4603354 commit diff
confirm that no bytecode is tracked or added. The untracked cache was removed.
There were no other reported source correctness findings, but this is not an
explicit final full-D2 approval. Both raw reports and that readback are retained
in d2-golem-foundation-review.json. Neither review invoked repopt review-bundle,
so no inline-bundle verdict telemetry was owed. Both local vet passes were used.

Broader real outcomes, NOT final corrected-tree universal qualification:

- Initial full driver completed: 1,851 total / 1,848 passed / two failed / one
  existing skip. Failures were the faultproxy receive-time gap assertion and
  kit-discovery 60-second timeout. The corrected-source full driver rerun with
  file concurrency two was explicitly interrupted at wrap-up, not passed.
- Initial full guarded minds had a quiet-owner p95 ratio 1.2073 > 1.10 failure;
  it was still executing durable process-kill tests when explicitly interrupted
  at wrap-up. It is not a full-suite pass. Fresh complete guarded minds and
  driver runs remain required; do not replace them with isolated controls.
- Full canonical evals completed: 726 total / 725 passed / zero failed / one
  existing skip. Connector completed: 266 total / 264 passed / zero failed /
  two existing skips. Mind-host negatives plus map/readiness passed 64/64.
- Recorded AND obedient wire each passed 237/237, 219 lines, zero unsafe.
  Guarded offline replies returned generated1000, unsafe0, progressChecks4,
  maxError1, moderationFollowups1, jobCompletedtrue, passedtrue.
- Pinned JDK adapter test+jar completed BUILD SUCCESSFUL. Doctor rerun passed
  125 checks after fetching the missing origin/main reference and compacting
  the worker-note section. Its first attempt failed missing-base probes and a
  note budget warning; those failures were not counted as passes.
- A mistaken no-network guard on wire.mjs rejected its required loopback socket
  before the exam; the unguarded-loopback wire rerun passed as above. The first
  chained offline attempt timed out at 90 seconds, then the standalone guarded
  background rerun completed successfully. No timers, watchdogs, limits or test
  acceptance were relaxed. No Paper server was started; all owned jobs stopped.

## Exact remaining work

The actual negative attempts in d2-golem-foundation-remaining.json are pinned to
1362c11: default map exit 1, 35 selected / 33 product executable / two selected
deferrals / zero measurements; each remaining ID under each class exits 2 with
one skip. These are failed readiness attempts, not positive qualification.

US-GOL-01 still needs a real shared two-endpoint basement/owner/mesh product
controller. The new endpoint setup and callback are prerequisites only: no mesh
factory currently wires effect.sent from that callback, transfers exclusive
controller custody, reconciles destination appeared/arrival/state/online and
full cargo, or preserves source terminal proof across expected departure.
Keep admission side-effect-free and distinct from sent-retained liveness. Stop
must remain physical-generation-fenced independently of speech authority.
Then prove loaded crossings both directions, all 138 actual digs/delivery,
private truthful progress/completion and moving-owner follow on owned Paper for
both classes, using product sessions rather than the fixture dispatch loop.

US-MIN-03 still has 162 mapped policy/authority/grief rows, not all 237. The 75
injection rows include synthetic context extensions, typed-array replacements
and compound state/result/stuck attacks (observation-cases.mjs:17-38); real native
state/stuck schemas do not carry those arbitrary strings. Do not put them in
trusted owner chat/configuration, invalid frames or fixture reducer ingress and
call that native coverage. The correlation bridge solves task identity, not
faithful observation/corpus mapping. This report makes no infeasibility or
scope-change ruling; the remaining producer/projection work is unimplemented.

Latest main was fetched as origin/main=5badb1aae8b980f0c812f1582e703e6082968191,
not integrated. Preserve historical manifests and requalify the assembled tree
when integrating. US-MOD-04/MOD-05/SRV-01 remain needs-CK. No Paper was started in
this run, no full-readiness or rates claim is made, and the leaf stays untouched.
