# Opt-in loopback MCP HTTP

Stdio remains the default and is unchanged. HTTP is an alternative transport,
not a second adapter writer. Run one MCP process per adapter:

    node driver/bin/craftmax-mcp.mjs --http 127.0.0.1:8787 --token-file /private/mcp-token

Use a separate private token file containing 32–256 ASCII letters, digits, `_`
or `-`. Generate the token locally, restrict the file to its owner, and never put
the token in argv, URLs, logs or source control. Adapter configuration still uses
`MC_HOST`, `ADAPTER_PORT` and `ADAPTER_TOKEN_FILE`. Literal `127.0.0.1` and `[::1]`
are the only binds. No public bind, tunnels, cookies, browser Origins or CORS.

All requests POST to `/mcp`, using the official installed MCP SDK's stateless
Streamable HTTP JSON response mode. GET/SSE resumability is not supported.
Initialize and discover tools/resources normally with the SDK client. Every
POST, including initialization, discovery, notifications and errors, requires:

- `Authorization: Bearer <file contents>`
- `X-Craftmax-Generation: <positive safe integer>`
- The exact loopback Host authority, including the listening port; no Origin.

## Generation and operation contract

Generation increases monotonically within this process. A lower generation is
HTTP 409 `stale_generation` with no adapter action. A higher generation publishes
the new fence synchronously, revokes old admission, and waits for confirmed
physical Stop of old active/uncertain work before admitting new actions.
Unconfirmed Stop permanently closes HTTP action admission. It does not imply
rollback of effects already applied. The adapter remains the final authority for
owner, claim, inventory, text safety, physical generation and policy.

For schema action tools, choose a positive safe integer operation ID in strictly
increasing order within each generation. Set `X-Craftmax-Operation-Id`, or
`params._meta.operation_id`, or use the numeric JSON-RPC request ID fallback.
When both header and metadata are provided they must agree. Retries must preserve
the tool and exact arguments (including body/deadline omission versus explicit
values). Same ID/arguments shares the first outcome, including concurrent calls;
changed arguments return a tool error `operation_conflict`. IDs never become
eligible for dispatch again after eviction: missing IDs at/below the high-water
mark return `operation_outcome_unknown`. IDs are logical only; actual wire IDs
remain host-issued and unpredictable.

The default cache holds 256 operations, each result limited to 64 KiB, and at most
32 request-ID aliases per operation. Only settled known operations without live
controller custody can be evicted. Saturation returns `operation_capacity`.
Uncertain, cancelled, replaced-body and oversized-result outcomes fail closed;
never retry them under a fresh ID as a recovery strategy. Follow acknowledgements
retain Stop custody until confirmed cancellation, replacement or shutdown. A
confirmed cancellation releases custody only for a settled, known operation;
its cancelled-ID tombstone remains until safe eviction, after which the numeric
high-water fence still refuses replay. Pending/unknown outcomes retain their
fences even when Stop is confirmed. Cancellation notifications
route through the current generation across SDK per-POST transports; loss of an
active response also requests Stop. Cancellation can affect other work on the
same body because physical Stop is body-scoped.

This is bounded in-memory duplicate handling, not durable deduplication. Restart
loses both generation and operation history. Do not infer cross-process once-only
execution or replay uncertain effects after restart. Stop/reconcile world state
through the existing owner workflow before issuing genuinely new work.

`helpers`, `events` and the existing `craftmax://manual` / `craftmax://state`
resources are read-only projections and do not consume operation IDs. They grant
no action authority. The manual resource reflects schemas, not this HTTP policy.

Verification: `node --test driver/test/mcp-http*.test.mjs` exercises real SDK HTTP
and a stand-in WebSocket adapter with the production AgentSession/Connector.
This is not Paper world geometry, live-model or multi-process recovery proof.
Existing stdio tests remain in `npm --prefix driver test`.
