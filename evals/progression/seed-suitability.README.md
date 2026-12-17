# Offline seed-suitability grading

`node evals/progression/seed-suitability.mjs INPUT.json` prints one JSON document.
Exit 0 means grading completed (including rejected/unknown seeds); exit 2 means
invalid/unreadable input, with no input excerpts in diagnostics. Import
`gradeSeedSuitability(document)` for a pure, non-mutating grading API.

Required invariant: this is availability grading of already-authenticated survey
evidence, not seed generation, mining, pathfinding, a runner, or a played-seed
claim. Fixtures and accepted surveys never qualify physical execution. No model,
network, RCON, world edits, or spend is involved.

## Trust and pins

The caller must authenticate the survey producer and obtain the policy from its
own trusted source before combining them. A self-declared `surveySource` string
is NOT authentication. The CLI is for trusted local documents, not admission of
untrusted third-party claims. Matching pins cannot verify a producer told the
truth. Never derive a trusted policy from the survey being evaluated.

Version 1 has exactly `version`, `policy`, and `surveys`. Unknown fields are
errors. Policy fields:

- `sourceRevision`: immutable lowercase 40- or 64-hex source revision (no branch).
- `surveySource`: expected producer/version identifier, 1–128 ASCII identifier
  characters (`A-Z a-z 0-9 _ . : / -`). Survey IDs use the same alphabet.
- `dimension`: `minecraft:overworld`, `minecraft:the_nether`, or
  `minecraft:the_end`.
- `radii`: integer block radii for `tree`, `stone`, `iron`, `diamond` (0–64).
- `splits`: `{ "practice": ["1"], "heldOut": ["2"] }`. Seeds are canonical
  decimal signed 64-bit STRINGS, not lossy JSON numbers. Membership is frozen;
  duplicate seeds within/across splits are errors.

Each survey has exactly `seed`, `sourceRevision`, `surveySource`, `surveyId`,
`dimension`, `spawn`, `coverage`, `cells`. `spawn` is integer `{x,y,z}`.
`coverage` is `{min:{x,y,z}, max:{x,y,z}, complete:boolean}`, an inclusive box in
absolute block coordinates, not spawn offsets. Every cell has exactly:

    { "position": {"x": 0, "y": 64, "z": 0},
      "dimension": "minecraft:overworld",
      "resource": "stone", "reachable": true }

Resource is `tree`, `stone`, `iron`, `diamond`, or `other`; the trusted producer
normalizes tree/ore/block types. This grader does not infer a tree from a lone
log or a diamond from an item claim. `reachable` is true/false/null, describing
the producer's spawn-relative reach assessment under its pinned survey method,
not a connectivity result computed here. A resource sighting is not reach proof.
Trees require presence; stone, iron AND diamond require true reach evidence.

The complete box enumerates EVERY block, including air/irrelevant blocks as
`other`. Duplicate coordinates (even identical duplicates), mixed dimensions,
out-of-box cells and invalid coordinates fail closed. X/Z bounds are inclusive
±30,000,000; Y is -64..319 in overworld, 0..255 otherwise.

## Three-valued result

Distances are inclusive 3D Euclidean distances from spawn in block coordinates.
For EACH resource, the entire radius sphere must fit inside the coverage box
(clipped at dimension/world limits), the producer must mark it complete, and
the unique cell count must equal box volume. Otherwise the criterion is unknown,
even if a positive witness is present. Missing cells never prove absence or reach.

With complete coverage and matching pins:

- A tree witness, or a resource with `reachable:true`, accepts that criterion.
- No candidate within radius rejects it (`absent_within_radius`).
- All candidates explicitly unreachable reject (`not_reachable`).
- A candidate with unknown reach and no reachable witness stays unknown.

Overall: any proven rejection rejects; otherwise any unknown yields unknown;
all accepted accepts. Wrong revision/source/dimension or an unlisted seed makes
ALL criteria unknown, not absent. Malformed data aborts the whole document,
without partial output. Output preserves the policy and each survey's seed,
split, provenance, spawn, coverage, completeness, per-resource reason and witness.
It explicitly says `evidence: offline_trusted_survey_only` and `played: false`.
Only supplied surveys are graded; split lists are membership pins, not a promise
that the input contains a survey for every member. No split aggregate is claimed.

## Bounds and verification

At most 64 surveys, 64 seeds per split, 100,000 total cells, 100,000 volume per
box and 8 MiB CLI input. Large radii may therefore remain unknown: the grader
never relaxes coverage to manufacture acceptance. The CLI reads regular files
with a byte cap; the pure API validates schema/counts but callers must bound
serialized input before parsing it. Use dense JSON arrays/plain JSON objects.

    node --test evals/progression/seed-suitability.test.mjs
    repopt doctor . --run-probes --quiz

The tests construct tiny complete synthetic surveys and exercise boundaries,
absence, unknowns, provenance, split overlap, malformed/oversized input and real
CLI subprocesses. They do not run a Minecraft server or play any seed.
