# Execution-grounded skill capsules

Capsules are an opt-in host entry point to the checked job program machine.
Version 1 supports one-action regions using `mc.goto`, `mc.dig` and
`mc.place`. Hosts deliver ordinary adapter actions and ordered state and
receipts through their existing connection.

## Compile and confirm

`new CapsuleLearning({enabled:true, owner, body, context})` binds a private
session to the authenticated owner and helper. Use the same claim,
`capabilities` and `allowed_blocks` context as ordinary programs. Use these host methods in order.

1. `draft(trace, {anchors, recovery?, fuel?})` to get a detached
   `{id, capsule}` preview.
2. `confirm({owner, draftId:id})` after authenticating the owner's explicit
   decision for that exact draft. Another draft invalidates that decision.
3. `save(bindings, currentContext)` to export the checked template or
   `replay(bindings, currentContext, invocationId?)` to admit it. Supply a
   stable host invocation ID for each distinct replay. The default ID permits
   one replay per draft. Exported JSON is a template for inspection or storage.
   The replay API admits only the privately confirmed draft in its session.

The trusted trace has `{owner, body, verified:true, status:'done', steps}`.
Each ordered step holds `{action:{kind,payload}, receipt, before, after}`.
Before and after are observed adapter state with `pos`, `near` or `scan`.
Retain the wire `truncated` flag so clipped block observations remain unknown.
The host verifies provenance, matches the terminal receipt to the action,
and captures state on either side of that receipt. Compilation independently
checks each action's exact outcome using the program machine's receipt matcher
and checks both observed predicates. The final observed postcondition becomes
the goal. Trace data, evidence and live events are copied by allowlist.
Chat, signs, books, actor names, raw receipt text and unrecognized fields
never enter the template, replay memory or model request.

`anchors.plot` is the recorded plot origin. Optional `anchors.containers`
is an array of recorded container-role positions trusted by the host.
Coordinates at a role position use its generated `containerN` slot, with
roles numbered in order of first use. Other positions store offsets from
`plot`. Editable material IDs become generated `materialN` tags in first-use
order. Air is a fixed predicate value. The host resolves semantic roles
(for example, the nearest eligible chest) and supplies
`{plot:{x,y,z}, containers:{container1:{x,y,z}}, materials:{material1:'minecraft:dirt'}}`.
A container slot supplies a location for existing leaves. Container transfer
would require an additional supported program operation. Slots are pinned per
invocation. The host must revoke or stop the job if custody changes; capsule
execution does not silently resolve roles again.

## Guards and continuation

Send trusted events via `accept(event, currentContext)` and dispatch the
returned `actions`. With advertised `mc.query`, admission and an accepted
model choice each request a fresh Paper state using the read-only inventory
query. Paper publishes state after the result even when the world is stable.
The machine waits for the correlated query receipt before accepting its next
state. Each postcondition likewise needs state after the matching successful
action receipt. Without advertised queries, admission and choice wait for a
subsequent state event. A state can satisfy consecutive predicates up to the
next action, including the final goal. Unknown or conflicting evidence waits
for another observation.

An optional recovery entry has `{index, phase:'pre'|'post', mode, traces}`.
The index is zero-based. Each trace is a verified continuation and its final
state must also observe the original goal. A postcondition trip includes the
current action in the completed prefix. At binding time every continuation
is rejected if it would repeat a completed action kind at its resolved
coordinate, even through a different slot.

- `mode:'source'` pins one source-skill continuation by embedding its
  checked regions in the owner-confirmed template. A false guard enters
  that continuation and checks its first precondition against fresh state.
- `mode:'llm.complete'` pins up to four alternatives. A false guard emits
  a schema-checked choice request with structured guards, goal and options.
  Route it through the existing model port and attach the helper body to
  its reply event. A false warm guard with no recovery entry offers only
  the decline choice. Declines, invalid replies and false guards during
  a recovery end the job with a request for help. The model can select a
  checked continuation but cannot supply actions, parameters or success.

The entire template, including dormant recovery branches, has at most 32
leaves and a shared budget of at most 4,096 program steps. Before admission
the machine checks resolved coordinates, materials, capabilities and every
branch against the current kit, and continues checking during replay.
Ordinary receipt failures and stuck events retain the existing ban and
stop behavior. Owner Stop, kill and body loss invalidate confirmation and
fence pending model replies. Revoked authorization stops the active job.
The program machine retains consumed invocation IDs and bans for its session.

Run `node --test minds/test/program-capsule.test.js` for offline verification
including an existing model-port recording round trip.
