---
status: shipped
priority: high
issue: 44
source: docs/roadmap.md (M2); docs/launch.md
created: 2026-12-04
---

# Define the wire log format and a trace ID that links wire, mind, model call and the server operator's report

- **Tracking issue:** [#44](https://github.com/softmax-universe/craftmax/issues/44)
- **Milestone:** M2, Connector and runtime ([roadmap](../roadmap.md))
- **Subsystem:** connector, spec
- **Depends on:** [connector-core](connector-core.md)
- **Stories:** US-OPS-03, US-SRV-05, US-MOD-03 ([stories](../stories.md))
- **Tests it must make pass:** `T-LOG-schema`, `T-LOG-complete` ([tests](../tests.md))

## Problem / Motivation

When a helper misbehaves, four systems hold a piece of the story: the server operator's server, the wire, the mind and the model. There is no shared identifier and no shared log format, so nobody can line them up.

## Proposed Design

- Versioned NDJSON rows in [spec/v0.1/log/](../../spec/v0.1/log/), carrying source, kind, contiguous local sequence/Lamport time, observation timestamp, correlation ID, server/helper/generation and direction. Adapter sequence stays inside the payload. This redacted format is not a lossless `coglet run` input; replay is #74.
- The report trace ID is the unchanged wire action `id`. Trigger contexts and explicit cause sequences join the event, host decision, recorded model call and received receipt without adding endpoint fields.
- Node/Ajv and Java/networknt check the same operator-producible envelope and examples. The optional Connector file writer is exclusive, private and fsynced; the runtime admission ledger remains separate.
- Free-form text is hashed conservatively, credentials scrubbed, structural fields preserved. No cleartext opt-in precedes report-lookup access/retention rules.

## What Not to Take / Non-Goals

- A log shipping stack; files first.
- Retention policy text in operator-facing docs.

## Acceptance Criteria

- [x] `T-LOG-schema`: every line the connector writes validates.
- [x] `T-LOG-complete`: for a recorded session, every action in the adapter's `actions.jsonl` appears in the wire log with the same `id` and result, and nothing extra.
- [x] Given one `id`, a script prints the triggering event, the decision, the model call if any, the action and its result.

## Evidence & Outcome

- `node --test connector/test/wire-log.test.mjs driver/test/log-schema.test.mjs`:
  42/42 pass. Receipt-chain
  lookup bounds each ancestor decision's model calls at its own action dispatch.
  Actual loopback
  sockets test schema, redaction, causal receipt chaining, CLI output/crash-tail
  refusal, writer failure, foreign/helper/generation contexts, reentrant hooks and
  no invented receipts. Exact audit-oracle negative controls reject omissions,
  extras, duplicates and changed results; these are not Paper observations.
- `npm --prefix driver run conformance -- --suite wire-log`, with owned
  `demo/server.sh up` and its environment: 1/1 pass; captured 18/18 valid rows,
  4 action IDs / 4 matching received results / 4 real `actions.jsonl` rows, no
  extras. Inventory query, no-item refusal, actual dirt placement (owner/RCON
  block and hand views), then stop selected by the existing recorded model port.
  This is a narrow reference fixture, not a production mind or capacity proof.
- The same Paper test invokes `node connector/bin/trace.mjs LOG ID` on its actual
  stop ID: exit 0, exactly five ordered records (state trigger, decision, recorded
  model call, stop request, receipt). Private decision/model data is hashed.
- Both `npm --prefix driver test` and Java `SpecExamplesTest` check the same
  three valid/eight invalid log-envelope examples. Full gate counts are retained
  in the PR body. Heavy Paper acceptance is registered in `demo.yml`, not added
  to PR smoke or the spec/driver-only partner kit.

No server rule, partner document, provider/model choice, report service or
production runtime custody format changes. File/trace APIs are opt-in host
instrumentation; existing historical capture formats are not silently rewritten.
