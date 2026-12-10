# D1b current-main source requalification

Required invariant: actual public CLI executions for OWN05/07/20 under both authenticated classes, complete exact-source identity, unchanged assertions and thresholds. Historical outputs are not relabeled with new hashes.

Main `44226857f3485348f5c48e72e8b2c762907ab211` failed `evals-unit` in Actions run `48596059110`. The sole manifest drift since the PR261 captures was `driver/src/creative-build-job.mjs`: recorded `78aeb96cc808f29d759e27be1aa382686a3c8169dbb3bf8bdddf694043dd09db`, current `b055df7119397792d96d2139db4b70d2043274af0d48b8780ba630a3e72e8034`. No product source or gate was changed by this repair.

The previous six rows are retained byte-for-byte in `d1b-pr261-product-stories.jsonl`, with an additional complete historical-manifest test pinned to merged PR261 commit `2ea0174313a199c2e19a88e75b0dc113f944d2bd`. Existing historical tests and current-source assertions remain active.

Suggested mechanism used: integrated main into the existing repair branch, built the current adapter and protection fixture with pinned Java21, then started a fresh disposable Paper1.21.8 on isolated loopback ports31665/31675/31680 with `CRAFTMAX_FILL_AREA=true`. Cleanup was registered before startup. No live provider was used. Ran serially:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

All six exited0 with empty stderr and one passed/zero failed/zero skipped stories. `d1b-product-stories.jsonl` contains their actual stdout, stderr, exit status and complete703-path source manifests. The manifest was computed before execution and checked byte-unchanged after every process and before publishing the new evidence. `error:null` means no subprocess exception. No captured stdout was edited.

Roof200 measured blocks/min at real150ms added RTT:

| Authenticated class | Required (gate120) | Optional (gate150) |
| --- | ---: | ---: |
| minor | 147.0546814856123 | 224.2262203442453 |
| adult | 144.64658166796485 | 223.2023774730237 |

Each class placed400 cells across the two modes and passed wire, owner and server views: stock conservation, no drops, exact receipts and shown completion text. OWN07/20 gave3/16 respectively under each class with matching receipts and zero violations. The owned Paper process was stopped after capture.

This is exact-source requalification of the bounded existing product fixtures, not live-model, native runtime, scale or universal story-readiness proof. Main PR258 already repaired note headroom; this PR retains main's notes unchanged and removes its now-redundant provisional Deck-note relocation.
