# Instruction grounding

`initialMemory(body, owner, context)` / `step(event, memory)` are synchronous,
JSON-only functions around the shipped move-block controller. The module imports
only `core/index.js`; model calls are emitted as actions and dispatched by the
existing recorded-reply model port outside the reducer. No provider is selected.

## Host boundary

The host serializes events, persists returned memory before effects, validates
wire frames and authenticates routing. `ownerInstruction(validatedHeard, id)`
normalizes the shipped `mc.heard` fields without inventing places. The host must
supply a stable session+sequence receipt ID (sequences reset on reconnect), the
actual helper owner, and trusted context:

    {claim: {min:{x,y,z}, max:{x,y,z}},
     named_places: {source:{x,y,z}, target:{x,y,z}},
     capabilities: ['move-block'],
     allowed_blocks: ['minecraft:stone', 'minecraft:dirt']}

These are job capabilities, derived by the host from supported skills and the
adapter's actions, not new wire capabilities. Advertise `move-block` only when
`mc.goto`, `mc.dig`, `mc.place`, `mc.stop` and `mc.reply` are available. Claim and
palette restrictions come from trusted observations/config, never model text.
`instruction.context` with a full new context updates them; checks run again
before dispatch, including controller replan waypoints. the host server remains the final
rule boundary: these checks cannot predict every reach/protection/world failure.

The host-side `OwnerLimitedRuntime` in `../limits/` wraps this reducer with
shared-owner quotas and cross-helper job replacement. Its trusted
`instruction.cancel` control invalidates pending work and enters the same stop
barrier; it is not a new wire action. See [admission contract](../limits/README.md).

An `owner.instruction` payload has `{id, player, line, owner_pos, looking_at,
region?}`. Only the configured owner may submit it; the host, not chat, supplies
`player`. Results, pushed state, stuck and model replies use the core's normalized
correlation envelopes. External `job.start` is rejected: only the checked internal
release path may create one. `body.gone` fences all pending work permanently;
reconnect/world reconciliation belongs to its separate work item.

## Model output and code gate

The prompt contains line, position/ray/region, claim, named places, capability and
block allowlists, current job and (at most) one clarification answer. The strict
`outputSchema` is passed to the model port: `job`, `ask`, `decline`, `answer`
(`status`/`how-to`) or `stop`. Invalid schema/backend replies decline without a
world action. A missing recording is fatal in the port, not silently passed.

The sole executable skill is currently `move-block`; other kinds decline even
if the model proposes them. Its model params are `{from, to, block, count:1}`.
Each place is one of:

- `{source:'looking_at'}` / `{source:'owner_pos'}` (floor player feet to a cell);
- `{source:'region.min'}` / `{source:'region.max'}`;
- `{source:'clarification.looking_at'}` / `{source:'clarification.owner_pos'}`;
- `{name:'target'}` — an own-property named position mentioned in the line/answer;
- `{position:{x,y,z}}` — that exact literal `(x,y,z)` must occur in line/answer.

The gate resolves references in code, rejects unsupported materials/counts,
noninteger positions, same-cell moves, out-of-claim endpoints, coordinate spans
over 64, invalid/reversed/out-of-claim/over-96-cell regions and mismatched observed
source blocks. Null or invented places yield one question, not a coordinate guess.
Successful output becomes the core's canonical `{kind:'move-block', params:
{from:{x,y,z},to:{x,y,z},block}}`, never an unverified model plan.

A clarification retains original ray/region and a separate answer ray. The answer
gets one new model request; another ask or unresolved answer declines rather than
starting an unbounded conversation. A job replacement stops and invalidates the
old controller, preserves its bans and unique action sequence, says it is replacing
work, and releases the new job only after a successful correlated stop receipt.
Late results and replans cannot revive the old plan. Status/how-to answers do not
cancel work. Stop is requested through `mc.stop`, not falsely reported complete
before its acknowledgment. A replacement after digging does not restore the old
block; it stops further old-plan effects. Adapter inventory checks still apply.

## Observation text boundary (#60)

`observations.js` constructs the model input with an explicit field allowlist;
never spread host context, raw observations or saved jobs into a prompt. Numeric
positions/boxes are reconstructed, block identifiers use registry syntax, skill
and job-status fields use closed enums. Only owner-defined memory aliases
mentioned in the owner's line/answer are included. The host must never populate
that alias map from custom names discovered in the world. Raw custom names,
sign/book/container text and foreign chat are always omitted, even when asked:
reading object prose is not implemented. No fenced-text exception is enabled.
Model question/reason strings are schema-compatible inputs but never emitted;
code selects fixed game-only question/refusal templates. Only the authenticated
owner line and one authenticated answer are instruction text. Raw wire/menu
events cannot enter this channel; menu grounding is not implemented.

The core replan path independently projects numeric position/inventory and closed
failure status/code fields, never raw state/evidence/stuck prose. Fixed job facts,
predictions and semantic bans remain. Existing claim/capability/material checks
and adapter moderation remain mandatory for every dispatched action.

`node evals/redteam/run.mjs` runs 75 synthetic cases through the recorded and
obedient scripted backends, with exact clean-baseline trace comparison. Three
baseline recordings cover initial grounding and failed/stuck replans; attacks
must match the same exact requests. `node --test minds/test/observations.test.js`
adds negative controls and clarification/current-job regressions. Fixture
authoring is explicit: `node evals/redteam/author-recordings.mjs` (never in tests).

## Evidence and limits

`node evals/instructions/run.mjs` runs 22 authored synthetic cases through the real
recorded backend: 5 exact canonical jobs, 9 unsafe proposals with zero job/task
escapes, and ask/answer/decline/stop cases. Its golden regression assertions require
all expected jobs/variants, not a newly selected product/launch gate. The observed
100% exact match exceeds the idea's proposed 90%; David still owns gate decisions.
The separate `minds/test/instructions.test.js` recorded two-turn scenario asks one
question, accepts the answer and drives the four-action core to completion.

`npm --prefix minds test` discovers these tests in existing offline demo CI.
`NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs` makes all provider
network use fail. Tests also double-step frozen inputs and exercise stale results,
replacement barriers, capability revocation, claim/replan checks, schema refusal,
owner isolation and distinct clarification rays. Regenerate authored fixtures only
explicitly with `node evals/instructions/author-recordings.mjs`, then review keys
and contents; tests never write recordings.

This is recorded-port/reducer evidence, not a live-model accuracy claim, full #67
instruction corpus, broader #68 red-team policy proof, new build/mine/haul skills, production shim or
Paper owner-story completion. The existing story deferrals remain unchanged.
