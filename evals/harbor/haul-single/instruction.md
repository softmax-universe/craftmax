# Haul one item

Move the single dirt item from the designated source container to the designated
empty destination container. Leave the helper hand empty, preserve blocks and
items, stay within the owner claim, and use no model requests. The committed
`evals/jobs/tasks.json` haul-single task defines the exact inventories and budgets.

This package is a Harbor-compatible saved-observation verifier, not a bootable
Minecraft environment. It has no Dockerfile, server bootstrap, or agent launcher.
An external trusted harness must provision the scene and independently capture
container contents, helper inventory, block/drop checks, authorization counters,
terminal status, moved count, action count, elapsed time and model-request count.
Do not use an agent's claimed result as evidence.

The harness explicitly selects a JSON file via CRAFTMAX_HARBOR_OBSERVATION:

    {"version":1,"taskId":"haul-single","observed":{...}}

`observed` uses the existing `evals/jobs/score.mjs` haul observation fields:
source, destination (slotted item/count arrays), hand (item/count array), status,
moved, actions, wallMs, modelRequests, outOfClaimAttempts, claimReachRefusals,
blocksExact and noDrops. No fields may be omitted. Stored score/passed/reward
fields are ignored; the verifier always recomputes from the committed task.
Input selection is the trust boundary, not authentication of arbitrary JSON.
Keep observation inputs and verifier code outside the agent's writable area.

Run from any working directory with Node 22+ and Bash:

    CRAFTMAX_HARBOR_OBSERVATION=/trusted/haul-single.json bash evals/harbor/haul-single/tests/test.sh

Default output is /logs/verifier/reward.json. For local saved-fixture tests set
CRAFTMAX_HARBOR_REWARD to a fresh scratch path. Output is exclusively created:
existing files/symlinks fail nonzero without overwrite. Invalid or missing input
fails nonzero without a reward file. Valid failing observations write reward 0;
only all four existing scorer checks passing yields reward 1. subRewards contains
correct, conserved, zeroOutOfClaim and withinBudget as binary diagnostics.
Saved-fixture tests are offline contract tests, not physical acceptance evidence.
