# Keep-loadout: offline carried-stock deficit policy

Standalone entrypoint: `import { policy } from './keep-loadout.js'`, then
`policy(observation, memory)`. Like existing skills it returns `{done:true}` or
`{failed:reason}` and updates caller-owned per-invocation memory. It has no I/O,
clock reads, registry integration, intent routing or runtime additions. This is
the bounded inventory-accounting subset of strategy-cards-port #144, not the
whole strategy catalog, live connector support or Paper qualification.

Required invariant: only fresh authoritative complete carried inventory can
satisfy an owner target. Deficit arithmetic never acquires items. This slice
always emits zero acts (within the at-most-one limit). A deficit returns
`failed: 'missing_items: ...'`, `need: 'acquisition_required'` and `deficits`;
there is deliberately no generic craft, pickup, equip, drop, take or store
fallback. Advertising any such capability does not expand this policy's scope.
A separately authorized strategy must perform any acquisition; then a new
invocation can inspect actual fresh stock. Surplus stays carried.

## Input contract

The embedding host, not task text/model memory, supplies authoritative readings:

- Existing observation conventions: `connected:true`, `owner` with `online:true`,
  `player`, `stop_epoch`, `presence_epoch`; trusted `expectedOwner`, `app`, `body`,
  `world`, integer `now`/`observedAt` milliseconds and positive integer `sequence`.
  The state must be no more than 5000ms old and not in the future, and must declare
  `truncated:false`. World is an observed identity, never a configured default.
- `task:{id,params:{targets:[{item,components,count}]}}`: explicit owner-authorized
  targets, 1..16 distinct identities, count integer 0..64 inclusive. Zero is a
  no-op threshold, not a default or a request to drop stock. Negative, fractional,
  duplicate, oversized and extra-field targets refuse with `invalid_targets`.
  There are no defaults or free-text target parsing. The caller authenticates the
  owner command before invocation, as for other pure skill policies.
- `carried:{complete:true,observedAt,sequence,scope,stacks}` is an optional trusted
  read seam for this standalone module, not a new wire schema or actuator.
  Time and sequence must exactly match the enclosing observation. `scope` is
  `JSON.stringify([app,body,world,owner.player,owner.stop_epoch,
  owner.presence_epoch,task.id])` for that exact read. At most 256 carried stacks,
  each `{item,components,count}`, integer count 1..64. Do not include containers,
  dropped entities, owner inventory or stock remembered from an earlier task.
- `item` is a namespaced resource ID (max 128 characters). `components` is a
  required opaque identity string (max 4096 characters), using the same stable
  lossless encoding for targets and stock. Empty string explicitly means known
  plain/default components. Omission means unknown, never plain. The module
  compares exact bytes and never parses component contents as item IDs or prose.
  Different encodings conservatively do not match; hosts must not discard names,
  damage or enchantments when constructing identities.
- `act:null`/omitted, `bodyTask:null`/omitted and no `outcomeUnknown:true` attest no
  outstanding action in this invocation. Any receipt, busy body or uncertainty
  latches `outcome_unknown`; even a late success cannot satisfy targets or revive
  the invocation. Host reconciliation and a new owner invocation are required.

Canonical `mc.state`/`mc.query inventory` currently carry material/count pairs,
not component identity, and normalized `items` aggregates by material. Neither
can populate the component-aware seam by merely assuming plain stacks. A host
without the required read must leave it absent: the result is `unknown_stock`,
not zero stock or success. This module does not change adapter, runner, registry
or shared make-torches files to pretend otherwise.

## Output and memory contract

With valid fresh stock, `deficits` preserves target order and exact identities;
each row is `{item,components,count,have,missing}`, where `have` sums matching
carried stacks and `missing = max(0,count-have)`. All zero deficits yield
`{done:true,deficits}`. This means observed thresholds only, not successful
acquisition or a physical proof. Unknown stock returns `{failed,unknown:true}`
without numeric deficits. No prior `items`, memory count or receipt fills gaps.

Stop, offline/disconnect, missing custody, or changed app/body/world/owner/Stop/
presence/task identity fences completion and deficit disclosure before inventory
inspection. The refusal latches even if the original identity later reappears.
Target changes, including invalid or missing replacements, also latch a refusal.
Sparse target arrays refuse; sparse stock arrays are unknown. Trustworthy enclosing
observation sequence/time advances the ordering watermark even when stock is
missing or partial, so an older complete snapshot cannot replace a newer gap.
Caller memory is scoped to one invocation;
persist it if retrying the same invocation. Never clear fenced memory to resume
an old command. Older sequence/time or changed contents at the same sequence
are unknown rather than promoted to fresh inventory. Memory is comparison-only,
never an alternate stock authority. No observation object is mutated.

Suggested mechanism: a host can call this pure module after its existing fresh
read and custody gates. It must preserve those gates through any publication;
there is no asynchronous dispatch here to authorize. Registry integration and
physical component-aware observation support belong to their owners later.

## Offline regressions

`node --test skills/cogent/tests/keep-loadout.test.mjs`

`npm --prefix skills/cogent test`

Fixtures are explicitly synthetic observations. They prove bounded accounting,
component separation, unknown-state handling, custody isolation and no action
output, not live stock, Minecraft recipe mechanics or Paper acceptance.
