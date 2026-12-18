# PR #509 bounded evidence requalification

Source: 959e5109e4808f4728c22037947fec7ad1f6b8e5, including main 579215d6690823df9c447b7ab7cf0d3bbf9945a7.

Refresh at e0f25304de7f191ea8138aff8994821030db63a2: the branch's HelperBodies.java
(world_id in helper state, cf6b8d50c) hashed 46475a15 vs the captured dbb1c5d9, failing
evals-unit. The same six-CLI capture was rerun on a fresh disposable Paper (Node 24.13.0,
827 hashed source files). Two earlier attempts failed only the US-OWN-05 required-roof
>=120 blocks/min throughput gate (115.7 and 113.1) while the host load average was 50-115
(Xcode builds); they were discarded and not published. The third, on an idle host, passed all six.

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

Merge refresh (origin/main eca6a905 merged into the branch): source changed again
(836 hashed files), so the same six-CLI capture was rerun on a fresh disposable Paper
(d1b-pr509-merge-capture.mjs -> d1b-pr509-merge-product-stories.jsonl); all six passed
on the first attempt and the output was promoted unmodified to d1b-product-stories.jsonl.
