# haul-stack bounded offline Harbor verifier

This narrow leaf of proposal #134 packages the existing saved `haul-stack` exam.
It imports `validateCorpus` and `scoreTask` from `evals/jobs/score.mjs` unchanged;
there is no new scorer, model/network access, scene bootstrap or capture runner.
`task.toml` describes local verifier timeouts, not a bootable Harbor environment.
No Dockerfile or physical Paper/world acceptance is supplied. Offline captured
or synthetic tests prove packaging behavior only, never physical completion or
trusted provenance. Other Harbor tasks and the broader proposal remain separate.

Required invariant: an external trusted harness provisions the exact saved
initial scene, binds task/run identity and independently captures complete final
source/destination/hand, status, moved count, block/drop evidence and all counters
for that same run. Keep verifier code, selected input and output directory outside
the agent's writable area. JSON validation cannot authenticate this provenance.
Do not publish private raw evidence. A task ID or schema-valid result is not
proof that an arbitrary capture came from the saved world.

## Input

Node 22+, Bash, no dependencies. Supply a single UTF-8 JSON regular file at most
65536 bytes with exactly `version`, `taskId` and `observed`. The observation must
have exactly the fields shown. This is a synthetic format example, not a capture:

```json
{"version":1,"taskId":"haul-stack","observed":{
  "source":[],"destination":[{"slot":0,"item":"minecraft:stone","count":64}],
  "hand":[],"status":"done","moved":64,"actions":80,"wallMs":120000,
  "modelRequests":0,"outOfClaimAttempts":0,"claimReachRefusals":0,
  "blocksExact":true,"noDrops":true
}}
```

Initial source is slot 0 with 64 stone, destination and hand empty; job is haul
with empty params. Budgets are exactly 80 actions, 120000 ms, zero model requests.
Only complete observations qualify; omissions, foreign task IDs, caller-supplied
budgets/rewards, unknown fields, invalid inventories, nonfinite/negative/unsafe
metrics and resource excess are rejected. Valid no-op, partial haul, lost or
extra stock, claim violations, block changes, drops and budget overruns receive
reward 0 from the canonical scorer. No partial credit is introduced.

## Invocation and outputs

Create a stable harness-owned output directory separate from input, then:

```sh
node evals/harbor/haul-stack/verify.mjs /trusted/capture.json /logs/verifier
# Equivalent wrapper; defaults shown, explicit input is recommended:
bash evals/harbor/haul-stack/tests/test.sh /logs/verifier/haul-stack.json /logs/verifier
node --test evals/harbor/haul-stack/verify.test.mjs
node --test evals/test/jobs.test.mjs evals/test/jobs-cli.test.mjs
```

CLI paths are explicit, and the output directory must already exist. Exit 0
writes canonical pass/reward 1; exit 1 writes valid scored failure/reward 0;
exit 2 rejects invalid input/unsafe paths without a new reward. Valid results
are deterministic JSON on stdout and in `reward.json`: numeric `reward`, numeric
`subRewards` (`correct`, `conserved`, `zeroOutOfClaim`, `withinBudget`), taskId,
and canonical score diagnostics. Invalid diagnostics omit private data/paths.
The exported `verifyObservation` applies the same envelope/size checks to module
callers; it does not read or publish files.

Required invariant: invalid evidence must not retain a previous positive reward
in the selected safe output. Suggested mechanism used here: remove the old entry
before argument/evidence validation; write 0600 to an exclusive temporary sibling,
fsync and atomically rename complete JSON. Symlink outputs (including dangling
links) are unlinked without following the target and rejected; old hardlink
entries are unlinked without changing their other names. Input/output collision
clears the stale output and fails. Nonregular outputs are refused, not removed.
Unsafe output parents cannot be used or cleaned. No directories are auto-created.
Use one writer per output directory; concurrent hostile filesystem mutation is
outside this stable local-filesystem contract.

Input reads reject symlink ancestors/leaves, parent traversal, hardlinks, empty,
nonregular, oversized files and malformed UTF-8/JSON. The descriptor read itself
is capped at 65537 bytes, independent of the initial stat; FIFO opens are
nonblocking and fail type validation. Test subprocesses are time-bounded and
exercise both CLI and shell success/failure paths. The existing evals CI suite
loads the task-local tests via `evals/test/harbor-haul-stack.test.mjs`.
