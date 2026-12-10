# D1b current-main helper integration requalification

Required invariant: retain six genuine exact-current-source Paper CLI executions (three story IDs, minor and adult), complete source manifest, strict story verdicts, and all original historical evidence. No assertions or acceptance thresholds are relaxed.

## Verified source drift

Main `5ca243a5dfe02e4b48ced15e4530562f7f52a9fa` followed green repair merge `9e2ddf21e7959d510e616724aa97e542865de03d` with five adapter source additions and nine adapter source changes. The old canonical capture remained unchanged and therefore failed the complete reviewed source manifest assertion. The new selected manifest contains 708 paths rather than 703.

## Actual execution

Installed lockfile dependencies for minds, driver, connector and evals. Built the adapter with Java 21 and `./gradlew --no-daemon --max-workers=2 jar -x test`. Built and deployed adapter SHA256 both equal `5cc29eb5896aad4bbc846a53c8514d2f10306d532283683a7674f9a46c006f21`.

Started an owned loopback Paper fixture with MC/RCON/adapter ports 29765/29775/29780, explicit claim radius 8 and fill-area enabled. Captured actual child process exit code, error, stdout, stderr and the full selected source manifest for each command:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

All six exited zero, had no error and empty stderr, and passed the unchanged `checkStoryExecution` parser. The controller re-enumerated and hashed all selected paths before and after every child and required equality with the frozen manifest; each child had a 390-second bound. Only then was the captured JSONL promoted to canonical evidence. Paper was stopped and all three ports verified closed.

## Preservation and verification

The prior canonical JSONL is preserved byte-for-byte as `d1b-9e2ddf21-product-stories.jsonl`, verified by the existing historical manifest/hash mechanism against immutable merge commit `9e2ddf21e7959d510e616724aa97e542865de03d`. Existing current-source assertions remain unchanged. Focused full D1b test: 16 passed, zero failures/skips. Broader acceptance and exact-head CI are required before landing.
