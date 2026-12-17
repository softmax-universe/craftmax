# Offline blind-vault score

`gradeBlindVault(input, trusted)` is a standalone pure ESM export. It grades one
level, with an unchanged ordered roster, from authored complete fixture evidence.
It does not run Minecraft, grant action/navigation authority, reconstruct a hidden
route, or qualify live models, Paper, launch clearance, or all of idea #130.
No catalog, runner, shared reward or workflow wiring is included.

## Source inspected before implementation

Pinned upstream: `softmax-universe/coworld-minecraft` at
`736906bc661d367a6406601f13cbae9d678f955e`.

- [Catalog](https://github.com/softmax-universe/coworld-minecraft/blob/736906bc661d367a6406601f13cbae9d678f955e/game-pack/colympics.json#L112-L121): public event brief and earning descriptions.
- [Runner](https://github.com/softmax-universe/coworld-minecraft/blob/736906bc661d367a6406601f13cbae9d678f955e/scripts/colympics-run.mjs): lines 98–108 suppress blind-vault chat and distinguish helper terminal/retirement; lines 119, 173–184 read the server receipt and append controller metadata. Neither helper terminal nor receipt scores supply a complete observation tape.
- [Puzzle.java](https://github.com/softmax-universe/coworld-minecraft/blob/736906bc661d367a6406601f13cbae9d678f955e/server/plugins/colympics/src/main/java/com/softmax/colympics/Puzzle.java): lines 32, 110–125 set size `3+level`, five shared signals (`size+2-level`), private safe lanes, guide and initial positions. Lines 396–403 accept lamps 0..3 only from the guide while signals remain; meanings are team-defined, not fixed directions. Lines 443–476 retain greatest accepted column, require one-column progress in its observed safe lane, lose on traps/skips, and clear only after every walker finishes. Discovery consumes the latest pending lamp per walker; solo does not self-discover. Connection requires multiplayer and signals used strictly less than size, not aggregate team steps.
- [Match.java](https://github.com/softmax-universe/coworld-minecraft/blob/736906bc661d367a6406601f13cbae9d678f955e/server/plugins/colympics/src/main/java/com/softmax/colympics/Match.java): lines 15, 61–72, 118–152, 163–205 distinguish three levels, guide rotation, block coordinates, section clear, losses, banking and expiry before event tick 12000.
- [Colympics.java](https://github.com/softmax-universe/coworld-minecraft/blob/736906bc661d367a6406601f13cbae9d678f955e/server/plugins/colympics/src/main/java/com/softmax/colympics/Colympics.java): lines 141–159 route accepted interactions, 198–212 suppress private chat/commands and lose disconnected actors.

Narrow subset: a fixed-roster section from initial state through the first clear,
not a whole episode, banked Glory, mid-level retirement/roster changes, or later
levels joined to earlier history. Discovery counts are local observed lamp/lane
combinations, not episode-global first-seen rewards. Tick is section-relative;
the host must ensure its absolute episode deadline has not expired. A terminal
means the server's section clear (`Vault crossed`), not `seats[].terminal`.

## Trust boundary and bounded input

Required invariant: the host owns `trusted` and the complete tape. Do not pass
helper-supplied assertions through as trusted evidence. The capability label is a
host assertion of supported observation coverage, not authentication. This module
cannot authenticate JSON, discover omitted real events, or create a production
observation capability. Unsupported capture must be refused, not approximated by
sparse snapshots or reported scores. Current upstream runner does not produce
this tape; a future trusted producer/wiring is separate work.

Suggested mechanism: author deterministic fixtures in a test host. If later wired
to a real producer, capture every event-tick evaluation and every accepted lamp
interaction, with active roster/policy and episode/world identity, trap/loss and
terminal coverage. A missing/unknown trap flag is not false. No unseen lane is
inferred: safeLane is a trusted observation of the column just evaluated by the
server, never an agent guess or seed-reconstructed route.

Use plain JSON-like data, no proxies or executable objects. Decoding/transport
byte limits belong to the caller. Here all objects have exact data-field keys;
arrays must be dense, length-bounded and without extra properties. IDs match
`[A-Za-z0-9_.:-]{1,128}`; policies are immutable opaque host-selected identities
(e.g. a controller digest, or a fixed human-seat identity). All counters and
coordinates are safe integers, never coercions/NaN/Infinity.

`trusted` has exactly:

    {
      capability: 'blind-vault-complete-ticks-and-lamps/v1',
      sourceRevision: '736906bc661d367a6406601f13cbae9d678f955e',
      episodeId: 'episode-1', worldId: 'world-1', level: 1,
      roster: [{actorId:'guide', policyId:'policy-a'},
               {actorId:'walker', policyId:'policy-b'}]
    }

Level is 1..3; roster is 1..4 distinct actors in source seat order. Guide is
`roster[(level-1)%roster.length]`. Solo guide also walks. Exact identity binding
is checked on every actor observation and lamp; world/episode on every record.

`input` has exactly `schema:'blind-vault-fixture/v1'`,
`evidence:'offline-authored-fixture'`, and `records` (3..12007 entries).
Each record has `type`, `seq`, `tick`, `episodeId`, `worldId`, plus only the
fields below. `seq` starts at zero and increments by one over all records.

- `initial`: tick 0, `signalsRemaining:5`, `actors`. Exactly first, once.
- `lamp`: same tick as preceding initial/tick, `actorId`, `policyId`, `lamp`
  (0 red, 1 blue, 2 lime, 3 yellow), and post-interaction `signalsRemaining`.
  At most five accepted lamps, including repeated colours. Rejected taps are
  not accepted lamps and must not decrement the counter. Lamp meanings unknown.
- `tick`: consecutive ticks 1..11999, `actors`, `signalsRemaining`,
  `trapActivated:false`. Include idle/backtracking ticks too, not just progress.
- `terminal`: immediately after the first all-walker crossing tick, same tick,
  `reason:'Vault crossed'`, `signalsRemaining`, `trapActivated:false`.
  Exactly last. No absent, early, repeated or helper-report terminal passes.

Every initial/tick actor row has exactly `actorId`, `policyId`, `x`, `z`,
`safeLane`, `active:true`. Coordinates are integer arena block coordinates,
`x:-2..29`, `z:-5..14` (a bounded subset of source's disposable arena).
All roster actors appear exactly once; order within a sample is irrelevant.
Initial X is zero; multiplayer guide Z=-3, other walkers Z=0; solo Z=1.
Initial `safeLane` is null. Multiplayer guide observations always use null;
source excludes that guide's position from crossing checks. For each walker:

- If X is no greater than its greatest previously accepted X, safeLane is null;
  source ignores that position. This does not earn another step.
- Otherwise X must be the next column, at most size, with safeLane 0..2 and
  Z equal to safeLane. Reobserved lanes must agree between walkers; adjacent
  observed columns cannot differ by more than one (source generation rule).

These are server-evaluation observations, not proofs of physical continuous
walking between ticks. Trap/loss coverage and active-state evidence come from
the trusted host; no input coordinate implies reachability/action permission.

## Result

Always returns `{evidence:'offline-authored-fixture', accepted, reason, metrics}`.
Refusal returns `accepted:false`, a useful validation reason, and `metrics:null`;
partial or unsupported evidence never earns credit. Success returns
`accepted:true`, `reason:'vault-crossed'`, with:

- `level`, `columns`, `walkers`, total accepted walker `steps`;
- shared `signalsUsed` and `signalsRemaining`;
- `perActor`: `actorId`, `vaultsCrossed:1`, `unbankedPotIncrement:1`,
  `signalsRemainingAtClear`, `efficientCrossing` (multiplayer, used < columns),
  `observedLampLaneCombinations` (deduplicated local combinations).

Pot increment is not banked Glory. Signals-at-clear are not proof of subsequent
exit/banking. No generic reward framework or live-evidence claim is attached.

## Verification

    node --test evals/colympics/blind-vault-score.test.mjs

Fixtures cover all levels/rosters, zero/five/six signals, exact strict efficiency
boundaries, idle/backtracking, latest-lamp discovery, complete terminal coverage,
identity changes, absent/duplicate/out-of-order ticks, traps/skips, contradictory
observations, dense array/schema bounds, nonfinite counters and tick 11999/12000.
Repository acceptance additionally requires affected eval tests, doctor probes,
independent cold review and the unchanged non-prose physical CI regression gate.
