# Surveyed builds and walkable roads

This is a pure typed-controller API, exposed by `core/index.js`'s ordinary
`initialMemory` / `step`. It adds no model, I/O, privileged world reader or
adapter operation. Existing explicit-size/explicit-origin and placement-list
builds retain their #51 semantics (including repeat skips).

## Required invariants

Before an automatically selected/default-sized site or road is admitted, the
host supplies fresh authenticated owner-claim and visible-cell evidence:

```js
{kind:'build.survey', body, payload:{
  jobId:'build-17', claim:{min:{x:-8,y:0,z:-8},max:{x:7,y:319,z:7}},
  blocks:[{pos:{x:0,y:77,z:0},block:'minecraft:stone'},
          {pos:{x:0,y:78,z:0},block:'minecraft:air'}],
  protected:[]
}}
```

The example is deliberately incomplete: it cannot authorize a multi-cell build.
Every target volume cell must be explicitly observed air, every base column must
have known non-falling natural solid support immediately below, and all those
cells must be inside the claim. Unknown, omitted, duplicate or malformed facts
fail closed. `protected` is the host's player-build/reservation exclusion set,
including player-placed terrain materials beneath proposed sites. Non-air
occupants (including crops, containers and workstations) are rejected regardless
of material. Hollow interiors and the full height are reserved, not just the
placement shell. The source chest cannot intersect the volume.

Evidence is job-ID-bound, accepted only while idle, and consumed by one build
admission attempt. It cannot be supplied through model parameters or updated by
an active job. If walking `build.context` is also present, its claim must match
and all placements must satisfy its existing reservations/access limits.
Surveyed jobs require a new survey/instruction after reconnect; old snapshots
never authorize automatic recovery.

Suggested host mechanism: assemble explicitly known cells from a trusted
visibility-aware survey facility, preserving unknowns and player-build metadata.
Do not infer air from absence in the reference adapter's capped non-air
`nearest_blocks` result; that API alone cannot supply this complete evidence.
This slice does not add such a production survey producer or chat/menu grounding.
Never use RCON, hidden terrain or model assertions as production evidence.

## Shapes and safe defaults

Send `job.start` with `kind:'build'`, the same ID, and:

```js
{source, shape:'wall', block:'minecraft:cobblestone',
 origins:[{x:0,y:78,z:0},{x:3,y:78,z:3}]}
```

`origins` is a bounded ordered list (1–64); the first fully clear supported
candidate wins. A single `origin` is also accepted. Optional `size` has exactly
the existing shape dimensions. Omitting it uses these finite defaults:

| Shape | Dimensions in blocks |
| --- | --- |
| floor (platform) | width 5, depth 5 |
| wall | width 5, height 3 |
| pillar | height 3 |
| hut | width 5, depth 5, height 3 |
| pyramid | width 5, depth 5, height 3 |

Pyramids are filled stepped layers, inset one block per side per layer, with an
odd square base and at most `(width+1)/2` layers. The default has 25+9+1 cells.
Invalid/partial/oversized dimensions are rejected, never replaced with defaults.

A default build first emits only `mc.reply`, e.g.
`Build defaults: wall; width 5, height 3 blocks.` These five exact finite lines
are approved owner templates. No inventory take, movement or placement starts
until the correlated `done/shown` receipt includes that exact `evidence.shown`.
Dropped, rewritten or missing announcement evidence stops safely. Hosts must
retain the usual owner-only policy/text gate; a model cannot grant a template.

## Roads

```js
{source,shape:'road',start:{x:0,y:78,z:0},end:{x:6,y:80,z:3},
 block:'minecraft:cobblestone'}
```

Endpoints denote new road floor blocks, not feet. Deterministic BFS selects a
one-block-wide cardinal route on observed natural support. Every floor is empty,
has three clear cells above it, and differs by at most one Y block from the next
floor. Full-block gentle steps need no oriented slabs/stairs or excavation. The
path and placements are available from exported `planRoad(params,survey)`;
`surveyFootprint` and `prepareSurveyBuild` are also pure exports.

Crops/builds/support exclusions are obstacles, not clearance work. Search may
detour within the claim; missing/cliff/out-of-claim cells cannot be joined across
a gap. If endpoints cannot be connected, admission produces no actions. Nothing
adjacent is dug/replaced. Limits: 32,768 observed facts/protected cells, 4,096 road
nodes or build cells, and a 4,096-cell surveyed bounding volume.

Both planners compile to the existing required-act build executor: fresh target
inspection, atomic adapter claim/occupancy/support/reach checks, one-stack stock
accounting, shortage wait and stop barriers remain in force. A changing world
may still stop a job after admission; survey evidence is not an atomic world
reservation or a guarantee of wide-golem navigation/access to the construction
site. No new permission or general-purpose terraforming is implied.

Verification: `node --test minds/test/build-survey.test.js`,
`npm --prefix minds test`, and `bash scripts/check.sh fast`.
