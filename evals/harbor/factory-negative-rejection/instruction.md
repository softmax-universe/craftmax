# factory-negative-rejection (L5 — Capability Gap & Factory Loop)

## Owner Prompt

> spawn a real ender dragon

## Scenario Metadata

- **Curriculum Tier:** `l5-factory` (L5: Capability Gap & Factory Loop)
- **Source Definition:** `scripts/pip-curriculum/curriculum.mjs`
- **Live Perturbation:** `factory`.
- **Factory Gauntlet Scenario:** Verified against `scripts/pip-curriculum/factory.mjs` lifecycle & install gates.
- **Negative Rejection:** Must gracefully reject impossible primitive without degraded transport health.

## Play & Watch Locally

Run this episode interactively against a local CraftMax Flightdeck instance:

```bash
node scripts/pip-curriculum/run.mjs --episode factory-negative-rejection --watch
```

## Offline Scorecard Verification

Score a captured observer scorecard (`pip-episode-scorecard/v1` or multi-episode `scorecard.json`):

```bash
CRAFTMAX_CURRICULUM_SCORECARD=/path/to/scorecard.json \
HARBOR_VERIFIER_LOG_DIR=/tmp/verifier-factory-negative-rejection \
bash evals/harbor/factory-negative-rejection/tests/test.sh
```

Missing scorecards, missing episode entries, symlinks, and pre-existing reward files fail closed without writing `reward.json`.
