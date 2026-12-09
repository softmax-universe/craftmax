# D1b integration of main da67cbd (Part of #71)

The only textual conflict was d1-product-stories.jsonl. Both sides held fourteen real executions, but they described different source trees. The original D1 evidence remains verbatim at its original path, pinned to 5430c4d464c932a9690e9299892fe05344af940e. Main's newer fourteen actual quickstart requalification records are retained verbatim in d1-main-3458af5-product-stories.jsonl, pinned to 3458af524ca02af5d07e52ed2c0ab9628483375d. The main quickstart requalification log remains intact. A test validates both record sets against their own Git source objects and both-class story assertions. Neither set is relabeled as current assembled-source execution.

Main's replay qualification in docs/evidence/replay-aggregate-b6.md, evals/replay/README.md and docs/tests.md is preserved unchanged. Its bounded historical twenty-ID/forty-tape result is not upgraded to a current every-story pass. No raw private replay tape is reconstructed or published here.

Main also adds the mc.stop menu replacement barrier in HelperBodies.java. It changes executable bytes in the D1b source manifest, so all six D1b product stories were freshly executed on the assembled source. No old hashes were refreshed. The source-manifest test passes against the fresh records.

## Fresh execution result

Owned loopback Paper 1.21.8 with adapter/protection jars built from the integrated source, CRAFTMAX_FILL_AREA=true and ports 29665/29675/29680. Each exact public CLI command in d1b-product-stories.jsonl ran serially for all three IDs and both classes: six processes exited 0, no stderr, all wire/owner/server assertions passed. Process summary: d1b-main-product-processes.log. Roof rates at 150 ms added RTT: minor 143.44 required / 191.54 optional, adult 137.67 / 195.69 blocks/min, above the 120 / 150 gates. Complete current-source manifest test passed after collection.

Then executed CRAFTMAX_GIVE_PAPER=1 node --test --test-concurrency=1 evals/jobs/give-paper.test.mjs: 4/4 passed, zero skips. Retained TAP: d1b-main-give-paper-pass.tap. Then node --test driver/conformance/optional.test.mjs: 16/16 passed, zero skips, preserving collect equivalence and checking independent required-give helper loss/owner gain. Retained TAP: d1b-main-optional-paper-pass.tap. Cleanup stopped the owned server; server.sh status reported all three ports closed.

Other executed checks on the da67cbd integration:

- Gradle test/jar/protectionFixtureJar: 551 tests, zero failures/errors/skips, counted from JUnit XML.
- Targeted optional/census/quickstart/historical-manifest tests: 81 passed.
- Replay unit suite: 152 passed. Initial setup attempt failed because declared minds ajv was not installed; npm --prefix minds ci fixed setup, then rerun passed. No source fix was inferred from that setup failure.
- Full driver: 1623 passed, one skipped, zero failed. A chained nonexistent tscheck script then failed; the real npm --prefix driver run typecheck was executed separately and passed.
- Full evals with the new six records: 511 passed, one skipped, zero failed.
- Full minds: 1111 passed, zero failed/skipped.

Interim CI at d811efb correctly failed the single current-source D1b manifest assertion for changed HelperBodies.java before fresh executions were collected. It is not a green result. Exact final-head CI remains a separate landing requirement.

A further main commit 186b4aaddf1f36876b7d6ae4d86737955fb99a96 (#25 runtime product image) landed during qualification and was cleanly integrated. It changes no path in the fresh D1b executable manifest; the full six-record current-source test passes again without modifying any recorded hashes. After that integration, combined census/D1/D1b historical-current manifests/new product authority/recorded tests passed 42/42, and image packaging tests passed 6/6. Independent final-head review and squash-merge/readback remain required; this document does not claim them.

## Integration of replay-stuck main d4975e9

During qualification, main d4975e92b55340cf4066e873e0d10dd903e7044e (#29) added OWN15 replay. The union preserves that supported mind binding and retains D1b OWN05/07/20 as explicitly unsupported replay hosts, not fabricated captures: 75 stories = 21 supported + 9 unsupported + 45 manual. Its README qualification is preserved. All fourteen newer actual main records are retained verbatim in d1-main-d4975e9-product-stories.jsonl with exact historical source/object verification, alongside the earlier main archive and original D1 records.

Reviewed census delta relative to bd2a7d5: one added fixture-only evals/replay/stuck-capture.mjs, three changed fixture-only modules (product-instruction, product-stuck, story-census); no runtime send sites or runtime module classifications changed. The snapshot keeps pre-existing entry order. Combined replay/census/historical-evidence tests passed 192/192, zero skips/failures.

Git comparison verifies no changed bytes since the retained real Paper give/optional passes in adapter/src/main, driver/src, spec/v0.1, minds/core, minds/reply-filter, driver/conformance, evals/jobs/give-paper.test.mjs or evals/stories/product-fixture.mjs. Those 4/4 and 16/16 results therefore remain exact-byte applicable. Two other evals/stories manifest files changed (product-instruction and product-stuck), so all six product CLI stories were freshly executed again after integrating d4975e9. All six exited 0 with no stderr and passing wire/owner/server assertions. The current d1b-product-stories.jsonl contains only these newest actual executions; prior integrated records remain unchanged in Git at bd2a7d5. Summary: d1b-final-main-product-processes.log. New roof rates: minor 146.75 / 196.62 and adult 144.64 / 196.56 required/optional blocks/min at 150 ms added RTT. Cleanup stopped the owned Paper server. Final complete-source-manifest and exact-head CI checks are separate landing requirements.
