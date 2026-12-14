# Native model resilience

Required invariants: retry only transient model failures within a shared wall budget; never retry world effects. Safe host-authored error codes/statuses enter usage JSONL and Deck diagnostics, never provider bodies. Exhausted plans retain a dormant job and receipts for explicit owner steering.

Current mechanism: two retries share the native 120s wall budget with 250/500ms abortable backoff. Permanent HTTP/schema errors do not retry. Non-reasoning GPT-4 requests omit reasoning_effort and use max_tokens. Preserve ultra-fast provider routing and configured-model usage attribution when integrating routing changes.

Offline regression evidence: coglets/minecraft-product/tests/model_resilience.rs, connector/test/model-stream.test.mjs and examples/flightdeck/test/native-product-model.test.mjs. These tests do not establish live-provider reliability or Paper completion.
