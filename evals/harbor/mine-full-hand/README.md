# Saved mine-full-hand: offline Harbor-style verifier

This is a verifier-only slice of #134, not a runnable Harbor task or a new
executor/container/Paper environment. It does not close #134. It starts no
server, adapter, client or model and proves no physical success. The tests use
synthetic observations solely to exercise grading and filesystem behavior.

## Invocation

Node.js 22+ and Bash on Linux are sufficient; no npm dependencies are needed.
From the repository root:

```sh
bash evals/harbor/mine-full-hand/tests/test.sh \
  '/trusted observations/mine-full-hand.json' '/logs/verifier'
node --test evals/harbor/mine-full-hand/verify.test.mjs
```

Defaults are `/logs/observations/mine-full-hand.json` and `/logs/verifier`.
`test.sh` only resolves the verifier and execs Node; it contains no grading.
Output is `reward.json` with numeric `reward` and `subRewards` fields. A valid
but failing observation publishes a partial score and exits zero. Bad/missing
input exits nonzero and publishes no reward. Consumers must require successful
exit for the current invocation; an unsafe output path or busy lock is an error,
not permission to consume an old file.

## Frozen task semantics

The verifier imports `validateMineTask`, `scoreMine` and `volume` from the
unchanged `evals/jobs/mine-score.mjs` and selects exactly `mine-full-hand` from
the unchanged `evals/jobs/mine-tasks.json`. No copied expectation overrides them.
The box is (0,78,0)..(4,80,4), 75 dirt blocks. The saved fixture starts with an
empty hand and empty destination. The one-stack hand capacity is 64: correct
execution must unload and continue, finishing with destination slot 0 = 64 and
slot 1 = 11 dirt, empty hand, done, exactly 75 mined, no drops, exact world and
zero model requests. Budgets remain 700 actions and 120000 wall milliseconds;
claim attempts/refusals must both be zero. Slot placement is exact, not merely a
total. Full-hand does not mean an initially full inventory or an impossible job.

A safe refusal after 64 dirt with 11 cells remaining can be honest and conserved
in a broader sense, but it is not the saved task's done/empty-hand/all-air
expectation. It must not receive completion credit. `remainingBlocks` must be
zero and agree with mined volume before the original scorer can receive a true
`blocksExact`. Neither a status string nor a claimed mined count can override
that independently observed remaining-cell count. This deliberately does not
weaken the original scorer's full-completion conservation criterion for partial
runs. Loss, duplication, changed surroundings, drops and wrong slots fail it.

The four subRewards are the original scorer's booleans `correct`, `conserved`,
`zeroOutOfClaim`, `withinBudget`, converted to 0/1. Reward is 1 only when the
original scorer passes all four; otherwise their mean is capped at 0.85.

## Input and provenance boundary

Required invariant: a trusted harness, independent of the evaluated runner,
collects and writes the observations and controls both input and output paths.
Neither the runner nor a model may write this file. Source hashes bind schema
semantics to repository bytes, not execution authenticity. They are not
signatures and do not establish capture provenance, freshness, body identity or
completeness. This package intentionally adds no signing/custody subsystem or
collector. If the harness cannot establish these assumptions, do not grade.

Use an object with exactly these keys (all hashes are lowercase SHA-256 of the
raw repository files; `sourceBinding()` exports their calculation):

- `version`: 1
- `taskId`: `mine-full-hand`
- `sources`: exactly `{tasksSha256, scorerSha256}`
- `observed`: exactly the following independently captured fields:
  - `destination`: nonempty chest slots `{slot,item,count}`, slots 0..26,
    unique, dirt counts 1..64; may be empty on a failed attempt
  - `hand`: empty or one `{item,count}` dirt stack, count 1..64
  - `blocksExact`, `noDrops`: booleans
  - `status`: `done`, `stopped`, `blocked`, `failed` or `running`
  - `mined`, `actions`, `modelRequests`, `outOfClaimAttempts`,
    `claimReachRefusals`: nonnegative safe integers
  - `wallMs`: finite nonnegative number
  - `remainingBlocks`: independent count of remaining dirt in the saved box,
    integer 0..75, never inferred solely from reported mined count

No `pass`, `passed`, `reward`, `subRewards` or other extra keys are accepted.
Input is a regular UTF-8 JSON file of 1..65536 bytes, bounded before and during
reading. Arrays, duplicate slots, malformed JSON and invalid metrics fail closed.

Suggested collection mechanism: preserve the independent checks already in
`evals/jobs/mine-paper.mjs` and `driver/conformance/mine-fixture.mjs`. Their host
checks fresh scans before digs, top-down/nearest-first target selection, exact
changed cells, nominated destination, held/drop counts and public receipt replay.
Keep their full-scene `all` block comparison (air, floor and tile contents),
authoritative chest/inventory reads and owner-client corroboration. Obtain
remaining cells independently from the server/client scene even for failures;
do not invent a successful `runMine` return when its assertions abort. The
verifier consumes these trusted results; it does not replay movement or replace
those host checks. An arbitrary runner-authored JSON file is not evidence.

## Publication and path safety

Required invariant: use a private, harness-owned directory with stable ancestors
and one writer. Existing symlink components are refused on input/output paths;
input is opened no-follow/nonblocking and must be regular (FIFOs cannot hang).
Output uses an exclusive `.verify.lock`, invalidates an ordinary previous reward
before reading input, writes/fsyncs a private exclusive temp file and atomically
hard-links it to `reward.json` without replacing an intervening path. Successful
publication leaves one regular reward file. Reward symlinks/hardlinks are refused
without touching their targets. No shell interpolation of input paths occurs.

This is not a hostile multi-tenant filesystem sandbox: concurrent ancestor
replacement is out of scope. A busy lock, unsafe output or crashed process is
not a new result. After a crash the trusted harness must reconcile/remove a
stale lock before retrying; never delete a lock belonging to a live verifier.
No auto-recovery or stale-positive fallback is supplied.
