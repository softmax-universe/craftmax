# Bounded exposed-coal policy (opt-in, offline qualified)

`mine-exposed-coal.js` exports `policy(obs, mem)`. It is not registered in the
library, retrieval index, CLI or runtime. Parent #144 remains open. The tests are
synthetic offline fixtures, not Paper, live-player, or production qualification.

## Reuse and limits

Checked existing `gather-wood`, `mine-iron`, `mine-stone` and coworld-minecraft's
`docs/OSS-SKILLS.md` / `docs/CAPABILITIES.md`: retain visible-only resource selection,
nearest-first preference, explicit bounded goals, no-grief and receipt-based
progress. Reuse `_toolbox.js`'s tagged `T.run` and canonical schema/intent receipt
validation, plus the existing claim predicate. Do not reuse iron/stone's crafting
or exploration branches: this policy only emits exact-coordinate `dig` acts
translated to canonical `mc.dig`. It adds no acts, planners, shared helpers,
scaffolds, movement, exploration, buried-ore search, crafting or production wiring.

Owner requests are additional coal (`task.params.count`, integer 1..16), not total
inventory targets. Only ordinary coal/deepslate-coal ore is eligible. A non-Silk,
non-Fortune carried pickaxe makes each attempted block's possible coal gain at
most one. Already held coal never fulfills a new request. The policy bounds all
work to 60 seconds, 32 single-target dispatches, 256 ticks, 512 observed cells and
10 seconds per pending dig. Targets must already be within four blocks; no
approach action is inferred. Rejected targets are retired, not retried. Successful
zero-gain work terminates as `no_progress`; lack of eligible stock terminates as
`none_found`, not permission to search further.

## Required trusted observation seam

Use a fresh memory object for an explicitly authorized request; preserve it across
all ticks, including Stop, offline and late receipts. The embedding host must
supply the following from current authoritative observations, never model/task
assertions. Missing metadata refuses. The existing CLI does not supply this seam
and cannot enable this module merely by importing it.

- Existing normalized fields: `app`, `body`, `own.pos`, `owner.player`,
  `owner.online`, `owner.stop_epoch`, `owner.presence_epoch`, `connected`,
  `sequence`, `observedAt`, `items`, `claim`, `bodyTask`, `truncated`, and
  `observedBlocks` (`name`, integer `pos`). `bodyTask` must be null and truncated
  must be false. Claim bounds use the existing predicate; canonical null means
  explicitly unrestricted, not unavailable. Omitted/undefined claim refuses.
- Host-attested `world`, `expectedOwner`, `custodyEpoch`, `claimEpoch`, and
  `task.requester`, all tied to the authenticated owner/body/session. Epochs must
  change on any loss/replacement, including offline/online or body/claim ABA.
  `task.id` and its request remain immutable. `stop: true` immediately retires.
- `now`, `inventoryAt` and observation times are integer milliseconds from one
  trusted clock, at most 2 seconds old and not in the future. Sequences must
  strictly increase and time cannot move backwards. `safe: true` attests current
  surroundings are safe (no fall/liquid/hostile risk). Absence is not safety.
- Each eligible ore cell additionally has current `observedAt`, `visible: true`,
  `reachable: true`, `natural: true`, `playerBuilt: false`, `safe: true`. At least
  one adjacent explicitly observed fresh visible `minecraft:air` cell must exist.
  Unknown cells are never air; contradictions refuse. Reach and claim checks
  supplement, never replace, native admission/protection at effect time.
- `supportedOps` is refreshed canonical capability discovery and must include
  `mc.dig`. The host must check the connected mapping/arguments at actual
  dispatch; an advertised name is not a grant to bypass native admission.
- `carriedTool: {item, remaining, silkTouch: false, fortune: 0}` attests the actual
  carried pickaxe and positive remaining durability; the same item must exist in
  own inventory. `coalCapacity` is a positive integer amount currently available
  in own inventory, not a container or another helper. No auto-equip/craft.
- `act` is the terminal canonical result plus the original policy `tag`.
  `inventoryReceiptTag` must bind the post-act own inventory snapshot to that
  same action. This is a host attribution assertion, not an extra wire field:
  the host must rule out concurrent transfers/pickups or report unknown instead.
  Post-act `inventoryAt` must be at/after dispatch. A matching receipt alone or
  an unrelated inventory increase is insufficient.

## Effects and retirement

The host must checkpoint returned tagged intent before dispatch, use canonical
translation and native safety guards, and never resend a pending/uncertain act.
The pure policy performs no I/O and does not send cancellation itself. Stop,
presence/custody loss or an unknown result retires this request permanently;
the host owns actual Stop/cancellation and reconciliation before replacement.
A late matching receipt is retained in `mem.lateReceipt` without reviving work.
Terminal results are latched; returning to the original epoch cannot resume.

Only a validated `done/broken` receipt changing precisely the chosen ore to air,
with the receipt-bound fresh own-inventory increase of one, adds to `gained`.
Rejected empty-effect/no-gain receipts retire that target and permit another
fresh eligible target. Other failed/cancelled/timed-out or malformed effects stay
unknown, including possible partial effects; original intent/receipt and known
prior gains remain in memory. Unknown effects are not replayed or promoted to
completion. Completion reports verified gains, not inferred broken-block yield.

## Verification

    node --test skills/cogent/tests/mine-exposed-coal.test.mjs
    npm --prefix skills/cogent test

These exercise deterministic policy outputs, canonical translation and receipts,
freshness/unknown/player-build refusals, stock/tool/capability exhaustion,
no-progress and bounded work, pending Stop/offline/ABA and late receipts. They do
not establish Paper geometry, physical reach, host attribution or native effects.
