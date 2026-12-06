# Click-bound villager mind

`mind.js` is a pure `step(event, memory) -> {actions, memory}` reducer created
by `createVillagerMind(policy, options)`. `policy.js` prepares the validated pack
and strict reply schema outside the reducer. `runtime.js` is the host-side
monotonic-clock/model-port seam; it is not a new server plugin or wire protocol.
All demonstrations use the existing recorded/scripted port. No provider/model
is selected. the host server still owns moderation, window consumption and scripted fallback.

## Host contract

1. Load a pack with `validatePack(path)`, then `preparePolicy(pack, {minor, adult})`.
   Character budgets are required host configuration, never model/event values.
   They must fit the endpoint's negotiated limits. The examples/evals use 80/160
   characters as conservative fixture parameters, not host policy decisions.
2. Create one runtime per authenticated connector session. Supply an opaque unique
   `session`, explicit `bindings` from wire villager body ID to pack villager ID,
   `questState(snapshot)` and the existing `port`. the host server's quest JSON remains opaque;
   only this trusted host projection can translate it into a pack state ID.
   The reference story uses `{state: "state.basket.offered"}`; this is NOT a the host server
   quest-state schema. Unknown states map to null, not an assumed initial state.
3. Feed only schema-validated `villager.clicked` notifications to `receive`.
   The reducer requires increasing sequence numbers and matches body/villager.
   Pass `send(action)` that immediately invokes the validated connector's
   `act(action.kind, action.body, action.payload, {id: action.correlation_id})`.
   Do not queue/replay these actions on reconnect. The host must reject an action
   that cannot be dispatched before `action.until` on its monotonic clock.
4. Observe each promise from `receive`. Missing recordings are fatal; schema/model
   failures are ordinary no-answer outcomes. Transport/send failures close the
   runtime and propagate, never retry. Call `close()` immediately on disconnect,
   kill, disappearance, routing replacement or policy/pack/binding changes.
   A new session requires a fresh runtime. Pending completions cannot resurrect it.

The default mind deadline is 2500 ms from local click receipt, inside the reference
adapter's 3000 ms window. Configure it shorter when the endpoint's window/transport
budget requires it. The server remains authoritative: delayed delivery may still
be refused as `too_late`. At or after the mind deadline, the mind sends NOTHING.
It never manufactures the adapter's fallback or guesses whether it displayed.

## Code-enforced speech and bounded state

One model request per uncached click. Its prompt contains only the pack villager,
known state, class, schema and approved reply vocabulary. No player/body/click IDs,
raw quest object, world prose or conversation enters a prompt. Replies must match
the strict schema and exact approved sentences/citations. A current quest hint
must be included when one exists; otherwise use this villager's script. The only
optional extra is `I am the <role>.` for the closed reviewed occupation set
`baker`, `gardener`, `carpenter`. Other roles remain metadata, never uncited speech
(including when used as a script). New occupations require code review, not a
free-text detector. The hint or script is mandatory; role-only replies cannot
replace it or seed the cache. No paraphrased directions, borrowed hints,
wrong citations, questions, newlines, unsupported claims or arbitrary uncited
chat. Per-line AND joined wire-text code-point budgets apply before dispatch;
truncation would change truth, so over-budget replies are discarded instead.
One `villager.say` carries one/two sentences joined by a space; the wire window
is consumed once, not once per sentence. Adapter moderation is still mandatory.

The bounded cache keys only pack villager, known quest state and class. It never
keys on a player or stores click tokens/identities. Two-line answers rotate with
the validated grounded-only variant; rotation never drops the current hint.
One-line answers repeat rather than inventing variety. A new pack/policy/session
starts empty; no cross-reload stale cache. Pending state holds the click's routing
identity only until reply/deadline/close, with no per-player history or persistence.
Defaults: 128 pending/in-flight model calls and 256 cache entries (FIFO eviction).
Unresolved model work continues to occupy its host capacity after the mind deadline,
so a hung backend cannot accumulate unbounded promises. Overload leaves fallback
armed. Timers are cancelled when work completes or the runtime closes.

## Evidence and scope

    NODE_OPTIONS="--require=$PWD/minds/test-support/no-network.cjs" npm --prefix minds test
    node evals/villager/run.mjs
    node --test evals/villager/*.test.mjs

The second command runs both the independent 166-case oracle and the actual mind
on those contexts. `mind-recordings/` contains 12 unique exact-request recordings
re-keyed from the 30 existing authored `recorded.jsonl` cases. They are fixtures,
not provider outputs. `build-mind-recordings.mjs` is an explicit, review-required
re-key tool; ordinary tests never regenerate recordings.

The baseline's 30 recorded clicks inject logical delays cycling through
50/100/300/1000/2000 ms: p95 2000 ms, fallback 0/30 (<2%), measured against the
3 s / <2% launch row. Recording reads finish before logical latency advances;
this is a controlled backend-latency test, not production/network latency.
All 30 separate 4000 ms fault cases actually complete after the deadline, without
a say. The fault group is not mixed into the normal-availability denominator.
All 46 hostile replies (23 minor) are blocked before the wire. Cache, class/state
separation, overlap, exact deadline, duplicate/wrong reply, session fencing,
bounds, failed recording and purity/determinism regressions run in minds tests.

On an owned disposable Paper server with `demo/server.sh env` loaded:

    node evals/stories/run.mjs --id US-VIL-01
    node evals/stories/run.mjs --id US-VIL-02
    node evals/stories/run.mjs --id US-VIL-03
    node evals/stories/run.mjs --id US-VIL-04

These are actual minor-player clicks, recorded-port quest answers, an injected
hostile reply, a 4 s delayed recording, disconnected fallback, client-only privacy,
wire receipts and independent RCON NPC invariants. They run in main/scheduled demo
stories, not heavy PR smoke. The invented pack's coordinates are logical facts,
not claims of buildings in the fixture. No the host server lore import, production runtime
routing, quest mutation, trading, conversation or live-model quality claim.
