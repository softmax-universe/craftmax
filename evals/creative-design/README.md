# Recorded creative-design eval (CB-1)

Required invariant: a figure cannot pass from its name, part labels or completion
prose alone. `rubric.mjs` checks occupied coordinates/material differences,
ground-plane connected components, separation/height of legs, torso/head layout,
hollow tower/battlements, branching canopy, paired wings/tail or chair seat/back.
The cow additionally requires contrasting markings and paired horns.

Six authored recorded JSON programs (no model invocation): cow, pig, castle
 tower, tree, dragon and chair. There are four committed isometric PNGs per
program. Cow uses the current executor palette; pig/tree include desired wool
colours and remain draft-only until the independently owned palette slice ships.
A castle tower is not the multi-tower enclosing castle required by CB-7.

Suggested mechanism:

    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test minds/test/creative-design.test.js
    node evals/creative-design/run.mjs

The first command is discovered by `npm --prefix minds test`. It tests limits,
all DSL operations, deterministic artifacts/renders, PNG decoding/transparency,
full-view bounds, the typed placement bridge and every committed golden. Solid
box, one-material cow, removed leg/head, removed battlements/canopy/wings/back
are failing controls, not canned approvals. Networking stays disabled.

Golden maintenance is explicit, never part of tests:

    node evals/creative-design/run.mjs --write-goldens

Only do this for an intentionally reviewed visual/fixture change. Inspect all
four views, keep structural/negative controls intact and review the PNG delta;
do not regenerate goldens to hide drift. The initial recorded set is qualified
by geometry assertions and visual inspection, not a live vision-model verdict.

Previews are labeled drafts, not execution authority or stock observations.
No Minecraft blocks or inventories are mutated by this eval. CB-7 owns real
world/owner/wire equality, survival conservation and the full creative pipeline.
