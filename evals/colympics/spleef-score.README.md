# Offline Spleef survival grader

`scoreSpleef(input, authority)` and `SOURCE_REVISION` are standalone ESM exports
from `spleef-score.mjs`. No runner/catalog integration or actions are added.

Every result says `evidence: "offline-authored-fixture"`. This is not Paper
execution, live-model evidence, launch clearance, or completion of idea #130.
No production trusted-capture producer is supplied. Passing a model-authored
object as `authority` does not make it trusted.

## Pinned source, inspected before implementation

Repository: https://github.com/softmax-universe/coworld-minecraft
Revision: `736906bc661d367a6406601f13cbae9d678f955e`.
All paths below are relative to that immutable revision:

- `game-pack/colympics.json`, `spleef`: survival seconds, storm phases/banking,
  storm discoveries, teammate refreeze, conserved snowballs.
- `scripts/colympics-run.mjs`: starts the dedicated event, reads server result,
  and appends seat/controller reports. Those reports are not world evidence.
- `server/plugins/colympics/src/main/java/com/softmax/colympics/Game.java`:
  SPLEEF uses Course; ordinary death loses the player.
- `.../Course.java:59-71,168-175,198-225,255-260,301-304`:
  initial ice, three snowballs, bounds, tick XP, warning/melt predicate,
  phase-set completion, refreeze interaction, early bank eligibility.
- `.../Match.java:15,118-205`: Y=96; level reset; death below Y-2 before
  Course.tick; active roster; pot/forfeit/bank; completion gate of 200 ticks.
- `.../Colympics.java:140-168,209-213`: bell/command admission, lethal damage,
  disconnect elimination. A snowball is held while right-clicking the threatened
  block; the brief does not authorize implementing a throwing act.

## Deliberately narrow source-faithful subset

One actor, first seat, practice level 1 only, from initial tick 0 through its
first bank, loss, or phase-set clear. No multiplayer, train/heldout structures,
level-two transitions, refreeze/inventory mutations other than exit cleanup, combat, throwing, Discovery
or Connection scoring. The complete 10x10 floor is checked against the source
storm predicate for a no-refreeze window. Source Discovery is deduplicated across
levels, so it is not inferred here. Three snowballs must remain until exit; post-bank/loss snapshots must show zero,
as Match.exit clears inventory. Clear without exit retains three.
The optional post-clear gate permits banking before the next level, not additional
survival XP. A raw source receipt/ledger alone cannot prove a complete window;
this schema requires additional trusted world snapshots.

Required invariant: input frames and normalized event rows must come from a
caller-owned, complete world/event capture, with authority obtained independently
of helper/model reports. Capture pins actor, episode, world, policy, source revision
and capture identity for the entire window. Strings are identity checks, not
cryptographic provenance. Suggested future mechanism: a runner-owned trusted
capture adapter, never credentials or provenance fields supplied by the helper.

The source is not last-player-standing. At level 1, XP occurs at ages
20/40/60/80/100/120; warnings at 30/90; melts at 60/120. Each melt stakes one
Glory; the second completes the phase set and awards conserved snowballs. The
source checks floor-mod `(3*x + z + phase + floorMod(seed,5)) % 5 == 0` for
level-one warnings. World floor order is x-major (`x*10+z`), Y=95.

A bank is accepted after the tick's event processing at ages 60..84 inclusive,
or during the gate starting at age 120. It exits the actor and cashes the pot;
clear alone does not bank. Tick 320 transitions to level 2 and is unsupported.
A loss retains already-earned XP and phase count but forfeits unbanked pot.
There is no minimum duration guessed from a helper's claimed elapsed time.
Coordinates are absolute; block X/Z use mathematical floor, range 0..9;
source death plane is strictly `y < 94` (94 itself is not a fall).
Snapshots do not try to simulate Minecraft physics: unsupported ground and
midair positions are not by themselves elimination; the trusted per-tick Y and
elimination events determine it, as in source.

## Strict JSON input schema

`authority` is a separate caller-owned object with exactly:

    actorId, episodeId, worldId, policyId, captureId: strings [A-Za-z0-9_-]{1,80}
    sourceRevision: SOURCE_REVISION
    channel: "trusted-world-event"
    capability: "spleef-move-bank-v1"

`input` has exactly:

    schema: "spleef-window/v1"
    sourceRevision: SOURCE_REVISION
    game: "SPLEEF"
    split: "practice"
    level: 1
    seed: integer -999999999..999999999 (runner bound)
    frames: 2..321 frames, one for every tick starting at zero

Each frame has exactly:

    actorId, episodeId, worldId, policyId, captureId: identical to authority
    origin: "trusted-world-event"
    tick: contiguous integer 0..319 (320 rejected as level transition)
    age: min(tick,120) (frozen during completion gate)
    x,y,z,health: finite numbers; |x|,|z|<=30000000; -64<=y<=320; 0<=health<=20
    online,active,lethalDamage: booleans
    snowballs: 3 before exit, 0 at a bank/loss exit
    floor: dense array of exactly 100 ICE/RED_CONCRETE/AIR strings
    events: ordered array of 0..8 normalized event objects
    end: null | "banked" | "cleared" | "fell" | "left-ice" | "eliminated"

Tick zero must be active/online at (2.5,96,2.5), health 20, all ice, no events.
Terminal must be last; no missing initial/terminal, sparse/omitted ticks, duplicates,
unknown keys, source/policy/world/actor switches or non-finite/fractional clocks.
The input is JSON data, not accessors, proxies or executable objects.

Each event has exactly `{id, kind, amount}`. ID uses the same bounded string
syntax and is unique across the window. Actor binding is inherited from its
frame; there are no unbound roster events. These are normalized trusted semantic
rows, not verbatim server ledger rows. Normalization excludes unscored Discovery
and maps source rows as follows, preserving order:

    XP "second survived"                  -> second-survived, 1
    pot "storm phase survived"            -> phase-survived, 1
    Wealth "rescues conserved"            -> rescues-conserved, 3
    cleared "Storm survived"              -> cleared, 1
    Glory "cashed in"                     -> cashed-in, current pot
    forfeited <loss reason>                -> forfeited, current pot
    exit <loss reason or banked>           -> exit, 0

Loss end must match observed fall, bounds exit, lethal health, trusted lethalDamage
event or disconnect. lethalDamage is the trusted damage callback predicate, not
a helper statement; source cancels lethal damage before elimination and can retain
positive health. Frames are post-event/post-exit snapshots. During the completion
gate, tick-based fall/bounds checks pause (Match.tick returns before them);
lethal-damage/disconnect callbacks remain active.
At a loss tick, no XP/melt/clear credit is accepted. Complete non-loss event rows
and the storm world state must agree; neither a clear row nor a helper claim
can manufacture survival or a bank. No actions/extra capability are silently
assumed. No mutation of the inputs occurs.

## Result

Always returns an object, for JSON input, with:

    valid: boolean (complete accepted evidence, not event success)
    reason: reject code, or accepted terminal kind
    evidence: "offline-authored-fixture"
    success: valid bank or phase-set clear, never a loss
    survivalSeconds: source tick XP count, not wall-clock duration
    phasesCompleted: number of melts survived (0..2)
    phaseSetCompleted: whether the two-phase level was cleared
    bankedGlory: pot cashed at bank; otherwise 0
    unbankedPot: 2 only for clear without bank; loss forfeits it
    conservedSnowballs: 3 only when phase set completed

Invalid input has all scores zero and both success/completion false. Reject
reasons distinguish missing trusted authority, unsupported capability/scope,
noncontiguous timestamps, binding changes, missing terminal, incomplete floor,
elimination masquerading as survival, storm/event mismatch, duplicate event,
bank outside window and unsupported level transition. Valid failure evidence is
not confused with invalid evidence.

## Verification

    node --test evals/colympics/spleef-score.test.mjs

Fixtures are hand-authored deterministic JSON windows. They cover clear/bank/loss,
exact bank and death/bounds boundaries, negative seeds, missing/forged/repeated
rows, absent samples, unrelated actors, world/policy switches and unsupported
capability. They are not captured Paper episodes. The repository's independent
physical regression gate remains required for this non-prose change; offline
unit results do not replace it. Future capture/runner wiring remains separate.
