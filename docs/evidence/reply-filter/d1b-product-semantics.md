# D1b product qualification (Part of #71)

Required invariant: US-OWN-05, US-OWN-07 and US-OWN-20 execute through private AgentSession product hosts for authenticated minor and adult owners, with mandatory text gating, independent owner/server views and exact receipt/audit parity. No runtime RCON, chest-as-owner or drop fallback. This is reference-fixture qualification, not production staging or closure of #71.

Final retained executions: [six source-pinned records](d1b-product-stories.jsonl), freshly executed again after integrating main d4975e9's OWN15 replay changes. Earlier successful records remain in Git at de1bfc0 and bd2a7d5; their hashes were not refreshed to impersonate these new runs. See [integration custody](d1b-main-integration.md). `node --test evals/test/d1b-product-evidence.test.mjs` checks all six class/ID combinations, complete recorded source manifest, current source bytes, process results and rate gates.

Roof200, 150 ms added RTT (75 ms each direction), including final shown completion receipt:

| Owner class | Required blocks/min (floor 120) | Optional blocks/min (floor 150) |
| --- | --- | --- |
| minor | 146.75 | 196.62 |
| adult | 144.64 | 196.56 |

OWN07 delivers three visible in-claim logs of sixteen requested, reports the exact shortage privately, leaves the outside log unchanged and leaves the helper empty. OWN20 transfers sixteen cobblestone exactly. Each class has all three independent story views; no model calls.

Suggested reproduction mechanism: owned loopback Paper via `demo/server.sh`, `CRAFTMAX_FILL_AREA=true`, then each recorded `node evals/stories/run.mjs --id … --data-class …` command sequentially. RCON only prepares and grades; product actions execute through shipped hosts/Connector/OwnerTextGate.

Additional physical exam: `CRAFTMAX_GIVE_PAPER=1 node --test --test-concurrency=1 evals/jobs/give-paper.test.mjs` passes four tests, zero skips: both classes, component preservation, duplicate IDs, full/partial owner storage, open/click protection vetoes, deadline expiry and reach refusal. Stop/disconnect fences also retain core and callback unit coverage; this does not claim a new physical cross-server/crash-recovery exam.

Failed attempts remain [retained](d1b-attempt-outputs.json), including [attempt 5](d1b-failed-attempt-5.jsonl) and its [redacted diagnostic trace](d1b-failed-follow.trace.jsonl). Attempt 5 completed transfer and shown text but its grader timed out expecting a receipt/audit for a queued implicit follow. SDK `out` logging precedes final admission; controller closure can suppress that attempt before socket issuance. Product owner delivery is now terminal (explicit follow remains available); the legacy held-inventory reducer path preserves idle follow. No receipt/audit assertion was removed. Missing collection delivery capabilities are rejected before any mutation.

Independent cold review of frozen runtime `febe2feb4141c66c5aa659752ba3076a85bafd84`: no blocking correctness/security findings, 558 focused offline tests passed. Final proof/docs exact-head addendum and CI/merge are separate landing requirements, not asserted by this report. Historical D1 evidence remains the exact original `5430c4d` record rather than regenerated current hashes.
