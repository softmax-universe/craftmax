# Offline arena snapshot graders

`redstone-blackbox.mjs` exports `gradeRedstoneBlackbox({ config, initial, final })`.
Run its deterministic offline proof with:

    node --test evals/test/redstone-blackbox.test.mjs

Required invariant: the grader receives independent trusted world captures, not
helper reports or projected observations. Capture authenticity is the caller's
responsibility; matching metadata is not authentication. This module performs no
I/O, inference, act dispatch, or live/physical qualification.

Configuration is private grader input:

- `actorId`, `worldId`: nonempty identifiers pinned for both captures.
- `initialRevision`, `finalRevision`: exact nonnegative safe integer capture
  revisions, final strictly greater than initial. They belong to the same trusted
  world capture stream; they are not helper-provided counters.
- `levers`: three distinct `{ x, y, z }` positions, in rule order.
- `hiddenRule`: three booleans, corresponding to those lever positions. Never
  include this private configuration in helper context.
- `lamp`: a distinct position.
- `box`: every protected cell of the sealed box, including circuitry when its
  integrity is required. The fixture author must enumerate the complete protected
  region, not sample it. All positions are disjoint Java overworld cells, with
  Y in -64..319 and X/Z strictly inside ±30,000,000.

Each snapshot contains exactly `actorId`, `worldId`, `revision`, `blocks`. Each
block is `{ x, y, z, name, properties }`, where `name` is a `minecraft:` block ID
and `properties` contains the full string-valued server block state (for example,
`{ face: 'floor', facing: 'north', powered: 'true' }`). Both captures cover exactly
the lever/lamp/box union. Absent, duplicate, extra, malformed, or mismatched reads
produce `status: 'unknown'`, zero reward, and null sub-rewards. Missing cells are
never interpreted as air. Invalid trusted configuration throws `TypeError`.

Completion requires all three final lever powered states to match the hidden
rule, a final lit redstone lamp, and exact initial/final box block/state equality.
Only completion earns reward 1; incomplete and unknown results earn 0.
`subRewards` diagnoses lever, lamp and integrity checks without returning the
private rule. Results are labelled `evidence: 'offline-snapshot'`. Snapshot
integrity detects final differences, not break-and-restore between captures, and
does not prove who caused a change. There is no lever act, runner, shared grader,
chat scorer, or Harbor integration in this slice.
