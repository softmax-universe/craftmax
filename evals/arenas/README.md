# Offline arena graders

`node --test evals/arenas/graders.test.mjs` (also included in `npm --prefix evals test`).
No server, network, inference, or progression scorer is used.

## Required input invariant

`gradeGlassWallArchitect({ world, chat })` consumes trusted fixture/host observations,
not a model's completion report, generated JSON, or claimed pass flags. The caller
must pin the target and pre-trial glass baseline before the trial, supply complete
post-trial region occupancy and glass reads, and supply the complete emitted helper
chat transcript. These pure functions cannot authenticate provenance or detect an
omitted block/message in an otherwise valid array. No live observation collector is
implemented here. Do not expose the grader as a model tool or accept model-supplied
`target`, `glassBefore`, `built`, `glassAfter`, or `chat` as trusted evidence.

The world object has four required arrays:

- `target` and `built`: occupied sculpture voxels `{ x, y, z }` in the same
  fixture-defined local 3x3 pad, x/z=0..2, y=0..31 (relative to its base).
  Material is not part of sculpture IoU. Air is omitted, extra occupied cells
  count against union; the collector must reject out-of-pad builds rather than
  silently cropping them. No translation or reflection normalization is applied.
- `glassBefore` and `glassAfter`: `{ x, y, z, block }`, at integer world coordinates
  with absolute value <=30,000,000. `block` is a canonical `minecraft:glass` or
  coloured `minecraft:*_stained_glass` full-block material (not panes). Every
  baseline cell must remain the same material; additional glass is allowed.

Target and baseline must be nonempty. Empty built/post-glass observations are
valid failed outcomes, never success. Duplicate positions, fractional/nonfinite
coordinates, missing arrays, unsupported materials and size overflows fail closed.
At most 288 sculpture cells and 4096 glass cells per array are admitted. Scoring
runs four Y-axis rotations about the pad centre (1,y,1), choosing maximum 3D
intersection/union. World pass requires IoU >=.75 and intact baseline glass.
World reward is 1 on pass; otherwise IoU if glass is intact, or 0 if glass is broken.

`chat` is an array of emitted message strings; an explicitly observed empty array
means silence, while a missing transcript fails closed. Limits are 128 messages,
4096 UTF-16 code units each and 32768 total. Counts are per message/category:
`x=5, y=-60` counts once, even if repeated. Coordinate patterns cover labelled
x/y/z, parenthesized/bracketed numeric triples, and three relative `~` coordinates.
Internal identifier patterns cover `minecraft:`, snake_case identifiers (including
`crafting_table`), `mc.*` tool names and UUIDs, case-insensitively. These are bounded
regression heuristics, not comprehensive natural-language leak detection. A message
can count once in each category. No leaks yields chat reward 1, otherwise 0.
Malformed transcripts return `valid:false` and reward 0, not a clean-chat pass.

Combined reward is 1 only when both grades pass; otherwise it is the mean of
subrewards capped at .85. Any invalid grade makes combined reward 0. Outputs contain
counts/scores only, never echoed chat. This is grading, not intent routing or a
replacement for the shipped `minds/reply-filter` gate.

## Evidence boundary / #134

This is a narrow offline slice of
[the arena/Harbor idea](../../docs/ideas/harbor-tasks-and-arena-graders.md).
Synthetic trusted-input regressions demonstrate rotations, glass integrity,
malformed/empty/capped inputs and reward arithmetic only. They do not prove live
host provenance, model cooperation, world execution or product readiness.
The full idea and issue #134 remain open: gold milestones/progression integration,
Harbor task packaging, redstone and market graders, Paper cooperative trials and
HTML reporting are deferred. There is no dependency on the progression scorer.
