# follow-to-build (L3 — Live Perturbations & Chaos)

## Owner Prompt

> follow me

## Scenario Metadata

- **Curriculum Tier:** `l3-perturbations` (L3: Live Perturbations & Chaos)
- **Source Definition:** `scripts/pip-curriculum/curriculum.mjs`
- **Gaze Grounding:** Required (`gaze = true`).
- **Live Perturbation:** `follow-to-build-preempt`.
- **Preempt Interrupt:** "Build a cottage right here"

## Play & Watch Locally

Run this episode interactively against a local CraftMax Flightdeck instance:

```bash
node scripts/pip-curriculum/run.mjs --episode follow-to-build --watch
```

## Offline Scorecard Verification

Score a captured observer scorecard (`pip-episode-scorecard/v1` or multi-episode `scorecard.json`):

```bash
CRAFTMAX_CURRICULUM_SCORECARD=/path/to/scorecard.json \
HARBOR_VERIFIER_LOG_DIR=/tmp/verifier-follow-to-build \
bash evals/harbor/follow-to-build/tests/test.sh
```

Missing scorecards, missing episode entries, symlinks, and pre-existing reward files fail closed without writing `reward.json`.
