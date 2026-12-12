# D1b roof and live-skill integration requalification

Required invariant: retain six real public CLI executions on the complete current source manifest and preserve historical captures with their original identities. A hash-only refresh is not qualification.

PR #308 integrated main `039843ad868bb2235ed61c40574d1300e1728808` (live skill recovery and native Command Deck). Both prior canonical captures remain byte-for-byte in `d1b-0d8f59e5-product-stories.jsonl` and `d1b-039843ad-product-stories.jsonl`; historical tests bind each to its original full source identity. Main `233de3a8a384d67f9c5c2025f5c376d83a567892` was subsequently integrated without changing any path in the 709-path execution manifest. No validator or acceptance threshold was weakened.

Owned disposable loopback Paper 1.21.8-60 used ports 31865/31875/31880, claim radius 8, survival helper policy, default minor class (each story sets/verifies its authenticated class), and `CRAFTMAX_FILL_AREA=true`. Fresh adapter build: `./gradlew --no-daemon --max-workers=2 jar -x test`; built and deployed jar SHA256 both `e3bad474c698242829e62f6a9ea8c9d36ba540a4b857bd34fade00d9d0a42976`.

Actual public CLIs ran sequentially, each bounded to 390 seconds, with the full source manifest checked before/after each run:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

All six returned exit 0, empty stderr, and passed unchanged `checkStoryExecution`. Linux x64, Node 22.23.5; first execution started 2026-12-11 03:44:34 UTC; final execution started 03:50:31 UTC. Roof throughput at actual 150ms added RTT:

| Class | Required blocks/min | Optional blocks/min |
| --- | ---: | ---: |
| minor | 151.21397139311205 | 224.2982539430179 |
| adult | 145.59994652919616 | 222.44712755943618 |

Canonical capture SHA256 `0062d5c780178303d2af5a370fc06bd790c065a832acb5e5ab7dbec1709888fb`. Paper stopped and all three owned ports verified closed; credentials stayed outside Git. Initial port29865 acquisition refused because already occupied; that server was not touched, and no failed execution was counted.

D1b historical/current tests passed 22/22. Continuation catalog contracts passed 5/5; exact AST census admission passed. Doctor with probes/quiz passed 161 checks. One highly parallel full connector invocation timed out in runtime-text-authority route-transfer setup; the entire file passed when rerun in isolation. Hosted exact-head CI remains the full-suite oracle; no full local connector pass is claimed.

These are scripted Paper product-path runs, not live-model, live Fabric, or whole-corpus acceptance. The Fabric roof fixture uses controlled native ports; it is not a live-world acceptance claim. Fresh exact-head cold review and repository CI remain required before landing.
