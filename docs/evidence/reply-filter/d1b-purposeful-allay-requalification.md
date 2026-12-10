# D1b current-source requalification for purposeful Allay clearing

Required invariant: preserve genuine public CLI executions for US-OWN-05, US-OWN-07 and US-OWN-20 under both authenticated data classes against the integrated executable tree. Source hashes alone are not requalification.

The six records in `d1b-product-stories.jsonl` were captured serially on a fresh owned Paper 1.21.8 fixture against executable tree `7f46225a`, including main `bbfb2636`'s MCP resources and PR231's shared creative dig timing. The previous records remain unchanged in Git at `7f46225a:docs/evidence/reply-filter/d1b-product-stories.jsonl`; those older records predate the MCP integration and are not current-source qualification. No captured stdout or source hashes were synthesized or relabeled.

Executed commands (each with `--data-class minor`, then `--data-class adult`):

- `node evals/stories/run.mjs --id US-OWN-05 --data-class <class>`
- `node evals/stories/run.mjs --id US-OWN-07 --data-class <class>`
- `node evals/stories/run.mjs --id US-OWN-20 --data-class <class>`

All six exited 0 with empty stderr, exactly one passed story and one passed summary, and complete wire/owner/server assertions. The capture checked the complete source manifest before and after each CLI. The temporary capture procedure is retained at `053ae921:capture-d1b-local.mjs`; it is not a product API or a replacement story runner.

Fixture: loopback only, separate MC/RCON/adapter ports 26765/26775/26780, `CRAFTMAX_FILL_AREA=true`, normal survival configuration. Required roof rates were 151.29 and 144.63 blocks/min; optional rates 223.99 and 224.24 at 150ms added RTT, exceeding the existing 120/150 gates. These measurements requalify the product story source identity; they are not creative-clear physical latency measurements. An initial setup attempt failed on a missing evals `yaml` dependency before story execution; its failed prefix was retained separately and excluded from these six records.

After capture, `demo/server.sh down` stopped the owned fixture; all three ports were verified closed. `node --test evals/test/d1b-product-evidence.test.mjs` passed all seven checks, including historical provenance and exact current-source identity. The integrated Java suite passed 957 tests with zero failures, errors or skips. Fast regression and `repopt doctor . --run-probes --quiz` also passed after installing the fresh checkout's required dependencies.

Creative eight-cell batching and steady-vantage semantics are covered by platform-free AreaWork tests and Paper boundary tests; no claim is made that a physical 96-cell sculpture clears in 0.6 seconds.
