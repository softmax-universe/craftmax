# Click-only jobs (#59)

`initialMenuMemory(body, trustedContext)` / `menuStep(event, memory)` is an
opt-in pure JSON reducer. It wraps the landed core build/haul/mine and small-job
follow/wait reducers; it does not change their execution, receipts or safety
rules. No model is called, including when parameters are missing or haul faults.
Haul's empty-plan owner-help decision is authored locally: its proposed model
request is consumed inside the seam, not emitted to a port. The existing reducer
records that local empty-plan decision, clears model custody and reports help;
held-item evidence, failed-action bans and successful-stop receipt barrier remain
intact. External model replies are ignored. Only a later explicit click after
confirmed stop can admit another job; bans are never reset to force progress.
Tests/evals remain offline/recorded-reply only; no provider or model is chosen here.

Host-owned context:

    {owner, acts, claim: {min,max}, source?, destination?}

`acts` is this body's authenticated `body.appeared.capabilities.ops`, not the
connection-wide hello union. Claim and named-place bindings are authoritative
host inputs, not text extracted from a chest name. The fixed menu names the
configured source “materials” and destination “delivery chest”; absent bindings
hide dependent jobs. This seam does not discover or authorize those places.
Discard/reconcile memory on session, owner, claim, named-place or kit changes;
never silently reuse an old capability snapshot. No production claim feed or
runtime deployment is claimed.

Normalize authenticated `mc.clicked` / `menu.chosen` as:

    {kind, body, seq, payload: wire.params.data}

Pass all other core events/results using the existing normalized envelope.
Persist returned memory before sending effects. Map correlation IDs into
session-qualified wire IDs, serialize effects and feed terminal results back
with the original correlation ID. Never accept external `job.start` through
this seam. Body disappearance permanently disables the controller. After an
uncertain send, reconcile, don't recreate the initial memory and resend.

Only a successfully opened page accepts its exact owner/job/page choice.
Choices are consumed before dispatch; monotonically increasing authenticated
wire seq fences replay. The adapter remains the authority for window identity,
owner presence, single-use choice and its local Stop slot. Pending/running jobs
show status only, not an overlapping job. Stop needs no model/runtime.

Build selects shape -> size (3/4/5) -> material (oak planks/stone). The root
Build click uses the server's `menu.chosen.looking_at` and builds on top of that
block; later clicks cannot move the captured origin. Null ray or out-of-claim
shape returns to the menu. Clear uses the adapter's current single-use region
and configured delivery chest, never a model-created box. Missing region returns
to the menu. Haul uses the two configured places. All required acts, including
stop/reply/query/deposit safety paths, must be reported before a job is shown.
Optional acts do not substitute for missing required ones.

`labels.js` is the reviewed vocabulary for every title/label (including the
adapter-owned Stop). No world/owner strings enter it. Dynamic status uses fixed
ready/working/finished/needs-help labels. Core progress/replies are unchanged.

For mining, retain the existing `mine.README.md` host obligation: observe states
while an action is outstanding, prioritize stop, prune unsent ordinary actions
on hazard/stop, await its receipt and never count a late dig as new progress.
The synchronous reducer is not a concurrent transport executor.

Verification:

    node --test minds/test/menu.test.js
    node evals/stories/run.mjs --id US-OWN-08

The second needs disposable Paper (`demo/server.sh up`, then load its env) and
installed driver/minds/evals dependencies. Five actual owner clicks finish nine
floor cells with wire/client/RCON agreement, empty source/hand, zero dropped
items and zero model requests. `evals/out/menu-wire.jsonl` retains normalized
incoming events, outgoing actions and receipts, never the authenticated hello.
The full story runner on main includes this story; PR Paper smoke stays fast.
