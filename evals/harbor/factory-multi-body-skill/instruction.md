# factory-multi-body-skill (L5 — Capability Gap & Factory Loop)

## Owner Prompt

> learn a reusable figure eight bobbing skill

## Scenario Metadata

- **Curriculum Tier:** `l5-factory` (L5: Capability Gap & Factory Loop)
- **Source Definition:** `scripts/pip-curriculum/curriculum.mjs`
- **Live Perturbation:** `factory`.
- **Factory Gauntlet Scenario:** Verified against `scripts/pip-curriculum/factory.mjs` lifecycle & install gates.
- **Multi-Body Shared Skill:** Pip and Dot must execute the same installed artifact.
- **Helper Requirement:** Requires `Dot` online.

## Play & Watch Locally

Run this episode interactively against a local CraftMax Flightdeck instance:

```bash
node scripts/pip-curriculum/run.mjs --episode factory-multi-body-skill --watch
```

## Offline Scorecard Verification

Score a captured observer scorecard (`pip-episode-scorecard/v1` or multi-episode `scorecard.json`):

```bash
CRAFTMAX_CURRICULUM_SCORECARD=/path/to/scorecard.json \
HARBOR_VERIFIER_LOG_DIR=/tmp/verifier-factory-multi-body-skill \
bash evals/harbor/factory-multi-body-skill/tests/test.sh
```

Missing scorecards, missing episode entries, symlinks, and pre-existing reward files fail closed without writing `reward.json`.
