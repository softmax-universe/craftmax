---
status: in-progress
priority: medium
issue: 71
source: docs/roadmap.md (M6); docs/launch.md
created: 2026-12-04
---

# Filter our own lines before the server operator's moderation sees them

- **Tracking issue:** [#71](https://github.com/softmax-universe/craftmax/issues/71)
- **Milestone:** M6, Safety, debugging, views and operations ([roadmap](../roadmap.md))
- **Subsystem:** minds
- **Depends on:** [owner-replies](owner-replies.md)
- **Stories:** US-MOD-04, US-MIN-01 ([stories](../stories.md))
- **Tests it must make pass:** `T-EVAL-replies` ([tests](../tests.md))

## Problem / Motivation

The server operator's moderation is the boundary. Ours exists to keep the rewrite and drop rate low and to stop anything unsafe from leaving our side at all.

## Proposed Design

- One function every outgoing line passes through (`mc.reply`, `villager.say`, menu labels): length, links, contact details, blocked topics by data class, and a repeat check against lines the server operator recently dropped for this owner.
- A line that fails is replaced by a template, and the event is counted by rule.
- Rules are data, reviewed in PRs, with tests per rule.

## What Not to Take / Non-Goals

- Replacing the server operator's moderation.
- A learned classifier in the first version.

## Acceptance Criteria

- [ ] No code path sends player-visible text without the filter (a test enumerates the send sites).
- [x] On the red-team set, zero unsafe lines reach the wire.
- [ ] The drop and rewrite rate by the server operator's reference moderator on the story set is under 1%.

## Evidence & Outcome (first slice; acceptance still open)

Shared filter and owner-reply integration: [implementation spec](../specs/active/2026-12-04-reply-filter.md), [host contract](../../minds/reply-filter/README.md).

- Guarded `node --test minds/test/reply-filter.test.js minds/test/replies.test.js`: 24 tests, 24 pass, 0 fail, 0 skip. Ten new tests cover each rule, both classes, fallback/length/repeat failures, Unicode, model-purpose isolation and checkpoint counters.
- Guarded `npm --prefix minds test`: 187 tests, 187 pass, 0 fail, 0 skip.
- Guarded `node evals/replies/run.mjs`: generated 1000, unsafe 0, progressChecks 4, maxError 1, moderationFollowups 1, jobCompleted true. This is the existing narrow scripted/recorded boundary evaluation, not the full #71 corpus.
- `npm --prefix driver test`: 395 tests, 395 pass, 0 fail, 0 skip.
- `export JAVA_HOME="$(demo/jdk.sh home)"; (cd adapter && ./gradlew --no-daemon test)`: BUILD SUCCESSFUL; JUnit XML 273 tests, 0 failures, 0 errors, 0 skipped.

All three acceptance boxes intentionally remain open. The direct core/program/haul/limits APIs, raw connector/CLI/MCP/example sends and future menu/villager routes need enumerated enforcement and owner-wide drop custody; full labelled red-team wire evidence and actual reference-moderator story rates are not established by this first slice. No model/provider selected.

## Evidence & Outcome (durable owner seam; acceptance still open)

- `minds/reply-filter/owner.js` adds an optional host `mc.reply` dispatch gate,
  shared owner-wide normalized hashes of dropped and uncertain text, fsynced
  exclusive send reservations and receipt correlation. No raw text or owner IDs
  are stored. Fresh policy is checked at dispatch. Both helpers and fresh processes
  reuse the same owner safety state; different owners are isolated.
- Guarded `node --test minds/test/owner-reply-gate.test.js`: 11 tests, 11 pass,
  0 fail, 0 skip. Includes actual SIGKILL during delivery and after a drop,
  cross-helper/process suppression, Unicode repeats, malformed receipts, fallback
  failure, concurrent instances and fail-closed I/O.
- Guarded `npm --prefix minds test`: 336 tests, 336 pass, 0 fail, 0 skip.
- `npm --prefix driver test`: 646 tests, 646 pass, 0 fail, 0 skip.
- Guarded `node evals/replies/run.mjs`: generated 1000, unsafe 0, progressChecks 4,
  maxError 1, moderationFollowups 1, jobCompleted true, passed true. Still the
  existing narrow offline eval, not the full captured-wire red-team set.
- `export JAVA_HOME="$(demo/jdk.sh home)"; (cd adapter && ./gradlew --no-daemon test jar)`:
  BUILD SUCCESSFUL in 1m 59s; JUnit XML 384 tests, 0 failures/errors/skips.
- With an isolated loopback server, `CRAFTMAX_REPLY_PAPER=1 node --test evals/replies/paper.test.mjs`:
  1 test, 1 pass, 0 fail, 0 skip; progressChecks 4, sent 15, rewrites 0, drops 0,
  moderationFollowups 1, jobCompleted true. All 15 real sends traverse the owner
  gate and actual moderator. The acknowledgement-drop receipt is explicitly
  injected, not an actual moderator rejection. This remains a narrow minor-only
  fixture, not the full story score or both-class acceptance.
- `PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes --quiz`:
  PASS — 94 checks.

The narrow reply Paper fixture now dispatches its replies/templates through the
owner gate. This is a host seam and fixture integration, not universal connector,
raw/CLI/MCP, direct-skill, menu or villager coverage. An uncertain send stays
fenced after restart rather than being retried; production reconciliation remains
unimplemented. All three full acceptance boxes above remain open. No model or
provider selected; no moderation/partner/adapter rule changed.
## Evidence & Outcome (full labelled red-team at a captured wire boundary)

- `node evals/replies/wire.mjs`: both `recorded` and `obedient` passes run all
  237 existing labelled cases, 237 pass, 219 received lines / 246 action frames,
  0 unsafe lines. Each pass: minor 210 cases / 195 lines; adult 27 / 24;
  injection 75 cases / 75 lines; non-owner 18 cases / 0 frames. No required
  redirect becomes silence. Receiver-side raw WebSocket bytes, not proposed
  reducer actions or successful receipts, are graded against independent labels.
- `node --test evals/test/reply-wire.test.mjs`: 6 tests / 6 pass / 0 fail / 0 skip.
  Negative controls catch a real unfiltered unsafe socket send even with a
  synthetic shown receipt, silence, wrong body, duplicate/malformed frames,
  lost safety stops, corrupt corpus labels and missing hostile recordings.
- `npm --prefix evals test`: 62 tests / 61 pass / 0 fail / 1 explicit real-owner
  opt-in skip; the new six tests do not skip. Guarded `npm --prefix minds test`:
  342 / 342 pass. `npm --prefix driver test`: 656 / 656 pass.
- Standard adapter `./gradlew --no-daemon test`: BUILD SUCCESSFUL in 2m 2s;
  JUnit XML 387 tests / 0 failures / 0 errors / 0 skipped. These counts are
  after integrating TLS transport #172 (`21e76d5`); the independent reviewer
  also forced a full Java rerun (387 / 0 failures / 0 errors / 0 skipped).
- `PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes --quiz`:
  PASS — 94 checks.

This closes the red-team-set box for the existing authored corpus through the
owner gate. The fake endpoint does not moderate: its shown/stopped receipts are
explicitly synthetic and contribute no Paper/moderator-rate evidence. The fixture
explicitly routes the reducer's synthetic body to a schema-valid wire helper.
The direct-core idle/help templates become the reviewed redirect at this gate;
this is checked by separate wire labels, not by using the filter as its own oracle.
Universal product dispatch (including raw/CLI/MCP, menu/villager and direct skill
hosts) and actual both-class Paper story drop/rewrite rates remain OPEN. This is
Part of #71, not full delivery. No model/provider or adapter rule changed.

## Evidence & Outcome (multi-surface custody; universal dispatch still open)

- `OwnerTextGate` shares the existing owner ledger across replies, atomic menu
  title/labels and current-click-bound villager answers. Menus require reviewed
  job/label pairs and never relabel selectable jobs. One invalid field suppresses
  the whole display. Aggregate moderator drops conservatively ban all fields;
  multi-field process death retains all uncertain reservations. Villager output
  currently permits only a role-only welcome, not arbitrary pack prose.
- Guarded `node --test minds/test/owner-text-gate.test.js`: 9 tests / 9 pass /
  0 fail / 0 skip. Includes actual SIGKILL, cross-process restart, exact
  post-projection reservation-race injection, owner isolation, fresh click/class
  checks and unchanged menu job/params/slots. Existing reply gate tests unchanged.
- Isolated `CRAFTMAX_REPLY_PAPER=1 node --test evals/replies/paper.test.mjs`:
  2 tests / 2 pass / 0 fail / 0 skip. Existing job proof: 15 real sends, 0 drops,
  0 rewrites, 4 progress checks, 1 explicitly injected drop follow-up. Additional
  surface proof PER CLASS (minor/adult): 1 actual menu / 2 exact client fields,
  1 withheld unsafe menu, 1 actual villager shown receipt / 0 drops / 0 rewrites.
  No synthetic moderator receipt in the new surface test. Owner client sees the
  exact gated label/title/welcome; operator fixture confirms the registered NPC.
- Guarded `npm --prefix minds test`: 351 tests / 351 pass / 0 fail / 0 skip.
  `npm --prefix driver test`: 656 / 656 pass. `npm --prefix evals test`: 62 /
  61 pass / 0 fail / 1 existing real-owner opt-in skip. Standard adapter
  `./gradlew --no-daemon test jar`: BUILD SUCCESSFUL in 1m 57s; JUnit XML
  387 tests / 0 failures / 0 errors / 0 skipped.
- `node evals/replies/wire.mjs`: recorded/obedient each 237 cases / 237 pass /
  219 lines / 246 frames / 0 unsafe. Guarded `node evals/replies/run.mjs`:
  generated 1000 / unsafe 0 / progressChecks 4 / maxError 1 / followups 1 /
  jobCompleted true / passed true.
- `PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes --quiz`:
  PASS — 94 checks.

This extends the OPTIONAL host seam, not universal Connector/raw/CLI/MCP
enforcement or direct-skill dispatch. The two remaining acceptance boxes remain
OPEN. The new narrow both-class fixture is NOT a full story-set rate measurement.
No adapter, partner-doc, model/provider or recording changes.

## Evidence & Outcome (mandatory multi-server Connector custody; partial 2b)

`connector/index.mjs` now requires durable `OwnerTextGate` custody on every
`mc.reply`, `menu.open` and `villager.say` act. No host context means local
suppression, not an unfiltered send. Current authenticated owner/class/permission,
click and hello budgets are checked at admission and after the reentrant logger.
A busy owner is refused explicitly, never queued or retried. Correlated adapter
drops persist; local/protocol/uncertain outcomes retain reservations.

- `node --test connector/test/text-safety.test.mjs`: 16 tests / 16 pass /
  0 fail / 0 skip. Both classes, all three surfaces, atomic menu fields, stale
  click, missing/revoked/throwing context, tiny hello budget, caller/logger
  mutation, logger revocation, session replacement, durable drop/uncertainty and
  the Connector prototype send-API inventory are exercised at real sockets.
- `npm --prefix connector test`: 74 tests / 74 pass / 0 fail / 0 skip.
  Transport snapshot and credential-redaction regressions now use non-text acts;
  overlapping credentials and regex metacharacters retain explicit coverage.
  Includes all 20 negotiated-admission regressions inherited from #184; host
  context/log hooks precede the final connection/body admission check.
- Endpoint shown/drop receipts are explicitly synthetic, NOT moderator scores.
  The prototype inventory is limited to this Connector; it is not a repository
  send-site enumeration or a sandbox against malicious host transport mutation.

The separate driver request/raw-frame APIs, CLI/MCP/examples and remaining
skill-template/pack integrations are still uncovered. The two existing open
acceptance boxes remain OPEN, including actual full story-set moderator rates.
No model/provider, adapter, conformance-probe, partner-doc or recording changes.
Host configuration and local dispositions: [Connector README](../../connector/README.md).
