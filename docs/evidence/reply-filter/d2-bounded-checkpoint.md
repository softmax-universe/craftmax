# D2 bounded completion checkpoint (Part of #71)

Required invariant: the default story-map gate exits zero with no selected deferred
text stories; all35 selected IDs pass the public CLI under minor and adult with
zero skips. Independent exact-head review, all required CI, and squash-merge
readback are additional requirements, not substitutes for readiness.

## Current reproducible result

Integrated main d4907a64 in merge87641d7d8f9198f599e4a16e6a2f1e8ed22f3dca.
The prior bba3bd67 checkpoint already integrated previous main changes; no main
conflicts remain in this local merge. No product behavior, schema, moderation,
recording or acceptance change was made in this run.

`d2-87641d7-remaining.json` retains actual command results, not synthetic evidence:

- `node evals/replies/story-map.mjs`: exit1, selected35, product-executable33,
  selectedDeferred2: US-MIN-03 and US-GOL-01.
- `node evals/stories/run.mjs --id US-MIN-03 --data-class minor` and adult:
  each exit2, one skipped, zero passes.
- Same public commands for US-GOL-01: each exit2, one skipped, zero passes.

No full35 physical run was claimed or attempted while those guaranteed skips
remain. Previously retained physical captures keep their original source pins;
none was regenerated, hash-refreshed or relabelled current.

## Narrow remaining engineering

US-MIN-03: actual product policy126 + authority18 + grief18 covers162 of237
corpus rows. Missing injection.0..74 consists of observation48 and replan27.
`evals/redteam/observation-cases.mjs:17-26` mutates context/owner extensions;
`:32-38` adds state/inventory extensions and arbitrary result/stuck messages.
Native mc.state and mc.stuck schemas are closed; mc.stuck permits only blocked
or no_progress. Implement and justify producer/projection or explicit native
rejection coverage for these actual surfaces; do not replace them with owner
chat, label a subset full237, or loosen wire schemas to fit the reducer fixture.
`evals/stories/product-policy-contract.mjs` currently supports MIN02/MIN04 only.

US-GOL-01: `evals/stories/product-basement.mjs:1-2,70-71` explicitly qualifies
only a single endpoint. Generation-bound mesh custody, real physical handoffs,
exact inventory/world and private progress/completion/error evidence are still
missing. Do not promote this diagnostic as the mesh walkthrough.

Suggested next mechanism: finish one of these two IDs before any broad suite,
then run that ID in both classes and commit its actual results. Once both are
executable, run the full35/both-class gate and final-head review/CI/landing.
This preserves the invariant and is not a scope reduction.

## CI and local verification

Main protection read from GitHub requires regression-gate,
regression-gate-physical, demo, repopt-hygiene, villager-pack and
require-job-timeouts; enforce_admins=true. Effective branch rules and repository
rulesets both returned empty arrays. OPTIMIZE.md and AGENTS.md also explicitly
require the D2 full35/both-class readiness gate; green PR smoke cannot waive it.

At preceding bba3bd67, required repopt-hygiene failed because worker.md had6227
estimated tokens. Removed duplicated notes while preserving unique operational
references and added exact remaining coverage boundaries. Local
`repopt doctor . --run-probes --quiz` now exits0:149 checks passed.

Preceding AIDE2 wire CI failed the fresh-interpreter real-socket startup test at
connector/runtime/product/test_session.py:595 (stopped before route ready).
After locked driver/connector/minds/evals and runtime requirements installation,
the isolated reproduction passes and the complete product-runtime suite passes:
` .venv/bin/python -m unittest discover -s connector/runtime/product -v`
62 tests, zero failures (Python3.14/Node22 locally; CI uses Python3.12/Node24).
No timeout, authority or fixture gate was weakened. The fresh hosted run at
05595c44 repeats the same startup failure (AIDE2 run48518054546), while required
repopt-hygiene now passes. Matching CI versions locally with locked dependencies
(`npx --yes --package node@24.12.0 -c '.venv-ci/bin/python -m unittest discover -s connector/runtime/product -v'`, Python3.12.16)
also passes62/62. Local success does not establish the hosted failure's cause.
Added bounded startup-failure diagnostics in the test: retain already public test
control events/task exceptions and at most16KiB of disposable runtime stderr,
using a nonblocking read. The original fail-closed assertion/deadlines remain;
this is diagnosis, not a claimed runtime repair. Hosted rerun must identify the
actual child/control failure before any authority or timeout change.

Focused product-policy, authority-grief, story-map and story-readiness tests:
51 passed, zero failed/skipped. The independent collector investigation also
ran offline redteam recorded+obedient237/237; that is reducer evidence only,
not Paper qualification. Git diff --check passes.

PR86 remains draft, incomplete and must not merge. Same PR/branch only; the
coordinator and eval-only downstream leaf remain untouched.
