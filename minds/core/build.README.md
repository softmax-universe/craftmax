# Typed build controller (#51)

The public `initialMemory(body)` / `step(event, memory)` in `index.js` routes
`job.start` with `kind: "build"`. It is synchronous JSON-in/JSON-out; no world,
clock, network, model or provider is accessed inside a step.

Two parameter forms (no extra fields). Trusted host build.context may include a
boolean creative field, derived from the live body capability. Only literal true
allows source omission (or internal null); creative uses no chest actions and
requires placement receipts to preserve the initially observed hand (empty or
preexisting stack) unchanged. Survival still requires a source chest.
Both modes preserve support, navigation and exact changed-cell verification:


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

The canonical table is [build-palette.json](build-palette.json), exposed as frozen
`BUILD_BLOCKS`, `BUILD_PALETTE` (resource ID → `[r,g,b]`) and `buildBlock` from
[build-palette.js](build-palette.js). It contains all 16 wool, concrete and
terracotta colours, common planks and full-cube stone variants, plus the original
12 materials. Logs/wood, pillars, slabs, stairs, gravity blocks and block entities
are not added: they need a separate state/orientation contract. Existing adapter
forestry log/sapling operations and its original dig subset remain unchanged;
construction membership does not grant new digging/loot policy.

Gradle packages that exact JSON as `/build-palette.json`; `BuildPaletteTest`
compares resource bytes to the minds source and exercises survival stock checks
for every entry. Wire `mc.place.block` remains a generic resource ID, not an enum:
the adapter's rule/stock/claim/reach checks are still authoritative.

RGB values are rounded sRGB byte texture averages from pinned vanilla 1.21.8,
alpha-weighted within each of six equally weighted base faces, without biome
tint/overlay, lighting or resource packs. They are deterministic matching hints,
not rendered-world colour promises (notably grass/glass). To regenerate, install
Python Pillow and run `python3 scripts/build_palette.py /path/to/client.jar`;
the script verifies the Mojang client SHA-1 recorded in the data and never
fetches assets. Only derived averages, not vanilla texture assets, are stored.


Cells start bottom-up, snaking each layer from the corner nearest the previous
cell (initially the material source), with nearest-neighbor selection at sparse
gaps. Fresh `nearest_blocks` evidence selects a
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

Observed preconditions (occupied initial survival hand/destination or no supported
frontier) stop safely without banning the successful observation query. After
owner intervention and a successful stop receipt, a new job can re-observe.
Actual failed actions and malformed receipts retain their semantic bans.

Only required `mc.query`, `mc.goto`, `mc.view_container`, `mc.take`, `mc.store`,
`mc.place`, `mc.stop`, `mc.reply` are used. One stack is loaded at a time, receipts
must report exact count/held/change evidence, and leftover stock is returned to
the source in survival. An occupied initial survival hand requests help without
discarding anything. Creative leaves preexisting held items untouched, including
at completion, and never unloads them into a source chest.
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

## Snapshot preflight (#127)

`build-plan.js` shares the executor's conservative support classifier and CB-1 /
typed-build material projection. It is pure: no clock, scans, network or actions.
`preflightBuild(params, snapshots)` expands the ordinary build params. Snapshots:

```js
{design:{revision:'design-1',origin:{x:0,y:78,z:0}},
 survey:{revision:'survey-1',fresh:true,cells:[{x:0,y:78,z:0,block:'minecraft:air'}]},
 claim:{revision:'claim-1',fresh:true},
 stock:{revision:'stock-1',fresh:true,items:[{item:'minecraft:stone',count:12}]}}
```

This abbreviated survey is incomplete: complete support evidence requires every
target and outside face neighbour, explicitly observed and conservatively
classified. Missing/stale/unclassified survey data stays `draft`, not air, support
or unsupported proof. No stock snapshot means unknown stock, never an implicit
scan. The trusted host owns freshness and revisions; `fresh` is supplied evidence,
not a timestamp the pure reducer can authenticate. A complete report binds design
revision/origin, source, exact expanded cells and survey/claim/stock revisions.

`simulateOrder` returns a geometric support witness (`orderKind: geometric-support`),
not the runtime schedule: held-material batching, fresh observations and routes
can change actual order. Reachability always remains `unavailable`; even a
`supported` report is not ready/permission/approval or execution authority.
Explicit cave/void-air destinations are conflicts, matching controller occupancy.
`validateSupport` returns every proven unsupported cell, not only its root.

`billOfMaterials` separates desired `needs`, `alreadyCorrect`, `remaining`,
`fromStock`, `missing`, `stockKnown` and `unknownCells`; unknown stock gives null
stock/shortage counts. No clearing or dig credit. `verifyBuild` separates total,
correct, missing, wrong, unknown and percent correct; absent/stale observations
are unknown, never missing/correct.

For plain builds the trusted host may supply `job.start.payload.preflight` as
`{report,current}`; for CB-3 it may return `lease.preflight` from the approval
port. Current snapshots must be supplied independently of the earlier report.
Complete mismatches return `preflight_mismatch`; matching unsupported/conflicting
reports return `unsupported_design` / `occupied_design`, zero actions and at most
16 diagnostic cells. Absent/incomplete reports preserve legacy admission.
Fresh runtime claim, reach, support, stock, approval and receipt checks remain.

Connector `mc_build` accepts `dry:true` with optional `snapshots` and no approval;
it returns the same report with `source: planner`, `dry:true`, no job ID and zero
`mc.*` requests, including no scans. Design identity is derived from the request
(typed revision/raw origin, or normalized placements digest/bounding origin).
Model-supplied snapshots are planning data only: non-dry requests reject them.
No new wire operation, preview/ghost, model route or creative pipeline is added.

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
