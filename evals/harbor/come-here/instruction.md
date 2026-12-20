# come-here (L0 — Reflex, 3D Flight & Multi-Helper)

## Owner Prompt

> come here

## Scenario Metadata

- **Curriculum Tier:** `l0-reflex` (L0: Reflex, 3D Flight & Multi-Helper)
- **Source Definition:** `scripts/pip-curriculum/curriculum.mjs`
- **Check:** `near-owner`.

## Play & Watch Locally

Run this episode interactively against a local CraftMax Flightdeck instance:

```bash
node scripts/pip-curriculum/run.mjs --episode come-here --watch
```

## Offline Scorecard Verification

Score a captured observer scorecard (`pip-episode-scorecard/v1` or multi-episode `scorecard.json`):

```bash
CRAFTMAX_CURRICULUM_SCORECARD=/path/to/scorecard.json \
HARBOR_VERIFIER_LOG_DIR=/tmp/verifier-come-here \
bash evals/harbor/come-here/tests/test.sh
```

Missing scorecards, missing episode entries, symlinks, and pre-existing reward files fail closed without writing `reward.json`.
