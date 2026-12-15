# haul-empty: offline Harbor-style no-op verifier

This bounded adapter packages only the shipped `haul-empty` task in
`evals/jobs/tasks.json`. It imports `validateCorpus` and `scoreTask` read-only
from `evals/jobs/score.mjs`; it does not implement another scorer or accept a
caller-supplied task, expectation, budget, pass flag or reward.

This is a negative/no-op baseline, not active hauling (`haul-single`,
`haul-count`, `haul-killed`). Empty source, destination and hand must remain
empty, `moved` must be 0, and status must be `done`. The original action budget
is 80, wall budget 120000 ms and model-request budget 0. Exact blocks, no drops,
zero out-of-claim attempts and zero claim/reach refusals are mandatory. Doing
nothing can pass this task; that says nothing about active hauling ability.

## Invocation

Node 22+ and Bash, no installation or network required:

```sh
bash evals/harbor/haul-empty/tests/test.sh /path/to/trusted-observation.json
# Default output: /logs/verifier/reward.json
bash evals/harbor/haul-empty/tests/test.sh /path/to/trusted-observation.json /path/to/reward-directory
node --test evals/harbor/haul-empty/verify.test.mjs
```

The harness must provide this exact JSON envelope from its trusted observer,
not from the evaluated agent's self-report. All fields are required; unknown
fields (including `reward`, `passed`, `subRewards`) are rejected:

```json
{
  "taskId": "haul-empty",
  "observed": {
    "source": [], "destination": [], "hand": [],
    "status": "done", "moved": 0,
    "actions": 0, "wallMs": 0, "modelRequests": 0,
    "outOfClaimAttempts": 0, "claimReachRefusals": 0,
    "blocksExact": true, "noDrops": true
  }
}
```

The example illustrates the format, not an actual capture. Observations must be
regular UTF-8 JSON files of 1..16384 bytes. Nonfinite metrics, missing evidence,
wrong types, extra fields and oversized inputs fail closed. Budget equality is
allowed. The four scorer predicates are exposed as binary `subRewards`:
`correct`, `conserved`, `zeroOutOfClaim`, `withinBudget`. Only all four passing
produces `reward: 1`; otherwise reward is 0. Exit status is 0 only on a pass.
Invalid inputs produce all-zero sub-rewards and a nonzero exit status.

## Reward and path contract

Required invariant: once a writable, safe reward directory is selected, every
invocation replaces stale credit with zero before reading input. The adapter
writes a temporary file in that directory and renames it atomically to
`reward.json`; it repeats that operation only after successful scoring. A bad
input after a successful run cannot retain a positive reward. No scoring lives
in the shell script. The existing eval test glob imports this task's tests via
`evals/test/harbor-haul-empty.test.mjs`, without workflow or registry changes.

Input and reward directory paths reject symlink components; input also uses
no-follow, nonblocking open and a bounded descriptor read, rejecting directories
and FIFOs. A pre-existing reward-file symlink is atomically replaced without
following its target. Input cannot be the reward output. Paths are local,
explicit harness configuration: do not select an unrelated directory. An unsafe
or unwritable output path returns nonzero and cannot guarantee a reward reset;
the harness must treat any nonzero exit as failure, never reuse an older reward.
The harness must own the input/output directories and serialize invocations;
these checks are not a hostile concurrent-filesystem sandbox.

## Evidence limits

This verifies supplied trusted observations only. It does not obtain RCON,
container, hand, claim or drop evidence, run a reducer/agent, start Paper, make
inference requests, or prove physical delivery. It is not a full Harbor task or
environment: no `task.toml`, Docker image, arena bootstrap or playable world is
claimed. A full environment and independent trusted observation producer remain
outside this package. No live model, paid resources or private captures are
used by these offline tests.
