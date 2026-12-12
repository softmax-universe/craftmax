# Whole-area clear jobs

`mc_clear` is a CraftMax connector controller, not a new server operation or a
Minecraft-specific harness feature. It accepts one bounded inclusive region,
preserved floor and exact block allowlist. The native `mc.clear_area` optional
capability must be enabled; `mc.stop` and `mc.query` must also be advertised.
Admission also requires a current authenticated `owner.stop_epoch`; older adapters
without it refuse `stop_epoch_required` instead of starting uncancellable work.

## Required invariants

- A start acknowledgment is not completion. Poll `mc_clear_status` with the
  returned `job_id`. `cells_done / total` counts confirmed removals plus positive
  native `already_air` / `filtered` observations, not elapsed time. `removed` is
  receipt-confirmed mutation, not every air cell found after recovery. Refused
  and uncertain cells stay pending. Evidence is paginated in groups of 64.
- Regions contain at most 32768 cells ABOVE `floor`; the floor and unlisted
  block types are never excavated. Current claim/reach/visibility, protection,
  break time and endpoint budgets are checked by the ordinary native executor.
  Native filtering and all non-air block identities still require the observation
  authorization gate. The server may fast-skip air before approach only after
  height, current claim, loaded-chunk and owner-policy checks; this boolean no-op
  probe never loads a chunk or authorizes a dig. Air discovered mid-approach cancels
  that flight. Sparse query omissions never establish emptiness.
- Layers run top-down, beginning at the column nearest the fresh observed helper
  position. Within the first layer the next remaining nearest column is chosen
  deterministically (x,z ties); each later layer recomputes nearest-first
  from the previous layer endpoint to avoid a return flight. Jobs above 96 cells
  group up to 32 contiguous same-layer cells per native child only with live
  `capabilities.creative === true`; survival/unknown modes retain eight-cell
  batches to preserve the child break-time budget (small jobs remain single-cell). These are exact straight strips, never bounding boxes over holes
  or inferred air from sparse scans. Each cell is matched by position
  to exactly one entry in its receipt; duplicate/foreign/missing entries fail closed.
- The controller owns its body. Other bridge actions refuse busy, except
  `mc_stop`. Stop and whole-job expiry fence continuation immediately and dispatch
  a reserved native Stop independently of held child receipts. Only confirmed
  Stop releases ownership. Failed Stops allow at most eight fresh attempts.
  Native owner-menu Stop emits `body.stopped` before cancellation receipts, so
  it fences even between children. Its body-incarnation epoch survives socket
  loss: a changed/missing epoch on fresh appearance cancels, never resumes.
  Idle `task:null` alone is not a Stop. A fresh job binds the current epoch.
- Adapter transport loss suspends the job. A fresh route must confirm a new Stop
  before current-world reconciliation. Confirmed cells are not replayed; an
  unknown cell is inspected/cleared afresh by the protected native executor with
  a NEW ID and the original filter. Old IDs, queued children and late receipts
  never run again or add progress. Omitted sparse scan cells are never called air.
  This is in-memory transport recovery, not durable process/SIGKILL recovery.
- Owner-offline, changed owner, terminal `body.gone`, bridge presence replacement
  or bridge shutdown cancel rather than resume. The absolute 1..3600s deadline
  includes outages. At most 128 job IDs are retained without eviction.

## Usage

    act mc_clear {body, min:{x,y,z}, max:{x,y,z}, floor, blocks:["minecraft:dirt"], deadline_s:3600}
    pull mc_clear_status {body, job_id, cursor:0}
    act mc_stop {body, args:{}}

The CraftMax hello guide teaches this one-job path rather than asking a model to
invent hundreds of 96-cell calls. Ambiguous region, floor or filter still needs
owner clarification; there is no regex intent router or live model dependency.

## Qualification

Offline:

    npm --prefix driver ci
    npm --prefix connector ci
    node --test connector/test/area-clear*.test.mjs connector/test/aide2.test.mjs

Owned disposable Paper (no live model): enable `CRAFTMAX_CLEAR_AREA=true`,
`CRAFTMAX_CREATIVE_HELPER=true` and `CRAFTMAX_CLAIM_RADIUS=16` when starting `demo/server.sh`, load its environment,
then run `node --test connector/paper/area-clear.test.mjs`. `demo/server.sh` writes
claim radius 8 (the 16x16 plot); the adapter's own default is the whole world.
A larger region is not permission to exceed a smaller configured claim.

The physical test explicitly uses creative helpers (not survival stock capacity
acceptance). Survival Allays stop honestly when their single stack fills; there
is no implicit unload/discard. The 20x10x20 region contains dirt structures and stone
landmarks, real socket reconnect, an independent owner-packet scan and final
RCON no-remaining-dirt check, then cancels a fresh solid patch during execution.
The native break-time multiplier is not reduced. A same-server 100-dirt-cell
benchmark compares single-cell dispatch with bounded strips, resetting the
fixture/start pose between runs. Rates count actual changed blocks, not air
cells. Main/scheduled `area-clear.yml` retains the TAP; fast PR smoke stays small.
