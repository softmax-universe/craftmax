# town-square (L4 — Multi-Object Compositions)

## Owner Prompt

> Build a town square: a plaza with a stone fountain in the middle, a clock tower at the north, a cottage to the west and a forge to the east, all joined by paths.

## Scenario Metadata

- **Curriculum Tier:** `l4-compositions` (L4: Multi-Object Compositions)
- **Source Definition:** `scripts/pip-curriculum/curriculum.mjs`
- **Gaze Grounding:** Required (`gaze = true`).
- **Build Quality Catalog ID:** `town-square` (`evals/build-quality/catalog/index.mjs`).

## Play & Watch Locally

Run this episode interactively against a local CraftMax Flightdeck instance:

```bash
node scripts/pip-curriculum/run.mjs --episode town-square --watch
```

## Offline Scorecard Verification

Score a captured observer scorecard (`pip-episode-scorecard/v1` or multi-episode `scorecard.json`):

```bash
CRAFTMAX_CURRICULUM_SCORECARD=/path/to/scorecard.json \
HARBOR_VERIFIER_LOG_DIR=/tmp/verifier-town-square \
bash evals/harbor/town-square/tests/test.sh
```

Missing scorecards, missing episode entries, symlinks, and pre-existing reward files fail closed without writing `reward.json`.
