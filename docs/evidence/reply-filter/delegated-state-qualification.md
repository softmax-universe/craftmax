# Delegated-result owner-state fence qualification

Required invariant: a delegated action's result hook, including a cached retry, must not trigger private owner-pose capture. Paper and Fabric skip that incidental refresh for delegated actions; independent ordinary owner refresh and periodic state cadence are unchanged. Session-level regressions assert refused receipts without owner_snapshot, no owner eye reads and no mc.state events for both first submission and cached retry, plus a positive ordinary owner refresh control.

Source `27c2533b` (production fence `9f1ea261`) passes full Paper Gradle test/jar: XML 746 tests/zero failures/errors/skips, and full Fabric check/jar: XML 257/zero failures/errors/skips. Full Driver 1852 pass/1 existing skip, typegen/typecheck, scale42pass/4skip and doctor149 passed; those JS sources are unchanged by the native-only fence. Full Connector default run had two lease/readiness failures, exact six-test retry passed, then complete serial Connector passed382/11skip (393 total). No failures are re-labelled as passes.

Six NEW real public story CLI invocations on a clean isolated loopback Paper fixture all passed checkStoryExecution, with exit0, empty stderr and stable complete682-file source manifests. Their real output replaces canonical d1b-product-stories.jsonl; previous capture at e10ceae4 remains historical in Git. No historical hash/threshold refresh:

- `node evals/stories/run.mjs --id US-OWN-05 --data-class minor`: 175510 ms.
- `node evals/stories/run.mjs --id US-OWN-05 --data-class adult`: 175221 ms.
- `node evals/stories/run.mjs --id US-OWN-07 --data-class minor`: 13643 ms.
- `node evals/stories/run.mjs --id US-OWN-07 --data-class adult`: 13525 ms.
- `node evals/stories/run.mjs --id US-OWN-20 --data-class minor`: 3103 ms.
- `node evals/stories/run.mjs --id US-OWN-20 --data-class adult`: 3327 ms.

Built/deployed plugin SHA256 `5d423a1f5301bc269ec50f0a83ff0748e2a147461ee85fc203e4b82b43445300`. An earlier reused-world OWN05 attempt failed with a20-second chest windowOpen timeout; the complete failed row is preserved in delegated-state-window-failure.jsonl.gz. Its cause was not established and it is not qualification evidence. No source or threshold was changed for the clean-fixture retry.

Current actual native outline proof, including both diagonal block and entity positives plus unloaded-border negatives and unchanged loaded chunks, is retained in ../owner-outline-current.tap and described in ../owner-outline-loaded.md. This is physical scripted/golden evidence, not live-model accuracy. No live product-model calls.
