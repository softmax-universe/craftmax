# BQ-4 nightly live build-quality run

Offline gate (no network, key or Paper; also in `npm --prefix evals test`):

    node --test evals/build-quality/test/nightly.test.mjs evals/build-quality/test/live-judge.test.mjs

Live run (operator runner host; never GitHub CI):

    export CRAFTMAX_BQ_HOST_MODULE=/abs/host.mjs CRAFTMAX_BQ_STATE=/abs/private/state
    token-broker exec --scope anthropic.inference --reason "BQ nightly judges" -- \
      token-broker exec --scope openai.inference --reason "BQ nightly judges" -- \
      node evals/build-quality/nightly.mjs --cap-usd 15

Exit codes: 0 complete, no regression; 2 Elo regression alert; 3 partial/diagnostic
(spend cap, invalid calibration, ungraded/errored samples, non-live provenance); 1 operational error.

Required invariants

- The host receives `provision({signal,ledger})` and returns that same ledger as `spendLedger`.
  All helper/critic inference must reserve an enforceable worst-case cost before dispatch and settle
  actual usage on this ledger; no unmetered provisioning/model calls. Unknown cost stops admission.
- Three distinct samples per prompt retain separate baseline image identities and report rows.
- Missing/corrupt same-cohort baseline images fail closed; restore state rather than silently reseeding.
- The host module supplies the physical port (`mode:'live-paper'`) and helper/critic model IDs.
  There is no recorded fallback: authored/recorded ports yield diagnostic reports with null quality/Elo.
- Calibration runs first; invalid calibration (judge drift, ungraded) starts no candidate world.
- `spend.mjs` is a hard per-run dollar cap (default $15). Each provider call reserves its worst case
  before dispatch; unknown cost is charged at the reservation, never zero. Once the cap is reached no
  further call or case is admitted, remaining samples are `ungraded` and the report says PARTIAL.
- Judge keys exist only in the broker-injected process environment and the request headers. Error
  bodies are never read or logged. Per-call tokens/USD go to the existing `minds/model-port/usage.js`
  JSONL (`CRAFTMAX_USAGE_LOG`, default `<state>/usage/<run>.jsonl`).
- State (`CRAFTMAX_BQ_STATE`): `baseline.json` + digest-addressed `png/` (the first complete, valid, live
  run of a cohort; later runs keep pairing against that exact run, never silently rolled forward) and
  `history.json` (trend). Only baseline-eligible runs keep their full report.
- Regression alert: aggregate Elo drop strictly greater than the frozen `policy.regression.aggregateEloDrop`
  versus the latest eligible run of the same cohort and opponent. A new cohort (panel, prompt set,
  rubric or policy change) has no reference and is never compared across.
- `report.html` is static (no scripts, CSP `default-src 'none'`) and contains only scores, case IDs,
  digests and the scan-rendered contact sheets.
