# Pure helper core

`initialMemory(body)` and `step(event, memory) -> {actions, memory}` are synchronous,
JSON-only functions. Neither input is mutated. Clock and entropy, if a future job
needs them, must be supplied as event data; these jobs need neither.
Static local imports remain inside the recursively linted pure `core/` boundary.
Host I/O, including model calls, stays in `model-port/`, outside that boundary.
The public step handles `move-block`, [typed `haul`](haul.README.md), and
[typed `mine` jobs](mine.README.md), and opt-in
[bounded resource discovery](discovery.README.md) with witnessed return edges.
Real Paper haul acceptance is driven by the test host; production connector and
chat grounding remain separate.

## Host envelope (not a new wire protocol)

The host serializes events per helper and persists returned memory before
executing emitted actions. All events carry `body`. The existing connector/shim
work must translate these envelopes to/from JSON-RPC, assign wire deadlines
(at most 60 seconds), validate wire messages and route replies. No connector or
live server integration is implemented in this slice.

- Start: `{kind: "job.start", body, payload: {id, kind: "move-block", params:
  {from: {x,y,z}, to: {x,y,z}, block: "minecraft:stone"}}}`. This is a trusted,
  already-grounded host job, not raw chat. IDs are unique per helper; duplicate
  starts are ignored. Coordinates are safe integers, endpoints differ.
- Body results: `{kind: "mc.result", body, correlation_id, payload:
  {status, code, note, evidence}}`. The host maps the wire request ID to
  `correlation_id`. Results must include observed `evidence.pos` for goto and
  `evidence.changed: [{pos, from, to}]` for dig/place. Missing or contradictory
  evidence is a failed prediction even with status `done`.
- Stuck: `{kind: "mc.stuck", body, correlation_id, payload}`. The host normalizes
  the adapter's task ID to the in-flight action's correlation ID. Stale and
  misrouted notifications cannot stop another task/helper.
- State: `{kind: "mc.state", body, payload}` stores the pushed observation for
  the next replan prompt (`near`/`scan`/`entities`, not draft scan actions).
- Gone: `{kind: "body.gone", body}` invalidates pending work and model replies.
  This instance stays unavailable. Reconciliation on reappearance/reconnect is
  separate work; do not revive old memory and blindly resume it.
- Model: host awaits `modelPort.dispatch(action)` for `llm.complete`, then adds
  the originating `body` to the resulting `llm.reply` and enqueues it. Never
  await a model inside a step. The default port uses recorded replies only;
  no provider/model is chosen here. Missing recordings remain fatal in the host.

Actions have `{kind, body, correlation_id, payload}`. For body actions the payload
contains only interface.md's action arguments; body, ID and deadline are mapped
into the wire envelope by the host. Normal plan: goto source, dig with
`expectedBlock`, goto destination, place. Only one non-exempt task is emitted at
a time; stop/reply are exempt (query is also exempt on the wire but unused here).
Owner replies use only `mc.reply`, never public chat.

## Guard and replanning

Memory holds job kind/params/plan/cursor/last expected result, whether the source
was dug, the in-flight task, a stop barrier, a pending model correlation, bans and
an action/prediction history. Predictions include status, code and exact block
changes or a radius-1 arrival goal. Stop and reply outcomes and the model reply
schema are also recorded in history; their acknowledgments never advance a job.

A contradictory result or matching stuck notification:

1. Bans the exact semantic `{kind, payload}` (canonical key order; IDs are not
   part of identity). Bans survive subsequent jobs in this helper's memory.
2. Stops the job and emits `mc.stop` plus exactly one `llm.complete` with a strict
   JSON Schema. Late duplicates cannot trigger another request.
3. Accepts only a remaining move-block plan (maximum 16 steps), never a different
   source, destination or block, nor digging twice. Goto waypoints and a supported
   placement face may change. Every candidate step is checked against all bans.
4. Waits for both a valid model plan and a successful stop acknowledgment before
   releasing the task slot. A failed/missing stop never permits new work.
5. Emits one fixed, game-related owner help line on an empty/invalid/error reply,
   a banned plan, or a second surprise. At most one model request per job prevents
   an escalation loop. A failed stop also asks for help but retains the barrier.

The adapter still enforces reach, inventory, claims, moderation and every other
server rule. A replan is a proposed action sequence, not proof that it will work.
If a different face also fails, this job stops and asks for help, not a third try.

History and consumed job IDs are kept as JSON data by the reducer. The host-side
`../memory/` library adds bounded durable checkpoints/outbox delivery without
changing this pure boundary; it drops diagnostic history but preserves consumed
IDs and bans. Reconnect/world reconciliation and production lifecycle policy
remain separate work. Typed haul, build and mine controllers use the same public reducer; see `haul.README.md` and `build.README.md`, and `mine.README.md`.
The separate [small-job entrypoint](../small-jobs.md) adds
follow, come, wait and collect. Opt-in [remaining-family reconciliation](remaining-resume.README.md) is shared by both entrypoints; legacy behavior remains unchanged without trusted `resume.context`.

## Verification

`npm --prefix minds test` discovers `test/core.test.js` alongside model-port and
villager tests. `T-MIND-pure` replays a checked-in 1,000-step synthetic adapter
recording (200 sequential successful moves), checks golden actions and SHA-256 of
every full returned memory, runs every step twice on frozen inputs, and compares
two complete replay streams byte-for-byte. These are reducer recordings, not
claims of live Minecraft execution. The negative guard tests exercise both event
orderings, duplicate/stale events, wrong evidence, invalid plans and model errors.
The blocked-placement happy path uses an authored JSON fixture through the real
recorded backend; it does not call a provider.

A strict regex lint scans every JS module recursively under `core/` and rejects
ambient I/O/clock/random APIs, imports, async/promise constructs and dynamic code.
It does not lint host-side model-port or test I/O: those necessarily read fixtures.
Regenerate intentional golden changes explicitly with
`node minds/test-support/record-core.js` and review the diff; tests never rewrite
fixtures. Demo story acceptance is still pending slice 6.
