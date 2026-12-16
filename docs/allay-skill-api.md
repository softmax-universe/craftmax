# Capability-scoped allay skill API description

`describeAllaySkillApi(params)` from `driver/src/allay-skill-api.mjs` is a pure,
non-dispatching projection of a current authenticated `body.appeared` params
object. It returns a deeply frozen description or `null` (fail closed). It does
not install tools, execute a program, translate arguments, or add wire aliases.
This is the API-contract slice of [the command-layer idea](ideas/mindcraft-command-layer.md),
not whole issue #2 acceptance, installed-capability proof, upstream semantic
parity, or a qualification-level report. Offline tests are not Paper qualification.
The generated [static matrix](act-support.md) remains unchanged.

## Input and custody

Pass the full event params `{seq, at, body, data}`; `data` must satisfy the
canonical [body advertisement schema](../spec/v0.1/events/body.appeared.json).
Only `kind: "allay"` with `capabilities.moves: "fly"` qualifies. Missing or
malformed advertisements return `null`, never a default allay profile. Empty
advertised `ops` yields an empty description, not required-operation fallback.
Unknown well-formed operations are ignored, not inferred from schema existence.

The caller must obtain this event from the current authenticated connection and
discard the description on disappearance, disconnect, or replacement. Validation
cannot authenticate an arbitrary object, establish freshness, or confer custody.
The projection reads no clock and retains no connection or mutable caller state.

Supply decoded JSON data, not proxies or executable object graphs. Before schema
validation, the projector copies only plain objects/arrays and own enumerable
data properties, rejects accessors without invoking them, and bounds traversal:
2,048 nodes, depth 8, 32 object keys, 256 array entries, 1,024 UTF-16 code units per
string, 64 per key. These are local description limits, not new wire limits.
Cyclic, oversized, non-finite and non-JSON values fail closed. The input is never
mutated or frozen; output holds no references into it. Ordinary module loading
uses static schema imports; calls perform zero filesystem, network, process,
transport, inference or other IO.

## Output and supported intersection

The description contains:

- `version: 1`, `descriptionOnly: true`, and the advertised `body`.
- `movement: "fly"`, the exact `inventory_stacks` (0..64), and `capacityProfile`
  (`zero-stack`, `one-stack`, or `expanded`). Capacity is not current free stock.
- `acts`: frozen vocabulary correspondences `{act, operations, adaptation}`, in
  frozen mapping order. These labels are documentation, not callable aliases.
  Every required operation of a correspondence must be advertised; a partial
  `transfer` is absent while an independently advertised `take` may remain.
- `operations`: deduplicated canonical operation descriptions sorted by name.
  Each has `name` and canonical JSON Schema `$ref` objects for `params`, `args`,
  `result` (the common envelope), and `done` (operation-specific evidence).
  Resolve references against `spec/v0.1/`; do not copy upstream arguments verbatim.
- `serverOnly`: an advertised `mc.reply` description, or an empty array. Reply
  is explicitly `act: false`, `audience: "owner-private"`, `moderation: "adapter"`,
  `textLimits: "negotiated minor/adult"`, `retryRejectedText: false`.

Names and adaptations reuse the [frozen mapping](../driver/scripts/act-support.mjs).
Only its allay rows qualify, plus its explicit expanded-allay `till_sow` exception
when at least two stacks and `mc.till_sow` are advertised. Expanded capacity alone
never enables an optional operation. One-stack allays remain distinct; schema
availability and required contract tiers do not imply advertised support.

`walk_to`/`goto` describe 3D flight via `mc.goto`, not literal walking parity or
route success. Hauling composes individually admitted flight and bounded
`mc.take`/`mc.store` calls, never raw clicks, public drops or unbounded transfers.
Actual carried stock, item stack limits, destination capacity, visibility,
reach and claim protection still govern every call. `mc.give`, if advertised,
remains an exact bounded transfer only to the authenticated online owner in reach.
Raw controls, GUI/window actions, public `say`, player-only actions, combat,
and unsupported planner/program composites stay excluded even if advertised.

`mc.reply` is the sole server-only non-act exception, never public chat or world
text. The adapter moderates owner-private text within negotiated minor/adult
limits. Rejected/dropped text is not retried. Shown text is not later authority.

## Use and verification

    import { describeAllaySkillApi } from './driver/src/allay-skill-api.mjs';
    const description = describeAllaySkillApi(currentAppearedParams);
    // Render names/schema references only. There is deliberately no dispatch API.

Claims, owner presence, moderation, stock, kill, deadlines, Stop and current
capability admission remain mandatory at execution time in the existing executor;
this snapshot authorizes none of them. Repeating a call with equivalent decoded
input produces equal output regardless of advertised operation ordering.

    node --test driver/test/allay-skill-api.test.mjs driver/test/act-support.test.mjs
    npm --prefix driver test
