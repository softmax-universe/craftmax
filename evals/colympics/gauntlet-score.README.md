# Offline gauntlet wave grader

Run `node --test evals/colympics/gauntlet-score.test.mjs`.

`scoreGauntletWave(context, events)` is a pure, bounded, opt-in offline reducer.
It does not spawn mobs, execute actions, run Paper, or add a catalog/regression
score. Its output is explicitly `evidence: 'offline'`, not physical proof.

## Verified source and scope

Ported after reading these files at
[`softmax-universe/coworld-minecraft@736906bc661d367a6406601f13cbae9d678f955e`](https://github.com/softmax-universe/coworld-minecraft/tree/736906bc661d367a6406601f13cbae9d678f955e/server/plugins/colympics/src/main/java/com/softmax/colympics):

- `Combat.java`: `open`, `tick`, `death`, `use` (revival), and `kill` attribution.
- `Match.java`: active players, per-player `lose`, `complete`, level/age lifecycle.
- `Colympics.java`: kill callbacks require an active roster player; lethal player
  damage invokes `death`; interactions require an active roster player.

Levels 1..3 spawn level+1 mobs in source order. The last mob is a HUSK at
levels 2/3; otherwise index modulo 3 == 1 is SKELETON, the rest ZOMBIE.
The level-3 champion's health and equipment/positions are not simulated.
Completion checks all identified mobs' deaths BEFORE `age > 1200`. A foreign
or environmental killer can make a source mob dead but receives no roster
kill credit; a foreign mob can never satisfy this wave. Despawn is not death.

First solo knockdown recovers immediately. First team knockdown leaves the
actor down until a standing teammate uses that actor's red block. Duplicate
knockdowns while down are ignored. A second knockdown eliminates that actor,
not automatically the surviving team. The source tests whole-team-down only
when adding a first-knockdown actor to the down set, not after a second-down
elimination. Thus eliminating the last standing teammate can leave another
actor down but still active; later mob deaths can still clear that wave. This
source edge is deliberately retained, not repaired by the offline grader.
Revival does not reset the knockdown count. Down-but-active actors receive
completion XP/stake, just as `m.players()` includes them in the source.
`kills` and `revives` are diagnostic counts, not the full multi-axis ledger;
only wave XP/stake are projected. No banked Glory, discovery, supplies, flank,
nightwatch, episode deadline, disconnection or cross-wave simulation is claimed.

## Recorder boundary (required invariant)

Context and the event tape must come from a trusted recorder, separate from
candidate/player output. This function validates shape and causal continuity;
it cannot authenticate a fabricated tape or detect omitted same-age callbacks
whose sequence numbers were rewritten. Do not use agent-reported kills, final
entity absence, or a candidate-provided roster/manifest as authority.

Context: `{waveId, level, roster: [actorId, ...], mobs: [{id, type}, ...]}`.
Roster order is the original wave roster (1..4 distinct IDs); the mob manifest
is the complete identified spawn list in source order. IDs are 1..80 ASCII
letters/digits/underscore/hyphen; player and mob identities must be disjoint.
This one-wave projection begins with every roster actor active and no downs.

Every event has `{waveId, seq, age, type, ...}`. Sequence starts at 1 and must
be contiguous; order is never sorted or repaired. Age begins at zero. Tick
means the invocation of `Combat.tick`, increments age by exactly one, and
settles deaths or timeout. Other callbacks occur at the current age before
the next tick. A recorder must preserve callback order (including player
knockdowns before the completion check), not infer events from snapshots.

- `tick`: no additional fields.
- `mob_death`: `mobId`, optional `killer` (actor ID, foreign ID, or null).
- `mob_despawn`: `mobId`; recorded absence only, never increments deaths.
- `knockdown`: `actor` must be on the roster and not already eliminated.
- `revive`: standing `actor`, downed `target`, and witnessed relative block
  coordinates `x = 4 + roster.indexOf(target), y = 0, z = 4`.

A terminal tape ends at the first clear or all-player loss; trailing callbacks
are refused. Unknown events, malformed identities, sequence/tick gaps,
wrong-wave rows, impossible revivals and duplicate identified deaths throw
`TypeError`, rather than manufacturing a score. Empty/truncated preterminal
history reports `status: 'incomplete'`, never pass. A death-only tape still
needs the tick that observes the clear. Limits: 4 players, level 3, age 1201,
4096 events; these bound work and intentionally exclude full episodes.

The result includes wave status/reason/terminal age, exact dead mob IDs, and
per-roster actor status, downs, solo recoveries, kills, revives, completion XP,
stake and loss reason. A wave can be cleared while an eliminated actor remains
lost; consumers must inspect the actor result, not credit every roster member.
