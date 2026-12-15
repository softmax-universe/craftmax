# Offline Colympics BOAT level scorer

`scoreBoatRace(input, trusted)` is a standalone, synchronous ESM export from
`boat-score.mjs`. It opens no connection and introduces no boat act. This is a
narrow, source-faithful single-actor/single-level projection, not a runner or
catalog implementation. It does not mark idea #130 complete.

## Source inspected before implementation

Pinned upstream: `softmax-universe/coworld-minecraft` revision
`736906bc661d367a6406601f13cbae9d678f955e`.

- [game-pack/colympics.json](https://github.com/softmax-universe/coworld-minecraft/blob/736906bc661d367a6406601f13cbae9d678f955e/game-pack/colympics.json), BOAT brief: race east on ice, distance/finish time, team clearing, gold ring.
- [scripts/colympics-run.mjs](https://github.com/softmax-universe/coworld-minecraft/blob/736906bc661d367a6406601f13cbae9d678f955e/scripts/colympics-run.mjs), lines 112–120, 171–185: starts the plugin episode through RCON and reads its result file; controller terminal output is separate seat metadata, not an authoritative score. Its 600-second wall deadline is not the per-level limit.
- [Course.java](https://github.com/softmax-universe/coworld-minecraft/blob/736906bc661d367a6406601f13cbae9d678f955e/server/plugins/colympics/src/main/java/com/softmax/colympics/Course.java), lines 19–23, 46–57, 109–113, 146–167, 227–228: end `9+3*level`, limit `1200-80*level` ticks; timeout is checked first. Only a player riding a Bukkit Boat with `abs(blockZ)<=2` earns progress or finishes. Distance uses the high-water block X, capped at the end for XP. Finish time XP is `max(1,(limit-age)/100)` using integer division. Timed finish stakes `1+(limit-age)/100` in the unbanked pot.
- [Match.java](https://github.com/softmax-universe/coworld-minecraft/blob/736906bc661d367a6406601f13cbae9d678f955e/server/plugins/colympics/src/main/java/com/softmax/colympics/Match.java), lines 65–73, 118–145, 146–205: coordinates are world block floors, start is x=.5/y=96, levels 1–3, age starts at zero and increments before Course.tick. Match checks its 12000-tick episode deadline and y<94 death before Course.tick. Completion gates, banking and next-level progression are distinct mechanisms.

## Trust and supported window

Required invariant: only the evaluator may provide `trusted` and populate the
observation stream from its own authored fixture. Never accept either from a
helper response, controller terminal, model, player chat or arbitrary report.
The function verifies exact actor/world/run/observer bindings and complete tick
coverage; string labels cannot authenticate their own origin. There is no live
observation producer in this change. Future wiring must enforce this invariant
outside the pure scorer, not merely copy a helper's values into these fields.

The supported fixture is one uninterrupted, active BOAT level, beginning just
after Course.open and ending at the actor's first eligible finish or the level
timeout. One observation must be present for every age, including unscored age
zero. Samples describe player state at Course.tick evaluation (before that
tick's scoring). They must be trusted evaluations, not arbitrarily sampled
movement packets or wall-clock snapshots. No interpolation is performed.
Retirement, disconnection, death, removal from the active roster, banking,
external episode timeout, paused completion gates and multi-level transitions
are excluded. The caller must not label such windows as uninterrupted. Y<94
is explicitly refused, as its Match death path needs evidence outside this
subset. Other Y values are not used as an invented finish-height condition.

The source has three levels, multi-player gates, five reward axes, clearing
interactions and coin/bank mechanics. This module does not reproduce that whole
event. In particular, individual `finished` is not full episode completion,
`timedFinishPotIncrement` is not banked Glory, and no Discovery, Connection,
Wealth, coin, pot carryover or interaction rewards are inferred from positions.
It never asserts actual boat capability from observed race completion.

## Exact input schema

All objects are plain JSON-like objects with exactly the listed fields. Unknown
fields (including `finished`, `score` or helper terminal claims) are rejected.
Identifiers are 1–64 ASCII letters/digits or `_ . : -`.

`trusted` (evaluator-owned, separate second argument):

    {
      evidenceKind: 'offline-authored-fixture',
      actorId: 'seat-a', worldId: 'arena-1',
      observerId: 'fixture-observer', runId: 'run-1',
      boatCapability: 'available' | 'unavailable' | 'unknown'
    }

Capability means the separately supplied CraftMax capability assessment, not
whether the source fixture player is riding a boat. Thus an unavailable
capability and a finished authored source fixture are intentionally compatible.

`input`:

    {
      level: 1,                    // integer 1..3
      episodeTickStart: 0,          // Match ticks immediately before level tick 1
      observations: [
        { actorId: 'seat-a', worldId: 'arena-1',
          observerId: 'fixture-observer', runId: 'run-1',
          age: 0, x: 0.5, y: 96, z: -0.5, vehicle: 'boat' },
        { actorId: 'seat-a', worldId: 'arena-1',
          observerId: 'fixture-observer', runId: 'run-1',
          age: 1, x: 12, y: 96, z: 0, vehicle: 'boat' }
      ]
    }

- `episodeTickStart` is a nonnegative safe integer with
  `episodeTickStart + limit < 12000`. This conservatively excludes any window
  whose full level deadline could overlap Match's prior episode deadline.
- 2..`limit+1` observations (at most 1121). Age must equal array index, so
  missing start, gaps, duplicate/reversed timestamps and absent end are refused.
  Timestamps are integer event ages, not milliseconds; no tick-rate-to-wall-time
  assumption is made.
- XYZ are finite numbers in [-30000000,30000000]. Block coordinates are
  `Math.floor`, importantly including negative Z. Vehicle is exactly `boat`,
  `none` or `other`; `boat` means trusted Bukkit Boat classification.
- Age zero must match source spawn x=.5, y=96, z one of -.5/.5/1.5/2.5 and boat.
  It is not scored. The fourth seat starts at blockZ=2, which is eligible.
- At each later age below limit, only boat + blockZ in [-2,2] scores.
  Progress is the high-water block X starting at 0; backward motion earns zero.
  X >= end finishes. Final sample must be that first finish, or age==limit.
  Post-finish samples are rejected rather than allowing a later report to
  change the result. At exactly limit, even a boat at the finish times out;
  that terminal position earns no distance or finish reward.

## Result schema

Every result includes `accepted`, `evidenceKind`, `sourceRevision`, `reason`,
`index`, `race`, `capability`. A rejection has `accepted:false`, a stable useful
reason string, the offending observation index when applicable (otherwise
null), and null race/capability. Missing evidence is not a timed-out race.
Reasons cover `invalid_trusted_context`, `invalid_input_fields`, `invalid_level`,
`episode_deadline_overlap`, `invalid_observation_count`,
`invalid_observation_fields`, `foreign_actorId`, `foreign_worldId`,
`foreign_observerId`, `foreign_runId`, `invalid_age`, `missing_start`,
`noncontiguous_age`, `invalid_coordinates`, `invalid_vehicle`,
`unsupported_death_window`, `invalid_start_pose`, `observations_after_finish`,
and `missing_terminal_observation`.

Acceptance has null reason/index and:

    capability: { boat: 'available' | 'unavailable' | 'unknown',
                  physicallyQualified: false }
    race: {
      level, endBlockX, limitTicks,
      status: 'finished' | 'timed_out',
      finishAge,                 // integer age, or null on timeout
      terminalAge, progressBlockX,
      distanceXP, finishXP, xp,   // xp = distanceXP + finishXP
      timedFinishPotIncrement
    }

A successful return certifies only offline authored-fixture evidence. It is not
Paper execution, live model behavior, physical qualification, launch clearance,
whole-event completion or whole-idea completion. Input/output are deterministic
and the scorer does not mutate inputs. Callers deserializing external data
must impose their own byte cap before parsing; this API consumes already
materialized JSON-like values, not untrusted executable objects or proxies.

## Verification

    node --test evals/colympics/boat-score.test.mjs

Tests cover all levels, exact finish/timeout/bonus/lane/death boundaries,
backtracking, overshoot, capability separation, missing/foreign/unordered
samples, schema and numeric bounds, and self-reported finish refusal. Existing
eval tests and repository doctor/CI gates remain required; this offline score
is not wired into or substituted for the physical regression gate.
