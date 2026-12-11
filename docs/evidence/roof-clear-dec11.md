# Roof-clear bounded repair qualification

Actual execution on 2026-12-11, starting from PR #308 head 9d2fd6bf.

- Added final active/deadline recheck immediately before AreaWork's physical flight move. The expiry-during-reach/collision-probe JUnit regression failed before the fix (1/7 failed), then passed (7/7).
- Full Paper adapter Gradle test passed. Fabric `check test jar` passed, including controlled-native-port RoofClearTest (unit proof, not a live server).
- Live Fabric 26.3, pinned ViaProxy, creative-sandbox owned disposable fixture: `CRAFTMAX_CONFIG=driver/conformance/config.fabric.json node --test driver/conformance/roof-resume-live.test.mjs` passed. Three legal 88-cell batches cleared all 264 spruce roof cells. Each result was done/area_cleared, independent RCON and connected observer verified air, and the protected stone floor remained. First harness attempt incorrectly treated the JSON-RPC envelope as the result and failed its assertion after the first batch actually completed; corrected harness unwraps `response.result`, then reran from reset terrain successfully. No live-model/Speaker accuracy claim.
- Six actual public story CLIs (OWN05/07/20 × minor/adult) all exited 0 with empty stderr. `d1b-product-stories.jsonl` stores the actual outputs and current complete source manifest; prior results remain at `d1b-9d2fd6bf-product-stories.jsonl` and are independently checked against their original Git source. D1b tests: 40/40 pass. Historical unreachable commit objects were fetched by exact SHA before offline validation; no test/hash waiver.
- Focused connector work-continuation/area-clear/batch tests passed. No recordings regenerated.

Scanner status is separate: GitGuardian incident 43051074 still reports the historical commit-digest tuple in commit 98dc0f73. Local `repopt check-gitguardian evals/test/d1b-product-evidence.test.mjs --json` classifies non_credential_fixture/false_positive. This is not scanner approval and does not waive the check. Exact-head review and hosted CI remain required before landing.
