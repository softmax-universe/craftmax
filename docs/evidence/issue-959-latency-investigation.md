# Issue 959: missing first fountain action (diagnostic only)

Product fix, regression reproduction, CI, independent review and landing remain
unfinished. No gate relaxation or speculative product change has been made.

## Observed evidence

Read-only source: `http://100.93.192.73:8790/api/runs/2026-12-17T23-44-09.784Z`.
Product HEAD: `06d31bad361b287696352e329133d461bca2942e`.
Train HEAD: `714087bd35853be286c7b6574ce22f1634d6ce22`.

The stone-fountain result reports 198 ms to first reply and null first-action
latency. Condensed trace:

| seq | Unix ms | type | detail |
| --- | --- | --- | --- |
| 143 | 1797551240005 | episode_started | L1:stone-fountain |
| 144 | 1797551240008 | action_request | mc.stop |
| 145 | 1797551240008 | action_receipt | done / stopped |
| 150 | 1797551240124 | gaze_grounded | (296,76,8) |
| 152 | 1797551240804 | prompt_sent | round stone-brick fountain with basin, pedestal, spout |
| 153 | 1797551240997 | chat_admission | admission |
| 345 | 1797551261171 | episode_gates | gate evaluated |
| 346 | 1797551261172 | episode_failed | latency-budget |

The only displayed action precedes this prompt. Do not treat it as evidence of
first dispatch for this turn. The sequence gap is not a count of planner rounds.
Unlike earlier issue 925 (177 ms reply / 20392 ms first action), this run has no
observed first action. Neither record establishes native model duration.

## Diagnostic access blocker

`train/src/dashboard.mjs:149` discards noise types, including raw deck trace and
body state, from the drilldown. The actual event files identified by the report
include `/home/ubuntu/.craftmax-train/episodes/2026-12-17T23-44-09.784Z/L1/events.jsonl`.
`craftmax/scripts/pip-curriculum/runner.mjs:101-107` records observation-time
latency and preserves other trace rows as `deck_trace`; those raw rows, not this
condensed projection, are needed to identify planner/validation/dispatch causes.

Attempted direct SSH to training host `ubuntu@100.93.192.73`: public-key auth
denied. The hermes-hub forced read command refuses `.craftmax-train` paths as
outside its read roots. No credentials, policy or shared process was changed.
Harness friction was reported.

Required invariant: diagnose this turn using retained, same-run events before
choosing a product regression test; preserve latency and independent world gates.
Suggested mechanism: owning session exports the L1 events file read-only, plus
retained model request/result timing if absent from that file, as card attachments.
No need to expand security architecture or buy inference. Once evidence is
available, correlate the admitted turn with model results, validation outcomes,
queries and action dispatch, then implement and red/green-test the actual fault.

## Verification

`node --test scripts/pip-curriculum/test/latency-gates.test.mjs`: 6 passed, 0 failed.
These existing tests verify gate semantics only, not a fix for issue 959.
No inline cold review was run, so no verdict telemetry was due. No PR is open.
