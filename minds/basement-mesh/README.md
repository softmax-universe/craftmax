# Basement mesh continuation (leaf C)

This opt-in pure hub seam composes the recorded owner reducer. The integrated
reference exam completes T-JOB-golem; it is not a production host or production delivery.

The hard part is retaining reconciled excavation/cargo while invalidating every
old endpoint effect, without treating uncertain mutation as completed work.

Host contract

- Construct `initialMemory(body, owner, context, policy, {run,source,endpoints})`.
  The original owner context/policy contract still applies. `endpoints` maps
  exactly two authenticated server IDs to fresh, unique connection epochs; `run`
  is a fresh unique host-run ID, at most 64 characters. Persist the entire memory.
  A reconnect or lost memory is NOT permission to replay/resume this job.
- Feed `{server,session,event}` using the actual producing endpoint/connection.
  Normalize addressed heard events using the original owner's `heard` function.
  ALL normalized wire notifications (lifecycle, state, stuck and owner heard)
  carry `seq` from the validated notification's actual per-connection sequence. Never invent a lifecycle sequence or infer
  arrival from state/appearance. Cross-endpoint delivery order is unrestricted.
- Outputs are `{server,session,action}`. Resolve that exact pinned endpoint, not
  the latest mutable body route. Immediately before sending, recheck
  `dispatchable(effect,memory)`, persist/feed `effect.sent` with the exact effect
  as payload on that endpoint binding, then send ONCE. A failed/uncertain send
  aborts the host and must never be retried or marked successful.
- Model requests go only through the existing recorded model port. Preserve
  their routed correlation IDs on returned replies. No provider/model selection,
  live inference, model-supplied coordinates/actions or synthesized replies.
- Owner text still goes through one durable `OwnerReplyGate` root. The wrapper
  conservatively bans already-sent but unreceipted text at a crossing/revocation;
  neither a lost moderation-drop receipt nor a new route permits repeating it.
- Resume is deliberately narrow: a SENT `mc.goto` while the underground executor
  is in its reconciled `move` phase, with no stop barrier. A correlated
  `cancelled/crossing` terminal, source departure naming the peer, destination
  arrival naming itself, fresh positive destination owner state and trusted
  `mesh.ready {context,policy}` are ALL required. The latter is host-only: verify
  the actual destination body identity, owner, capabilities, claim/profile and
  current policy from authenticated state/configuration, never caller chat.
  Context/policy must remain exactly equal to the admitted values.
- Destination initially reports owner offline while the vanilla proxy connection
  follows the helper. That state pauses; it does not authorize away work. No
  probe/effect is emitted before fresh positive presence plus readiness. Later
  absence after readiness, policy/context revocation, correlated stuck, kill or
  closure fails permanently. Source absence during the expected migration does
  not grant destination presence. Owners can stop during transit without a model.
- The hub then sends a NEW destination full-inventory query and requires exact
  equality with the last reconciled cargo (item counts AND stack layout). JSON
  object key order is ignored across independently randomized JVM maps; array
  order and every field/value remain exact (extra fields are not discarded). Only
  then is the interrupted movement reissued under a NEW hub correlation ID.
  Old-source receipts, queued effects and duplicate lifecycle events cannot
  advance it. Eight crossings and 64 outstanding effects are hard caps.
- Uncertain digs/stores/haul crossings do not resume. Failures fence all queued
  work and issue one cancellation barrier to each pinned endpoint. Failed
  barriers remain retained; no automatic retry or recovery is claimed.

Verification

    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test minds/test/basement-mesh.test.js minds/test/basement-owner.test.js minds/test/basement.test.js
    CRAFTMAX_BASEMENT_MESH_PAPER=1 JAVA_TOOL_OPTIONS=-XX:ActiveProcessorCount=2 PAPER_XMX=1G node --test evals/jobs/basement-mesh-paper.test.mjs

The latter owns a disposable loopback two-Paper/Velocity mesh (or accepts an
explicitly prepared manifest), actual owner chat and one recorded grounding,
actual golem departure/arrival, proxy owner migration, full inventory check,
fresh destination movement, stale-source read/write refusal and terminal replay.
It is a PARTIAL movement qualification and intentionally stops before digging.
It does not grade the completed underground world/inventory or final follow.

The integrated reference exam is `node evals/jobs/run.mjs --only golem`: actual
split underground excavation/access/escape, loaded full-cargo handoffs, complete
staging/haul, private progress and moving-owner return-follow. It owns fresh
servers and uses explicitly separate single-use native shadow continuity, not
runtime RCON excavation (`adapter/fixture-terrain.md`). The integrated reference exam
passes all four cases; [actual summary](../../docs/evidence/golem-candidate.json).
Each replica matches an independent 3328-cell oracle; shadow applications never
count as digs or items. A/B's original claim/stop/model-cancellation gates also
remain required. Main/scheduled `paper-golem` is separate from fast PR smoke.

Landing still requires fresh exact-head independent cold approval, hosted CI,
resolved review threads and pinned squash. Native/offline tests alone never
replace the physical integrated exam.
