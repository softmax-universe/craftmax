# parallel-castle (L6 — Multi-Helper Coordination & Parallel Builds)

## Owner Prompt

> Dot, build the ground gatehouse and courtyard here. Pip, build the elevated castle keep and battlements in parallel with Dot. Coordinate as one cogent with many bodies, connect all parcels and verify unified completion without parcel timeouts.

## Scenario Metadata

- **Curriculum Tier:** `l6-multi-helper` (L6: Multi-Helper Coordination & Parallel Builds)
- **Source Definition:** `scripts/pip-curriculum/curriculum.mjs`
- **Gaze Grounding:** Required (`gaze = true`).
- **Helper Requirement:** Requires `Dot` online.
- **Coordinated Helpers:** Pip, Dot (parcels: ground, elevated).
- **Build Quality Catalog ID:** `castle-keep` (`evals/build-quality/catalog/index.mjs`).

## Play & Watch Locally

Run this episode interactively against a local CraftMax Flightdeck instance:

```bash
node scripts/pip-curriculum/run.mjs --episode parallel-castle --watch
```

## Offline Scorecard Verification

Score a captured observer scorecard (`pip-episode-scorecard/v1` or multi-episode `scorecard.json`):

```bash
CRAFTMAX_CURRICULUM_SCORECARD=/path/to/scorecard.json \
HARBOR_VERIFIER_LOG_DIR=/tmp/verifier-parallel-castle \
bash evals/harbor/parallel-castle/tests/test.sh
```

Missing scorecards, missing episode entries, symlinks, and pre-existing reward files fail closed without writing `reward.json`.
