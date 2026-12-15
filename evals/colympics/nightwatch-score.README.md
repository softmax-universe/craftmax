# Offline Nightwatch wave grader

`gradeNightwatch(json, expected)` is a standalone ESM export. Run:

    node --test evals/colympics/nightwatch-score.test.mjs

## Pinned source inspected before implementation

Source: `softmax-universe/coworld-minecraft` revision
`736906bc661d367a6406601f13cbae9d678f955e` (not a moving branch).

- [Catalog](https://github.com/softmax-universe/coworld-minecraft/blob/736906bc661d367a6406601f13cbae9d678f955e/game-pack/colympics.json#L90-L99): defend the fire; nights survived and monsters defeated.
- [Runner](https://github.com/softmax-universe/coworld-minecraft/blob/736906bc661d367a6406601f13cbae9d678f955e/scripts/colympics-run.mjs#L112-L185): starts the plugin match, reads its receipt, and appends controller terminal reports separately. Controller success is not world evidence.
- [Combat.java](https://github.com/softmax-universe/coworld-minecraft/blob/736906bc661d367a6406601f13cbae9d678f955e/server/plugins/colympics/src/main/java/com/softmax/colympics/Combat.java): fire starts at 8 (line 15); soul campfire at local `(5,0,0)`, world `(5,96,0)` (22); `level + 1` mobs (41); all dead earns XP 1 and stakes `level` (58–68); unfinished after age 1200 (70); fire damage on age multiples of 20 at squared distance strictly less than 5, loss on the eighth hit (78–95); nightwatch death exits immediately (144–146).
- [Match.java](https://github.com/softmax-universe/coworld-minecraft/blob/736906bc661d367a6406601f13cbae9d678f955e/server/plugins/colympics/src/main/java/com/softmax/colympics/Match.java): three levels, 12000-tick episode limit (15,186); reset age each wave (118–144); clear opens a 200-tick banking gate (146–152); banking converts pot to Glory (154–162). Game.java routes NIGHTWATCH to Combat and denies bank before the gate.

The brief's “night” means a cleared combat wave, not an astronomical night or an arbitrary survival duration. No invented dawn clock, kill reward thresholds, total reward, Glory or overall-match success is inferred.

## Deliberately narrow subset

One actor, solo roster, one complete wave at level 1, 2 or 3; no purchased defences and no asynchronous state changes during `Combat.tick`. The trusted observer capability `nightwatch-state-v1` promises this subset and full per-tick coverage. A defence interception can damage a mob during the fire loop; this schema intentionally does not model that path. Multi-seat attribution, protection, kills, embers, discovery, defence rewards, banking, cross-wave totals, timeout/retire/disconnect and physical combat capability are outside this export. Unsupported capture paths must not advertise this capability.

This is an offline authored-fixture contract, NOT an existing native plugin telemetry schema. The pinned runner's receipt lacks initial/fire/mob state coverage and cannot be accepted directly. No capture producer or runner wiring is delivered here. Missing or destroyed campfire observations are rejected even though the source's logical `fire` counter is separate from the block material; we never infer campfire survival from that counter alone.

## Trust boundary and input schema

`json` must be a JSON string, at most 2,000,000 UTF-8 bytes (and at most that many JS code units). Objects use exact keys; unknown keys are refused. Parsing is bounded before traversal. No IO or mutation is performed.

`expected` is a caller-owned trusted context, supplied independently of the candidate JSON:

    { episode, world, actor, policyRevision, observer,
      capability: 'nightwatch-state-v1', level: 1, startTick: 0 }

All five binding strings are 1–96 characters from `[A-Za-z0-9_.:-]`. They identify the episode, world, solo actor, immutable policy revision and trusted fixture observer. Each sample must match all bindings. `level` (1..3) and `startTick` (0..11998) independently pin the wave opening, preventing replay as another level or a shifted time window. Pins and capability are not authentication: this function does not promote untrusted JSON into trusted evidence. Callers must establish the observer and its completeness outside the candidate/helper channel. Copying helper-provided pins or accepting a helper's claimed capability violates the API contract. No signing keys or new custody system is introduced.

Envelope:

    {
      schema: 'nightwatch-fixture/v1',
      sourceRevision: '736906bc661d367a6406601f13cbae9d678f955e',
      capability: 'nightwatch-state-v1',
      level: 1,                         // integer 1..3
      outcome: 'cleared',               // or campfire_failed, knocked_out, unfinished
      samples: [initial, ...ticks, terminal]
    }

Each sample has exactly:

    {
      episode, world, actor, policyRevision, observer,
      id: 'unique-observation-id',      // same bounded identifier alphabet
      tick: 42,                        // episode tick, integer 0..11999
      age: 0,                          // consecutive wave age, initial 0
      active: true, alive: true,        // actual trusted actor state, not self-report
      campfire: 'SOUL_CAMPFIRE',        // actual block at (5,96,0) in pinned world
      fire: 8,                         // logical post-tick health, integer 0..8
      mobs: [
        { id: 'spawn-id-1', dead: false, distanceSquaredToFire: 5 },
        { id: 'spawn-id-2', dead: false, distanceSquaredToFire: 5 }
      ]
    }

2..1202 samples include wave-open state, every combat tick, and the first terminal transition. Each `tick` increments by exactly one; `age` equals the sample index. Initial mobs must all be alive and actor active/alive, with fire 8. There are exactly `level + 1` unique mob IDs in stable spawn order, never replaced or resurrected. Distances are finite numbers in 0..1,000,000 (a validation bound, not a reward threshold).

Observation phase matters: mob `dead`/distance values are sampled at Combat.tick entry, after prior external actions and Match's actor-death processing; fire, active and campfire are observed after that tick. With no mid-tick mutations or defence purchases, those mob values are also final for that tick. A solo knocked-out actor ends the match before Combat.tick, so use its last pre-cleanup roster with unchanged logical fire. After `finish()` entity cleanup is not a combat kill witness. The observer must preserve this ordering, capture the actual campfire block at every sample and reject capture gaps. The schema cannot detect a dishonest observer or destruction/replacement entirely between tick observations.

Terminal precedence: solo actor knockout; all mobs dead; age >1200; fire exhausted. All-dead is checked before fire damage and even before the wave timeout. No later samples may follow a terminal state. `active` stays true through clear (banking is separate) and is false for each supported loss. `alive` is a boolean survival witness, not health estimation. Episode deadline tick 12000 is excluded because Match ends before event processing there.

## Output

Accepted evidence returns `accepted: true`, `reason: 'complete-trusted-wave-evidence'`, `outcome`, `level`, `samples`, and `score`:

- `nightsSurvived`: 1 only for clear; otherwise 0. This is one wave, not a whole match.
- `campfireSurvived`: logical health >0 with observed campfire present throughout. Can be true on actor knockout or unfinished wave; not synonymous with success.
- `waveSurvivalXP`: 1 on clear, otherwise 0; excludes kills.
- `unbankedPotAdded`: source level on clear, otherwise 0; not banked Glory.

Invalid/incomplete evidence returns `accepted: false`, a specific `reason`, and `score: null` (never a zero-score success). Examples: `foreign-context`, `missing-or-destroyed-campfire`, `invalid-time-window`, `terminal-outcome-mismatch`, `fire-health-transition-mismatch`, `unsupported-capability`.

Every result labels `evidence: 'offline-authored-fixture'`, pins `sourceRevision`, sets `scope: 'single-seat-single-wave'`, and reports `liveCombatCapability: 'unmeasured'`, `paper: false`, `liveModel: false`, `launchClearance: false`, `wholeIdeaComplete: false`. This focused grader does not ship all of issue #130.
