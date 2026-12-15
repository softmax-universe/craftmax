# Saved build-wall offline verifier

This is a bounded local Harbor-style reward writer, not a complete Harbor task
or environment and not delivery of the other tasks/arenas in issue #134.
No Docker, Paper server, network, live model, or paid service is needed.

## Run

Use Node.js 22+ and Bash. From any working directory:

```sh
mkdir -p '/owned run/verifier output'
bash /path/to/craftmax/evals/harbor/build-wall/tests/test.sh \
  '/owned run/trusted observed.json' '/owned run/verifier output'
```

The first argument is required; the optional second argument is an existing,
verifier-owned output directory (default `/logs/verifier`). No directory is
created implicitly. Exit 0 means canonical reward 1; exit 1 means refusal or
canonical reward 0. A valid observation produces `reward.json` containing
`reward` (0 or 1) and `subRewards` (`correct`, `conserved`, `zeroOutOfClaim`,
`withinBudget`, each 0 or 1). The writer stages a private file on the same
filesystem and renames it atomically. It removes any prior reward before
reading input, including on malformed input, missing input, or extra arguments.
Invalid input produces no reward. A semantically failing but well-formed
observation can produce canonical reward 0. Consumers must require both a fresh
successful invocation and reward 1, never reuse a previous file after failure.

Input must be a regular, non-symlink file, at most 65,536 bytes, containing
valid UTF-8 JSON. Symlink path components are refused for input/output, including
an output-directory symlink. An existing reward symlink is unlinked and refused
without modifying its target; hard-linked reward files are unlinked before
publication, never overwritten in place. Output failures are nonzero. An unsafe
output directory is not traversed or cleaned: the caller must never consume
its old files after refusal. Use exclusive verifier-owned directories with no
concurrent writers or path replacement; this is not a hostile-filesystem sandbox
and does not defend against a process racing directory renames. Keep trusted
input outside the reward path. Paths with spaces are supported.

## Trusted observed input contract

Required invariant: an independent trusted observer must collect the full final
world, source-container inventory, helper hand and execution metrics for this
specific saved task. The runner/agent must not author, edit, or select these
observations. Custody and physical observation are established outside this
module. JSON fields such as `provenance: {trusted: true}` cannot prove physical
observation, and are not accepted. Passing fixture data proves offline scorer
behavior only, never that a wall was actually built. Do not copy the saved
expectation into an observation producer or report these unit tests as physical
success. Private raw observations must remain outside Git and public reports.

The JSON object has exactly three fields:

- `version`: integer `1`.
- `taskId`: exactly `"build-wall"` (no caller-selected task or expectation).
- `observed`: exactly the following fields, all required:
  - `blocks`: complete non-air task-region cells as `{x,y,z,block}`. The scorer's
    saved region is x=0..4, y=78..82, z=0..4; report every occupied task cell,
    not just expected wall cells. No duplicate cells; at most 100 entries.
  - `source`: complete occupied source slots as `{slot,item,count}`, source at
    (-6,78,0); slots 0..26, counts 1..64, at most 27 unique slots.
  - `hand`: complete helper-held stacks as `{item,count}` (at most one, count
    1..64); use `[]` for genuinely empty, never for unknown.
  - Materials accepted by the shipped scorer: `minecraft:oak_planks` and
    `minecraft:stone`. Unknown/wrong material cannot produce a pass.
  - `status`: `done`, `failed`, `cancelled`, or `timed_out`.
  - `placed`, `skipped`, `actions`, `modelRequests`, `outOfClaimAttempts`,
    `claimReachRefusals`: nonnegative safe integers, observed over the entire run.
  - `wallMs`: finite nonnegative elapsed milliseconds over the entire run.
  - `blocksExact`: boolean confirming complete untruncated task-region coverage.
  - `noDrops`: boolean confirming no unaccounted dropped materials.

Missing/partial/unknown evidence must be refused by the trusted producer; never
fill gaps with zero, empty arrays, `done` or `true`. These booleans are required
assertions from the trusted observer, not authenticated evidence by themselves.
Runner `passed`, `reward`, extra fields, or caller-defined budgets/expectations
are rejected, not trusted.

`verify(text)` is the text-only module API; it returns the canonical reward object
or throws for invalid input, without filesystem writes. Both API and CLI import
`validateBuildTask` / `scoreBuild` read-only from `evals/jobs/build-score.mjs`
and select only `build-wall` from `evals/jobs/build-tasks.json`. Canonical success
requires the 2x2 oak-plank wall at x=0..1, y=78..79, z=0, exactly two source planks,
empty hand, `done`, placed=4/skipped=0, no drops/out-of-claim/reach refusals,
actions <=200, wallMs <=60000 and modelRequests=0. Equivalent cell/slot ordering
is irrelevant. Geometry and material conservation are recomputed by the shipped
scorer rather than inferred from runner success.

## Verification

```sh
node --test evals/harbor/build-wall/verify.test.mjs
bash scripts/check.sh fast
```

Tests use explicitly synthetic observations and exercise canonical scoring,
budget boundaries, invalid/partial evidence, actual shell invocation in isolated
directories, stale-positive cleanup, atomic publication, and output-path safety.
The task-specific suite is explicit; the repository's existing fast regression
suite remains unchanged. No shared scorer, corpus, registry, workflow, or other
Harbor task is modified.
