---
status: shipped
proposal_id: recorded-action-stall-audit
origin: "critic:craftmax-saturation"
created: 2026-12-10
subsystems: [evals]
touched_paths: [evals/audits/, evals/test/, evals/package.json, docs/specs/implemented/2026-12-10-recorded-action-stall-audit.md]
critic_verdict: auto_approved
requires_human_choice: false
patch_kind: capability
metric_claim: false
estimate:
  slices: 1
  cost_usd_p50: 3.5
  cost_usd_p90: 9.0
  wall_minutes_p50: 76.8
  wall_minutes_p90: 391.5
  runs_p50: 5
  runs_p90: 26
  judge_revisions_p50: 0.0
  judge_revisions_p90: 0.0
  basis: "repopt base-rates evals, 1 slice: 87 repo samples, zero subsystem-matched samples, observed wall p50/p90 76.8/391.5 min and runs 5/26. Cost telemetry is all zero and is not a free-work estimate; use explicit conservative prior $3.5/$9. Estimates are forecasts, not measured savings. Require one bounded PR; split or stop if the scope no longer fits."
approved_by: "critic:selective"
approved_at: "2026-12-10T04:47:54+00:00"
---

# Diagnose recorded action stalls without granting action authority

## 1. Problem & Measurable Target

Extract only the wasted-action diagnostic from [replay-and-run-audits](../../ideas/replay-and-run-audits.md), current GitHub issue #141. The parent remains an unimplemented umbrella: do not close it or mark its other acceptance boxes passing.

At reviewed base `4e96cd3c076b8b3cf2329dff978f2bb54bb4b99a`, `ops/report/report.mjs:38-118` already joins immutable dispatches to scoped, projected receipts, but no stall summary is emitted. `connector/wire-log.mjs:160-180` validates session/causal framing. Reuse those contracts rather than collecting another tape or adding a runtime host. Existing world replay ALREADY compares final world at `evals/replay/world.mjs:163`; do not duplicate it or publish private raw inventory diffs.

Target: one offline command identifies a recorded run with strictly more than 50% explicitly rejected/failed effectful dispatches, reports exact scoped counts and coordinate concentration, and leaves normal runs unflagged. This is diagnostic coverage, not a throughput/latency improvement claim and not a launch/regression gate.

## 2. Black-Box Behavioral Contract & Edge Cases

Required invariant:

- Inputs are explicit local, already privacy-projected v1 WireLog files. Read bounded regular non-symlink files; reject malformed/truncated/session-gap input without echoing its contents. No credential, network, Paper, live model or filesystem-wide scan is needed.
- Count every dispatched spatial mutation (`mc.dig`, `mc.place`, `mc.take`, `mc.store`) once in its `(session, server, generation, body, action id)` scope. This fixed initial operation set avoids inventing semantics for composites, movement or speech. State/query/stop/hello/events/local decisions are excluded from the denominator.
- Reuse receipt correlation and projected-result validation, including same-ID actions in distinct sessions/generations, null-body root receipts, before-dispatch receipts, duplicate/ambiguous receipts, invalid and credential-redacted results. Missing/ambiguous/invalid/error/cancelled outcomes are reported explicitly and never promoted to success or discarded from the dispatched denominator. Unmatched receipts cannot invent dispatches or lower the bad-action ratio.
- `rejected` and `failed` are separately counted; their union divided by ALL in-scope dispatches is `observedBadFraction`. Flag only when denominator > 0 and fraction > 0.5. Exactly half is not a flag. Any uncertain/unclassifiable outcome sets `complete: false`; a nonflagged incomplete report is not a healthy-run verdict. Never call rejection evidence proof of physical no-effect or claim action usefulness from receipt status.
- Report distinct explicit integer `(x,y,z)` target cells within the same scope. No world/dimension identity exists in this log contract: label these coordinate targets, NOT unique physical world cells. Noncoordinate/invalid/redacted targets are unknown, never guessed. No-op count is `null` with reason `not_observable_from_wire_receipts`; a `done` receipt does not prove progress.
- CLI output contains deterministic numeric aggregates, opaque scope digests if grouping is needed, operation enum names, completeness/reason enums and the configured diagnostic threshold only. Do not output raw rows, arguments, coordinates, bodies, server names, text, model replies or source paths. Keep log redaction unchanged. The diagnostic never sends actions, retries a job, changes a policy or claims whole-session coverage beyond supplied evidence.

Suggested mechanism:

A pure summarizer in `evals/audits/action-stalls.mjs`, a thin local-file CLI in `evals/audits/run.mjs`, and authored WireLog fixtures made through the existing recorder. Reuse `ReportSnapshot` and bounded reader where suitable; use its existing `validProjectedResult` contract rather than broad new receipt validators. Imports are allowed; avoid editing report/connector production code. A simpler implementation satisfying the invariants is valid.

## 3. Executable Acceptance / Blind-Check Command

After installing existing driver/connector/minds dependencies:

    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test evals/test/action-stalls.test.mjs
    node --test ops/report/report.test.mjs
    node --test connector/test/wire-log.test.mjs
    npm --prefix evals test
    bash scripts/check.sh fast
    repopt doctor . --run-probes --quiz

New tests must exercise the actual pure API AND CLI with local authored fixtures:

1. Exact counts for 6 bad dispatches of 10, including rejected/failed split and repeated targets; `flagged: true`. A normal all-done case, exactly 5/10, and empty input are not flagged.
2. Same action ID in different session/server/generation/body scopes never cross-joins; duplicate, missing, invalid, redacted, cancelled and out-of-order receipt controls retain uncertainty and denominator. Error receipts never become successful mutations.
3. String/hashed/missing coordinate fields remain unknown. Same coordinate values in separate scopes do not collapse. No-op stays null.
4. Malformed JSON, tail, causal gap, oversized file and symlink are refused with fixed safe diagnostics. Canary text/identifier/path values are absent from stdout/stderr and any output file. Source bytes remain unchanged, including on failure.
5. Network guard remains active for the actual CLI. Repeated execution is byte-identical. Count proof is authored-fixture coverage, explicitly NOT an observed production stall measurement.

No recording regeneration, physical acceptance substitution or new required CI/gate threshold. Run the existing affected suites and repository-required exact-head CI. A failure inherited from main requires baseline-aware handling, never a waiver.

## 4. Subsystem Touch-Set

Implementation is `evals` only: `evals/audits/`, `evals/test/`, test registration in `evals/package.json` if needed. This spec may be committed at its routed active path as design provenance. Reuse existing `ops/report` and `connector/wire-log` read-only exports; no production edits to those subsystems, `spec/v0.1`, adapter, minds, protected governance/partner docs, prompts, providers or launch policy.

Non-goals: parent #141's fork probe, prompt-wording experiment, model deadline fallback, role-play red-team additions, goal-serving classifier, final-world replay changes and no-op inference. No HTTP transport, background service, upload, live credentials, paid inference or production access.

## 5. Decomposition Slices

| Slice | Work | Depends on | Completion |
| --- | --- | --- | --- |
| AS-1 (delivered, PR #216) | Historical frozen scope — one PR: pure scoped action-stall audit, local CLI, negative/privacy tests and short usage README | Existing main contracts only | Exact-head independent cold review; required CI and repository acceptance green; squash-merge and read back MERGED. Preserve this routed spec in that PR. Part of #141, never Closes #141. |

Promotion alone did not imply implementation or publication. AS-1 is now delivered
by PR #216; retain the frozen contract above as acceptance provenance, not new
builder supply. The nonblocking saturation card was not a delivery prerequisite.

## Delivery reconciliation (2026-12-14)

Audited on main `f7175f96` (not a new implementation request). Delivery cost,
worker runs and active minutes were not recovered; estimates above remain
forecasts, not actuals. No physical/Paper, live-model or production metric claim.

AS-1 is complete: [PR #216](https://github.com/softmax-universe/craftmax/pull/216)
merged 2026-12-10T10:44:08Z as
`885571cb9bf522aea80afdbdce693e8a475aa0b8`, verified ancestor of audited main.
[Independent exact-head approval](https://github.com/softmax-universe/craftmax/pull/216#issuecomment-7583104423)
references final head `a61f73772efa18dd4c2bdd0d6bad151154800013`.
`gh pr checks 216 --required` reports all six required checks pass
(regression-gate, regression-gate-physical, demo, repopt-hygiene, villager-pack,
require-job-timeouts). These are original delivery checks, not this docs PR's CI.

| Contract / acceptance | Source and exercised proof | Outcome |
| --- | --- | --- |
| Bounded regular non-symlink local input; malformed/truncated/causal/session gaps fail safe (case 4) | `evals/audits/run.mjs:9-30`; `action-stalls.mjs:52-62`; `evals/test/action-stalls.test.mjs:191-215` | Pass |
| Scoped dispatch/receipt joins, excluded operations, uncertain denominator and unmatched receipts (case 2) | `action-stalls.mjs:59-108`; tests `:84-152` | Pass |
| Exact 6/10 rejected/failed split, >0.5 threshold, half/normal/empty controls and incomplete semantics (case 1) | `action-stalls.mjs:25-30,109-127`; tests `:61-82,107-139` | Pass |
| Scoped integer coordinate targets, unknown/redacted controls, null no-op (case 3) | `action-stalls.mjs:16-20,32-42,104-127`; tests `:74-78,84-104,154-169` | Pass |
| Deterministic aggregate-only CLI, no private canaries/path/coordinates/new files; immutable input on success/failure; actual guarded CLI networking refusal (cases 4-5) | `run.mjs:33-45`; tests `:49-82,171-220` | Pass |
| Reuse projected-result/session validation, no report/connector product edits, no gate/authority grant; short usage docs | Imports in `action-stalls.mjs:1-4`; `evals/audits/README.md`; PR #216 diff and passing report/WireLog suites | Pass |

Executed the exact guarded section 3 focused command: 12/12 pass, including
actual child CLI executions (not API-only). Existing report: 16/16 pass; existing
WireLog: 31/31 pass. Repository-wide evals/fast/doctor results are recorded below.
No AS-1 clause remains unknown or failed. Counts are authored-fixture diagnostic
coverage, not an observed production stall measurement or physical no-effect proof.
Parent #141 stays open/unshipped: fork probe, prompt experiments, deadline fallback,
role-play red-team, goal-serving classification and other umbrella work remain
outside this subset; no no-op inference or final-world replay claim is added.
