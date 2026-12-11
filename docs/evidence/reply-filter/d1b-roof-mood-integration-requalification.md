# D1b roof and mood integration requalification

Required invariant: six real public story CLI executions must match the complete current source manifest. Preserve historical bytes and identities; matching hashes alone do not establish execution.

PR #308's `11079524` evidence passed locally, but hosted `evals-unit` checked out synthetic merge `87518505` with main `dc497dc7`. Main's mood/body-language change (#289, `1a88b234`) added three watched files and changed four Paper files, invalidating the 709-path manifest. This is not grounds to switch CI to head-only checkout or waive manifest checks. Integrated main as `aa1fbbc166d94cd7cc3f646877b603593732c52d`; the Fabric merge preserves both presence lifecycle and shared actual/hypothetical reach logic. No validators, thresholds or flight caps changed in this repair.

The prior canonical capture is preserved byte-for-byte as `d1b-11079524-product-stories.jsonl`, bound by the historical test to full original SHA `11079524b3b98db705f4ebcb1f7ecde48fbd5fe6`.

Suggested mechanism used: freshly built/deployed owned disposable loopback Paper 1.21.8-60, ports 33865/33875/33880, claim radius 8, survival/default minor policy, `CRAFTMAX_FILL_AREA=true`. Each story sets/verifies its authenticated class. Built and deployed adapter jar SHA256 both `a098015a0580ec37c7ef96d348baccee9d5a416a7d22ce121a5791771d87516a`. Linux x64, Node 22.23.5, Java 21.

Executed sequentially, each bounded to 390 seconds:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

All six returned exit 0, null process error, empty stderr and passed unchanged `checkStoryExecution`. All 712 source hashes were stable before/after every execution. Started 2026-12-11 04:46:32 UTC; completed 04:52:31 UTC. Canonical capture SHA256 `6043ad0f7719c5ed0993ed5ed245b305124c09a67fb152cdc71963d77b172cbb`.

Actual roof throughput at 150ms added RTT:

| Class | Required blocks/min (gate 120) | Optional blocks/min (gate 150) |
| --- | ---: | ---: |
| minor | 150.2370127300444 | 223.47317985872115 |
| adult | 147.46928890840294 | 223.42035153676662 |

Owned Paper stopped and all three ports were verified closed. No credentials entered Git.

Main `04d07d79313faf227ffb81354170294966196641` subsequently changed only two evidence captures and the historical evidence test (#320), causing an evidence-only merge conflict. Resolution retains this canonical capture byte-for-byte, unions the historical test entries, and preserves main's canonical bytes as `d1b-main-04d07d79-product-stories.jsonl` with their original full source identity. No watched source file or manifest changed; no hashes or execution records were refreshed. The complete current and historical evidence tests pass (26/26). The existing six real executions therefore remain the exact-source proof; a duplicate recapture is unnecessary.

These are scripted Paper product-path executions, not live Fabric roof or live-model acceptance. The Fabric regression uses real native shapes/body methods on controlled server ports. Guidance tests prove the assembled contract, not unconstrained Speaker behavior. Exact-head independent cold review, hygiene and hosted CI remain required before landing; no acceptance is waived.
