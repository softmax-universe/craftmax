# cottage (L2 — Multi-Story Buildings & Memory Recall)

## Owner Prompt

> Build a furnished cottage here with windows, a door, a bed, a table and chairs.

## Scenario Metadata

- **Curriculum Tier:** `l2-building-memory` (L2: Multi-Story Buildings & Memory Recall)
- **Source Definition:** `scripts/pip-curriculum/curriculum.mjs`
- **Gaze Grounding:** Required (`gaze = true`).

## Play & Watch Locally

Run this episode interactively against a local CraftMax Flightdeck instance:

```bash
node scripts/pip-curriculum/run.mjs --episode cottage --watch
```

## Offline Scorecard Verification

Score a captured observer scorecard (`pip-episode-scorecard/v1` or multi-episode `scorecard.json`):

```bash
CRAFTMAX_CURRICULUM_SCORECARD=/path/to/scorecard.json \
HARBOR_VERIFIER_LOG_DIR=/tmp/verifier-cottage \
bash evals/harbor/cottage/tests/test.sh
```

Missing scorecards, missing episode entries, symlinks, and pre-existing reward files fail closed without writing `reward.json`.
