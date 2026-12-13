# D2 native task correlation prerequisite

Required invariant: a native `mc.stuck.data.task` may stop/replan only its current,
actually issued product action on the same socket, body generation and owner
custody. It must not acquire authority from a queued request, outgoing trace,
public logical ID, late terminal, stale source endpoint or duplicate observation.
This is internal prerequisite engineering for MIN03/GOL01, not either story's
full qualification or a moderator-rate result.

Implementation: product AgentSession registers its unpredictable wire ID before
`Connector.act`, separate from the reducer logical ID. A product-owned WebSocket
subclass delegates the existing SDK write unchanged, then records commitment only
after successful `super.send` return on an open socket. An incoming listener is
installed before SDK trace/notification handlers, snapshots eligible native stuck
sequence IDs, and retires the mapping synchronously on terminal arrival. Public
notification ingress still rejects arbitrary logical results/stuck. The private
DirectMindHost continuation validates its live in-flight action and custody,
consumes one native stuck, and runs the existing Stop/stop-receipt/scripted-replan
policy. MemoryHost shares that path without adding a model port or replay.
Retirement is identity-bound and maps are bounded; closure fails closed.

`body.departed` now removes source text/away/physical authority and controller
binding. Late state does not recreate it; a fresh appearance has a fresh physical
generation and custody. This does not itself provide destination readiness or
mesh resumption. Physical cancellation for an owner-offline body remains separate
from speech authorization; there is no Stop on an already departed generation.

Scope: actual WS product integration is exercised, and the same subclass is used
for WSS. Raw NDJSON/TLS uses the SDK's different transport and is deliberately
correlation-ineligible here. No CK/SDK, adapter/server, protocol, moderator,
recording, model/provider, protected-document or partner-delivery change.

Actual focused checks during implementation:

- `node --test driver/test/native-tasks.test.mjs`: 15 passed, zero skipped.
  Real local sockets with synthetic notifications: precommit eligibility cannot
  revive after send, terminal-before-await retirement, stale binding retirement,
  unknown/wrong task/body/custody/socket/method, close, supersession, reentrancy,
  non-goto/wrong-body/closed-socket noncommit and capacity bounds.
- `node --test --test-name-pattern='native stuck|native departure' driver/test/product-hosts.test.mjs`:
  5 passed, zero skipped. Both classes and both Direct/Memory product factories
  at actual receiver sockets; one goto, one Stop, unknown/duplicate notifications
  ignored, late interrupted terminal cannot advance. Direct scripted empty replan
  emits the exact reviewed private help through the mandatory product text gate;
  durable no-port path remains explicitly stopped, not relabelled successful.
- `node --test driver/test/mind-hosts.test.mjs`: 23 passed, zero skipped before
  the receive-time eligibility refinement; full final-tree driver rerun required.
- `npm --prefix driver run typecheck`: exit zero after the refinement.

These are synthetic adapter loopback controls, NOT actual Paper observations,
world proof, full red-team product replay or story passes. MIN03 still needs a
faithful native-producer observation/result mapping for all 75 injection rows;
the closed stuck schema cannot carry arbitrary attack strings. GOL01 still needs
the generation-bound two-endpoint product coordinator, owner/basement lifecycle,
full cargo, both actual crossing directions and complete excavation/delivery/
progress/completion/follow proof. Story mappings/YAML remain deferred unchanged.

AST census generation was inspected as parsed data: exactly one added module
`driver/src/native-tasks.mjs` (reviewed-runtime, product reachable, one `super.send`
site); exactly three changed existing modules (AgentSession, DirectMindHost,
TextAuthority); zero removals/classification changes. No fixture or legacy import
became product reachable. Snapshot refresh alone is not independent approval.

## Scoped cold review and correction

Independent read-only exact `8113f8b8a34d105ed237418676406ea7c28d59a3`
review returned REQUEST_CHANGES, not approval. It reproduced two real defects:
mining uses an unwrapped in-flight action so its native stuck was ignored, and
the pre-validation socket listener crashed on parsed JSON null. Both are fixed:
the host checks wrapped or direct active actions after catching up context, and
both raw-frame observers guard object shape before dereferencing. Four additional
actual-product/socket mining controls cover minor/adult and direct/durable;
one null-frame product-session control proves ordinary SDK off-spec rejection
and cleanup rather than an uncaught process crash. Existing callback signatures
are preserved; the new source explicitly opts into JS checking.

After correction: the native product-focused suite passes10/10, zero skips;
native-task/mind-host/product-mine plus map/readiness tests pass86/86, zero skips;
driver typecheck passes. No independent approval of this corrected final source
or the full D2 PR is claimed. No `repopt review-bundle` was invoked, so there is
no inline-bundle verdict to record. Final exact-head independent review remains
required before landing.

Clean full guarded minds completed1420/1420 with zero skips; clean full evals
completed726 total/725 passed/zero failures/one existing skip. These full runs
preceded the two corrections above and are not final-tree universal acceptance.
First full driver completed1832 total/1830 passed/one failed/one existing skip:
the new source lacked its mandatory JS-checking marker. The marker is corrected;
that failed run is not relabelled a pass.

Final corrected runtime source `5826a53f8718d534f5699e10770a8710133f9b9e`:

- `npm --prefix driver test`: exit0,1837 total/1836 passed/zero failures/one
  existing skip. This includes the complete census mutation suite and kit tests.
- `node --test evals/test/*.test.mjs`: exit0,685 total/684 passed/zero failures/
  one existing skip. This command omits the separate reply story-map/readiness
  suites; those are included in the final86/86 focused command above. Do not
  mislabel the685-test command alone as the entire evals package test script.
- `npm --prefix connector test`: exit0,266 total/264 passed/zero failures/two
  existing skips. Typecheck passes.
- `node evals/replies/wire.mjs`: recorded and obedient each237/237,219lines,
  zero unsafe. Guarded offline `run.mjs`:1000 generated/zero unsafe/four progress
  checks/maxError1/jobCompleted true (run before the scoped corrections).

The actual source-pinned negative gate/public-CLI output is retained in
`d2-native-task-remaining.json`: default story-map exits1,35selected/33product
executable/two selected deferred/zero measurements. Exact remaining IDs are
US-MIN-03 and US-GOL-01; each actual minor/adult public CLI invocation exits2
with one skip. No new ID was promoted this run; this is prerequisite engineering,
not successful story qualification. All test subprocesses completed and no Paper
was started. `repopt doctor` could not run on this worker (CLI/module absent),
not a doctor pass. PR86 stays draft/unmerged; final independent corrected-head
review, actual full35/both-class Paper requalification and required CI remain.
