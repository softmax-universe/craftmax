# large-park (L4 — Multi-Object Compositions)

## Owner Prompt

> Build a large park with two oak trees, a gazebo, benches, street lamps and a pond, connected by walking paths.

## Scenario Metadata

- **Curriculum Tier:** `l4-compositions` (L4: Multi-Object Compositions)
- **Source Definition:** `scripts/pip-curriculum/curriculum.mjs`
- **Gaze Grounding:** Required (`gaze = true`).
- **Build Quality Catalog ID:** `large-park` (`evals/build-quality/catalog/index.mjs`).

## Play & Watch Locally

Run this episode interactively against a local CraftMax Flightdeck instance:

```bash
node scripts/pip-curriculum/run.mjs --episode large-park --watch
```

## Offline Scorecard Verification

Score a captured observer scorecard (`pip-episode-scorecard/v1` or multi-episode `scorecard.json`):

```bash
CRAFTMAX_CURRICULUM_SCORECARD=/path/to/scorecard.json \
HARBOR_VERIFIER_LOG_DIR=/tmp/verifier-large-park \
bash evals/harbor/large-park/tests/test.sh
```

Missing scorecards, missing episode entries, symlinks, and pre-existing reward files fail closed without writing `reward.json`.
