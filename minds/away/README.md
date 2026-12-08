# Reference build away policy and durable host (#57)

`initialAwayMemory(body)` / `awayStep(event, memory)` in `index.js` wrap the
landed typed build reducer without changing legacy core behavior. `AwayBuildRuntime`
in `runtime.js` composes it with the landed atomic observed-job dispatcher. This
is opt-in reference-fixture hosting, not a production scheduler/custody service.
No model is called or selected.

Independent standing chores: [deterministic upkeep](upkeep.README.md) is an opt-in
reference scheduler for idle helpers, separate from continuing an admitted build.
It never calls a model or grants new away/storage authority.

## Required invariant

After observed owner departure with away work off, emit zero actions. With the
setting on, continue the existing build but emit no private replies or model
requests offline. Never start a new offline job. Park cap/owner-away refusals
without banning the action or counting a build failure. A return emits one fixed
summary using verified cells, not a sent-action count or predicted cursor.
Uncertain effects must be reinspected, never replayed. A terminal body cannot
resume. Legacy/missing settings never grant offline work.

## Trusted host contract

- Inputs are host-normalized and authenticated, not raw model/chat/wire frames.
  Initialize before accepting work with `away.context {online, away_work}`;
  `away_work` is exactly `on|off`. Forward current `mc.state.owner` presence and
  setting thereafter. This slice accepts only typed `build` jobs, with the landed
  `build.context {createdAtMs, claimRevision}` recovery binding. It does not
  implement away behavior for haul/mine/walkers or permit a raw owner field to
  manufacture claim authority.
- Commit the returned memory and outbox together before sending. When `discard`
  is true, replace the outbox, synchronously fence obsolete dispatch promises,
  and ignore late receipts. In off mode the reference adapter already cancels
  its active task synchronously at logout; the reducer emits no extra stop while
  offline. On-mode stuck handling emits one independent `mc.stop`, never a chat
  escalation. The host must deliver this out-of-band and correlate it normally.
- `dropText: true` also removes previously queued replies/model requests even if
  they were generated online just before logout. Do not merely filter newly
  returned actions. Off-mode `discard` clears the entire queue even for a job
  whose completion reply was still unsent.
- Before EVERY send, recheck current route, policy, permissions and body ownership.
  A returned action is intent, not authorization or proof it was sent. If an
  owner update arrives between reduction and dispatch, process it and replace the
  queue before sending. Receipt IDs must be correlated by the host.
- `policy.parked` retains the reason and last verified count. It is not a failed
  job. Local parking uses the controller's existing disconnect invalidation, not
  a fabricated wire disconnection. No speculative item/block effects are added.
- On online return, deliver the emitted summary through the existing mandatory
  owner text gate and adapter moderation. Commit `summary.status: attempted`
  BEFORE dispatch; never retry after a lost receipt. A shown receipt changes the
  status to `shown`; refusal marks `not-shown`. This is at-most-once intent, not
  guaranteed delivery or the five-second physical acceptance proof.
- A parked build stays parked until the host supplies `away.resume` with CURRENT
  `{session,nowMs,maxAgeMs,claimRevision}`. Mint a fresh unique bounded session
  epoch; do not replay departure metadata. The existing strict build admission
  validation then emits a stop barrier and re-reads inventory/every cell before
  continuation. Changed/expired admission asks for confirmation instead of
  resuming. This local controller epoch is not an authenticated route appearance.
  Actual route loss still requires the separate fresh-route host contract.
- Supply exclusive custody per the landed recovery contract. This module does
  not provide production custody (#296), text authority, durable storage or route
  authority. It is not imported by any product send path. A product host must
  compose those, not relabel fixture callbacks as production authorization.

## Verification and remaining work

    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs \
      node --test minds/test/away.test.js

The deterministic endpoint intentionally has no receipt cache. Thirteen tests use
the actual build reducer and check eight unique placements, cap after three
verified cells, no offline text/model, zero off-mode emissions, stale receipts,
return admission, stuck stop, terminal removal and at-most-once summaries.
This command alone is offline proof, not Paper effects or a clock measurement.

## Durable reference host

Construct `new AwayBuildRuntime(root, body, {authorize})` with one exclusive writer
and a separate root from legacy/observed checkpoints. Existing jobs require explicit
migration; no legacy outbox is silently opted into away behavior. Call
`connect(currentAdmission, {online, away_work})` only after an authenticated fresh
route and after fencing/reaping its predecessor. The host mints session epochs.
`observe(state)` and correlated `mc.stuck` may arrive during `drain(deliver)`.
Other input is restricted to build context, typed build start, tick and explicit
`away.resume` with current admission. Receipts enter only via delivery continuations.

Memory, policy, attempted-summary identity and outbox commit together. Off-mode
discard wakes an obsolete unresolved delivery without trusting its late receipt.
On-mode stuck Stop and return summaries dispatch independently of an unresolved
task, so a lost task result cannot hold the summary hostage. Dropping a queued
summary does not wake an unrelated task with an invented receipt. A completed
away outcome survives route changes. Restart abandons ALL old outbox entries,
including an unsent summary: attempted means at-most-once, never an automatic retry.

The synchronous authorize callback is checked before every invocation and can only
restrict the current policy. `deliver` MUST recheck at its actual last hop after
any asynchronous pacing/text-gate wait. Replies MUST use the existing shared-owner
`OwnerTextGate` and actual adapter moderation. Callback invocation is not delivery
evidence. Fixed reason/count templates are reviewed; arbitrary prose/model answers
cannot gain template permission. Fixture claim literals and local file exclusivity
are not production world custody (#296), nor product route/text integration (#71).
The AST census independently forbids product imports of this callback host.

    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs \
      node --test minds/test/away-runtime.test.js

Thirteen runtime tests include actual child SIGKILL before a summary receipt,
independent stuck Stop/return summary, uncertain late receipts, cap normalization,
policy revocation and changed/expired return admission. The shared base recovery
suite continues exercising its real process fault matrix.

## Physical acceptance

With a fresh owned loopback server and its environment loaded, use the bounded
TEST profile `CRAFTMAX_AWAY_ACTIONS=20` (default reference minutes15) at server up:

    CRAFTMAX_AWAY_PAPER=1 node --test evals/jobs/away-paper.test.mjs
    node evals/stories/run.mjs --id US-OWN-17
    node evals/stories/run.mjs --id US-OWN-17 --data-class adult

The first checks off/on/cap with an independent player remaining online, actual
wire owner presence, real owner return/messages, block packets, chest windows,
equipment and RCON. On completes two cells in17 offline actions; cap parks an
eight-cell build at two verified cells after20 admissions plus one refused attempt.
Off emits zero actions during the measured offline hold. All initial12 items are
conserved; one exact summary is observed within5s from the FIRST online wire state,
including time spent joining the owner client. The CLI story uses the same on-mode
collector with the caller's normal reference cap. Both-class evidence and original
failed vocabulary capture are retained in `docs/evidence/away-mode/`.
