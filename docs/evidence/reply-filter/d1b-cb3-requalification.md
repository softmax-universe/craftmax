# CB-3 integration: current-source D1b requalification

Main `014f40266e83e9d75d2e2434d762ea1602542969` changed
`driver/src/creative-build-job.mjs` and `spec/v0.1/ops/mc.preview.json` in
PR #212. The current-source D1b evidence test correctly rejected the previous
recording's source identity. The previous six rows remain unchanged in Git at
`014f40266e83e9d75d2e2434d762ea1602542969:docs/evidence/reply-filter/d1b-product-stories.jsonl`.

Required invariant: retain actual successful public CLI outputs, empty stderr,
and complete matching source manifests; never refresh hashes alone or relabel
historical executions.

On 2026-12-11 a fresh owned loopback Paper 1.21.8 server with the adapter built
from that main commit and `CRAFTMAX_FILL_AREA=true` ran these commands serially:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

All six exited 0 with empty stderr and passed `checkStoryExecution`.
Elapsed milliseconds in the order above: 163600, 165090, 12295, 12655, 2668,
2505. The complete 713-path source manifest was identical before and after
execution. `d1b-product-stories.jsonl` retains the real stdout, exits and hashes.
The owned server was stopped afterward.

No source behavior, test assertion, roof throughput threshold, RTT, conservation
requirement, or reply safety gate changed. This is scripted/recorded product-story
qualification on native Paper, not live-model accuracy or production acceptance.
