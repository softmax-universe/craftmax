# BQ-4 run66: interrupted, not acceptance

Source: PR #335, `ee841a5bc7ff866cecc9bd505a5cc9757cd9c829`.
Live invocation: `bq4-subscription-r66`, authorized once on 2026-12-14.

## Recovered observation

The live process exited at the prior worker's soft-cap teardown (collector saw
exit at 23:38:11 UTC). The two user services survived, but they were copy/wait
services: their ExecStart scripts waited for PID 593297 and copied artifacts.
They did not move the live Node process into a surviving service. Neither
`run66/summary.json` nor a calibration/report artifact was produced.

The nightly writes calibration, captures and report only after `runPaperRun`
returns (`evals/build-quality/nightly.mjs:69-83`). Its candidate loop retains
results in memory until then (`paper-runner.mjs:121-163`). Consequently the
interrupted run cannot be reconstructed from usage and console messages. Do not
synthesize sample grades, scans, a completed calibration verdict or an HTML
quality report from those messages.

`run66-interruption.json` records the recovered ledger totals, raw-source hashes
and console occurrence counts. These are diagnostics, not coverage or quality:

- 90 scheduled samples (30 versioned prompts × 3).
- 83 successful subscription usage rows: 35 Sonnet, 35 GPT-astra, 13 GPT-luna.
- 500,935 prompt tokens and 39,691 completion tokens; logged incremental USD 0.
  This is not a recovered final spend-ledger snapshot.
- 14 Paper starts; 7 unsupported-draft messages; 1 preview refusal; 4 confirmed
  previews followed by 4 `invalid` build-start rejections.
- Completed/scored sample count unknown; no baseline, Elo or quality result.

Candidate starts establish that the in-memory calibration admitted candidate
work, but no persisted per-control calibration result was recovered. Full
acceptance remains unmet. The console identifies Paper 26.4, not the original
1.21.8 contract; do not describe it as 1.21.8 evidence.

## Retained private sources

On the originating worker, retain the usage ledger and collector state under
`/home/ubuntu/bq4-r66/` and the original run's `tmp/bq66-live.log`.
Raw fixture logs and usage session identifiers are not published here.
The JSON includes SHA-256 identities for verification without publishing those
identifiers or server details.

## Bounded offline verification in recovery run67

- Four spend-ledger assertions passed (cap reservations, reservation breach,
  unknown costs and stop-at-cap). The test runner additionally reports one
  file-level success with no matching tests; that is not another assertion.
- Villager tests: 11/11 passed.
- Villager evaluation: 166/166 passed.
- Combined nightly/live-judge/paper-runner invocation exceeded a 120-second
  command limit; no full-suite success is claimed for this recovery run.
- Prior run66 evals output ends at test 1335 without a TAP summary; it is not
  evidence of a completed suite. Prior exact-head CI remains a separate record.

## Required invariant and next action

No further live invocation is authorized by the consumed one-run approval.
PR #335 remains draft and nightly scheduling stays disabled. No merge or
baseline promotion is authorized by this diagnostic evidence.

Before any newly authorized live attempt, reproduce the confirmed-preview
`invalid` rejection without inference, qualify the physical build path, and
launch the actual nightly executable (not just a waiter) in durable custody.
An approved custody mechanism must preserve the shared spend ledger, per-call
limits and original provider/measurement restrictions. Persisting results per
sample would preserve diagnostics on interruption; it would not turn a partial
run into a complete comparison cohort.
