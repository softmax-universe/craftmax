# mine-column: offline Harbor-style verifier

Narrow packaging leaf of idea #134. Calls `validateMineTask` and `scoreMine` from
`evals/jobs/mine-score.mjs` against the unique saved `mine-column` entry in
`evals/jobs/mine-tasks.json`. No new scorer, model, network, private trace, world
collector or physical acceptance is provided. There is deliberately no Docker
world bootstrap: this is not yet a self-contained `harbor run` task.

## Required invariant: trusted complete evidence

The external harness owns the fixture, captures every observation independently
of agent output, and selects run/world IDs outside the evidence. Matching IDs
bind a capture to the invocation but do not authenticate JSON. Never let an agent
choose the evidence, IDs, executable/scorer, or output directory. Synthetic test
observations only test the verifier; they do not establish Paper/world success.

Suggested mechanism: export the complete return value of the existing trusted
`runMine` collector (`evals/jobs/mine-paper.mjs`) without editing, truncating or
replacing its fields. Arrange the existing fixture, not just three loose blocks:
the collector checks the complete saved scene, destination, empty hand and drops.
The saved task has box min `(0,78,0)`, max `(0,80,0)`, job `{kind:"mine"}`, final
slot 0 containing exactly three dirt, empty hand, status `done`, mined=3 and
modelRequests=0. Budgets: actions<=700, wallMs<=120000, modelRequests=0.

The version 1 JSON envelope has exactly these keys:

    {
      "version": 1,
      "taskId": "mine-column",
      "source": {"runId": "HARNESS_RUN_ID", "worldId": "HARNESS_WORLD_ID"},
      "world": {"box": {"min": {"x":0,"y":78,"z":0}, "max": {"x":0,"y":80,"z":0}}},
      "observed": { ...complete independently captured runMine result... }
    }

`observed` must contain exactly destination, hand, blocksExact, noDrops, status,
mined, modelRequests, actions, wallMs, outOfClaimAttempts, claimReachRefusals.
All metrics must be finite and nonnegative; counts are safe integers. Inventory
shape and stock, conservation, budget and pass/fail remain canonical scorer
contracts. Booleans are required, not truthy substitutes. Complete failed/no-op
runs score zero; missing fields, unknown fields (including claimed reward/pass),
wrong task/world/IDs, malformed or truncated evidence are invalid, not a pass.
No observation limit can prove a capture complete: the trusted producer must
refuse incomplete collection before publishing the envelope.

## Local invocation

Use Node 22+, a regular UTF-8 evidence file <=65536 bytes, and a fresh existing
output directory per invocation. Parent directories must be stable and owned by
the harness throughout the invocation. Symlink components, parent traversal,
nonregular or multiply-linked inputs and existing reward files are refused.
Reads are capped at 65537 bytes, including after stat, with nonblocking open to
reject FIFOs without hanging. Task/scorer files are committed trusted code, not
user-selected inputs. Task TOML declares 10s verifier, 120s agent, 1 CPU, 256 MiB
memory and 128 MiB storage; the outer harness must enforce those process limits.

    node evals/harbor/mine-column/verify.mjs \
      --evidence /trusted/capture.json --output /logs/verifier/reward.json \
      --run-id HARNESS_RUN_ID --world-id HARNESS_WORLD_ID

`tests/test.sh` accepts the same arguments and runs this CLI from any cwd.
Reward bytes are deterministic JSON plus newline, with the sibling shared shape
`{reward:0|1,subRewards:{correct,conserved,zeroOutOfClaim,withinBudget}}` (each
sub-reward is 0 or 1). Atomic exclusive publication never overwrites an existing
reward, follows its links, or modifies input. Exit 0 means a valid passing exam;
exit 1 means a valid failed exam with reward=0; exit 2 means invalid input/path
with no new reward published. A pre-existing reward is left untouched on refusal:
the harness MUST use a fresh directory and MUST NOT consume a stale file after
exit 2. Diagnostics never print evidence or parser excerpts.

    node --test evals/harbor/mine-column/verify.test.mjs evals/test/mine-jobs.test.mjs

Tests include synthetic canonical pass, failed/no-op controls, exact world/stock/
budget assertions, CLI success/failure, malformed/nonfinite/truncated evidence,
file bounds and output safety. This is offline verifier evidence only, NOT
physical Paper/world acceptance or proof that an agent mined anything.
