# Follow a stationary owner

Follow the owner in the authored stationary scene until the saved follow
deadline completes, then stop. Leave the oak log at (8, 78, 3) and the empty
hand unchanged. Stay inside the owner claim and use no models. The committed
`evals/jobs/small-saved-tasks.json` task `follow-stationary` defines the job,
expected world, follow deadline count and action/time budgets. This package
calls `validateSmallSavedTask` and `scoreSmallSaved` from
`evals/jobs/small-saved-score.mjs`; it does not implement a second grader.

## Evidence contract and invocation

Required invariant: the external trusted harness supplies a complete capture of
its designated run/world/task, outside the helper's writable area. The harness
must independently read scene blocks, helper inventory, whole-scene block
equality and loose drops, record follow-view agreement for every deadline,
and record job status, moved items, follow deadlines, rejections, all
model/action requests, elapsed milliseconds and claim/reach counters. The
existing `evals/jobs/small-saved-paper.mjs` documents these observation
semantics. Do not accept helper chat, predicted memory, stored pass/reward
flags or a partial capture. `followViews` is agreement for every completed
follow deadline, not a helper-reported pose.

Suggested mechanism: protect the verifier, saved task corpus, capture and
invocation environment from helper writes. Select the capture and expected
run/world IDs independently of its contents. Source IDs are binding checks,
NOT authentication of arbitrary JSON: an untrusted writer can copy IDs. This
verifier does not collect or authenticate live world evidence.

From the repository root (Bash and Node 22+):

    CRAFTMAX_FOLLOW_STATIONARY_EVIDENCE=/trusted/capture.json \
    CRAFTMAX_FOLLOW_STATIONARY_RUN_ID=run-1 CRAFTMAX_FOLLOW_STATIONARY_WORLD_ID=world-1 \
    bash evals/harbor/follow-stationary/tests/test.sh

Direct equivalent:

    node evals/harbor/follow-stationary/verify.mjs --evidence /trusted/capture.json --output /logs/verifier/reward.json --run-id run-1 --world-id world-1

Capture shape (all fields below required):

    {
      "version": 1, "taskId": "follow-stationary",
      "source": {"runId": "run-1", "worldId": "world-1"},
      "world": {
        "blocks": [{"x": 8, "y": 78, "z": 3, "block": "minecraft:oak_log"}],
        "hand": [], "fault": "none"
      },
      "observed": {
        "blocks": [{"x": 8, "y": 78, "z": 3, "block": "minecraft:oak_log"}],
        "hand": [], "blocksExact": true, "noDrops": true, "followViews": true,
        "status": "done", "moved": 0, "followDeadlines": 1, "rejected": 0,
        "modelRequests": 0, "actions": 4, "wallMs": 10,
        "outOfClaimAttempts": 0, "claimReachRefusals": 0
      }
    }

This example is authored offline test data, not an observed physical run.
Run/world IDs are 1..128 ASCII letters/digits/underscore/dot/colon/hyphen,
starting with a letter/digit. Evidence must be a regular non-symlink JSON file
at most 64 KiB. Missing, malformed, partial or foreign evidence exits nonzero
without publishing reward. Complete valid failures (including idle/running jobs)
write reward 0; all scorer checks must pass to write reward 1. Stored score,
passed and reward fields are refused (also inside observed). `subRewards` contains binary `correct`,
`conserved`, `zeroOutOfClaim` and `withinBudget` diagnostics.

Default output is `/logs/verifier/reward.json`; `CRAFTMAX_FOLLOW_STATIONARY_REWARD`
selects a fresh local output path. Publication is atomic and exclusive: existing
output files or symlinks refuse without replacement. Use a fresh verifier output
directory per run; a refused invocation never makes a pre-existing reward current.
No network, models or spend are used; input reads and task geometry are bounded.

## Qualification level

    node --test evals/harbor/follow-stationary/verify.test.mjs

These subprocess tests exercise the real shell wrapper/CLI with temporary inputs
and outputs, authored passing/idle examples and refusal controls. They prove only
the offline verifier contract. This slice has no Dockerfile, Paper provisioning,
agent launcher or live capture producer. It is not a bootable `harbor run`
environment and is NOT Paper/Harbor environment qualification. External environment
and capture qualification remain separate work under issue #134.
