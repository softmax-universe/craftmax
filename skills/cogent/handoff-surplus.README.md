# Bounded carried-surplus handoff (#144 subset)

Standalone opt-in `policy(obs, mem)` and `retire(mem, reason)` exports. This leaf
is intentionally absent from the library, index, toolbox, phrase recall and
production runner. Existing `haul` remains chest-to-chest. No take/store,
navigation, raw packets, model request or automatic owner-away work is added.
Issue #144 remains open. Tests are synthetic fixture proof, not Paper proof.

## Required invariants

The explicit immutable task is `{id, params:{item, reserve, count}}`: a resource
ID, desired carried reserve (0..8192), and maximum requested surplus (1..64).
No defaults, text interpretation, custom-name matching or old stock estimates.
At most one canonical `mc.give` is proposed, for
`min(count, fresh_carried_plain_count - reserve)`. No positive surplus means
refusal. Partial progress is terminal unknown, not permission to retry.

The host must provide authenticated, same-snapshot observations, not fields
copied from task/model text:

    obs {
      app, body, expectedOwner, world, now, observedAt,
      owner: {player, online, pos, stop_epoch, presence_epoch},
      own: {pos}, claim: {min,max}, bodyTask: null, truncated: false,
      registry, task,
      handoff: {
        session, custodyRevision, claimRevision, bodyRevision, ownerWorld,
        inventoryAt, inventory: [{item, count, components}],
        reachable: true, reachAt, giveName
      },
      act?: {tag, status, code, note, evidence}
    }

`world` uses the existing authoritative `io.observeWorld` seam; `ownerWorld`,
complete component-bearing carried inventory, exclusive custody/claim/body
revisions and precise native reach/LOS must come from existing trusted host
reads. The current canonical state/normalized item totals cannot establish
these facts: held rows lose component identity, world is absent, and cell pose
is not precise reach. If any producer lacks them, this policy is unavailable;
never fill gaps with `{components:{}}`, configured world, stock memory, claimed
receipt counts, or a model assertion. This leaf does not implement new wire
fields or a custody service. Session/body revisions must rotate on reconnect,
replacement and ABA; presence/Stop epochs must retain coalesced revocations.

Only a genuinely plain target item is admitted. Any target stack carrying
components (even mixed with plain stock) refuses because give selects by item
ID, not stack identity. Other items' complete component/count totals are
preserved in the baseline and compared after transfer. Native give remains
responsible for exact component-preserving transfer into the implicit owner,
no drops, capacity checks, same world, four-block reach and both claim checks.
The policy uses a conservative three-cell-distance bound in addition to the
host's precise fresh reach witness. It never accepts a recipient argument.

The existing registration and capability schema validator gates the mapped
`giveName`; the proposed payload validates against canonical `mc.give` schema.
The host must verify that mapping is actually the advertised canonical give,
not an unrelated permissive actuator. There is no shared operation-table edit.

## Host dispatch protocol (suggested mechanism)

Required invariant: persistence or an async read cannot reopen revoked authority.
A host embedding this pure leaf must use its existing serialized custody loop:

1. Pull fresh state/inventory and registry through the current trusted route,
   obtain authoritative world/reach/identity, and recheck custody after reads.
2. Call `policy`, persist the mutated memory (including pending intent) before
   dispatch, then re-read and validate authorization and unchanged inventory
   under that same exclusive custody. Never dispatch a restored pending intent;
   reconcile it outside this policy. There is no uncertain-effect replay.
3. Revalidate current capability and native final admission at the actual
   `io.act(giveName, payload, app)` boundary. Use the emitted canonical payload
   only; do not translate via the shared runner (which does not map give).
4. Correlate the actual terminal receipt to the emitted tag. After the receipt,
   obtain a fresh observation newer than the pre-give baseline under unchanged
   custody; pass both to `policy`. Only exact done/given item+count and the exact
   inventory/component decrement, reserve intact, can complete. Missing receipt
   waits without effects; ten-second expiry latches unknown. Receipt-only,
   partial, contradictory and failed results never complete or retry.
5. Call `retire` synchronously before awaiting Stop, on offline/disconnect,
   custody loss, deadline or host teardown. Discard unsent proposals and fence
   the native callback. A pending Stop cannot wait for its receipt to retire
   this policy. Terminal memory ignores late/duplicate results permanently.

This is a policy boundary, not a new runtime or production host. Exclusive
inventory custody and host correlation are essential: aggregate conservation
alone cannot distinguish an unrelated external writer from this transfer.
Owner inventory gain/physical delivery is not independently measured here.

## Fixture verification

    node --test skills/cogent/tests/handoff-surplus.test.mjs
    npm --prefix skills/cogent test

Fixtures cover exact bounded count/reserve, missing surplus, unsupported give,
stale/unknown identity, foreign/offline owner, mixed/named target stacks,
component and total conservation, partial/failure/uncertain receipts,
Stop/presence/body/custody/session ABA and late duplicates. They do not qualify
native callbacks, Paper, production integration or the full strategy catalog.
