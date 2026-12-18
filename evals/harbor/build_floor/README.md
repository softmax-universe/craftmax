# Harbor build-floor (scripted reference baseline)

This package selects exactly the landed `build-floor` in `evals/jobs/build-tasks.json`.
It calls `runSuite` with the existing `openFamilyPaper` host (capacity one), public
build reducer and `scoreTask`/`scoreBuild`. It neither copies scoring nor runs the
other build exams, progression tasks, arena graders or any live model.

## Run

`harbor run -p evals/harbor/build_floor --agent nop` uses the immutable fixture
source in `environment/Dockerfile`: CraftMax 065933f19140f32d2aaaf6acf28c8f7bc9ea7588,
Node 24.12.0 by digest, and that revision's checksum-pinned Paper 26.4-53,
ViaProxy 3.5.0 and Temurin 25.0.5.1+2. Harbor supplies `/tests`; its `test.sh`
provisions a private disposable loopback fixture and runs the scripted helper.
No agent/model decision is measured: this is a reference baseline for the saved
exam, not a claim that arbitrary Harbor agents can drive Minecraft.

Alternatively, build the adapter and install driver/minds/evals dependencies per
`evals/jobs/README.md`, start your own disposable fixture with `demo/server.sh up`,
then run from the repo root:

```sh
eval "$(demo/server.sh env)"
export CRAFTMAX_JOBS_DISPOSABLE=yes
bash evals/harbor/build_floor/tests/test.sh
```

Set an absolute `CRAFTMAX_STATE` and unoccupied explicit ports before startup.
The saved host retains its loopback/process ownership and exclusive lease checks.
Never authorize a shared world or run another connector on the endpoint. The
caller owns shutdown when using the already-running-fixture path. No uncertain
action or failed exam is automatically retried.

## Outputs and evidence

Default output is `/logs/verifier/reward.json`; `HARBOR_VERIFIER_LOG_DIR` selects
another directory for local use. `CRAFTMAX_HARBOR_ROOT` selects a checkout for the
local path; container mode fixes it to `/opt/craftmax`. The wrapper creates nested
output directories and replaces an old reward with zero before starting the exam.
A unique `build-floor-*` directory retains the raw scorecard and subprocess logs.
Only a complete passing one-run scorecard and a successful subprocess (including
cleanup) yield numeric `reward: 1`. `subRewards` exposes the existing boolean
correct/conserved/zeroOutOfClaim/withinBudget verdicts as numbers. Failures or
malformed/missing scorecards leave reward zero and exit nonzero; an unwritable
output path exits nonzero, never inventing an alternate successful output.

`node --test evals/test/harbor-build-floor.test.mjs` uses explicitly SYNTHETIC
observations and fake host modules through the real wrapper subprocess and saved
scorer. These tests are not physical or Harbor qualification. Physical acceptance
requires the command above on owned running Paper (or Harbor) with retained raw
scorecard/receipts and reward; lack of capacity does not qualify the task.
