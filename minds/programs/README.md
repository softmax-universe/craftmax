# Checked job programs (#88)

This is an opt-in portable machine, not the default owner-chat controller. The
landed `instructions/` → `core/` move-block path is unchanged. Twenty corpus-linked
hand-written programs run on real reference Paper through fixture selection
([reproducer](../../evals/programs/README.md)); `owner.js` adds checked owner-chat
grounding and receipt-safe preemption. No golem body, production shim, new wire act, live model or provider is
introduced. Only `mc.goto`, `mc.dig`, `mc.place` are currently leaves.

`parseProgram(textOrJSON)` returns a detached tree or throws. `programSchema` in
`schema.js` is the shared model-port reply schema, independent of body/kit. Parse
first, then `checkKit(program, trustedContext)`; the reducer repeats this check
before admission, each dispatch and goal completion. The semantic parser also
limits JSON to 32,768 characters, 64 nodes, depth 8 and loops to 1–16 iterations.
It accepts JSON only: there is no executable source, eval or text-language parser.

The grammar and JSON form are recorded in `docs/design.md`. `&&` and `||` use
verified act results; `;` always continues. A `let` binds its child's final boolean
result. Missing bindings and absent/conflicting world observations fail closed.
Loops are bounded repeat, not unbounded goal-seeking. Tree exhaustion is NOT done:
it enters `checking` until a subsequent `mc.state` explicitly observes the goal.
False/unknown goal observations remain checking. In this first slice goals are
single observed blocks or bounded position spheres; no region aggregation or inventory predicates yet.

## Checked owner-chat entrypoint

`owner.js` exports its own `initialMemory` / `step`. Normalize validated heard
events with #54's `ownerInstruction`. Supply #54's trusted claim, named_places,
allowed_blocks and job `capabilities` (`move-block`, `come`), plus `acts` listing
the supported wire leaves. Host ownership, moderation, persistence and ordered
receipt delivery remain mandatory. No external `program.offer` or `job.start`
can bypass this entrypoint. Its `llm.complete` effects use the existing model port;
only schema-checked reply events enter semantic resolution. The actual Paper
proof uses two explicitly authored, committed recordings, not live inference.

Move-block uses the existing #54 gate unchanged and compiles exactly
goto/dig/goto/place with success joins and a destination block goal. Come uses
the same observed/named/literal-place resolver, current claim and explicit `come`
capability, compiling goto radius 1 and an observed position goal radius 3. A
position goal is `{positionAt:{x,y,z},radius:1..8}`; the entire floored state cell
must lie within that sphere. Missing/fractional/stale state never closes it.
Grounding cannot supply arbitrary programs, counts, world success or reply prose.

One clarification preserves separate original/answer rays. New valid work queues
until the exact active receipt (or successful stop barrier). Latest authorization
is checked before release, including job capabilities and named-place changes;
new aliases do not silently retarget a queued plan. Status does not replace work.
An exact authenticated `stop` (optionally `Pip, stop`, final `.`/`!`) emits stop in
that same step, without a model call—even with a full admission ledger. Hosts
can also supply authenticated `owner.stop` for other UI stop intents. Stop clears
pending model work and queued replacements; late replies/receipts cannot revive
them. Safety kill/body loss are permanent for this memory. Ledgers never evict.

`CRAFTMAX_PROGRAM_PAPER=1 node --test evals/programs/owner-paper.test.mjs`
checks actual owner chat through recorded grounding and real connector actions,
owner/RCON block/hand/movement checks and fresh state completion. Reference place
is approximately instantaneous: the fixture holds delivery of its real terminal
receipt, then proves come waits and stop emits before that receipt is released.
This proves the unresolved controller slot, NOT physical overlap of chat and the
atomic block mutation. The output explicitly says `physicalOverlapClaimed:false`.

## Host seam

`initialMemory(body, owner, context)` and synchronous `step(event, memory)` return
`{actions, memory}`. Memory, including continuation frames, bindings, bans, pending
replacement and correlation sequence, is serializable JSON. The machine never
reads a clock, files, network, entropy, globals or asynchronous services.

These are host envelopes, NOT new network methods. All events must already be
schema-validated/authenticated by the host; a model/world string has no authority:

- `program.offer`: `{id, player, program}` from checked owner grounding. The host
  MUST resolve places and enforce instruction intent/count limits first (as #54
  does for move-block); this machine enforces kit/claim/materials, not language
  intent. `id` is a stable receipt ID, 1–128 characters. Owner must match.
- `program.context`: current trusted `{claim:{min,max}, capabilities:[action names],
  allowed_blocks:[resource IDs]}`. Revocation stops active/checking jobs.
- `owner.stop`: `{player}` from authenticated owner intent, immediate even during
  place. `safety.kill` is trusted host-only and permanently latches this memory;
  no offer or context event can release it. No release event exists in this slice.
- `mc.result`: `{status,code,evidence}`, with the matching emitted correlation ID.
  Host must map wire IDs to these correlations and provide terminal results.
- `mc.stuck`: correlated to the current task; halts, bans the action and requests
  owner help. An uncorrelated stuck/result cannot advance anything.
- `mc.state`: validated state data (`near`/`scan`, explicit `pos` and `block`).
  Host delivers state and terminal receipts in the same ordered adapter stream.
  A final check must arrive AFTER the final result; cached or in-flight state
  cannot close a job. Missing cells never mean air. Result evidence is not a
  final world check.
- `body.gone`: terminal for this memory; fences late work.
- `llm.reply`, `job.done` and all other envelopes cannot close or mutate a job.

Emitted actions use the core's `{kind,body,correlation_id,payload}` envelope.
The host sends task payload as wire `args` and supplies a bounded `deadline_s`;
stop/reply remain the existing moderated/owner-only wire actions. A failed
prediction preserves result code and evidence in `job.failure`, bans the exact
request (canonical key order), and passes a successful correlated `mc.stop`
barrier before evaluating failure control flow. There is no autonomous replan
model request yet: failure branches are explicit; stuck/bans ask the owner for help.

## Replacement, limits and safety

An offer during an act queues the newest valid replacement and explains that it
will wait. The old act's correlated successful terminal result releases the
replacement before any old continuation runs. Failure first needs stop receipt.
The machine records act impacts (place 0.8, dig 0.6, goto 0.3), but conservatively
waits for ALL current acts, not a timed/estimated residual-impact threshold. Stop
and kill bypass this gate. Queued work is rechecked against CURRENT context.
An owner stop discards queued work; a new instruction may start after the stop
barrier. A kill never permits that. Unknown/failed stop holds the task slot.

The event budget is 256 continuation operations; the job budget is 4,096. Overflow
enters `needs-help`, never an unbounded loop. At most one task is in flight.
Admission dedupe retains at most 128 IDs, fails closed at capacity and never evicts
old IDs. Bans retain at most 256 keys; exceeding that latches `exhausted` and blocks
all further tasks. There is no in-place ledger/kill reset. The future host must
own authorized fresh-session rollover and fence every old event/task before
initializing new memory; don't reset it merely to bypass a bound or safety latch.
The host owns deduplication of wire state/stop events and output backpressure.

## Verification

`NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test minds/test/programs.test.js`

Tests freeze inputs and run every reducer input twice, cover joins on both success
and failure, bounded nested repeats, let/if, JSON persistence, kit/claim checks,
stop/replacement/kill fences, stale correlations, bans, schema parity, world-check
completion and an explicitly authored reply through the existing model port.
Offline parse-rate harness: see [MEASUREMENT.md](MEASUREMENT.md), deferred #139.
It validates/scores declared original + optional repair records; fixture output
is explicitly not a model measurement. It does not call the model port or network.

They compile the actual wire leaf schemas using only minds' existing Ajv, and
need no driver install. Those tests are offline synthetic reducer results;
the separate `evals/programs/paper.test.mjs` executes twenty authored programs
on Paper, not a small/mid-model parse-rate measurement. Its arrival checks honor
the wire's floored position cells, not precise feet; physical reach and claim
checks remain adapter-owned.

## Observation-only demonstration drafts

The opt-in `demonstration.js` host seam records bounded authenticated owner
positions and verified visible block deltas, with zero raw world text. It
compiles inert checked JSON and requires exact owner confirmation before export
or replay through the existing program machine. See [LEARNING.md](LEARNING.md)
for interfaces, safety invariants, limits and the distinction between a trusted
host observation and a new wire attribution event (not added here).

[Execution-grounded skill capsules](CAPSULES.md) add confirmed, parameterized
replay with fresh state guards and bounded recovery through the same machine.
