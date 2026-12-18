# Issue 959: missing first fountain action (diagnostic only)

The original live turn's root cause remains unconfirmed. A source-level missing-action
path is now reproduced and repaired offline: silent empty planner decisions used to
settle without dispatch or a corrective model round. This is not proof that the
historical fountain turn took that path. No latency or world gate is relaxed.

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

`cargo test -p craftmax-minecraft-product --test empty_plan` was run against the
unmodified validator: both tests failed (one model round instead of two for recovery,
one instead of three for bounded exhaustion). With the guard, both pass, as does
the full product crate suite. Empty `{}`, null action, empty actions, thought-only
and blank-reply drafts now use the existing three-error retry bound. Nonblank
reply-only responses and explicit done/needs_help dispositions remain compatible.
Older fixtures that meant to settle now explicitly request needs_help.

This proves planner-contract recovery and action dispatch through MemoryHost, not
live inference timing or Fabric geometry. Same-run raw events remain necessary to
attribute the original latency failure. CI and independent review are recorded on
the PR rather than inferred from these offline results.
