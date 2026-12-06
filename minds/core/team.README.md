# Shared typed builds (Part of #63)

`initialTeamMemory({id, session, owner, params, helpers})` and
`teamStep(event, memory)` are pure, synchronous JSON reducers, exported by
`minds/core/index.js`. A single host/hub owns the entire team memory. They do not
choose/call a model, touch the world, read a clock, or send coordination in game
chat. Recorded model-port replies remain the only in-repo model path.

Required invariants

- The host authenticates `session`, owner and each appeared body/owner binding
  before creating memory. One owner, one or two unique bodies, at most 4096 cells.
  A two-body team needs one walking and one flying capability profile.
  The public `session` field is a routing fence, NOT an authentication credential.
  Never obtain this context or helper IDs from model/job/world prose.
- Each helper has a trusted `build.context` with `moves` (`walk`/`fly`), negotiated
  `inventory_stacks`, conservative `reach` (at most the contract's four blocks),
  claim bounds, current integer position, and the complete shared design's
  `reserved` positions. Context is frozen while a job/material wait owns its slot.
  All region cells and the source must be in every participating helper's claim.
- Assignment records ownership BEFORE emitting a region's first action. Cells
  belong to exactly one region. Owned/failed/uncertain regions are never leased
  out or reassigned on silence/timeouts. A member receives the next unowned,
  capability-eligible region only after confirmed completion and an empty hand.
- The host serializes `teamStep` events and maps each correlation ID to exactly
  one real adapter receipt. Wire IDs include host session/team identity; resetting
  reducer memory never authorizes reusing an adapter replay ID. It may dispatch
  different bodies concurrently, never
  two ordinary tasks on one body. Before sending a placement, recheck current
  session, region/body ownership and exact cell membership.
- `team.stop`, member failure and `body.gone` latch team cancellation. Discard
  queued ordinary actions; send the returned `mc.stop` actions immediately, even
  while an older action is outstanding. Do not wait for that older receipt before
  stopping. Only successful stop receipts settle the barrier; failed stops latch
  `stop-failed`. Late results never reopen a terminal team or free its regions.
  An independent host must not start another team on these bodies until the stop
  barrier/actual task state is reconciled.
- On transport/session loss, fence dispatch and stop/disconnect rather than replay
  uncertain mutations. This reducer is not a durable host, restart reconciler,
  mesh continuation mechanism, or production owner-chat/menu integration.

Suggested mechanism

The first shared-build profile accepts five-wide designs spanning at most three
vertical cells, a source no higher than the floor, and four-block flying reach.
Other shared shapes fail closed pending a different corridor planner. A two-body
team assigns edge slices only to walkers; the flyer moves/descent in the central
x corridor and approaches targets from above, clear of walking edge columns.
One helper receives the monolithic design without team corridor restrictions.
The solo comparator uses that unrestricted monolithic allay build, not an
artificially slowed or serialized team.

The bounded coordinator partitions the expanded design into west edge, middle,
and east edge vertical slices. A hut slice has its own bottom-up support frontier;
other block lists can still need owner help if their support is not observed.
Most-constrained workers allocate first. A finished walker takes the next
unowned edge slice; the flyer owns the interior slice. No specialized
body-kind branch exists: capability profiles determine eligibility/access.

Existing build execution still validates inventory, support and exact receipts,
fetches one stack at a time and returns leftovers. A nine-slot body is not assumed
empty from its selected hand: any occupied inventory slot requests owner help,
without moving/discarding its contents. Bulk nine-stack loading is not implemented.

A walking member uses nearby outside access points on its starting ground plane,
kept outside every reserved column (including teammates' cells), with asymmetric
clearance for integer corner goals and extra container clearance. Reach and
vertical bounds limit eligibility. There are no aerial/cruise waypoints, terrain
edits or inferred-air routes. The server remains authoritative for collision,
support, clear sight and pathfinding; blocked/unseen terrain safely stops the job.
This is intentionally not a general climbing/scaffolding/basement planner.
Legacy flying builds retain their original high/low waypoint behavior. Only the
team coordinator sets the internal central-corridor memory for its flyer; no
model or job parameter controls it. The legacy typed API stays compatible;
walking hosts MUST supply context.

Reference-only provisioning

Ordinary `/helper spawn <name> [allay|golem]` retains its one-helper duplicate
refusal. Explicit `/helper spawn-team <name> [allay|golem]` prepares a second
same-owner fixture body, capped at two using the union of loaded and persisted
IDs. It grants no block/claim/moderation permission. Away-setting and claim-selection
updates cover every owned body. Dismiss still removes one body per invocation;
the team fixture invokes it twice. This test command is not a production deliverable or
completed multi-helper command/menu UX.

Verification

- `node --test minds/test/team.test.js minds/test/build*.test.js`
- With an owned loopback Paper fixture, absolute `CRAFTMAX_STATE`, and its env:
  `node evals/jobs/run.mjs --only team`
- `--only team` also runs the real walking-visitor/privacy guard gate;
  `--only guard` remains independently selectable.

The team fixture builds the same 5x5x3, 66-block hollow hut in three alternating
solo/team pairs. Solo uses the unrestricted monolithic allay build, not an artificially serialized
team; team pays its coordination, corridor and extra region-fetch overhead.
Initial body positions, world, stock and adapter rules are reset identically.
Timing includes all reducer execution and required actions/replies, excludes
operator preparation/grading, and requires team faster in EVERY pair. It compares
all 245 bounding/halo/floor cells in owner/server views, empty source/each complete
helper inventory, no drops, exact placements, zero refusals/duplicates, operator
audit and byte-identical replay of actual receipt tapes. It does not time a live
model or claim David's still-unset launch work-rate bar.
