# Deep-dive floor grader (offline only)

`node --test evals/colympics/deep-dive-score.test.mjs`

This is minesweeper, not an underwater event. The implementation was checked
against [`Puzzle.java`](https://github.com/softmax-universe/coworld-minecraft/blob/736906bc661d367a6406601f13cbae9d678f955e/server/plugins/colympics/src/main/java/com/softmax/colympics/Puzzle.java)
(DEEP_DIVE open/use/tick, adjacent/deducible), and `Match.java` at the same commit
(LEVELS=3, Y=96, LIMIT=12000 ticks, lead, players, lose/exit). It grades one
initialized floor, not the match's five-axis ledger or episode progression.

Required invariant: the caller supplies an independently trusted initial pit
layout and ordered observation evidence. A trial must never supply its own
`trusted` object. This pure reducer cannot authenticate a producer, detect an
omitted trailing suffix, or establish that any action occurred on Paper. It
has no I/O, executor, catalog registration, runnable event or qualification
claim. A successful prefix cannot be promoted to episode or live success.

## API and evidence

Import `gradeDeepDive({trusted, observations})` and `SOURCE` from
`deep-dive-score.mjs`. Inputs are JSON-compatible values.

`trusted` has:

- `source`: exported immutable `SOURCE` string;
- `runId`, `floorId`, `worldId`: nonempty strings, <=128 characters;
- `seq`: initial floor-local observation sequence, safe integer >=0;
- `tick`: initial match tick, integer 0..11999;
- `level`: integer 1..3 (size is 3+level);
- `players`: ordered active roster at initialization, 1..4 distinct
  `{actorId, connectionId}` pairs (each ID nonempty, <=128 characters);
- `pits`: exactly level+1 unique integer logical indices, excluding 0 and
  size*size-1. The layout belongs to initialization, not a final snapshot.

An observation has `id` (unique nonempty <=128), `runId`, `floorId`, `worldId`,
`actorId`, `connectionId`, `seq`, `tick`, `x`, `y`, `z`, `held`, `sneaking`,
`result`. Actor and connection must match the initial roster; scope must match
exactly. `seq` is contiguous from initial seq+1; `tick` is nondecreasing and
less than 12000. No gap, duplicate, foreign row, missing result or stale
connection may contribute partial credit. All invalid tapes return score zero.
An empty tape is valid partial evidence, never completion; missing tape is invalid.
At most 512 observations are accepted. IDs and coordinates are bounded; position
coordinates are integer world block coordinates within +/-30000000.

`x,z` use upstream arena coordinates, `y` is absolute world Y (floor=95).
Logical cell k=z*size+a maps to x=2+a solo; in teams add one for a>=floor(size/2).
The physical separator x=2+floor(size/2) is a no-op. `held` is `stick` or `other`
(the observer normalizes all non-STICK materials); `sneaking` is boolean.
Tick-generated on-ground floor uses are normalized as held=`other` observations.
No raw position snapshot alone counts as an opening.

`result` is exactly one of these, with no extra keys:

- `{kind:'opened', probesRemaining:N, adjacentPits:N}` for a newly safe tile;
- `{kind:'marked', probesRemaining:N}` for a pit safely probed;
- `{kind:'lost', probesRemaining:N}` for an unprobed pit;
- `{kind:'shared', probesRemaining:N}` for the first own opened-clue sneak;
- `{kind:'ignored', probesRemaining:N}` for an otherwise ignored tap.

The reducer independently computes and compares this result. Do not use
trial-reported aggregate counts, win booleans, claimed pit layouts or block
colours as substitutes for observations. Suggested mechanism: a trusted capture
adapter normalizes source use callbacks and records these rows; implementing
and qualifying such a producer is explicitly outside this slice.

## Source semantics and output

Each player starts with two probes. A held stick consumes one only on a new
owned eligible tile, including safe tiles; exhausted sticks behave like bare
hands. Already opened/marked cells do not consume probes or add progress. Safe
cells report their eight-neighbour pit count. Every safe cell must be opened;
marking all pits is not required. Score is unique opened safe tiles / total
safe tiles, with `complete` true only at the source completion transition.

Teams use the source rotating lead: roster[(level-1)%roster.length] owns the
left half, all others the right. Sharing is checked before half ownership on
already opened tiles. On unprobed pit loss the player exits; `players()` then
changes solo/half translation for subsequent uses, while the original reader
identity stays fixed. Connection changes, arbitrary exits, banking, death,
late joins and new floors need a separate capture/episode contract; they are
not silently inferred. Rows after floor completion or from a lost actor are invalid.

The result reports `status` (`invalid`, `partial`, `lost`, `complete`), `complete`,
`score`, `evidence:'offline-only'`, `runnable:false`. Valid tapes additionally
report sorted logical `opened`/`marked`, `safeTiles`, per-player
`probesRemaining`/`connectionCredit`, `uncertainStep`, and source floor `stake`.
`lost` means no active players remain; a surviving team's prefix stays partial.
The clue/deduction and uncertain-step logic mirrors upstream; `stake` is not
cashed-in Glory. XP, relic discoveries/wealth, prior pot, banking and episode
outcome are intentionally not scored. No output grants world authority.

The dedicated leaf CI workflow runs the exact acceptance command on PRs,
merge groups and main. No shared catalog, executor, recording or freeze hash
is modified. The required static send census registers this I/O-free module
as fixture-only; that inventory is not execution or physical evidence.
