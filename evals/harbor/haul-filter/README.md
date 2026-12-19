# Saved haul-filter external verifier

Verifier-only offline fixture, not a bootable Harbor environment. No Dockerfile,
Paper bootstrap, observation collector, model inference or physical qualification
is supplied or claimed. `task.toml` records verifier/agent timeout metadata only;
`harbor run` is not supported by this slice. The wider Harbor idea remains open.

## Required invariant and trust boundary

A trusted external runner must set up the saved initial scene, independently
observe the complete final source/destination/hand and all counters, and keep
those observations bound to the same run. Agent-authored inventories, success
reports or reward values are not authoritative. This verifier checks input shape
and task/source identity; it does not authenticate an observation producer or
prove the scene happened. Do not treat a matching hash as capture custody.

The saved `haul-filter` row in `evals/jobs/tasks.json` starts with twelve dirt in
source slot 0 and nine stone in slot 1, empty destination and hand. Finish with
only twelve dirt in source slot 0, nine stone in destination slot 0 and an empty
hand. The existing canonical scorer `evals/jobs/score.mjs` is imported read-only;
no reducer runs and no caller reward/passed/expected/budget is accepted. Correct
world/status/moved/model count, conservation, zero claim attempts/refusals and
budget compliance must all hold. Inclusive budgets: 80 actions, 120000 ms, zero
model requests. Blocks must remain exact and no drops may occur.

## Input and invocation

Requires Node 22+ and Bash, no packages. Invoke the task-local fixture entry point
through `tests/test.sh`; its implementation is `test/verify.mjs`. All fixture
code stays task-local; no shared registry, scorer or eval-runner is changed.

Supply a single UTF-8 JSON regular file of 1..65536 bytes with exactly these
fields (example shape only, NOT a physical capture):

```json
{
  "version": 1,
  "taskId": "haul-filter",
  "sourceSha256": "REPLACE_WITH_HASH_OF_SAVED_TASK_ROW",
  "observed": {
    "source": [{"slot": 0, "item": "minecraft:dirt", "count": 12}],
    "destination": [{"slot": 0, "item": "minecraft:stone", "count": 9}],
    "hand": [],
    "status": "done", "moved": 9, "actions": 80, "wallMs": 120000,
    "modelRequests": 0, "outOfClaimAttempts": 0, "claimReachRefusals": 0,
    "blocksExact": true, "noDrops": true
  }
}
```

`sourceSha256` is lowercase SHA-256 over Node's `JSON.stringify` of the parsed
saved task row, with its saved property order and no trailing newline. It covers
the initial world, job, expectation and budgets, not unrelated corpus tasks.
Inspect the current binding without generating any observations:

```sh
node --input-type=module -e "import {SOURCE_SHA256} from './evals/harbor/haul-filter/test/verify.mjs'; console.log(SOURCE_SHA256)"
mkdir -p /logs/verifier
bash evals/harbor/haul-filter/tests/test.sh /absolute/evidence.json /logs/verifier
```

The output directory must already exist. Exit 0 means canonical pass; 1 means
valid evidence scored zero; 2 means malformed/foreign/oversized evidence, invalid
arguments or unsafe paths. A scored result writes `reward.json` and identical
JSON to stdout: binary `reward` and `subRewards` (`correct`, `conserved`,
`zeroOutOfClaim`, `withinBudget`), task ID and source hash. Invalid evidence
publishes no reward. Diagnostics never echo evidence, paths or parser excerpts.

The invocation first removes a previous reward in the validated output directory,
including hard links (without changing their other names). A symlink reward is
unlinked and rejected without touching its target. Input/output collision removes
that stale reward and fails; never use reward.json as input. Output parents and
input symlinks/traversal are refused. Input must be a single-link regular file;
nonregular inputs are opened nonblocking and rejected. A bounded read handles
input growth. Publication uses an exclusive 0600 temporary file, fsync and atomic
rename, with cleanup on failure. No partial positive JSON is published.

Suggested mechanism: use private stable local directories and one invocation per
output directory. This is not a sandbox for concurrent malicious filesystem
renamers or a concurrent-writer protocol. Unsafe output directories are not
traversed or cleaned; callers must reject the failed invocation, never reuse a
prior result from an inaccessible/invalid output path. A missing output argument
likewise identifies no location that can safely be cleaned. Keep raw captures
outside Git. No live inference or spend is needed.

## Offline regression evidence

```sh
node --test evals/harbor/haul-filter/verify.test.mjs
```

Tests execute both Node CLI and actual Bash wrapper subprocesses, including
material filtering, conservation, claim/budget edges, strict envelopes, byte
limits, malformed input, stale positives, symlink/hard-link/FIFO cases and atomic
replacement. Synthetic fixture success is not Paper or physical qualification.
