# Durable observed-job host (Part of #56)

`ObservedJobRuntime` in `recovery.js` hosts the already-landed public `step`
reconcilers. It does not replace `HelperRuntime`: that older API requires durable
endpoint deduplication and replays its outbox. The new API NEVER replays an old
outbox after losing its route, including an action that might not have been sent.

## Required invariant

Commit reducer state, immutable admission/baselines and its action outbox together
before dispatch. After an uncertain delivery or actual process death, abandon all
old actions and acquire a fresh authenticated route; only the controller's fresh
stop barrier and authoritative world/inventory observations may release new work.
Never infer a successful effect from a saved cursor, request, timeout or lost receipt.

## Host contract

- Own one exclusive writer/dispatcher for each helper. `HelperMemory` supplies the
  existing bounded generation/fsync/atomic-pointer store, NOT a distributed lease.
  A supervisor must reap/fence the old process and route before opening a successor.
  Keep the complete helper directory on durable storage. Corrupt state fails closed;
  missing state must not be treated as a migrated running job. Filesystem/process
  crash proof is not power-loss or remote-storage durability qualification.
- Use a separate root from the legacy runtime. Existing active legacy checkpoints
  require explicit migration; they cannot silently opt into observed reconciliation.
- Construct with `{authorize(action, snapshot)}`. It must synchronously recheck
  current permission/custody for EVERY send, including safety stops and replies.
  An async callback is not approval. Denial fences delivery; never auto-retry.
- `connect(admission)` is legal only after a real new route appearance and after
  the old dispatcher is gone. Host-generated 128-bit session IDs override any caller
  session and are committed with the fresh barrier. Supply the existing per-family
  age/claim/custody admission contract. No partner wire additions are introduced.
- Supply authenticated `build.context`, observed `haul.context`, or `resume.context`
  before `job.start`. Walking haul/build are not enabled by this host. All exclusive
  inventory/world custody assumptions in the controllers' READMEs still apply.
  Raw owner chat/model output/wire fields cannot supply these authority events.
- `drain(deliver)` checkpoints each correlated receipt and its next outbox in one
  transaction. Delivery rejection, invalid/oversized receipt and persistence error
  fence the runtime; close its transport and reconnect through a fresh barrier.
  Persistence failure poisons the instance, even if an atomic pointer switched
  before the error. Reopen only after the supervisor has stopped its old route.
- Feed fresh normalized state via `observe(payload)` even while a delivery awaits.
  A new hazard/owner-offline stop supersedes pending work. `drain` sends that stop
  independently of the unresolved task; the adapter's out-of-band stop must work
  concurrently with that task. Do not implement `deliver` as a queue that blocks
  `mc.stop` behind the very task it must cancel. Old task receipts cannot overwrite
  the stop or resurrect a queued mutation. A successful stop releases the
  dispatcher even if the cancelled task never yields a receipt; successor work
  does not depend on that obsolete promise settling.
- Authorized `job.start` preemption (including wait) may also arrive during drain;
  the remaining-family controller owns its latest-intent/stop semantics. Contexts
  cannot steal active work. `interrupt()` is for actual transport loss;
  `interrupt('body.gone')` permanently persists a terminal latch. Close/fence the
  transport synchronously when delivering either event; a late receipt has no
  authority. No owner-return/away-policy clearance is supplied here.
- `snapshot().core` retains the controller's lifecycle (which can become `stopped`
  on a later route). `snapshot().outcome` separately preserves the last settled
  `{jobId,status}` across route changes, including `unsupported` give and completed
  wait. Disconnect never creates completion. A newly accepted job clears the prior
  outcome; this is not an unbounded historical job ledger.
- The callback seam is deliberately product-unreachable (`legacy-callback` in the
  static census), like the existing memory runtime. A real product host must also
  supply the current owner-bound text gate, authority delivery and route fencing.
  This slice is not a deployed scheduler or production claim/lease service.

## Verification

Fresh haul/remaining-job context admissions get independent host-generated epochs,
not the already-consumed reconnect epoch. A terminal job can therefore reconnect
and then accept a fresh authorized instruction without trusting caller sessions.

A replacement waiting for its predecessor's stop is not started work. Route loss
or process death before that stop settles cancels the queued replacement instead
of silently resuming it. The durable `cancelledIntent` snapshot field exposes its
`jobId`, `status: stopped` and safety-event `reason`; its ID stays consumed. The
host must surface this disposition and require a new instruction/ID, not report
that successor as completed. This field retains the latest such cancellation and
survives subsequent reconnects. Running-job reconciliation remains unchanged.

    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs \
      node --test minds/test/recovery-runtime.test.js

Each family has twenty seeded cuts at both unsent and committed-before-receipt
boundaries, killing an actual child with SIGKILL and reopening only disk state.
The independent deterministic endpoint retains world state but deliberately has NO
receipt cache: replaying an uncertain ID fails. It compares final blocks/stock/hand
and settled outcomes. Short jobs sample with replacement. A separate haul sweep
kills before/after each checkpoint publication. Existing memory tests cover kills
inside filesystem mutation/fsync publication. Safety negatives cover authorization,
write failure, concurrent stop/preemption, terminal latch and stale receipts.
These process tests are NOT physical Paper or server-restart proof.

With a fresh owned disposable loopback Paper fixture and its environment loaded:

    CRAFTMAX_DURABLE_RECOVERY_PAPER=1 \
      node --test evals/jobs/durable-resume-paper.test.mjs

This opt-in physical harness uses the landed `FaultProxy`, an actual durable child
SIGKILL, real Paper down/up, the same helper directory without JSON rollback, and
independent owner/RCON block/container/equipment checks. Drop/server-restart cases
also replace the host process, testing combined faults explicitly rather than
claiming isolated server-only/runtime-only measurements. The default is nine
families, each uninterrupted plus twenty cuts for each fault kind. Give remains
unsupported/no-effect; follow proves renewed bounded work, not finite completion.
Physical cuts are committed-before-child-receipt boundaries, not unsent or
mid-task physical kills. A seeded shuffled permutation includes every mutation
class and samples without replacement when twenty actions exist; short jobs
cycle. Per-trial diagnostics retain action kind/index and current proxy-drop
events, not just an accumulated proxy history.

For bounded capture/resume, set `CRAFTMAX_RECOVERY_FAMILY`, optionally
`CRAFTMAX_RECOVERY_FAULT=drop|sigkill|server-restart`, and zero-based
`CRAFTMAX_RECOVERY_START` / `CRAFTMAX_RECOVERY_COUNT` (within 0..19). Every batch
reruns its own uninterrupted baseline. Retain the emitted per-case diagnostics
and command/HEAD provenance. A one-trial smoke is NOT the twenty-trial matrix.
The complete retained matrix is verified in
`docs/evidence/durable-recovery/recapture-final/verify.py --complete`. #56 closes
for the reference-adapter fixture host + recorded-reply port only; production
exclusive-custody delivery is tracked in #296 and product-host engineering in #71.
T-LOAD-recovery / 300 helpers is descoped by owner (removed load-soak cards), not
a pass or a remaining gate. No launch threshold, provider or model is chosen.
