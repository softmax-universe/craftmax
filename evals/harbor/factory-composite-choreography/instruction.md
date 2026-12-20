# factory-composite-choreography (L5 — Capability Gap & Factory Loop)

## Owner Prompt

> orbit me 3 times while bobbing

## Scenario Metadata

- **Curriculum Tier:** `l5-factory` (L5: Capability Gap & Factory Loop)
- **Source Definition:** `scripts/pip-curriculum/curriculum.mjs`
- **Live Perturbation:** `factory`.
- **Factory Gauntlet Scenario:** Verified against `scripts/pip-curriculum/factory.mjs` lifecycle & install gates.
- **Skill Reuse:** Must reuse installed skill without creating a duplicate Factory ticket.

## Play & Watch Locally

Run this episode interactively against a local CraftMax Flightdeck instance:

```bash
node scripts/pip-curriculum/run.mjs --episode factory-composite-choreography --watch
```

## Offline Scorecard Verification

Score a captured observer scorecard (`pip-episode-scorecard/v1` or multi-episode `scorecard.json`):

```bash
CRAFTMAX_CURRICULUM_SCORECARD=/path/to/scorecard.json \
HARBOR_VERIFIER_LOG_DIR=/tmp/verifier-factory-composite-choreography \
bash evals/harbor/factory-composite-choreography/tests/test.sh
```

Missing scorecards, missing episode entries, symlinks, and pre-existing reward files fail closed without writing `reward.json`.
