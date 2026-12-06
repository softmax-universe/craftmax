# Build state reconciliation (first slice of #56)

Only typed builds opt into this seam. Mine, haul, small jobs and the full
`T-MIND-resume` / `T-LOAD-recovery` acceptance remain open. This is a pure reducer,
not a durable runtime, production Connector, owner-away policy or production adapter.

## Trusted host inputs

Before `job.start`, supply `build.context` for the same body:

    {createdAtMs: 100, claimRevision: "owner-world-claim-revision"}

`createdAtMs` is the original admission time, not the reconnect time. The opaque
revision must bind the authoritative owner, world and claim generation. The
current wire does NOT supply claim revisions; a production host must obtain one
from authoritative admission, never owner text, model output or a guessed chunk.
The job copies this binding once. Context refresh cannot rewrite a live job.
Legacy jobs without a binding ask rather than silently continue.

After losing a transport, deliver host-normalized `transport.disconnected`.
`body.gone` is NOT a disconnect: killed/removed/died/switched_off permanently
fence this controller, including after a later appearance. Preserve that latch
in checkpoints. Never restore an earlier snapshot to erase a known terminal event.

After authenticating a fresh route and receiving the same body's real
`body.appeared`, normalize it with host-owned recovery admission:

    {session: "fresh-host-route-uuid", nowMs: 200, maxAgeMs: 1000,
     claimRevision: "owner-world-claim-revision"}

These are normalized internal event payloads, NOT additions to the wire schema.
`session` is 1–32 ASCII letters/digits/underscore/hyphen, fresh for every route or
runtime incarnation (for example 128-bit random hex), even after rolling back a
checkpoint's sequence counter. With a 72-character wire body ID and a 16-digit
safe sequence, the complete action ID still fits the wire's 128-character cap.
Every new build action ID includes it. Do not reuse sessions; at 128 recorded
sessions this controller fails closed rather than evicting old session fences.
The host must fence events by current transport generation before reducer input.
Wrong-body and stale correlation IDs are ignored. Malformed recovery context
holds all ordinary events until valid admission; no clock/network I/O runs in step.

## Barrier, fresh evidence and accounting

On valid appearance of an interrupted running/material-waiting build:

1. Discard EVERY unsent old action at the host and stop any old dispatch worker.
   Never replay an uncertain mutation from the durable outbox on a new route.
2. The reducer emits only a new `mc.stop`. It waits for exactly `done/stopped` on
   that new ID. Failures, old receipts, ticks and replacement jobs do not release
   it. Receipt ordering alone is not a physical cancellation proof; `mc.stop`'s
   adapter implementation remains authoritative.
3. If age exceeds configured `maxAgeMs`, the clock moved backwards, or the bound
   claim changed/is missing, stop then ask once. No physical work continues. Owner
   intervention requires a fresh instruction and fresh authoritative context.
4. On authorized stop, discard ALL completed-cell, target, held-item and phase
   predictions; query the current inventory. Matching construction material is
   returned to the original source before any new take. Unrelated held items are
   preserved for help. Source disappearance/fullness fails closed as before.
5. Reinspect every placement via the ordinary build controller. Currently correct
   cells are skipped; removed cells are rebuilt. Conflicting blocks, unsupported
   fronts and malformed evidence still stop. Never dig a conflicting destination.

`placed` and `skipped` count the current reconciliation pass only, not historical
work. Their sum at completion equals the design's verified cells; do not use
these as lifetime delivered-item counters. An uncertain receipt is never credited.
Returning current hand stock to source can create a second take, but not a double
transfer: conservation is observed across source + world + hand + dropped items.
Semantic bans, seen job IDs and stop/terminal fences are never cleared to recover.

The host must checkpoint accepted job intent/binding and new session metadata
before dispatch, retain terminal events outside any rollback, and enforce current
presence/permission/kill policy. This slice does not supply that durable host or
claim/away wiring. Restoring active reducer JSON in tests is not a runtime-kill
proof. Build recovery deliberately does not revive failed/needs-help/done jobs.

## Verification

    node --test minds/test/build-resume.test.js
    CRAFTMAX_BUILD_RESUME_PAPER=1 node --test evals/jobs/build-resume-paper.test.mjs

The offline suite uses twenty pinned seeded action boundaries with both committed
and uncommitted uncertain outcomes (forty cases), frozen/double-executed steps,
world-change/conservation checks and safety negative controls. It is not a real
transport or process restart matrix.

The Paper check uses ordinary public `step` actions through the existing fault
proxy. Four cases compare an uninterrupted floor with lost committed take/place
results and a real owned server restart after a lost place result. Each requires
eight unique physical placement attempts, exact owner/RCON world+halo agreement,
four remaining source items, empty hand and no drops (12 initial = 8 + 4).
It restores a pre-result JSON checkpoint; no SIGKILL/durable-host claim is made.
Run only on an owned disposable server with `demo/server.sh env` loaded. CI runs
this heavy proof on the build shard, never the fast PR smoke. No model requests
or provider/model selection are needed.
