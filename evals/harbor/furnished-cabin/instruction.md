# furnished-cabin (L7 — Expanded Object & Architecture Mastery)

## Owner Prompt

> Build a furnished log cabin with a door, windows, a bed, a crafting table, a chest, a table and a glowing light inside.

## Scenario Metadata

- **Curriculum Tier:** `l7-expanded` (L7: Expanded Object & Architecture Mastery)
- **Source Definition:** `scripts/pip-curriculum/curriculum.mjs`
- **Gaze Grounding:** Required (`gaze = true`).
- **Build Quality Catalog ID:** `furnished-cabin` (`evals/build-quality/catalog/index.mjs`).

## Play & Watch Locally

Run this episode interactively against a local CraftMax Flightdeck instance:

```bash
node scripts/pip-curriculum/run.mjs --episode furnished-cabin --watch
```

## Offline Scorecard Verification

Score a captured observer scorecard (`pip-episode-scorecard/v1` or multi-episode `scorecard.json`):

```bash
CRAFTMAX_CURRICULUM_SCORECARD=/path/to/scorecard.json \
HARBOR_VERIFIER_LOG_DIR=/tmp/verifier-furnished-cabin \
bash evals/harbor/furnished-cabin/tests/test.sh
```

Missing scorecards, missing episode entries, symlinks, and pre-existing reward files fail closed without writing `reward.json`.
