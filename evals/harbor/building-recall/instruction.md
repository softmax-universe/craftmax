# building-recall (L2 — Multi-Story Buildings & Memory Recall)

## Owner Prompt

> Describe both buildings and how to get between all floors and through the hallway.

## Scenario Metadata

- **Curriculum Tier:** `l2-building-memory` (L2: Multi-Story Buildings & Memory Recall)
- **Source Definition:** `scripts/pip-curriculum/curriculum.mjs`
- **Action Required:** `false` (memory recall / explanation episode).

## Play & Watch Locally

Run this episode interactively against a local CraftMax Flightdeck instance:

```bash
node scripts/pip-curriculum/run.mjs --episode building-recall --watch
```

## Offline Scorecard Verification

Score a captured observer scorecard (`pip-episode-scorecard/v1` or multi-episode `scorecard.json`):

```bash
CRAFTMAX_CURRICULUM_SCORECARD=/path/to/scorecard.json \
HARBOR_VERIFIER_LOG_DIR=/tmp/verifier-building-recall \
bash evals/harbor/building-recall/tests/test.sh
```

Missing scorecards, missing episode entries, symlinks, and pre-existing reward files fail closed without writing `reward.json`.
