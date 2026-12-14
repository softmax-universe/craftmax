# Models, priority routing and session spend

The host-owned default catalog uses OpenRouter Sol (`openai/gpt-6.2-sol`)
for Slow/Factory and Haiku 5.5 for Fast/Face. Direct OpenAI uses `gpt-5.4`
for Slow/Factory and `gpt-5.4-mini` for Fast/Face. Explicit role overrides
remain authoritative. Face selection is reserved for native-face callers; the current
concierge generates Face speech in its Fast call to avoid a second inference hop,
so Face is not listed as an active independent model. An explicit CRAFTMAX_MODELS catalog retains its pinned
fallback. Credentials and endpoint selection stay host-side.

The demo exports CRAFTMAX_ULTRA_FAST=1 by default (set 0 to opt out).
Only Fast/Face requests use this setting: OpenRouter sorts providers by latency.
Direct OpenAI Fast/Face requests use priority
service and retry exactly once without the tier on a tier-specific 400/422;
quota, auth, server failures and uncertain calls are never retried. Fast/Face
skip extended reasoning. Slow/Factory never send priority or ultra-fast flags,
even when sharing a model with Fast/Face. Lowest latency is a routing preference, not an SLA.

The top-bar spend badge opens per-role, per-coglet and per-model USD, call,
input/cached/output-token totals. /api/overview exposes `spend`; SSE
`usage.update` carries the call plus its cumulative snapshot. The same fields
are retained in the host usage JSONL and metrics JSON. Cached input is already
included in prompt tokens and is never counted twice. Reasoning is already
included in output tokens. Long-context price tiers are applied.

Prices are a dated OpenRouter public text-token catalog snapshot in
minds/model-port/prices.js; direct OpenAI base estimates use corresponding
list rates. CRAFTMAX_LLM_PRICES overrides provider:model entries. Provider
reported `usage.cost` USD takes precedence (including actual routing/tier
charges); otherwise these are estimates, not invoices. Unknown usage/cost is
shown explicitly as `+ ?`, never fabricated as zero-cost coverage. Non-token
fees, audio charges and account-specific priority multipliers are not inferred.

Voice/cleaner calls are counted with their configured model. The pinned Rust
cleaner currently does not return token usage: these calls remain visibly
unpriced until that upstream interface exposes usage. Realtime/audio providers
likewise do not yet provide a session usage receipt to this host. The cleaner
model is explicitly gpt-5.4-nano; audio-specific transcription/TTS identifiers
are separate from the text-model catalog and are not silently renamed.

Offline verification:
    node --test connector/test/model-stream.test.mjs examples/flightdeck/test/session-spend.test.mjs examples/flightdeck/test/native-models.test.mjs
These tests exercise real request serialization/accounting/DOM projection with
injected provider responses, not live inference, Paper or acoustic acceptance.
