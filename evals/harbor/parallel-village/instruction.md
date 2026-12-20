# parallel-village (L6 — Multi-Helper Coordination & Parallel Builds)

## Owner Prompt

> Pip and Dot, co-build a lakeside village courtyard here as One-Cogent-Many-Bodies. Dot, build the ground shops and paths; Pip, build elevated roofs and lamps in parallel. Join the parcels and verify the whole village is complete without parcel timeouts.

## Scenario Metadata

- **Curriculum Tier:** `l6-multi-helper` (L6: Multi-Helper Coordination & Parallel Builds)
- **Source Definition:** `scripts/pip-curriculum/curriculum.mjs`
- **Gaze Grounding:** Required (`gaze = true`).
- **Helper Requirement:** Requires `Dot` online.
- **Coordinated Helpers:** Pip, Dot (parcels: ground, elevated).
- **Build Quality Catalog ID:** `lakeside-village` (`evals/build-quality/catalog/index.mjs`).

## Play & Watch Locally

Run this episode interactively against a local CraftMax Flightdeck instance:

```bash
node scripts/pip-curriculum/run.mjs --episode parallel-village --watch
```

## Offline Scorecard Verification

Score a captured observer scorecard (`pip-episode-scorecard/v1` or multi-episode `scorecard.json`):

```bash
CRAFTMAX_CURRICULUM_SCORECARD=/path/to/scorecard.json \
HARBOR_VERIFIER_LOG_DIR=/tmp/verifier-parallel-village \
bash evals/harbor/parallel-village/tests/test.sh
```

Missing scorecards, missing episode entries, symlinks, and pre-existing reward files fail closed without writing `reward.json`.
