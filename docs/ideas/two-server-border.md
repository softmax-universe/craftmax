---
status: shipped
priority: medium
issue: 32
source: docs/roadmap.md (M1); docs/launch.md
created: 2026-12-04
---

# Run two reference adapters behind a proxy and test a helper crossing the border mid-job

- **Tracking issue:** [#32](https://github.com/softmax-universe/craftmax/issues/32)
- **Milestone:** M1, Complete contract and rig ([roadmap](../roadmap.md))
- **Subsystem:** adapter, driver
- **Depends on:** [container-ops](container-ops.md)
- **Stories:** US-OWN-25, US-SRV-08 ([stories](../stories.md))
- **Tests it must make pass:** `T-CONF-border` ([tests](../tests.md))

## Problem / Motivation

The server operator's world is a mesh and a plot can straddle two servers. `body.departed`, `body.arrived`, `not_here` and `crossing` are specified but never exercised, and the connector's routing by helper ID depends on them.

## Proposed Design

- `demo/server.sh up --mesh` starts two Paper servers behind Velocity (reuse coworld-minecraft's `server/local.sh`), each with the adapter, a shared helper registry file and a claim that spans the border at x = 0.
- Crossing: the old adapter cancels the task (`cancelled` / `crossing`), sends `body.departed {server}`, removes the mob; the new adapter spawns it with the same helper ID and inventory and sends `body.arrived`.
- Stand-in only: the server operator's real mesh moves the mob; ours respawns it. The wire behaviour is what is tested.
- The driver holds one connection per server and a routing table keyed by helper ID.

## What Not to Take / Non-Goals

- Modelling the server operator's mesh internals.
- Player handoff beyond what Velocity does.

## Acceptance Criteria

- [x] `--suite border` passes: a `mc.goto` across the border ends `cancelled` / `crossing`, the next task on the new server succeeds, an action to the old server is `not_here`.
- [x] The helper's ID, name, owner and held items are identical on both sides.
- [x] A haul job that crosses the border four times conserves items.
## Evidence & Outcome

`JAVA_TOOL_OPTIONS=-XX:ActiveProcessorCount=2 PAPER_XMX=1G npm --prefix driver run conformance -- --suite border`
passes **7 tests / 7 pass / 0 fail / 0 cancelled / 0 skipped** against two real
Paper 1.21.8 adapters and pinned Velocity 3.5.1-615. The same owner connection
switches backends through the proxy. The suite proves all three boxes above:
four cancellation/departure/arrival cycles, fresh destination tasks, stale
read/write refusals, cached old-terminal replay, stable ID/name/owner and held
stack, and **16/16 dirt delivered** with no drops or duplicate bodies. Empty-hand
returns are covered: Paper refuses to serialize an empty ItemStack, so custody
uses an explicit empty-hand sentinel rather than calling that API.

Additional executed checks: `npm --prefix driver test` **669/669**;
`JAVA_HOME="$(demo/jdk.sh home)" JAVA_TOOL_OPTIONS=-XX:ActiveProcessorCount=2`
then `(cd adapter && ./gradlew --no-daemon --max-workers=2 test check)`
**BUILD SUCCESSFUL; 399 tests, 0 failures/errors/skips**; standalone
`--suite bodies --suite movement --suite containers` **47/47**, no failures or
skips; `PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes --quiz`
**PASS — 94 checks**. Commands and failure history are preserved in
[`two-server-border.json`](../evidence/two-server-border.json).

See [`demo/mesh.md`](../../demo/mesh.md) for required custody invariants versus
the suggested single-host mechanism. This is the reference respawn stand-in,
not server entity/player migration, crash recovery, automatic discovery/draining,
production credentials, or full US-SRV-08 acceptance. No provider/model chosen.
