# Roof-clear final CI repair and D1b requalification

Required invariant: real public product stories must match their complete current source manifest; preserve historical executions without relabeling them. No hash-only refresh or acceptance waiver.

On 2026-12-11 this card restored its preserved WIP to PR #308, repaired transient kit-fixture cleanup, and included the integrated skill-index and verification modules in the bounded runtime image context. The image archive dependency-closure regression passed 7/7. These repairs do not alter the D1b source manifest.

Six public CLIs were executed serially on an owned disposable Paper 1.21.8 server, with fill_area enabled and no live model/provider selection:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

Execution window: 12:58:38Z–13:04:40Z. All six exited 0, with empty stderr. Actual stdout, command, authenticated data class and the complete 712-path source SHA256 manifest are retained in d1b-product-stories.jsonl. Prior evidence is retained unchanged in d1b-a93e95bf-product-stories.jsonl and checked against its historical Git blobs, alongside all earlier histories.

Other verified evidence: kit Node tests 18/18; autonomous-continuation Node tests 5/5; Fabric RoofClearTest 4/4 on Java 25; targeted Paper Area/bridge JUnit tests pass after connector dependencies were installed. Full evals suite: 945 tests, 943 passes, two existing skips, zero failures. Doctor: 161 checks pass.

Local full image Docker smoke was unavailable because Docker is not installed; hosted image-foundation remains the executable packaging gate. Fabric RoofClearTest uses native registry/host mocks: it is not a claim of a new live Fabric world run. Hosted Fabric smoke and physical regression checks remain required before landing.
