# Colympics wool monument grader

Offline completion check for the Colympics wool event. It reads two complete
trusted-world snapshots of the same designated cells and reports whether the
monument went from incomplete to exact final colors inside the fixture window.

This is not maze solving, village tally, catalog runnable promotion (see #596),
or physical Paper execution. Passing fixtures never qualify a live world.

## Required invariant

Completion is true only when:

1. The fixture names event `wool`, version 1, a positive deadline ≤ 600 s after
   start, and unique target cells whose blocks are ordinary `minecraft:*_wool`.
2. Exactly two observations exist, phases `initial` and `final`, both
   `source: trusted-world` and `complete: true`.
3. Both snapshots cover the target set exactly, share the fixture `runId`,
   `dimension` and `actorId`, start at `startMs`, and finish after start and no
   later than `deadlineMs`.
4. At least one designated cell is initially the wrong material, and every
   designated cell is exactly the named wool at the final snapshot.

Partial progress, idle worlds, swapped colors, other blocks, already-complete
starts, extra/missing cells, untrusted sources, incomplete scans, mismatched
attribution, or out-of-window times are not completion. Invalid input is
`status: invalid` with null counts. `physicalExecution` is always `unverified`.

The caller must establish that the JSON is a trusted world observation. A label
in the file does not create that trust.

## Suggested mechanism

```sh
node --test evals/colympics/wool-score.test.mjs
node evals/colympics/wool-score.mjs INPUT.json
```

Input is `{fixture,observations}` and at most 1 MiB. Exit 0 is complete, 1 is
incomplete, 2 is invalid/usage. Parse errors print the invalid result without
paths or bodies.
