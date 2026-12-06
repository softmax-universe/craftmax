---
status: shipped
priority: high
issue: 29
source: docs/roadmap.md (M1); docs/launch.md
created: 2026-12-04
---

# Put the adapter's limits in hello and enforce them, with a bounded mc.state

- **Tracking issue:** [#29](https://github.com/softmax-universe/craftmax/issues/29)
- **Milestone:** M1, Complete contract and rig ([roadmap](../roadmap.md))
- **Subsystem:** spec, adapter, driver
- **Depends on:** [align-wire-names](align-wire-names.md)
- **Stories:** US-SRV-04 ([stories](../stories.md))
- **Tests it must make pass:** `T-CONF-limits`, `T-FAULT-ratelimit` ([tests](../tests.md))

## Problem / Motivation

At thousands of helpers one busy connection can flood a game server, and an unbounded `mc.state` can flood Softmax. interface.md promises limits in the first reply and a cap on `mc.state`; neither has numbers or a test.

## Proposed Design

- `hello` result `limits` gains `actions_per_s_connection`, `actions_per_s_body`, `state_bytes_max` and `state_per_s_max`.
- An action over a limit is `rejected` / `rate_limited` with `retry_after_ms` in evidence; it is not queued.
- `mc.state` is cut to `state_bytes_max` in a fixed order (drop far `scan` entries first, then `entities`, never `pos`, `inventory`, `owner` or `task`) and marks `truncated: true`.
- The connector reads the limits and paces itself; the driver has a test that it never trips them in normal operation.

## What Not to Take / Non-Goals

- Softmax choosing the server operator's numbers; the reference adapter's defaults are placeholders.

## Evidence & contract details

- Defaults (all configurable on restart): 200 actions/s/connection, 20/body,
  65,536-byte whole UTF-8 state notification, 20 states/s/body. Admission uses
  monotonic rolling seconds, counts all valid new actions, never charges replay,
  and records rate refusals in the normal audit without executing them. Same-socket
  repeated hello cannot reset admission or state publication. State coalescing
  preserves the freshest picture, not every intermediate post-result picture.
- `npm --prefix driver run conformance -- --suite limits`: 3 tests / 3 pass /
  0 fail / 0 skip against isolated Paper. Burst 28 => 20 shown, 8 rate_limited,
  exactly 20 owner-client displays; RCON/client confirm no movement/block effects.
  Real 5,000 light blocks (empty collision shapes, unobstructed rays): state 65528
  bytes <=65536, truncated=true. Paced Paper phase: 60 shown, 0 rate_limited.
- `cd adapter && ./gradlew --no-daemon test`: `StateCapTest` additionally checks
  5,000 synthetic observations, nearest-first truncation and mandatory retention
  at 16 KiB and 2 KiB. `PacedEndpointTest` launches the actual Node Connector over
  a real loopback WebSocket into the actual Java Endpoint/Session/ActionLimits:
  10,000 actions, 100 fixture bodies, 10,000 done, 0 rate_limited, 0 schema violations.
  These are server-agnostic test bodies, not100 Paper helpers or a capacity claim.
  Install driver dependencies first (`npm --prefix driver ci`); this integration
  requires Node22 and adds about 100 seconds to the adapter test suite.
- `npm --prefix driver test`: deterministic 10,000-action/100-body pacer oracle,
  stalled-timer, disconnect, deadline-start and raw-bypass regressions. The pacer
  is opt-in (`pace:true`); raw fault injectors remain available. No automatic retry
  or model/provider decisions. US-SRV-04's separate one-hour production story is
  still deferred; this card's 10,000-action completion contract is exercised here.


## Second endpoint integration (#136)

The transport-only client endpoint enforces the same four limits using shared
`spec/v0.1/reference-limits.json` defaults (also loaded by Java EndpointConfig).
It caches refusals before execution and sends them through the existing afterResult
hook, clones/caps full UTF-8 state, and coalesces newest state per body with
publication-completion cadence and teardown/replacement revocation. This does not
claim a wired Mineflayer/world-policy endpoint or #35 conformance.
`node --test driver/test/client-limits.test.mjs` checks connection/body isolation,
refusal/replay, exact rolling expiry, 5,000-observation byte caps at 64/16/2 KiB,
mandatory retention and live state coalescing/replacement. The client player profile
requires at least 8 KiB (36 maximum-length inventory stacks plus mandatory fields);
incompatible configurations are rejected before listening. Live full-inventory
announcement/replacement regressions ensure ordinary player state cannot fence it. The raw transport
regression has a bounded response await, rather than hanging on a failed hello.

## Acceptance Criteria

- [x] `--suite limits` passes: a burst above the per-body limit is refused with `rate_limited`, and the world shows exactly the accepted actions.
- [x] A scene with 5,000 visible blocks yields an `mc.state` under the byte cap with `truncated: true`.
- [x] The connector's paced client sends 10,000 actions across 100 bodies with zero `rate_limited` results.
