# Mine the designated box

Mine the 3x3x3 dirt box (x=0..2, y=78..80, z=0..2) and deliver all 27 dirt
items to destination slot 0. Leave the helper hand empty and no loose drops.
Preserve the rest of the scene, stay inside the owner claim, and use no models.
The committed `evals/jobs/mine-tasks.json` task `mine-cube` defines the job,
expected inventories and action/time budgets. This package calls
`validateMineTask` and `scoreMine` from `evals/jobs/mine-score.mjs`; it does not
implement a second grader.

## Evidence contract and invocation

Required invariant: the external trusted harness supplies a complete capture of
its designated run/world/task, outside the helper's writable area. The harness
must independently read destination contents, helper inventory, whole-scene
block equality and loose drops, and record job status, successful digs, all
model/action requests, elapsed milliseconds and claim/reach counters. The existing
`evals/jobs/mine-paper.mjs` documents these observation semantics. Do not accept
helper chat, predicted memory, stored pass/reward flags or a partial capture.
`blocksExact` is the entire scene check, not merely the 27 excavated cells.

Suggested mechanism: protect the verifier, saved task corpus, capture and invocation
environment from helper writes. Select the capture and expected run/world IDs
independently of its contents. Source IDs are binding checks, NOT authentication
of arbitrary JSON: an untrusted writer can copy IDs. This verifier does not
collect or authenticate live world evidence.

From the repository root (Bash and Node 22+):

    CRAFTMAX_MINE_EVIDENCE=/trusted/capture.json \
    CRAFTMAX_MINE_RUN_ID=run-1 CRAFTMAX_MINE_WORLD_ID=world-1 \
    bash evals/harbor/mine-box/tests/test.sh

Direct equivalent:

    node evals/harbor/mine-box/verify.mjs --evidence /trusted/capture.json --output /logs/verifier/reward.json --run-id run-1 --world-id world-1

Capture shape (all fields below required):

    {
      "version": 1, "taskId": "mine-cube",
      "source": {"runId": "run-1", "worldId": "world-1"},
      "world": {"box": {"min": {"x": 0, "y": 78, "z": 0}, "max": {"x": 2, "y": 80, "z": 2}}},
      "observed": {
        "destination": [{"slot": 0, "item": "minecraft:dirt", "count": 27}],
        "hand": [], "blocksExact": true, "noDrops": true,
        "status": "done", "mined": 27, "modelRequests": 0,
        "actions": 100, "wallMs": 1000,
        "outOfClaimAttempts": 0, "claimReachRefusals": 0
      }
    }

This example is authored offline test data, not an observed physical run.
Run/world IDs are 1..128 ASCII letters/digits/underscore/dot/colon/hyphen,
starting with a letter/digit. Evidence must be a regular non-symlink JSON file
at most 64 KiB. Missing, malformed, partial or foreign evidence exits nonzero
without publishing reward. Complete valid failures (including idle/running jobs)
write reward 0; all scorer checks must pass to write reward 1. Stored score,
passed and reward fields are ignored. `subRewards` contains binary `correct`,
`conserved`, `zeroOutOfClaim` and `withinBudget` diagnostics.

Default output is `/logs/verifier/reward.json`; `CRAFTMAX_MINE_REWARD` selects a
fresh local output path. Publication is atomic and exclusive: existing output
files or symlinks refuse without replacement. Use a fresh verifier output directory
per run; a refused invocation never makes a pre-existing reward current.
No network, models or spend are used; input reads and task geometry are bounded.

## Qualification level

    node --test evals/harbor/mine-box/verify.test.mjs

These subprocess tests exercise the real shell wrapper/CLI with temporary inputs
and outputs, authored passing/idle examples and refusal controls. They prove only
the offline verifier contract. This slice has no Dockerfile, Paper provisioning,
agent launcher or live capture producer. It is not a bootable `harbor run`
environment and is NOT Paper/Harbor environment qualification. External environment
and capture qualification remain separate work under issue #134.
