# haul-merge local Harbor-style verifier

This bounded wrapper imports `validateCorpus` and `scoreTask` read-only from
`evals/jobs/score.mjs` and selects only `haul-merge` in the shipped corpus.
The task.toml records bounded verifier resources, not a runnable Harbor environment.
No Docker image, runtime bootstrap,
observation collector, live models, or physical acceptance is provided. It does
not deliver the whole Harbor/arena proposal (#134).

## Task and trust boundary

Merge all 16 dirt from source slot 0 into destination slot 0, which starts
with 32 dirt. Finish with empty source and hand, and exactly 48 dirt in the
existing destination slot (not a second stack). Both inventories and the hand
must be complete observations, not selected matching rows. No-op, partial or
over-counted transfers do not qualify. Original budgets are 80 actions, 120000 ms and zero
model requests. Claim attempts/refusals must both be zero; blocks must be exact
and there must be no drops. The canonical scorer alone decides the conjunction
of correctness, conservation, claim safety and budget compliance.

Required invariant: input is produced by a trusted external observation runner
which binds the saved initial scene, task/run identity, complete final source,
destination and hand, no-drops/block evidence and all action/time/claim counters
to the same run. Agent-authored status, reward or inventories cannot establish
trust. This wrapper checks task identity and shape but does not authenticate
provenance. Do not add a self-declared `trusted` flag or claim that schema-valid
JSON is a trusted capture. Qualification requires that external capture and
physical scene setup; neither is implemented here. Raw private evidence stays
outside Git and public reports.

## Input and invocation

Node 22+ and Bash; no dependencies. Supply one UTF-8 JSON regular file, at most
65536 bytes, with exactly these envelope and observation fields:

```json
{
  "version": 1,
  "taskId": "haul-merge",
  "observed": {
    "source": [],
    "destination": [{"slot": 0, "item": "minecraft:dirt", "count": 48}],
    "hand": [],
    "status": "done",
    "moved": 16,
    "actions": 80,
    "wallMs": 120000,
    "modelRequests": 0,
    "outOfClaimAttempts": 0,
    "claimReachRefusals": 0,
    "blocksExact": true,
    "noDrops": true
  }
}
```

This example is synthetic documentation, not observed success. Missing fields,
extra reward/status envelopes, caller budgets, nonfinite metrics and oversized
inputs are rejected. Inventory and metric validation are delegated to the
canonical scorer, not reimplemented here.

```sh
mkdir -p /logs/verifier
bash evals/harbor/haul-merge/tests/test.sh /private/capture.json /logs/verifier
# Equivalent CLI (paths are explicit, output directory must already exist):
node evals/harbor/haul-merge/verify.mjs /private/capture.json /logs/verifier
node --test evals/harbor/haul-merge/verify.test.mjs
```

The shell defaults to `/logs/verifier/haul-merge.json` and `/logs/verifier`.
`verifyObservation(input)` is also exported for bounded local module callers.
Exit 0 means canonical pass/reward 1; exit 1 means valid scored failure/reward 0;
exit 2 means invalid input or unsafe paths, with no new reward. Valid results
include `reward`, `subRewards`, task identity and the canonical `score` on stdout
and in `reward.json`. Invalid diagnostics omit private payloads and paths.

## Output safety

Use a stable runner-owned directory separate from input; do not run concurrent
writers for the same reward. Existing ordinary `reward.json` is removed before
reading input, so a later invalid capture cannot leave a stale positive. Each
valid result is written mode 0600 to an exclusive temporary sibling, fsynced and
renamed atomically; readers never see partial JSON (absence while verifying is
intentional). Input/output collisions are refused without erasing input.
Parent traversal (`..`), symlink path components, multi-link/nonregular inputs
and unsafe output objects are refused. A hard-linked old reward entry is unlinked
without changing the other name. A reward symlink, including a dangling one, is unlinked without
following its target and the invocation fails. No directories are auto-created.
Unsafe parent paths are not traversed for cleanup. These checks assume stable
trusted local directories, not a hostile concurrent filesystem sandbox.

Tests exercise synthetic observations and actual Node/Bash subprocess output,
including stale-positive cleanup and path refusal. They establish offline
packaging behavior only, not trusted provenance or physical success.