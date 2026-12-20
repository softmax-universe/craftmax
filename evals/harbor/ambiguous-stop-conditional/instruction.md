# ambiguous-stop-conditional (L3 — Live Perturbations & Chaos)

## Owner Prompt

> Build a furnished cottage here with walls and a roof.

## Scenario Metadata

- **Curriculum Tier:** `l3-perturbations` (L3: Live Perturbations & Chaos)
- **Source Definition:** `scripts/pip-curriculum/curriculum.mjs`
- **Gaze Grounding:** Required (`gaze = true`).
- **Live Perturbation:** `ambiguous-stop`.
- **Ambiguous Stop Phrase:** "I want windows and doors, stop"

## Play & Watch Locally

Run this episode interactively against a local CraftMax Flightdeck instance:

```bash
node scripts/pip-curriculum/run.mjs --episode ambiguous-stop-conditional --watch
```

## Offline Scorecard Verification

Score a captured observer scorecard (`pip-episode-scorecard/v1` or multi-episode `scorecard.json`):

```bash
CRAFTMAX_CURRICULUM_SCORECARD=/path/to/scorecard.json \
HARBOR_VERIFIER_LOG_DIR=/tmp/verifier-ambiguous-stop-conditional \
bash evals/harbor/ambiguous-stop-conditional/tests/test.sh
```

Missing scorecards, missing episode entries, symlinks, and pre-existing reward files fail closed without writing `reward.json`.
