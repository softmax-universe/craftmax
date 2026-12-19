# Models, priority routing and session spend

Local companion Chat/Voice uses the native Minecraft concierge first.
`CRAFTMAX_FAST_MODEL` overrides only this Fast route; direct OpenAI defaults to
`gpt-5.4-nano` and OpenRouter to `anthropic/claude-haiku-5.5`. Legacy
`CRAFTMAX_MODEL`, `LLM_MODEL`, and `OPENAI_MODEL` apply only to Slow
(`CRAFTMAX_SLOW_MODEL` takes precedence). Fast has a 512-token output cap and
10-second provider timeout, no extended-reasoning setting. Valid answer-only
turns speak once without a Slow request; Minecraft work proceeds to Slow with an
optional context-aware Fast acknowledgement. An invalid/unavailable concierge
falls through silently. Explicit admission-reply and already-spoken concierge
fixtures retain their original contracts. These offline routing guarantees do
not constitute live latency or acoustic measurements.

The host-owned default catalog uses OpenRouter Sol (`openai/gpt-6.2-sol`)
for Slow/Factory and Haiku 5.5 for Fast. Direct OpenAI uses `gpt-5.4`
for Slow/Factory and `gpt-5.4-nano` for Fast. Explicit active-role overrides
remain authoritative. Settings exposes only Fast, Slow and Factory. Legacy `face`
selections are ignored; legacy native-face requests use Fast. The concierge generates
speech in its Fast call to avoid a second inference hop. An explicit CRAFTMAX_MODELS
catalog retains its pinned fallback. Credentials and endpoint selection stay host-side.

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
