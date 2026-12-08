# D1 current-source requalification after PR60

## Required invariant

Retain authentic positive product executions for US-OWN-11, US-OWN-15,
US-OWN-17, US-OWN-18, US-OWN-19, US-OWN-22 and US-NBR-04 under both
minor and adult custody. Refresh source provenance only after executing the
public CLIs, not by editing hashes alone. Preserve all gates, baselines,
readiness deferrals and the existing product/privacy boundaries.

## Executed mechanism and result

On 2026-12-08, source commit `fca1e044acf49faec5219b91c842ae43f0a924f9`
was built with Java21 and the pinned dependencies. A fresh owned loopback
Paper 1.21.8-60 world used ports 28665/28675/28680; an EXIT trap stopped it.
The unchanged `node evals/stories/d1-evidence.mjs` serially ran each exact
`node evals/stories/run.mjs --id <ID> --data-class <minor|adult>` command.

All 14 invocations exited zero with null error and empty stderr. The initial
PR74 capture of `d1-product-stories.jsonl` contained their actual stdout and
236 source hashes per invocation. `checkStoryExecution` accepted every row. A separate explicit
SHA-256 comparison against the working tree verified all 3,304 source bindings.
This includes `driver/src/protocol.d.ts` after PR60 and the four adapter source
files changed by PR42. Stdout is deterministic and matches the preceding
capture; it was obtained again from real executions, not copied forward.

## Concurrent main integration

While PR74 CI ran, PR70 landed at main commit
`748b7828a8eaf3df4ed049af9414578a9d8afee3`. Its independently reviewed
public-CLI D1 capture covers the same 14 pairs on newer surveyed-build source.
PR74 preserves that newer capture byte-for-byte rather than overwriting it with
its older source tree. All 14 rows have zero exits, null errors and empty stderr;
independent validation accepted all product-story views and verified all 3,332
source bindings (238 per row) against the integrated main tree, including
`driver/src/protocol.d.ts`. No hashes were edited to resolve the conflict.
The initial PR74 capture remains available at commit
`99977ad195c884970788a8da664fdabe5fd969b0` for historical comparison.

## Gate-policy distinction and scope

PR69 was already merged at the captured source commit. It independently
removed live-source hash equality from the D1 unit test, retaining provenance
schema and product-result assertions. This evidence-only requalification does
not modify that test, any gate, workflow, baseline or product source. It does
not rely on that removal to establish current-source custody: all hashes were
explicitly compared after the real capture. The original reproduction document's
statements about the unit test rejecting stale hashes describe its pre-PR69
behavior, not the current test.

These are bounded reference product-story executions, not full readiness,
moderator-rate measurement, partner delivery, an aggregate replay campaign,
production recovery or a soak. Existing deferred stories remain deferred.
