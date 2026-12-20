# mountain-retreat-center (L4 — Multi-Object Compositions)

## Owner Prompt

> Build a mountain retreat center: a snowy mountain backdrop with a cottage, a main lodge and a sun room around a shared plaza.

## Scenario Metadata

- **Curriculum Tier:** `l4-compositions` (L4: Multi-Object Compositions)
- **Source Definition:** `scripts/pip-curriculum/curriculum.mjs`
- **Gaze Grounding:** Required (`gaze = true`).
- **Build Quality Catalog ID:** `mountain-retreat-center` (`evals/build-quality/catalog/index.mjs`).

## Play & Watch Locally

Run this episode interactively against a local CraftMax Flightdeck instance:

```bash
node scripts/pip-curriculum/run.mjs --episode mountain-retreat-center --watch
```

## Offline Scorecard Verification

Score a captured observer scorecard (`pip-episode-scorecard/v1` or multi-episode `scorecard.json`):

```bash
CRAFTMAX_CURRICULUM_SCORECARD=/path/to/scorecard.json \
HARBOR_VERIFIER_LOG_DIR=/tmp/verifier-mountain-retreat-center \
bash evals/harbor/mountain-retreat-center/tests/test.sh
```

Missing scorecards, missing episode entries, symlinks, and pre-existing reward files fail closed without writing `reward.json`.
