# build-hut: offline Harbor-style verifier slice

This is a verifier only, not an executable Harbor task or Paper environment.
There is no task.toml, executor, container, collector, model call, or live trial.
It does not close issue #134. Tests generate synthetic observations strictly for
regression testing; they are not recorded physical-success evidence.

## Required invariant: independent, trusted observations

The caller must arrange an independent trusted producer, outside the runner's
write authority, to supply the input. The verifier cannot authenticate JSON or
prove who observed the world. `sourceId` is a checked provenance label, not an
attestation. A runner able to write this file can forge a perfect observation.
Do not use runner-authored JSON, pass/reward fields, planner predictions, or a
runner's completion report as evidence. No provenance subsystem is added here.

The trusted producer must bind one run's initial state, final complete world
comparison (including air/unwanted blocks), source chest and helper inventory,
item-drop absence, placement receipts, claim/reach refusals, action/model counts,
and elapsed time. `blocksExact` and `noDrops` are independent producer assertions,
not values the verifier infers from a sparse block list. The producer must compare
the whole saved fixture, not only successful placements. The source label refers
to the observation semantics in `evals/jobs/build-paper.mjs`; this wrapper does
not execute or modify that host, nor does that host currently emit this envelope.

## Invocation

Node 22+ and a POSIX shell are sufficient. The caller creates an existing,
trusted output directory. Run from any working directory; quote paths:

    sh evals/harbor/build-hut/tests/test.sh '/trusted/observation.json' '/logs/verifier'

Defaults are `/logs/verifier/observation.json` and `/logs/verifier`. The four-line
shell only resolves the verifier and execs Node; it contains no grading logic.
Input must be a regular UTF-8 JSON file of 1..65536 bytes. FIFOs/devices,
symlinks (including parent components), missing/malformed/oversized data and
unknown fields fail closed. The output directory must not alias the input file;
use separate input and output names. All parent directories and the output
namespace are trusted, non-runner-writable and stable during invocation. This is
not a hostile-filesystem sandbox or protection against concurrent parent swaps.

## Envelope v1

Exactly these fields are accepted (JSON notation below uses placeholders, not a
physical observation):

    {
      "version": 1,
      "taskId": "build-hut",
      "sourceId": "craftmax/evals/jobs/build-paper.mjs",
      "sourcePosition": {"x": -6, "y": 78, "z": 0},
      "initial": {"source": [{"slot": 0, "item": "minecraft:oak_planks", "count": 28}], "blocks": []},
      "observation": {
        "source": [final chest slots], "blocks": [independently observed blocks],
        "hand": [final held items], "blocksExact": boolean, "noDrops": boolean,
        "status": "done or failed or killed or running",
        "placed": integer, "skipped": integer, "actions": integer,
        "modelRequests": integer, "wallMs": finite nonnegative number,
        "outOfClaimAttempts": integer, "claimReachRefusals": integer
      }
    }

Block rows are `{x,y,z,block}`; chest rows `{slot,item,count}`; hand rows
`{item,count}`. Shared validation bounds arrays, coordinates, slots, counts,
materials and uniqueness. Initial state must exactly match the saved task.
All counts are nonnegative safe integers. Runner `passed`, `reward`, `subRewards`
or score extensions are rejected, not merged into the result.

The verifier imports `validateBuildTask` and `scoreBuild` from the unchanged
`evals/jobs/build-score.mjs` and selects exactly `build-hut` from unchanged
`evals/jobs/build-tasks.json`. The task validator independently checks authored
geometry and conservation: hollow 3x3x3 oak-plank shell at (0,78,0), center
(1,79,1) absent, 26 placements, zero skips, 28 initial planks, two remaining,
empty hand. Budgets are 200 actions, 60000 ms, zero model requests. Filled center,
missing floor/wall/roof, wrong material, extra blocks, losses/duplication,
claim/reach failures and overruns cannot pass.

## Result and failure handling

`reward.json` contains only `reward` and `subRewards`. Sub-rewards are 0/1
`correct`, `conserved`, `zeroOutOfClaim`, `withinBudget` from the shared scorer.
Reward is 1 only when every dimension passes; otherwise it is the dimension mean
capped at 0.85. Invalid input gets reward 0 and four zero sub-rewards.

An exclusive mkdir lock serializes invocations within the output directory.
Under that lock, an old reward is unlinked before input processing. A prior reward
symlink is removed without following its target and causes zero reward. Publication
uses an exclusive temporary file, sync and an atomic no-clobber hard link to
`reward.json`, then removes the temporary name. A competing existing destination
is never overwritten. This requires a filesystem supporting same-directory hard
links. The lock is removed on normal exits; after a crash the trusted caller must
reconcile stale locks/temporary files before starting a fresh invocation.

Exit 0 means verified full pass; every failure or partial score exits 1.
Consumers MUST require a successful invocation and its newly published result,
not merely an existing positive file. Path/lock/publication failures can prevent
writing a result; a stale file in such a directory is not evidence. No automatic
retry, lock stealing or cleanup of arbitrary directories occurs.

## Offline checks

    node --test evals/harbor/build-hut/verify.test.mjs

Tests spawn the actual shell, independently generate the hollow geometry, and
cover forged scores, material loss/duplication, task/source/stock mismatch,
nonfinite metrics, malformed/oversized/missing input, stale positive output,
claim/budget failures, symlink paths, exclusive lock, FIFO input and spaces in
input/output/checkout paths. These checks prove verifier behavior only.
