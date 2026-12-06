# Grounded owner camera regression

The replies → authored-programs → grounded-owner Paper order reproduces the
`06c70dcbcdcce9d48b2493ff0dbc56ee961cf2c9a3cbbf1dbe9838e13842ff80`
missing recording. This is scene drift, not a grounding defect: the preceding
villager interaction leaves the returning owner's camera at yaw -45, pitch 16.35.
The shared fixture teleports position without specifying rotation. Its actual
`mc.heard.looking_at` is stone at (4,77,4), whereas both existing owner recordings
were authored with a null ray. Terrain/position reset alone does not reset view.

The owner Paper test now points the real client horizontally into the cleared
plot, observes the server's near-zero pitch, and requires an exactly null ray on
every actual owner envelope. No event or prompt field is overwritten. Recordings,
production grounding and the preemption assertions are unchanged. Angle conversion
can leave a sub-microdegree remainder; ray equality itself has no tolerance.

The additional opt-in Paper regression explicitly recreates the inherited camera,
checks the exact dirty ray against owner-visible blocks and authoritative RCON,
and requires the original missing hash. After the same camera setup, real chat
must reach the unchanged recording. The original test still proves the held real
place receipt, come/stop ordering, ignored late receipt and physical three-view
observations; it does not claim physical overlap or live-model accuracy.

Reproduce on an owned disposable Paper with its environment loaded:

    CRAFTMAX_REPLY_PAPER=1 node --test evals/replies/paper.test.mjs
    CRAFTMAX_PROGRAM_PAPER=1 node --test evals/programs/paper.test.mjs
    CRAFTMAX_PROGRAM_PAPER=1 node --test evals/programs/owner-paper.test.mjs

The preserved baseline runs use base 1523d338a508fe119c0d3dbcf7660906e469af76.
The affected fixture/replies/programs bytes are identical to the reported failing
main 64707b55d2c500e472bc0334eb6815100ebc0e9f (verified with git diff).
All execution uses recorded/scripted ports; no provider selection or model spend.

## Results

- Before: replies 2/2 and authored programs 20/20 (80 acts) pass; owner preemption
  fails with the exact missing hash. Original failure is in `baseline-owner.tap`.
- After, in the same order: replies 2/2, authored programs 20/20 (80 acts), grounded
  owner plus physical-camera regression 2/2 pass (`fixed-*.tap`).
- Camera-reset omission mutant fails at the authoritative rotation convergence
  fence (`camera-mutant.tap`); the temporary mutant file was removed.
- The first helper version incorrectly required mathematically zero pitch;
  `fixed-owner-first.tap` preserves that failed intermediate check. Paper retained
  3.8147076E-7 degrees after client angle conversion; the final ray remains exactly
  null and the deliberately downward negative control remains exactly stone.
- `npm --prefix evals test`: 78 pass, one opt-in skip on repeat. The first run's
  unchanged `reply-wire.test.mjs` child hit its 30-second spawn timeout during
  concurrent validation; no timeout or assertion was changed (repeat: 10.4 s).
- `node --test evals/villager/*.test.mjs`: 11/11; guarded villager eval 166/166;
  network-guarded `npm --prefix minds test` passes (380-test unit summary).
- `PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes
  --quiz`: PASS, 96 checks. Repoptimizer was an isolated sibling clone because
  this worker did not have the `repopt` entry point installed.
