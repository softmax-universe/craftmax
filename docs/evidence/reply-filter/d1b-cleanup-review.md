# D1b cold-review corrections (Part of #71)

## Required invariant

Every finalizer runs even when trace qualification fails, and the public CLI terminates without a retained listener. The complete actual journal remains mandatory; production trace limits and launch/world/receipt assertions stay unchanged. Full feature-branch CI must resolve the real baseline, never synthesize metrics or substitute HEAD. Final exact-head independent approval and full green CI remain required before same PR27 squash merge/main readback; #71 remains open.

## Reproduced review finding and repair

Independent final review at3094a3530c3cc382a721e4d8d2e8b6d80fb09f87 verified all six real621-path manifests, historical bytes, workflow capability inheritance and normal receipt/world grading. It REQUESTED CHANGES because a rotation.close exception skipped proxy.close in the reverse finalizer loop. Its real FaultProxy probe found the listener still open.

New regression evals/test/roof-cleanup.test.mjs reproduces that failure with the actual FaultProxy and capped rotation in a child process: pre-fix child timed out after5s (roof-cleanup-red.tap retained); the second test also rejected the missing error aggregation. Repair extracts closeRoofResources, runs every finalizer in reverse order while collecting failures, then throws AggregateError. Both per-mode and outer session cleanup use it. This does not suppress failure or extend runtime deadlines. After repair the child terminates naturally, listener closed, and all failures remain visible; cleanup/trace/roof8/8 pass. Combined workflow/cleanup/trace/roof selection14/14 passes. The census delta remains exclusively the roof fixture; no send site or classification changed.

## Feature-branch full CI baseline failure

Full dispatch48105706573 at3094a35 failed paper-stories-and-soak(stories) job147616834526 and saved-jobs ws job147616835927, wss147616835746, tls147616836061 before metrics ran: git rev-parse --verify origin/main^{commit} returned 'Needed a single revision'; gate.execution failed with metrics0/notRun. Direct completed-job logs were fetched through the job-log API (gh run --log-failed was unavailable while the overall run remained active). Green main is not contradictory: a shallow main checkout already has that ref; a shallow feature checkout does not.

Repair sets checkout fetch-depth0 for the two full-scorecard job families, matching existing historical-evidence checkout policy. A parsed workflow regression fails before this change and passes afterward. It preserves original gates, base selection and missing-ref failure behavior; no empty/HEAD bootstrap. This is feature-branch qualification scaffolding, not a repair of inherited product behavior.

The prior full evals on3094a35 passed622 tests/one existing skip/zero failures. Prior exact-head approval is NOT claimed: reviewer requested changes, and these corrections require fresh final-head review.

## Corrected-tree physical qualification

All six public CLI executions were repeated after the cleanup correction, not merely rehashed. Current d1b-product-stories.jsonl contains exactly OWN05/07/20 x minor/adult, all exit0 with empty stderr and stable complete621-path manifests; original3094a35 rows remain separate. Process log: d1b-cleanup-processes.log. Minor roof required144.4715/optional196.6796; adult144.6301/196.6197 blocks/min at150ms RTT (unchanged120/150 floors). Required-give physical exam again4/4/zero skips (d1b-cleanup-give.tap). Owned Paper stopped. Corrected census33/33 and doctor123/123 pass. No post-correction Java changes; adapter602/602 remains the same tested executable source.

Final full evals are being rerun on the corrected tree. Full exact-head CI and independent exact-head approval, squash merge and main readback remain outstanding; no merge/completion is claimed.
