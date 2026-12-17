---
status: idea
priority: medium
issue: 135
source: cocraft-coworld-factory .contracts/coworld-mcp-fencing/CONTRACT.md; vendor/softmax/coworld-sdk/src/mcp.rs, src/mcp/wire.rs, tests/mcp.rs; workspaces/mc-mcp/src/lib.rs, manual.md; workspaces/mc-body/src/events.rs (wait_for_event sinceSeq)
created: 2026-12-09
---

# Fence, de-duplicate and document the CraftMax MCP server

- **Subsystem:** driver
- **Depends on:** none. Related: [connector-security-adr](connector-security-adr.md), [mesh-and-credentials](mesh-and-credentials.md), [traces-export-and-browser-replay](traces-export-and-browser-replay.md)

## Problem / Motivation

`driver/bin/craftmax-mcp.mjs` is stdio only: one client, one process, one adapter connection. A second adapter connection replaces the first (AGENTS.md), so a restarted or duplicated MCP client silently takes over the helpers, and the old one's in-flight `mc_*` calls race the new one's. A tool call retried after a lost response runs twice: two digs, two stores. The model also has no stable manual or state resource. It learns the world only from tool descriptions and by polling `helpers` and `events`. CoCraft's CoWorld MCP fixes these at the protocol edge. A `cwc_` bearer per cogent. A monotonic `X-Coworld-Generation`: a stale generation gets `409 stale_generation` and the newer client wins explicitly. `X-Coworld-Operation-Id` idempotency, falling back to the JSON-RPC `id`, so a retry returns the first result. `minecraft://manual` and `minecraft://state` resources. And `wait_for_event({sinceSeq})` on a lossless cursor, which CraftMax's `events {cursor, wait_s}` already matches.

## Proposed Design

- **Streamable HTTP transport (opt-in, loopback by default):** `craftmax-mcp --http 127.0.0.1:<port>` beside stdio. Bearer from a token file (the same handling as the adapter token: never logged). Non-loopback binds refuse to start without TLS or a tailnet address.
- **Generation fence:** the server keeps the highest generation it has admitted. A request with a lower one gets 409 `stale_generation` and does no wire call. A higher one cancels the old holder's in-flight actions through the existing `mc.stop` admit path (`#stopBody` already checks physical generation). On stdio the generation is fixed per process, so behaviour doesn't change.
- **Idempotency:** effectful tool calls take an operation ID (header, `_meta.operation_id`, or the JSON-RPC `id`). The wire action `id` becomes a stable hash of (generation, operation ID). A repeat within the retention window returns the stored result and sends nothing. A repeat with different arguments is refused `operation_conflict`.
- **Resources:** `craftmax://manual` is generated from the op schemas plus a short howto, so it can't drift from `tools/list`. `craftmax://state` returns `helpers` plus the last `mc.state` per body. A per-body URI is optional.
- **Spec:** `spec/v0.1/mcp/` documents headers, error codes and resource URIs, so other hosts (the coglet skill pack, AIDE) can rely on them.

## What Not to Take / Non-Goals

- CoCraft's `minecraft://` URI scheme and tool vocabulary (`see`, `walk toward`). CraftMax tools stay projections of `spec/v0.1/ops` (`driver/src/mcp.mjs`).
- Public, non-loopback exposure via Cloudflare tunnels; portal OAuth and cookies.
- Changing the adapter's single-connection rule. The fence makes takeover explicit; it doesn't allow two writers.

## Acceptance Criteria

- [ ] `node --test driver/test/mcp-http.test.mjs` against a stand-in adapter: no bearer → 401; generation 2 admitted, then generation 1 → 409 `stale_generation` with zero wire frames.
- [ ] Same test: one `mc_dig` sent twice with the same operation ID yields one wire `mc.dig` and two identical results. The same ID with different args → `operation_conflict`.
- [ ] Paper takeover test (`demo/server.sh up`): client A starts a long `mc_goto`; client B connects with a higher generation; A's action ends `cancelled`; B's `mc_goto` completes. RCON shows one final position.
- [x] `resources/read craftmax://manual` lists exactly the tool names `tools/list` returns (unit test). `craftmax://state` matches `helpers` output.
- [ ] Existing stdio tests (`npm --prefix driver test`) pass unchanged.

## Resource subset (MR-1)

The [frozen routed spec](../specs/implemented/2026-12-10-mcp-readonly-resources.md)
implements only read-only stdio manual/state resources. Manual JSON reuses the
current model-facing tool list; state JSON reuses the guarded helpers projection.
`driver/test/mcp-resources.test.mjs` checks SDK discovery/read, exact tool/schema
parity, lifecycle/privacy and zero action/query/pull/reconnect effects. In-memory
checks do not prove Paper execution or model quality. HTTP, generation fencing,
idempotency and takeover remain unchecked; this does not ship the whole idea or
close issue #135.
