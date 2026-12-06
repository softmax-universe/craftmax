---
status: shipped
priority: low
issue: 37
source: docs/roadmap.md (M7); docs/launch.md
created: 2026-12-04
---

# Add a walking golem body to the reference adapter

- **Tracking issue:** [#37](https://github.com/softmax-universe/craftmax/issues/37)
- **Milestone:** M7, Silicon golem ([roadmap](../roadmap.md))
- **Subsystem:** adapter, driver
- **Depends on:** [container-ops](container-ops.md), [two-server-border](two-server-border.md)
- **Stories:** US-GOL-01 ([stories](../stories.md))
- **Tests it must make pass:** `T-CONF-golem` ([tests](../tests.md))

## Problem / Motivation

The silicon golem is the third helper. It walks, digs its way through terrain, carries more than one stack and may be hurt. The reference adapter only has a flying allay.

## Proposed Design

- An iron-golem-based body with `moves: walk`, a 9-slot inventory, the [AI] tag and the same rule checks.
- `mc.goto` for a walker: ground pathfinding that may place steps and dig, bounded by the claim. Start with Paper's pathfinder; record where it falls short.
- Capabilities distinguish the two bodies; no operation is golem-only on the wire.

## What Not to Take / Non-Goals

- The golem's display-entity look; that is the server operator's art.
- Fighting.

## Acceptance Criteria

- [x] `--suite golem` passes movement, blocks and containers for the walker.
- [x] A golem climbs out of a 3-deep pit it dug, inside the claim, without leaving a block outside it changed.

## Evidence & Outcome

`npm --prefix driver run conformance -- --suite golem`: 4 tests, 4 pass,
0 fail/cancel/skip (65990.948278 ms), against real Paper 1.21.8. After main
integration and protection-event review repair, `--suite golem --suite containers`
passes 43/43 (169584.888742 ms), including all five golem checks. The added test
vetoes reserve stone while allowing held dirt and fences detached reserve mutations.
The suite checks
supported walking (unsupported air target times out), stop, nine distinct stacks
(576 items), reserve-slot placement/store and foreign-container refusal, plus a
real Paper restart preserving identity/kind/inventory. Every wire reply is schema
validated; owner-client entity/block/equipment packets and RCON are independent views.

The golem excavates 27 dirt blocks in a 3-wide, 3-deep pit, settles down three
levels, excavates 18 more to make wide supported ramp treads and walks from Y75
to Y78. All 45 dirt remain in its inventory/equipment; the four exterior perimeter
strips compare unchanged against pre-job server snapshots. Foreign digging is
refused. RCON only supplies intact terrain and the initial body position: all
excavation and escape use ordinary mc.dig/mc.goto, not operator edits.

Paper's pathfinder supplies a first candidate route but does not dig/place terrain.
The reference fallback is a bounded, collision-swept, supported cardinal ground
route, with one-block elevation steps, not allay flight. Terrain preparation is an
explicit series of ordinary mc.dig/mc.place actions subject to the existing claim,
reach, timing, inventory and protection gates; goto does not silently terraform.
Unaware mobs do not fall via vanilla travel: a downward-only collision sweep
settles the reference walker after excavation. This is a test fixture, not the server operator
pathfinding or art, and not the skills/teamwork item #63 or saved worlds #40.
