# Retained-goal custody controls (reference host)

`CustodiedJobRuntime` extends `ObservedJobRuntime`; it does not change the legacy
`HelperRuntime` replay contract. `connector/reference/job-custody.mjs` supplies a
route-bound owner API. These callback seams remain product-unreachable until a
host supplies the exclusive custody/text/dispatcher prerequisites from #296.

## Required invariants

- One exclusive writer/dispatcher per helper directory. Reap/fence the previous
  process and transport before reopening. The store is not a distributed lease.
- Persist admission, fixed goal/baselines, reducer state and outbox before effects.
  Persistence errors poison the host. Never replay an uncertain outbox.
- `snapshot().custody.status` is the public lifecycle: `active`, `interrupted`,
  `reconciling`, `paused`, `blocked`, `cancelled`, `done`, `unsupported` (or `idle`
  without a goal). The family reducer's internal status is not this lifecycle.
- Restart/route loss is `interrupted`, not `failed`. Reconnect and explicit resume
  wait for a newer authenticated normalized state with helper position and owner
  online status. Saved observations and obsolete receipts cannot satisfy it.
  Existing family reconcilers then stop, query current inventory/world/container
  state and compare against immutable baselines before remaining work. A receipt
  is not a progress counter; uncertain committed effects are observed, not retried.
- Pause persists and independently sends `mc.stop`, retaining goal, baseline,
  holdings ledger, bans and consumed IDs. No dependency on an unresolved task's
  receipt. Stop failure never permits resume. Paused state survives reopen.
- Cancel retains the ledger but is not resumable. Epoch advances before controls
  dispatch; grounded model completions captured in an earlier epoch are dropped.
  After confirmed stop, a new authorized context and distinct job ID may replace
  the cancelled goal. Consumed IDs remain fenced, including after reconnect.
  Body removal remains terminal. Never resurrect work from a delayed reply.
- Status and stock questions use dedicated read paths, never job admission,
  `accept()` or `drain()`. Returned facts are detached; stock receipts do not feed
  the active/paused job reducer. Blocked work retains its original goal and a
  closed reason code (`missing_material` or `reconciliation_required`).

## Suggested host mechanism

Construct `JobCustody({connector, root, body, context, authorize})` after supervisor
retirement. `context(body)` supplies current authenticated `{owner, admission}`;
`authorize(action, snapshot)` synchronously approves every send. Admission uses
the existing per-family age/claim/exclusive-custody revision contracts, not wire
or model-selected authority. Call `connect()` only after actual route appearance.

Use `admit(owner, contextEvent, typedJob)` for trusted typed goals, or
`admitGrounded(owner, asyncGrounder, contextEvent)` to capture the epoch before a
host-validated grounding request. The grounder returns a typed job, not acts.
Route read-only questions to `status(owner)` / `stock(owner)` instead. Supply
`readStock(body)` as a trusted synchronous, side-effect-free reader of an already
observed inventory projection, including its freshness/availability. Without that
reader, stock reports unavailable; it never invents current inventory. Do not
issue an on-demand adapter query from the reader: Paper also publishes `mc.state`
after query results, so merely detaching the receipt does not isolate scheduling.
Background observation acquisition belongs to the host's ordinary observation
path, independent of owner questions. Stock never triggers it or suppresses safety
notifications. These APIs return facts, not privileged owner text. No new natural-language parser or menu
buttons are installed by this reference API.

`pause(owner)` / `cancel(owner)` may run during `drain()`: the stop is independent.
If not draining, drain the committed stop promptly. After its receipt,
`resume(owner)` commits a fresh stop to request normalized `mc.state` even from a
stationary adapter; drain that stop promptly. No ordinary work is released until
the newer observation permits reconciliation. The stock API is deliberately NOT a resume
witness. Only Connector's explicitly local `paced` refusal proves nothing was
sent: default delivery waits boundedly for admission (10 seconds). It never retries
a network attempt, adapter refusal or uncertain transport result. Default delivery
uses Connector's mandatory text gate; a custom delivery callback must enforce its
supplied final admission fence and the
current owner-bound text provenance contract. It must never queue stops behind
ordinary work. The Connector reserves at most one pending stop per body in
addition to ordinary admission slots; schema/capability/route checks still apply.
An adapter refusal or protocol error on that stop retires the transport rather
than leaving the prior task live. No uncertain stop is replayed; fresh route and
observed reconciliation are required before ordinary work can resume.

`Connector.act` admission may return `true` for a one-shot check, or a final
predicate for retained custody. The preparation hook can reenter controls; the
returned predicate must be callback-free and restrictive only. Connector evaluates
it after text-context lookups and pacing clocks, immediately before send custody.
Custom delivery must prepare the fence and evaluate its returned predicate just
before effects too. A superseded preparation returns `false`, never a send grant.

Settled blocked goals retain their disposition/reason through text delivery or
route loss. Reconnect confirms a new stop without auto-releasing the blocked goal;
an explicit resume rechecks its prerequisites from a newly requested observation.

## Evidence boundary

`node --test minds/test/job-custody.test.js connector/test/job-custody.test.mjs`
proves pure control transitions, disk reopen, real deterministic endpoint effects
with lost receipts, retained goals across six families, late model fencing,
read isolation and loopback Connector observed-stock/stop/final-admission behavior. This is
not a new Paper restart matrix, native kill, deployed UI, production custody,
power-loss or fleet-scale qualification. See `recovery.README.md` for the separate
existing #56 evidence and host contract.
