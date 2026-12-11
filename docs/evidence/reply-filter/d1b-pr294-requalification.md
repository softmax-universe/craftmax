# PR294 integration: current-source D1b requalification

PR #294 changes `driver/src/protocol.d.ts`, `sdk/js/src/protocol.d.ts` and
`spec/v0.1/events/body.appeared.json` (Fabric owner epoch parity). Integrated
with main `7b03e88967006cb95dff7ef35bb46db0381dc730` (#336), those bytes differ
from the manifest recorded by #336, so the current-source D1b test rejected it
(`driver/src/protocol.d.ts`). Main's six rows remain unchanged in Git at
`7b03e88967006cb95dff7ef35bb46db0381dc730:docs/evidence/reply-filter/d1b-product-stories.jsonl`.

Required invariant: retain actual successful public CLI outputs, empty stderr and
the complete matching source manifest; never refresh hashes alone.

On 2026-12-11 a fresh owned loopback Paper 1.21.8 server (adapter built from the
integrated tree with Java 21, `CRAFTMAX_FILL_AREA=true`, ports 29765/29775/29780)
ran serially `node evals/stories/run.mjs --id <ID> --data-class <class>` for
US-OWN-05/07/20 under minor and adult. All six exited 0 with empty stderr and
passed `checkStoryExecution`. Elapsed ms in that order: 158550, 162996, 11905,
12306, 2373, 2257. The source manifest was identical before and after. The server
was stopped afterward. `evals/test/d1b-product-evidence.test.mjs` passes 23/23.

No source behavior, assertion, threshold or safety gate changed. Scripted/recorded
product-story qualification on native Paper only.
