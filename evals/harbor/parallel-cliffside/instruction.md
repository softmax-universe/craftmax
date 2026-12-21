# parallel-cliffside (L6 — Multi-Helper Coordination & Parallel Builds)

## Owner Prompt

> Pip and Dot, co-build an elevated cliffside lookout compound here. Dot, take the ground foundations and supply hut; Pip, take the elevated gazebos and skybridge. Work in parallel and verify every parcel and the unified compound complete without timeouts.

## Scenario Metadata

- **Curriculum Tier:** `l6-multi-helper` (L6: Multi-Helper Coordination & Parallel Builds)
- **Source Definition:** `scripts/pip-curriculum/curriculum.mjs`
- **Gaze Grounding:** Required (`gaze = true`).
- **Helper Requirement:** Requires `Dot` online.
- **Coordinated Helpers:** Pip, Dot (parcels: ground, elevated).
- **Build Quality Catalog ID:** `cliffside-lookout` (`evals/build-quality/catalog/index.mjs`).

## Play & Watch Locally

Run this episode interactively against a local CraftMax Flightdeck instance:

```bash
node scripts/pip-curriculum/run.mjs --episode parallel-cliffside --watch
```

## Offline Scorecard Verification

Score a captured observer scorecard (`pip-episode-scorecard/v1` or multi-episode `scorecard.json`):

```bash
CRAFTMAX_CURRICULUM_SCORECARD=/path/to/scorecard.json \
HARBOR_VERIFIER_LOG_DIR=/tmp/verifier-parallel-cliffside \
bash evals/harbor/parallel-cliffside/tests/test.sh
```

Missing scorecards, missing episode entries, symlinks, and pre-existing reward files fail closed without writing `reward.json`.
