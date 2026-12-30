# Place a carried torch (standalone policy)

`place-carried-torch.js` exports `policy(observation, memory)`. It is intentionally
not installed in `library.mjs`, phrase recall, CLI dispatch, or capability tables.
It is a Minecraft-specific policy, not a new runtime, operation or engine feature.
It cannot make torches. It never crafts, digs, navigates, chooses coordinates,
constructs support, or implements wall geometry.

## Required invariant

A trusted host supplies normalized current state and these explicit fields:

- `config`: existing app/body/owner and operation mappings; `app` and `body` must
  match it. `registry` is the fresh AIDE registry, not model-authored data.
- `connected: true`, `owner.player` matching the configured owner, online owner,
  and nonempty authoritative Stop and presence epochs. Away-work permission does
  not override this policy's online-only admission.
- `now` and `observedAt` in epoch milliseconds, at most five seconds apart, with
  no future observations; positive monotonic `sequence`, nondecreasing time.
- Complete (`truncated: false`), living (`own.hp > 0`), idle (`bodyTask: null`)
  body state; current `claim` (explicit null means no enforced bounds) containing
  `own.pos`; `items['minecraft:torch']` is positive carried stock.
- Immutable `task.id` and `task.params`, which accept only `force` (boolean,
  default false) and `timeout` (integer 1..60 seconds, default 10).

The policy checks the existing optional `mc.torch` registration with the canonical
payload. It emits at most one `{act: {kind: 'torch', force, timeout, tag}}` per
memory, translated to `mc.torch` with args `{force}` only. No coordinates cross
this boundary. Native authorization, support, visibility and placement remain
adapter responsibilities.

The host must persist the mutated memory and intent before sending, refresh
state/custody/stock and registration after every awaited persistence/read and
immediately before sending, then use the existing translator and receipt
validator. A custody change during that gap must retire the attempt without
sending. Do not directly inject this policy into `MinecraftRunner`: its normal
observation lacks the explicit app/body/config/registry/clock context, and its
non-route path does not recheck custody after the awaited save. This card adds
no send site and does not claim production integration.

On the next policy call, supply the terminal canonical receipt as `act`, with
the emitted tag. A missing/mismatched/malformed receipt permanently returns
`outcome_unknown`; there is no replay, retry, fallback or delayed-receipt revival.
A changed Stop/presence epoch, owner loss, body/task/claim change or invalid
freshness retires the memory even if a successful receipt arrives. Terminal
outputs are sticky across serialized memory restoration. Never reuse/reset that
memory to retry an uncertain attempt; a new authorized task requires host
reconciliation first.

`done/lit` preserves the receipt's exact `placed` and optional `pos` evidence.
`placed: false` is valid completion without mutation. `placed: true` requires a
canonical position but is still receipt evidence, not independent world proof.
The policy never decrements inventory or claims a placed block from intent.
Refusals, cancellation and timeout preserve the native status/code/note/evidence
and terminate without broadening authority.

## Offline proof only

    node --test skills/cogent/tests/place-carried-torch.test.mjs
    npm --prefix skills/cogent test

The new tests invoke the pure policy and existing canonical translator/validators
with synthetic observations. They cover one-shot dispatch intent, no-placement
completion, carried-stock/capability admission, serialized restart uncertainty,
Stop/owner-loss retirement and native refusal preservation. They are not runner
seam, live AIDE, Paper placement, protection-event or engine custody proof.
