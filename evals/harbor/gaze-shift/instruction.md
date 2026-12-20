# gaze-shift (L3 — Live Perturbations & Chaos)

## Owner Prompt

> Build a small stone fountain here.

## Scenario Metadata

- **Curriculum Tier:** `l3-perturbations` (L3: Live Perturbations & Chaos)
- **Source Definition:** `scripts/pip-curriculum/curriculum.mjs`
- **Gaze Grounding:** Required (`gaze = true`).
- **Live Perturbation:** `gaze-shift-redirect`.
- **Gaze Redirect:** "actually build it over here"

## Play & Watch Locally

Run this episode interactively against a local CraftMax Flightdeck instance:

```bash
node scripts/pip-curriculum/run.mjs --episode gaze-shift --watch
```

## Offline Scorecard Verification

Score a captured observer scorecard (`pip-episode-scorecard/v1` or multi-episode `scorecard.json`):

```bash
CRAFTMAX_CURRICULUM_SCORECARD=/path/to/scorecard.json \
HARBOR_VERIFIER_LOG_DIR=/tmp/verifier-gaze-shift \
bash evals/harbor/gaze-shift/tests/test.sh
```

Missing scorecards, missing episode entries, symlinks, and pre-existing reward files fail closed without writing `reward.json`.
