---
status: shipped
priority: high
created: 2026-12-07
source: monofuel/wayfolk@0db23d9 (docs/model-routing-and-traces.md)
---

# Token-activity inactivity timeout for streaming LLM calls

- **Subsystem:** minds, connector
- **Depends on:** `model-port.md` (#48, shipped)

## Problem / Motivation

Fixed wall-clock HTTP timeouts prematurely kill valid slow-reasoning turns (e.g., Arc program synthesis or complex repair) while waiting too long on genuinely hung connections that produce zero bytes. Wayfolk refreshes its inactivity timer on every received output, reasoning, or tool-argument token while retaining a bounded overall safety cap.

## Proposed Design

1. **Activity-refreshed streaming deadline (`minds/model-port/` & `connector/`):**
   - Support an `inactivityTimeoutMs` (e.g., default 30s direct, configurable up to 120s for reasoning routes) alongside a hard upper ceiling `maxWallMs`.
   - Every streamed chunk carrying output text, reasoning tokens, or tool-call arguments resets the inactivity timer.
   - Silent stalls (no token progress for `inactivityTimeoutMs`) abort promptly with a structured `model_inactivity_timeout` error; runaway streams still terminate at `maxWallMs`.
2. **Deterministic fake-clock tests:**
   - Keep `minds/model-port/` pure/deterministic in unit tests via injected monotonic clock / stream fakes (no live model calls in CI).

## What Not to Take / Non-Goals

No infinite streaming lifetime, automatic retry of uncertain calls, provider credentials in core, or keepalive-only deadline refresh. Existing cancellation, budget, and output-validation gates remain unchanged.

## Acceptance Criteria

- [x] Unit tests in `minds/test/` and `connector/test/` prove a slow stream producing periodic reasoning/output tokens completes past `inactivityTimeoutMs` (up to `maxWallMs`), while a stalled stream aborts cleanly at `inactivityTimeoutMs`.
- [x] Hard `maxWallMs` ceiling is enforced even on non-stop token streams, and aborted calls emit structured error codes without leaking partial unvalidated output into reducers.
- [x] `npm --prefix minds test`, `npm --prefix connector test`, and `bash scripts/check.sh fast` pass.

## Evidence & Outcome

`minds/model-port/stream.js` implements per-call host deadlines and normalized
stream chunks; `connector/model-stream.mjs` is an opt-in chat SSE adapter using
that same implementation. Fake-clock/fake-stream suites in both test trees
exercise output, reasoning and tool arguments, silent/keepalive stalls,
absolute wall limits, cancellation and cleanup. Failed prefixes are neither
delivered nor recorded. Existing recorded modes/demos and recording keys stay
unchanged. See `minds/model-port/README.md` for limits and adapter contract.
