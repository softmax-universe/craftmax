# BQ-4 nightly live build-quality run

Offline gate (no network, key or Paper; also in `npm --prefix evals test`):

    node --test evals/build-quality/test/nightly.test.mjs evals/build-quality/test/live-judge.test.mjs

Live run (operator runner host; never GitHub CI), subscription-first:

    export CRAFTMAX_BQ_HOST_MODULE="$PWD/evals/build-quality/pool-paper-host.mjs"
    export CRAFTMAX_BQ_STATE=/abs/private/subscription-state
    node evals/build-quality/nightly.mjs --cap-usd 15

Current prospective replacement panel: Sonnet5 / GPT6-astra, disjoint helper GPT6-luna;
see `docs/evidence/aide-scale/bq4-live-20261212/panel-r37.md`. Historical run34/run36
retain their prior panel and cohort. Calibration/control expectations are unchanged.

The pool host uses the runner's injected `POOL_LLM_API_KEY` with hermes-llm;
never copy it to argv, files or CI. Its exact Sonnet/GPT panel and disjoint GPT
helper IDs are recorded in the report. Subscription calls log usage with zero
incremental USD and still share the spend ledger and per-call timeout. Successful
model discovery alone is not inference proof; calibration must complete before
candidate worlds. Do not switch to a zero-balance metered key when this route is
healthy. Keep subscription state separate from broker/default cohorts.

Explicitly operator-authorized metered alternative (not a subscription fallback):

    export CRAFTMAX_BQ_HOST_MODULE="$PWD/evals/build-quality/broker-paper-host.mjs"
    export CRAFTMAX_BQ_STATE=/abs/private/state
    token-broker exec --scope anthropic.inference --reason "BQ nightly judges" -- \
      token-broker exec --scope openai.inference --reason "BQ nightly judges" -- \
      node evals/build-quality/nightly.mjs --cap-usd 15

The opt-in broker host uses Sonnet 5.5 + GPT 5.1, disjoint from the GPT 4.1 mini
helper, and therefore starts a separate comparison cohort. Default panel history and
all frozen recognition/calibration rules remain unchanged. Sonnet 5.5 reserves the
full 1M-token context at $2/$10 per million input/output tokens before each call
([provider model specification](https://platform.claude.com/docs/en/models/sonnet-5-5/overview)).
Model discovery succeeding does not prove inference is funded: a provider rejection
stops admission with unknown cost charged at the conservative reservation. Do not
retry an unchanged rejected route or interpret a diagnostic report as qualification.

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
  `calibration.json` reports `judgeExpectations` for available recognition and pairwise replies even
  when a peer is ungraded. `panelVisualOK` uses the frozen full-panel medians; per-judge
  `visualOK` is diagnostic only, never a new rubric gate. Null means unobserved/unscored, not pass.
  Invalid attempts publish only `failureClass` enums (including provider-declared truncation),
  never malformed text or arbitrary provider stop reasons. One retry and strict validation remain.
  These diagnostics do not authorize inference, change cohorts or reinterpret historical reports.
- `spend.mjs` is a hard per-run dollar cap (default $15). Each provider call reserves its worst case
  before dispatch; unknown cost is charged at the reservation, never zero. Once the cap is reached no
  further call or case is admitted, remaining samples are `ungraded` and the report says PARTIAL.
- Judge keys exist only in the broker-injected process environment and the request headers. Error
  bodies are never read or logged. Per-call tokens/USD go to the existing `minds/model-port/usage.js`
  JSONL (`CRAFTMAX_USAGE_LOG`, default `<state>/usage/<run>.jsonl`).
- Recovery journal: `<state>/runs/<sha256(runId)>/progress.json` records the full scheduled inventory,
  finished sample rows, latest spend snapshot and calibration admission. Calibration is published
  atomically before candidate setup. Each quiesced scan/receipt capture and its PNG is saved privately
  before judging; each judged/errored/ungraded sample is saved before the next fixture. Journals are
  mode 0700 directories with mode 0600 files; do not publish them (they contain host/world details).
  Public `sheets/` contains only rendered scans. A killed process leaves a diagnostic journal with
  null quality/Elo, not a completed summary, baseline or trend entry. A duplicate run ID is rejected;
  journals are for diagnosis, not automatic paid replay or resume. Atomic rename protects against
  process interruption, not host power loss. Retain the state directory outside worker cleanup.
- State (`CRAFTMAX_BQ_STATE`): `baseline.json` + digest-addressed `png/` (the first complete, valid, live
  run of a cohort; later runs keep pairing against that exact run, never silently rolled forward) and
  `history.json` (trend). Only baseline-eligible runs keep their full report.
- Regression alert: aggregate Elo drop strictly greater than the frozen `policy.regression.aggregateEloDrop`
  versus the latest eligible run of the same cohort and opponent. A new cohort (panel, prompt set,
  rubric or policy change) has no reference and is never compared across.
- `report.html` is static (no scripts, CSP `default-src 'none'`) and contains only scores, case IDs,
  digests and the scan-rendered contact sheets.
