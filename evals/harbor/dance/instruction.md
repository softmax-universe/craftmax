# dance (L0 — Reflex, 3D Flight & Multi-Helper)

## Owner Prompt

> do a little dance

## Scenario Metadata

- **Curriculum Tier:** `l0-reflex` (L0: Reflex, 3D Flight & Multi-Helper)
- **Source Definition:** `scripts/pip-curriculum/curriculum.mjs`
- **Verification:** Standard Pip curriculum latency, action, and observer scorecard gates.

## Play & Watch Locally

Run this episode interactively against a local CraftMax Flightdeck instance:

```bash
node scripts/pip-curriculum/run.mjs --episode dance --watch
```

## Offline Scorecard Verification

Score a captured observer scorecard (`pip-episode-scorecard/v1` or multi-episode `scorecard.json`):

```bash
CRAFTMAX_CURRICULUM_SCORECARD=/path/to/scorecard.json \
HARBOR_VERIFIER_LOG_DIR=/tmp/verifier-dance \
bash evals/harbor/dance/tests/test.sh
```

Missing scorecards, missing episode entries, symlinks, and pre-existing reward files fail closed without writing `reward.json`.
