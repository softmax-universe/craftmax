# PR #509 bounded evidence requalification

Source: 959e5109e4808f4728c22037947fec7ad1f6b8e5, including main 579215d6690823df9c447b7ab7cf0d3bbf9945a7.

The canonical historical capture omitted spec/v0.1/log/world-tape.json and
predated other source changes. Its unchanged original remains in Git at
959e5109e4808f4728c22037947fec7ad1f6b8e5:docs/evidence/reply-filter/d1b-product-stories.jsonl.
No historical hash was edited or relabelled as a new execution.

Built the adapter jar using demo/jdk.sh and Gradle, then started an isolated,
owned Paper fixture via demo/server.sh with CRAFTMAX_FILL_AREA=true and loopback
ports 27665/27666/27675/27680. Ran d1b-pr509-capture.mjs using Node 22.24.0
(the same major used by Demo CI). All six ordinary public CLI executions passed:
US-OWN-05, US-OWN-07 and US-OWN-20, each for minor and adult. Every execution
exited zero with empty stderr and passed checkStoryExecution. The capture
compared all 815 source hashes before and after every invocation. Those actual
rows, not edited prior rows, replace the canonical current-source capture.

Demo run 50042134825 had exactly two failed jobs: evals-unit and aggregate demo.
.github/workflows/demo.yml:1124 passes evals-unit's result to the aggregate;
there was no independent second demo defect.

Required invariant: this Paper evidence does not establish native Minecraft
command rendering, layout/activation restore, component-loss recovery, owned
real-world save/stop, or MBP deployment. The acceptance hold in
../craftmax-app-native-qualification.md remains unchanged. Do not merge until
that acceptance and exact-head required CI/effective merge gates pass.
