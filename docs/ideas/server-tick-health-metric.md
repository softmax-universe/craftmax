---
status: shipped
priority: low
issue: 143
source: cocraft-coworld-factory plugin/coworld-paper/src/main/java/com/softmax/cocraft/CoworldPaperPlugin.java (TPS/MSPT heartbeat), workspaces/mc-gateway/src/main.rs (/metrics)
created: 2026-12-09
---

# Export server tick health so helper slowness is not confused with server lag

- **Subsystem:** adapter (reference fixture), ops
- **Depends on:** [metrics-and-alerts](metrics-and-alerts.md) (#79)

## Problem / Motivation

When a helper is slow, we can't tell today whether the mind is slow or the
server is lagging. `ops/metrics` covers wire latency, job outcomes and model
time, but not the server's own tick rate. CoCraft's Paper plugin sends a TPS and
MSPT heartbeat every 5 s, and its gateway serves it on `/metrics`.

## Proposed Design

1. The reference adapter reads Paper's TPS (1 m) and average MSPT and sends them
   on the first server tick after each five-second elapsed-time interval. The
   adapter sends `server.health` only after negotiating the capability at hello.
2. The connector exports `craftmax_server_tps` and `craftmax_server_mspt` per
   server, and records the last value in each wire-log line's trace context.
3. Alert rule: `mspt > 50 for 2m` raises *server lagging* and holds the
   *helper slow* alert for that server.

## What Not to Take / Non-Goals

- No Softmax code inside CK's server. The event is optional, and CK may supply
  the numbers its own way.
- No per-chunk or per-entity profiling.

## Evidence & Outcome

Offline reference slice: Java `ServerHealthTest` injects a synthetic Paper API
average of70ms and checks the sampler reports it; `EndpointTest` validates the
advertised capability and sequenced socket event. This is not a real Paper tick
stall/physical performance qualification. `ops/metrics/server-health.test.mjs`
uses actual Connector sockets, private logs and pinned Prometheus rule evaluation
for2m lag, server-local latency suppression and recovery. Real Paper stall
injection is deferred; no live models or production deployment are claimed.

## Acceptance Criteria

- [x] `spec/v0.1` defines an optional `server.health {tps, mspt, at}` event and a capability flag, and the schema tests pass.
- [x] Reference adapter test: with a synthetic tick delay injected, the reported MSPT is above 50.
- [x] `ops/metrics` test: a lagging server fires *server lagging* and suppresses *helper slow* for that server only.
