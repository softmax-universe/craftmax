# christmas-tree (L1 — Gaze Grounding & Small Objects)

## Owner Prompt

> Build a Christmas tree: layered spruce tiers, red and yellow ornaments, a glowing star on top and presents at the base.

## Scenario Metadata

- **Curriculum Tier:** `l1-gaze-small` (L1: Gaze Grounding & Small Objects)
- **Source Definition:** `scripts/pip-curriculum/curriculum.mjs`
- **Gaze Grounding:** Required (`gaze = true`).
- **Build Quality Catalog ID:** `christmas-tree` (`evals/build-quality/catalog/index.mjs`).

## Play & Watch Locally

Run this episode interactively against a local CraftMax Flightdeck instance:

```bash
node scripts/pip-curriculum/run.mjs --episode christmas-tree --watch
```

## Offline Scorecard Verification

Score a captured observer scorecard (`pip-episode-scorecard/v1` or multi-episode `scorecard.json`):

```bash
CRAFTMAX_CURRICULUM_SCORECARD=/path/to/scorecard.json \
HARBOR_VERIFIER_LOG_DIR=/tmp/verifier-christmas-tree \
bash evals/harbor/christmas-tree/tests/test.sh
```

Missing scorecards, missing episode entries, symlinks, and pre-existing reward files fail closed without writing `reward.json`.
