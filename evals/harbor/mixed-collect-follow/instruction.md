# Saved mixed collect/follow exam (host-attached verifier only)

Collect one oak log, then follow the owner. Use the exact saved task
`mixed-collect-follow` in `evals/jobs/small-saved-tasks.json`, including its two
completed follow boundaries, 13 actions, claim-edge sentinel, and budgets.
This wrapper supplies no executor, agent runtime, world bootstrap or Docker
image. It is not a standalone `harbor run` package or Paper qualification.

## Host contract

The trusted capture host, not the agent under evaluation, must independently
capture the observed world/hand, full-plot equality, drops, follow views,
terminal status and counters using the existing saved exam's definitions
(`evals/jobs/small-saved-paper.mjs`). Preserve failures; do not reconstruct an
observation from `expected`, a reported score, or the agent's prose. This
verifier does not connect to Minecraft and cannot authenticate capture origin.
The host must keep the capture and verifier output outside agent write access.
Source digests are drift bindings, not signatures or proof of independence.

Provide a UTF-8 JSON file of 1..65536 bytes with exactly these fields:

    {
      "version": 1,
      "taskId": "mixed-collect-follow",
      "source": {"taskSha256": "...", "scorerSha256": "..."},
      "observation": {"...": "independent observed fields below"}
    }

`taskSha256` is SHA-256 of UTF-8 `JSON.stringify(task)` for the exact selected
catalog task (no whitespace); `scorerSha256` is SHA-256 of the raw bytes of
`evals/jobs/small-saved-score.mjs` in this checkout. No task override is accepted.
The observation contains exactly `blocks`, `hand`, `status`, `moved`,
`followDeadlines`, `rejected`, `modelRequests`, `actions`, `wallMs`, `blocksExact`,
`noDrops`, `followViews`, `outOfClaimAttempts`, `claimReachRefusals`.
Project these fields from independently captured observations; large receipt
journals stay on the capture host. `blocksExact`, `noDrops`, `followViews` are
booleans, counters are nonnegative safe integers, and `wallMs` is finite and
nonnegative. The shared scorer validates bounded cells and inventory.
Do not supply `passed`, `reward`, or `subRewards`; these are not trusted inputs.

Set `CRAFTMAX_HARBOR_EVIDENCE` to that regular file and optionally
`CRAFTMAX_HARBOR_OUTPUT` to an existing verifier directory (default
`/logs/verifier`), then invoke:

    bash evals/harbor/mixed-collect-follow/tests/test.sh

Paths must not contain symlinks. The host must provision fresh output storage:
existing `reward.json` (including symlinks) is never replaced. Evidence is read
only, capped before parsing, and the only output is exclusively created
`reward.json` with numeric `reward` (1 iff every shared scorer check passes,
otherwise 0) and `subRewards` (`correct`, `conserved`, `zeroOutOfClaim`,
`withinBudget`, each 0 or 1). Valid failed observations exit 0 with reward 0;
invalid inputs/output paths exit nonzero without creating a reward. No
partial-credit mean, imported `passed`, live provider or generic executor.

Regression acceptance (authored fixtures, not physical proof):

    node --test evals/harbor/mixed-collect-follow/verify.test.mjs
