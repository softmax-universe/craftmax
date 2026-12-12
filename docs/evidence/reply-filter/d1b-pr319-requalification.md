# PR319 current-source D1b requalification

The exact-source evidence test failed because the canonical capture covered 709
files while PR319 source `6844d4a551d0770bdc9449920c2ecb7ba5f2147a` has 713,
including the new helper presence/mood and structure query modules. Eleven
previously captured files also differed. Old executions were not rehashed:
the preceding capture remains unchanged in Git at
`6844d4a551d0770bdc9449920c2ecb7ba5f2147a:docs/evidence/reply-filter/d1b-product-stories.jsonl`.

Built the current adapter and protection fixture with the pinned Java 21 JDK:
`cd adapter && ./gradlew --no-daemon jar protectionFixtureJar` — BUILD SUCCESSFUL.
Started a new owned loopback Paper 1.21.8 build 60 fixture with
`CRAFTMAX_FILL_AREA=true`, isolated state and ports 28665/28675/28680. Ran the
ordinary public command `node evals/stories/run.mjs --id ID --data-class CLASS`
serially for US-OWN-05, US-OWN-07 and US-OWN-20, each with minor and adult.
All six exited 0 with empty stderr and passed `checkStoryExecution`. The complete
713-file SHA256 manifest was identical before and after every invocation. Only
after all six validated were their actual stdout/stderr/exit records installed in
`d1b-product-stories.jsonl`. Start timestamps and elapsed milliseconds are retained
with each row. Elapsed milliseconds in execution order:
165323, 164854, 13679, 12761, 3041, 2654.

At 150 ms added RTT, required/optional roof throughput was
144.2454/223.5930 blocks/min for minor and 143.1004/224.0477 for adult;
the unchanged required 120 / optional 150 floors passed. No assertions,
thresholds, source code, or historical evidence tests were weakened.

Verification:
`node --test evals/test/d1b-product-evidence.test.mjs evals/test/d1b-security-provenance.test.mjs`
passed 18/18, zero failures, in 56517.932009 ms. The owned Paper fixture was
stopped and all three ports verified closed. This does not claim full PR CI or
physical regression-gate acceptance; any later covered-source change requires
new genuine executions.

## Final generated-type requalification

After `cf48524b327a7424aef19b89efc26e5db49d4ee9` changed the generated
protocol declaration, ran all six public CLI commands again on a newly owned
loopback Paper fixture with ports 48665/48675/48680 and `CRAFTMAX_FILL_AREA=true`.
The 713-file complete source manifest was identical before/after every run;
each actual stdout, empty stderr, zero exit, timestamp and duration is retained
in the canonical JSONL. `checkStoryExecution` passed for every row before
installation. Elapsed milliseconds in execution order (05 minor/adult,
07 minor/adult, 20 minor/adult): 164963, 166537, 13307, 12726, 2609, 3349.
Stopped the owned fixture after capture. The exact-source and security provenance
tests passed 19/19 in 48586.240133 ms. No source hashes were refreshed without
real execution, and no product acceptance thresholds were changed.

## Current-main integration requalification

Integrated main `6d4d76a7fc2061fa24c1236dcf75dcc559cb6f24` at
`de93f636213ee9832bc203063f097739eee922a1`, retaining both structure and
creative-sandbox guidance and the upstream historical blocker-schema projection.
Rebuilt the pinned Java21 adapter/fixture, then executed all six public CLI
commands again on owned loopback Paper ports 48665/48675/48680. Each execution
passed `checkStoryExecution`, exited zero with empty stderr, and had an unchanged
complete 713-file manifest before/after. Durations in execution order were
173539, 165624, 14453, 14473, 4064 and 4166 ms. The canonical JSONL contains the
actual results, timestamps and durations; earlier captures remain in Git history.
After fetching the 12 historical commit objects absent from the single-branch
clone, the exact-source and security provenance tests passed 24/24 in 75329 ms.
No historical evidence, thresholds or assertions were weakened.

## PR86 current-main integration requalification (e29dd38)

After integrating current main into PR86, the exact-source test failed in CI
(`evals-unit`, `demo`): `driver/src/creative-build-job.mjs` and
`spec/v0.1/ops/mc.preview.json` differed from the retained capture. Old rows
were not rehashed. The previous canonical capture is retained verbatim in
`d1b-e29dd38-pre-requalification-product-stories.jsonl`, pinned by the
historical test to `f3091b3e6a2abb478b7684def64a823e889756b1`.

Rebuilt the adapter with the pinned Java 21 JDK, started an owned loopback
Paper fixture with `CRAFTMAX_FILL_AREA=true`, and ran the public command
`node evals/stories/run.mjs --id ID --data-class CLASS` serially for
US-OWN-05/07/20 in minor and adult classes: six real executions, exit 0, empty
stderr, each passing `checkStoryExecution`, complete source manifest identical
before/after. The OWN-05 required/optional roof floors (120/150 blocks/min at
150 ms added RTT) are unchanged and passed. The owned fixture was stopped
afterwards. No thresholds, assertions, recordings, providers or timeouts changed.
`node --test evals/test/d1b-product-evidence.test.mjs evals/test/d1b-security-provenance.test.mjs`: 43/43 pass, zero skipped.
