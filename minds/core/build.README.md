# Typed build controller (#51)

The public `initialMemory(body)` / `step(event, memory)` in `index.js` routes
`job.start` with `kind: "build"`. It is synchronous JSON-in/JSON-out; no world,
clock, network, model or provider is accessed inside a step.

Two parameter forms (no extra fields):

```json
{"source":{"x":-6,"y":78,"z":7},"shape":"floor","origin":{"x":0,"y":78,"z":0},"size":{"width":3,"depth":3},"block":"minecraft:oak_planks"}
```

```json
{"source":{"x":-6,"y":78,"z":7},"placements":[{"x":0,"y":78,"z":0,"block":"minecraft:oak_planks"}]}
```

`floor` has width/depth, `wall` width/height (extends +x, single z), `pillar`
height, and `hut` width/depth/height (a closed hollow shell including floor and
roof, no door or oriented items). Dimensions are positive integers <=32; huts
need >=3 in each dimension. Every design has 1–4096 unique cells. Coordinates
are bounded; the source cannot also be a placement. The plain-block palette
matches the reference adapter, not a claim about the host server's eventual item policy.

Cells start bottom-up/nearest-first. Fresh `nearest_blocks` evidence selects a
supported frontier if the nearest cell lacks a visible solid neighbour. If no
frontier is observed, the controller inspects other pending cells once before
asking for help; it never emits a known unsupported placement. The adapter still
rechecks support, claim, reach, occupancy and permission atomically. An omitted
observation is not an air proof and never authorizes digging. Correct observed
cells are skipped; a conflicting visible block stops the job, never replaced.
By default flights use high waypoints above the design, then approach the
destination or source. Walking hosts MUST supply the trusted capability context
in [team.README.md](team.README.md); walking approaches and support-frontier
changes stay on the initial ground plane and outside all reserved design columns.
The team coordinator keeps its flyer in a central descent corridor instead of
lowering into a walking teammate's edge column. Neither route grants pathfinding or permission
authority. Existing support
has a separate conservative classifier: placement materials plus known solid
terrain (including bedrock, sandstone and obsidian), not just the construction
palette. Unknown/non-solid blocks are not inferred to support a placement and
can need owner help; `mc.place` remains the atomic authority.

Observed preconditions (occupied initial hand/destination or no supported
frontier) stop safely without banning the successful observation query. After
owner intervention and a successful stop receipt, a new job can re-observe.
Actual failed actions and malformed receipts retain their semantic bans.

Only required `mc.query`, `mc.goto`, `mc.view_container`, `mc.take`, `mc.store`,
`mc.place`, `mc.stop`, `mc.reply` are used. One stack is loaded at a time, receipts
must report exact count/held/change evidence, and leftover stock is returned to
the source. An occupied initial hand requests help without discarding anything.
Completion/progress is `completed.length / placements.length`, with separate
`placed` and `skipped` counts. This is confirmed progress, not a queued-action
count. Repeating a design under a new job ID re-observes and skips correct cells.

## Material wait and host contract

The host maps normalized action IDs to real wire receipts as in `README.md`.
A successful empty material view enters `waiting-material`; a missing container
or take returning `no_item`/`not_a_container`/`target_changed` first requires a
successful `mc.stop` barrier. Exactly one shortage line per job names the item
and remaining count. A host timer feeds `{kind:"job.tick", body}` while waiting
(e.g. once per second); each tick obtains a new source approach and view. Only
fresh available material evidence permits another take. This is an expected
material wait, not an unexpected-failure retry. Unexpected failures are banned
semantically across jobs and require owner help. A failed stop remains latched;
duplicate, stale and other-body receipts cannot advance it. No new instruction
is needed after restocking. Waiting builds still own their slot and reject other
job starts. Body disappearance (`body.gone`) still stops permanently. Opt-in build reconnect
reconciliation is documented in [build-resume.README.md](build-resume.README.md);
the production/durable host and complete #56 job/fault matrix remain separate.
The strict `build.context` access payload (`moves`, claim, pose, reservations)
and the strict reconnect age/claim payload (`createdAtMs`, `claimRevision`) are
stored separately; either can be supplied first before admission. An active job
cannot rewrite either. Reconnect reconciliation remains aerial-only: a walker
first stops and asks for confirmation, since its old ground pose/access map is
not fresh admission evidence. Multiple observed recovery stacks also stop for
help rather than unloading one while forgetting the others.

This ships typed required-act execution, not chat/menu grounding, player-saved
designs, optional `fill_area`/`blueprint` specialization, or launch work-rate
clearance. The 200-cell roof check enforces the separate [build engineering
regression budget](../../docs/ideas/skill-build.md#build-engineering-regression-budget):
200/200 placed, zero rejected/duplicate placements, <=90000ms and >=130 blocks/min.
It prints `engineering_budget=PASS` only after these assertions. David's launch
work-rate gate remains unset; #36's scripted benchmark is not this comparator.

## Surveyed sites, default sizes and roads

[build-survey.README.md](build-survey.README.md) defines the opt-in job-bound
visible-cell survey contract, full-volume site selection, finite default-size
announcement/receipt barrier, stepped pyramids and additive grade-aware roads.
The explicit-size/explicit-origin and block-list APIs above are unchanged.

## Verification

- Offline: `node --test minds/test/build*.test.js`; full guarded suite:
  `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test`.
- With disposable Paper running and `demo/server.sh env` loaded:
  `node evals/jobs/run.mjs --only build-shape`, `--only build-roof`,
  `--only build-restock`, or `npm --prefix driver run conformance -- --suite build`.
  Every helper mutation comes from public core `step`; RCON only arranges and
  asserts fixtures. The default conformance manifest and dedicated demo build
  shard include the suite. Roof is a 200-cell block list within the reference's
  16x16 claim; a 20x10 rectangle would be outside that claim, not a legitimate
  test. No server speed, claim rule or assertion is weakened.
