# Carried-stock smelt (standalone opt-in leaf)

`policy(obs, mem)` returns at most one canonical `smelt` act for an explicit
recipe/count. It is intentionally absent from library, index, retrieval and
runner wiring. This is offline fixture proof only, not native furnace parity,
production readiness or closure of #144.

Required invariants

- Only `mc.smelt` is emitted, through unchanged `T.run`. No gathering, chest
  withdrawal, storage, fuel creation, station placement or recursive planning.
- Canonical `spec/v0.1/ops/mc.smelt.json` accepts input material/count, not a
  recipe ID, fuel selector or station coordinates. The current mine-iron
  `p.smelt` path delegates directly through `survival-toolbox.step`; this leaf
  does not replace it. Native admission/protection remains authoritative.
- This leaf supports only `paper-detached-coal-v1`, reflecting
  `adapter/recipes.md` and `RecipeWorld`/`RecipePlan`: carried plain coal or
  charcoal, ceil(count/8), storage-slot order, unused capacity discarded.
  A burning furnace is unavailable, even with carried fuel. Existing burning
  capacity cannot fund this detached act. No vanilla slot-engine is emulated.
- The host must freshly attest one uniquely resolved registered recipe and one
  accessible idle station. Unknowns, multiple stations, unobservable components,
  non-empty/burning stations and unsupported profiles refuse. Recipe cooking
  time plus a 1s margin must fit explicit timeout <=60s; count <=64 and output
  <=64. Host capacity/deadline rejection is never retried.
- Reserve counts apply to plain carried stock. Custom components are not fuel
  or raw input and are conserved exactly. Coal/charcoal input/output recipes
  are deliberately unsupported to avoid overlapping fuel allocation.
- One emitted intent is retained in JSON-checkpointable memory before any
  further policy call. Matching exact terminal receipt AND a newer fresh
  authoritative inventory must prove the entire raw/fuel/output exchange and
  unchanged custom/unrelated stock. Partial, contradictory, failed, expired,
  Stop/offline/custody/claim/intent changes latch uncertainty. No auto-resume,
  resend or reconciliation from material totals alone is allowed.

Trusted observation seam (not a new wire schema)

Use normalized observation fields plus host-owned `app`, `body`, `world`,
`custody` (body incarnation), `expectedOwner`, `now`, `operations` and `smelt`.
`owner` must include player, online, stop_epoch and presence_epoch. `claim`
may be explicit null (no enforced bounds), never omitted. `connected` is true,
`truncated` false, `bodyTask` null. Observation and smelt timestamps must be
non-future and at most 5s old. A post-dispatch call needs a newer inventory
snapshot timestamp and sequence. These facts are trusted reads, not task/model
assertions; timestamps alone do not create authority.

`task.params`: `{ enabled:true, recipe, item, count, timeout, reserve? }`.
`recipe` is a namespaced recipe ID, `item` the exact raw material, `reserve`
a map from material IDs to nonnegative plain-stock reserves.

`smelt`: `{ authoritative:true, profile:'paper-detached-coal-v1', at,
recipe, inventory, stationsComplete:true, stations }`.

- recipe: `{ unique:true, id, input, output, yield, cookTicks, station }`.
  The host resolves the current registered recipe; uniqueness must cover all
  feasible native recipes for that input because the act cannot select one.
- inventory: complete storage-slot list `{ slot, item, count, components }`;
  slot 0..255, count 1..64. `components` is an opaque canonical identity string,
  empty string only for a host-confirmed plain stack. Aggregate `obs.items`
  cannot substitute for this read. Empty slots are omitted.
- stations: exactly one `{ id, world, kind, pos, loaded, visible, authorized,
  locked, empty, viewers, burnTicks, cookTicks, bodyDistance, eyeDistance }`.
  This complete host read must cover native candidate selection, not a selected
  nearby block with unknown neighbors. Station must be in claim, authorized,
  loaded, visible, unlocked, empty, without viewers or burn/cook ticks, within
  four blocks of both body and eye; no synthesized metadata.

Current `normalize()` strips slot/components and lacks world, incarnation,
recipe and station facts. Therefore its output alone fails closed. There is no
production integration in this change. A future host integration must preserve
these facts, persist memory before dispatch, prevent concurrent inventory writers,
refresh native capability/custody immediately before effects, retain exact tagged
receipts and fence uncertain dispatch on crash. Never clear memory to retry an
unknown act. Retained terminal memory is historical outcome, not current authority.

Suggested verification mechanism

    node --test skills/cogent/tests/smelt-carried.test.mjs
    npm --prefix skills/cogent test

Fixtures exercise the actual pure policy and canonical translation/receipt
validators. They do not run a furnace, invent a server receipt or qualify Paper.
