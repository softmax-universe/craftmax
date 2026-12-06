# Opt-in town crowd handoff (Part of #90)

The hard part is releasing temporary click routing even when the backend never
returns, without losing the adapter's deadline or letting old replies enter a
new individual lease. This builds on the shipped #61 reducer/policy/recordings;
it does not replace its approved vocabulary, cache partitioning or moderation.

`createCrowdMind(policy, options)` in `crowd.js` is pure. A trusted `bindings`
map fixes up to 256 body IDs to validated pack villagers. Initially every body
is in the single town's `crowd` roster. An admitted click acquires one temporary
`individual` focus (default max 32); the existing click reducer supplies that
villager's pack/persona, quest projection, class policy and one per-uncached-click
request. Other bodies stay in the crowd. Each focus has its own bounded memory;
no player's transcript, relationship, learned fact or conversation is created.
A collective of one uses the same path.

`roster(memory)` exposes only `{body, mode}`. A production host may pause its
ordinary server-controlled routine while the mode is individual and resume it
when crowd returns. This slice does NOT implement market/path/chore movement,
a production town scheduler, coglet packaging or any new villager wire action.
No unsolicited villager speech or physical action is generated.

Receipt time is captured BEFORE trusted quest projection. Projection consumes
the original response/quiet budget; an expired click never dispatches a model
request or speech. The overrun and 499/500 ms remaining-budget regressions enforce
this boundary.

A valid click refreshes the configured quiet lease (default 5000 ms). Invalid,
duplicate, foreign or overloaded clicks cannot acquire/refresh it. `quietMs`
must be at least the response deadline (default 2500 ms, strictly inside the
reference adapter's 3000 ms window). Deadline expiration deletes pending routing;
quiet expiration deletes the ENTIRE individual memory, including its class/state
cache. Nothing is copied back to the crowd. Session + non-reused monotonic focus
generation scopes model correlation IDs, so a late result cannot address a new
focus. A new click after handback must obtain a new recording/response.

## Host integration

`createCrowdRuntime` in `crowd-runtime.js` requires the same authenticated host
inputs as `createVillagerRuntime`: policy, recorded model `port`, unique bounded
`session`, trusted `bindings`, `questState`, and immediate `send`. Feed only
schema-validated Connector `villager.clicked` messages and observe every returned
promise. `send` MUST invoke the existing Connector text-safety gate with current
trusted click/class/policy context; it must not queue speech for later dispatch
or retain it as mind history. Adapter moderation/window enforcement remain final.
The seam does not grant template privileges or bypass the product text gate.

The AST send-site census classifies this optional callback host as
`legacy-callback`, like #61's runtime: product roots cannot import it, even with
a refreshed snapshot. A mutation test proves that graph refusal independently
of snapshot matching. `crowd.js` is a `pure-reducer` with no send sites. The two
explicit new snapshot entries preserve all existing module identities.

A monotonic host clock and one rearmed timer expire pending/quiet leases even
without new events. Call `close` on disconnect, kill, disappearance, town/binding,
pack or policy replacement; no automatic reconnect replay. It clears every focus
and timer. Unresolved backend calls retain global capacity (default max 128)
even after handback; their requests contain no clicker/body/click token. Missing
recordings throw and close the whole instance; silence is not a passing model
answer. Never choose a provider/model here.

There is no persistence or input/event logging in either module. `snapshot()`
clones complete current memory for inspection, including temporary pending routing
before deadline, and is NOT a persistence API. Hosts must not persist active
snapshots, input clicks, outgoing speech, receive promises or debugger heap dumps.
Persisting the post-handback snapshot is identity-free. The authoritative server's
required private action audit is outside mind storage; this library neither erases
nor claims to erase the server's audit or caller-owned transport observations.

## Executable evidence

    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test minds/test/crowd-mind.test.js

13 tests, zero failures/cancellations/skips. The recorded-port test reads the
EXISTING authored exact-request recording before advancing virtual time: answer
at 2000 ms < 2500 ms, handback at 5000 ms, complete memory plus roster serialized
to a fresh private test directory, every resulting file scanned for player/click,
class and quest-state markers, none retained. A new click requires a second call.
Separate tests cover two bodies/players, exact-deadline silence, hostile results,
hung-backend erasure, global overload, stale generations, invalid/replayed clicks,
close, missing recordings and pure frozen-input determinism. Files are deleted
in `finally`. This is an offline handoff/deadline/privacy test, not fresh Paper
latency, physical town behavior, production routing or live-model performance.
The existing US-VIL-01–04 Paper story host still uses #61's individual runtime.
