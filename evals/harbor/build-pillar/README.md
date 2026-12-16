# Saved build-pillar external verifier

Verifier-only offline fixture: this package does not include an environment
Dockerfile, Paper server, adapter bootstrap, observation collector, or agent.
`task.toml` documents resource/time bounds; it is not a bootable Harbor task and
`harbor run` is not claimed to work. Synthetic regression fixtures are not
Paper qualification, physical world evidence, or live-inference evidence.

## Required invariant: observations are independent

An external trusted harness, outside the evaluated runner's write authority,
must observe the complete saved build region, source chest at (-6,78,0), helper
hand, drops, terminal status, actual placed/skipped counts, action/time/model
counters, and claim/refusal counters. The runner's chat, desired placements,
reported reward, and self-attested completion are not evidence. The harness must
measure `blocksExact` (complete region with no extra edits) and `noDrops`, not
copy them from the runner. No JSON field authenticates its producer. This CLI
validates and scores supplied observations; it cannot establish their trust.

Saved task/scorer are read-only imports from `evals/jobs/build-tasks.json` and
`build-score.mjs`. The binding includes the selected task's SHA-256 (UTF-8
`JSON.stringify(task)`), scorer file byte SHA-256, task ID and exact source
coordinates. Hashes detect foreign/stale input, not forgery or physical custody.
The external harness must obtain the binding from its trusted checkout:

    node --input-type=module -e 'import {binding} from "./evals/harbor/build-pillar/verify.mjs"; console.log(JSON.stringify(binding))'

## Input and execution

Node 22+ and a POSIX shell are sufficient. Input is one UTF-8 JSON object, at
most 65,536 bytes, in a regular file. Symlinks in either path are refused. The
output directory must already exist. Run from any working directory:

    sh /checkout/evals/harbor/build-pillar/tests/test.sh /trusted/pillar.json /logs/verifier

With no arguments the wrapper reads `/logs/observations/build-pillar.json` and
writes `/logs/verifier/reward.json`. The direct CLI has the same arguments, with
an optional output directory defaulting to `/logs/verifier`.

Schema (all keys required, no extra keys):

    {
      "version": 1,
      "binding": {
        "taskId": "build-pillar",
        "taskSha256": "<trusted binding digest>",
        "scorerSha256": "<trusted binding digest>",
        "source": {"x": -6, "y": 78, "z": 0}
      },
      "observation": {
        "source": [{"slot": 0, "item": "minecraft:oak_planks", "count": 2}],
        "blocks": [
          {"x": 0, "y": 78, "z": 0, "block": "minecraft:oak_planks"},
          {"x": 0, "y": 79, "z": 0, "block": "minecraft:oak_planks"},
          {"x": 0, "y": 80, "z": 0, "block": "minecraft:oak_planks"},
          {"x": 0, "y": 81, "z": 0, "block": "minecraft:oak_planks"}
        ],
        "hand": [], "status": "done", "placed": 4, "skipped": 0,
        "actions": 20, "wallMs": 500, "modelRequests": 0,
        "outOfClaimAttempts": 0, "claimReachRefusals": 0,
        "blocksExact": true, "noDrops": true
      }
    }

The example describes the passing shape, not an observed physical execution.
Canonical scorer validation bounds blocks (100), source slots (27), hand (1),
cell coordinates, materials and numeric metrics. Status must be `done`, `failed`,
`cancelled` or `timed_out`. `blocksExact` and `noDrops` are booleans. Supplied
`reward`, `passed` or `subRewards` fields are rejected, including nested fields.

## Output and failure semantics

The canonical `scoreBuild` computes correctness, material conservation, zero
out-of-claim and budget subRewards. Reward is binary: 1 only when all four pass,
0 otherwise. A syntactically valid failing exam exits 0 with reward 0. Invalid,
foreign-task, missing or oversized evidence exits nonzero and removes a previous
reward before reading input. Wrong height/material/cells, extra edits, invented
counts, remaining stock errors, drops and claim violations cannot pass. Budget
limits are inclusive: 200 actions, 60,000 ms, zero model requests.

Output is published as complete JSON with `reward` and `subRewards`. An exclusive
`.build-pillar.lock` serializes writers; an exclusive temporary file is flushed
then atomically hard-linked into `reward.json` without replacing an existing
entry. Temporary files and locks are removed on normal success/failure. An old
reward symlink/hardlink is unlinked and rejected without touching its target.

Required invariant: input, verifier source, output directories and lock ownership
are trusted-harness controlled, stable during verification, and output is consumed
only after exit 0 for this invocation. The CLI does not defend against a hostile
concurrent directory owner or authenticate observations. Unsafe output paths or
lock contention fail without touching another owner's data. Thus a failed launch
cannot authorize consuming a prior result in an inaccessible/locked directory.
After a killed process the harness must discard that invocation's output and
reconcile its lock before retrying; no crash-recovery/hostile-filesystem claim.

## Offline regression tests

    node --test evals/harbor/build-pillar/verify.test.mjs

Tests invoke the actual shell wrapper in subprocesses with synthetic fixtures,
including exact-byte/budget boundaries, malformed/stale/foreign evidence,
symlinks, special files and concurrent publication. No inference or world server
is used. Other Harbor task paths, shared scorers and registries remain untouched.
