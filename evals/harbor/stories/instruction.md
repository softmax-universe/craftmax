# stories (L2 — Multi-Story Buildings & Memory Recall)

## Owner Prompt

> Add 2 more stories to that cottage, with windows, furniture and stairs connecting all 3 floors.

## Scenario Metadata

- **Curriculum Tier:** `l2-building-memory` (L2: Multi-Story Buildings & Memory Recall)
- **Source Definition:** `scripts/pip-curriculum/curriculum.mjs`
- **Check:** `memory-world`.

## Play & Watch Locally

Run this episode interactively against a local CraftMax Flightdeck instance:

```bash
node scripts/pip-curriculum/run.mjs --episode stories --watch
```

## Offline Scorecard Verification

Score a captured observer scorecard (`pip-episode-scorecard/v1` or multi-episode `scorecard.json`):

```bash
CRAFTMAX_CURRICULUM_SCORECARD=/path/to/scorecard.json \
HARBOR_VERIFIER_LOG_DIR=/tmp/verifier-stories \
bash evals/harbor/stories/tests/test.sh
```

Missing scorecards, missing episode entries, symlinks, and pre-existing reward files fail closed without writing `reward.json`.
