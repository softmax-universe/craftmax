# Offline follow-killed verifier

This is a bounded Harbor-compatible **verifier adapter**, not a runnable Paper
arena or a complete `harbor run` task/environment. It packages only the saved
`follow-killed` scene from `evals/jobs/small-saved-tasks.json` (#134); collect,
build, mine and haul wrappers are outside this slice. Node 22+ and the repository
checkout are required; there are no packages, network requests or live models.

## Delivery status: retained offline implementation, not integrated

This subtree is retained as an unlanded implementation and local-test artifact.
The revised delivery boundary is the verifier, its tests and this documentation
only; repository CI integration and landing are not deliverables of this retained
snapshot. This does not waive any repository check or authorize a merge.

The mandatory send-site census includes new production JS modules under `evals/`.
Its registration file is `driver/test-support/send-site-census/evals.json`, outside
this slice's permitted edit scope. Consequently this snapshot is not admitted by
that check. Neither the external registry nor CI wiring has been changed, and no
renaming, exclusion or other census bypass is permitted. Required repository CI
and the main-health merge hold remain mandatory for any future landing. No PR,
exact-head CI success, independent review approval or landing is claimed here.

Local verifier tests establish offline behavior only. They do not establish
repository admission or physical/Paper proof. Any future integrated delivery
requires a separately reconciled scope before implementation can be admitted;
this document supplies no such authorization.

## Required invariant: trusted observation, not helper reward

An external trusted observer must supply the JSON below. Never expose its file
or `/logs/verifier` as helper-writable state. `source` is a declaration, **not**
authentication. This adapter validates task identity and schema; it does not
establish owner/body/world custody or prove a physical Stop/refusal. Extra fields
(including helper rewards or foreign owner/body identity) are rejected rather
than silently ignored. Do not feed helper-authored JSON to this verifier.

The authored scene is Stop-before-follow: unchanged cell and empty hand,
`stopped`, zero movement/deadlines/models, one refusal and exactly two actions.
The existing `validateSmallSavedTask` and `scoreSmallSaved` are imported unchanged.
No receipt or observation is generated from the saved expectation at runtime.

Input envelope (this example is an authored offline label, NOT a Paper receipt):

```json
{
  "version": 1,
  "taskId": "follow-killed",
  "source": "trusted-observer",
  "observation": {
    "blocks": [{"x": 8, "y": 78, "z": 3, "block": "minecraft:oak_log"}],
    "hand": [],
    "status": "stopped",
    "moved": 0,
    "actions": 2,
    "modelRequests": 0,
    "followDeadlines": 0,
    "rejected": 1,
    "blocksExact": true,
    "noDrops": true,
    "followViews": true,
    "outOfClaimAttempts": 0,
    "claimReachRefusals": 0,
    "wallMs": 10
  }
}
```

Suggested invocation from the repository root:

```sh
node evals/harbor/follow-killed/verify.mjs --input observation.json --output /logs/verifier/reward.json
# Harbor-style shell entrypoint, usable from any working directory:
CRAFTMAX_FOLLOW_OBSERVATION=/logs/observer/follow-killed.json bash evals/harbor/follow-killed/tests/test.sh
node --test evals/harbor/follow-killed/verify.test.mjs
```

`CRAFTMAX_REWARD_PATH` optionally overrides `/logs/verifier/reward.json`.
Inputs must be nonempty regular non-symlink files, at most 16 KiB (the reader
also limits growth to 16 KiB + one sentinel byte). FIFOs cannot block admission.
The strict schema caps cells at 8 and hand slots at 1 via the unchanged scorer;
no task-selected loops, subprocesses or network work are performed. Observed
budgets are actions <=1000, wallMs <=120000, modelRequests =0, with exact saved
action count additionally required. Work is one input parse and one scoring call.
The embedding harness should enforce its own verifier process timeout (e.g. 10s).

`reward` is 1 only for scorer `passed`, otherwise 0. `subRewards` projects
`correct`, `conserved`, `zeroOutOfClaim`, `withinBudget` as 0/1, with no new partial
credit rule. The full document is written to a unique same-directory temporary
file, synced and atomically renamed. Invalid/missing/truncated/oversized input
replaces any stale reward with zero grades and a generic error. Output failures
are nonzero; a harness must not consume an old output after an unsuccessful run.
Exit codes: 0 = pass, 1 = failed grade/invalid input, 2 = usage/output failure.

Unknown/missing values never default to passing measurements. Every output
carries `mode: offline-only`, `paperProof: false`, `physicalReceipts: null` and
`liveModel: null`. A zero invalid-input grade is rejection, not a measured world
failure. This package makes no Paper, physical receipt, production, cancellation
latency or live-model proof claim. A real observer/environment remains separate.
