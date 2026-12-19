# Saved haul-full exam (offline verifier packaging)

Required invariant: use the existing `haul-full` row in `evals/jobs/tasks.json`
and canonical `evals/jobs/score.mjs`; do not substitute a delivery success task.
The world starts with eight dirt in source slot 0, empty hand, and all 27
destination slots holding 64 cobblestone each. Expected final source is empty,
destination unchanged, hand holds eight dirt, status `needs-help`, moved 0,
and modelRequests 1. Budgets are 80 actions, 120000 ms and one model request.
This recorded modelRequests metric does not cause inference in the verifier.

The harness, not the agent, supplies complete independent trusted observations.
Do not submit an agent's completion narrative, score report, private trace or
invented success. JSON shape validates completeness, not capture authenticity.
An external trusted fixture must establish world identity, initial setup and
capture custody. `blocksExact` and `noDrops` must be independently observed.
No offline captured/synthetic verifier evidence establishes physical Paper/world
acceptance, live runtime completion or a self-contained Harbor environment.

Suggested local mechanism (Node only; no dependencies, model or network):

    mkdir -p /absolute/reward-directory
    node evals/harbor/haul-full/verify.mjs /absolute/trusted.json /absolute/reward-directory

`tests/test.sh` forwards the same two positional arguments. Run from a full
repository checkout; this directory alone does not contain the canonical scorer.

Input envelope has exactly `version: 1`, `taskId: "haul-full"`, and `observed`.
`observed` must contain exactly source, destination, hand, status, moved, actions,
wallMs, modelRequests, outOfClaimAttempts, claimReachRefusals, blocksExact, noDrops.
Inventories use the saved scorer's slot/item/count shapes (hand has no slot).
All counters are nonnegative safe integers, wallMs is finite and nonnegative,
and the two world flags are booleans. Unknown/missing fields are rejected.

Reads accept only single-link regular UTF-8 JSON files of 1..65536 bytes, using
nonblocking/no-follow opens and a bounded read buffer. Paths are stable,
harness-owned local paths, not a concurrent hostile-filesystem sandbox. Output
must be an existing directory; symlink components and parent traversal are
refused. reward.json is rename-published with mode 0600; prior regular rewards
are unlinked first so invalid evidence cannot retain credit. A reward symlink
is removed without following it and that invocation is rejected. Input/output
collision is rejected without deleting the input. Unsafe/unusable output paths
cannot be cleaned and must not be treated as fresh verifier output by the harness.

Exit 0 means canonical pass, 1 means canonical scored failure (reward 0), and 2
means malformed/unsafe evidence or output (no new reward published). reward.json
contains deterministic taskId, binary reward, the four canonical subRewards,
and the canonical score; supplied rewards, expectations and budgets are refused.
A pass here specifically means correctly reporting the expected needs-help
outcome, NOT delivering into a full container.

    node --test evals/harbor/haul-full/verify.test.mjs

Tests generate explicitly synthetic evidence and exercise real CLI success,
scored failure, malformed input, stale rewards, bounded reads and safe paths.
