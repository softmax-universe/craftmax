# Host LLM usage accounting

Required invariant: every live model attempt in the reference Village, quickstart
sidecar and mind model-port records provider usage without changing the model
reply/schema/recording key. Provider failures, aborted/truncated responses and
missing usage are unknown, never fabricated zero-token successes. Usage from an
invalid model JSON reply is still charged. No prompt, reply, player ID, endpoint,
header or credential is retained in these records.

Suggested mechanism: `usage.js` shares a process/session logger. Each JSONL row
contains timestamp, session, component, provider, actual reported model,
prompt_tokens, cached_tokens, completion_tokens, reasoning_tokens, estimated_usd, billing_mode,
status and cumulative totals. OpenAI prompt/completion and Anthropic input/output
counts are parsed; Anthropic prompt totals include cache creation/read tokens.
Reasoning tokens are a subset of completion, not charged twice.
Unknown fields/costs are null; cumulative known subtotals have explicit
unknown_usage_calls / unknown_reasoning_calls / unknown_cost_calls and complete=false.
unknown_usage_calls tracks missing prompt/completion counts; unknown_reasoning_calls
distinguishes missing reasoning from explicit zero, without invalidating known USD.
Totals reset on
process restart, not on summary output. Recorded/scripted non-streaming replay
never contacts inference or writes usage logs.

By default files are private and process-unique under `.craftmax/` in the current
working directory. The logger prints their absolute paths to stderr. Set
`CRAFTMAX_USAGE_LOG=/private/path/session.jsonl` to choose a path. An atomically
replaced `session.jsonl.metrics.json` exposes session totals without needing an
HTTP listener. `port.usageTotals()` returns the same totals. The JSONL is the
append-only source of truth; metrics are a latest-process snapshot, not a ledger
for aggregation across processes. Use distinct paths per process/session and
aggregate JSONL rows by session to observe several running hosts. Do not share a
metrics path between processes. Rotate/archive files between sessions; this is
local telemetry, not a provider billing reconciliation or retention service.

Quickstart Compose mounts the private `llm-usage` volume at `/usage` and sets
`CRAFTMAX_USAGE_LOG=/usage/llm-usage.jsonl`; the rest of the sidecar remains
read-only. Token initialization gives UID 1000 ownership and mode 0700. Preserve
this volume when restarting; `docker compose down -v` deletes its telemetry.
Only one sidecar writes this path; do not scale it without unique per-process paths.

A summary prints after 50 calls or within 10 minutes of the first unreported
call, even when no additional calls complete. Timers are unref'd so they do not
keep an otherwise stopped host alive. All examples share the logger in-process.

Costs are estimates in USD, not invoices. Built-in uncached API list rates per
million input/output tokens are gpt-4o-mini (0.15/0.60, including 2024-07-18) and
gpt-4o (2.50/10, including 2024-08-06 and 2024-11-20). Actual reported model IDs
are preserved; no unknown alias/snapshot is silently priced. Rates can change;
verify your provider's rate card. Cached input is currently unknown-cost rather
than incorrectly applying uncached pricing. Configure other models explicitly:

    CRAFTMAX_LLM_PRICES='{"anthropic:my-model":{"input":3,"output":15}}'

Examples accept LLM_PROVIDER (default openai for api.openai.com, otherwise
openai-compatible) and LLM_BILLING_MODE (default api). Explicit local,
subscription, recorded or scripted billing modes record zero marginal API USD;
they do not mean zero compute/subscription cost. Unknown/unpriced API models
record null USD rather than pretending to be free.

External live adapters preserve `complete(request, {signal, onUsage}) -> JSON`.
Supply trusted `usageMetadata:{component,provider,model,billing_mode}` and call
`onUsage({usage:providerResponse.usage, model:providerResponse.model})` before
parsing/validating the model's output. Streaming adapters can yield
`{type:'usage',usage,model,provider,billing_mode}` with cumulative provider usage
(last usage snapshot wins, not sum-of-snapshots). This is host metadata, never a
reducer event. Legacy adapters still work but record unknown usage until they
report it. The Connector SSE adapter requests include_usage and meters both its
standalone complete wrapper and model-port integration once, not twice.

Required Village invariant: zero, unknown or stale online_players suppresses
ambient inference and cancels/fences any pending turn. New VillageDirector
instances start unknown. The demo polls Minecraft server-list status on MC_HOST /
MC_PORT every 5 seconds with a bounded timeout; failures pause immediately and
counts expire after 15 seconds. The last player's departure can take one polling
interval to observe. This is admission based on server presence, not a claim of
instantaneous server events. Disabled status therefore pauses safely. Returning
players resume scheduling. Click welcomes remain deterministic and use no LLM.
No player identities are retained. Disposable fixtures explicitly supply presence;
Paper verification obtains it from the actual server status endpoint.

Verification (no paid model):

    node --test minds/test/model-usage.test.js minds/village-director/director.test.js driver/test/llm-usage.test.mjs driver/test/village-director.test.mjs

The HTTP mock verifies exact 1,000 prompt / 200 completion / 50 reasoning tokens
and $0.00027 per call, including a resolved snapshot model ID. It is not Paper
proof or real paid-provider billing evidence. Changes to external UI or
untracked live scripts require separate deployment; this source PR does not
retroactively meter already-running code.
