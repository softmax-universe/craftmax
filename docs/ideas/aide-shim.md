---
status: shipped
priority: high
issue: 42
source: docs/roadmap.md (M2); docs/launch.md
created: 2026-12-04
---

# Connect CraftMax through AIDE 2 0.6.0

- **Tracking issue:** [#42](https://github.com/softmax-universe/craftmax/issues/42)
- **Milestone:** M2, Connector and runtime ([roadmap](../roadmap.md))
- **Subsystem:** connector
- **Depends on:** [connector-core](connector-core.md), [aide-scale-check](aide-scale-check.md)
- **Stories:** US-OWN-02 ([stories](../stories.md))

## Problem / Motivation

CraftMax needs an app-owned bridge to a generic agent harness without weakening
`spec/v0.1` validation, terminal receipt custody, or adapter-origin kill controls.
The original AIDE 1.0.0 seam is retired after the shipped product migration in
[PR #88](https://github.com/softmax-universe/craftmax/pull/88).

## Proposed Design

Use [`connector/aide2.mjs`](../../connector/aide2.mjs), exclusively speaking
AIDE 2 **0.6.0** (`aide.2`, first-frame authentication, `hello`, `act`, `pull`,
`subscribe`, `unsubscribe`). The [bridge documentation](../../connector/README.md#aide-2-app-bridge)
owns schemas, examples, bounds, verification commands and evidence limitations.
The [product](../../ops/image/PRODUCT.md) uses the same AIDE 2 contract and its
AIDE-neutral authenticated surface session; it does not import the removed shim.

Required invariant: Minecraft/CraftMax guidance comes from CraftMax's own
AIDE 2 `hello` registration (`guide` plus sensor/actuator descriptions and
self-contained schemas) and `coworld-minecraft-api`, never Minecraft-specific
instructions baked into the AIDE v4 harness. The Speaker owns `hello` directly;
`coworld.new` and `registration.changed` are not required or emitted by this
integration (harness PR #15). Capability changes use replacement `hello` catalogs.

## What Not to Take / Non-Goals

No harness modifications, private prompt copies, model/provider selection, action
replay, or changes to the frozen surface-0.1 or Minecraft wire protocols.

## Acceptance Criteria

- [x] AIDE 2 0.6.0 bridge registration/actions/sensors have loopback wire regressions.
- [x] Shipped supervisor/backend/image use AIDE 2 without legacy shim imports (#88).
- [x] Legacy runtime shim, transport and AIDE 1 fixtures are removed; the
  native/WAMR guest remains. The non-AIDE binding, numeric carriage and
  adapter-kill tests went with the Surface 0.1 bridge.

## Evidence & Outcome

The [original captures](../evidence/aide-shim/README.md) and
[transition archive](../evidence/aide-shim/transition/README.md) retain the original
receipts, hashes and measured kill bounds. They describe historical source, not
current AIDE 2 qualification. Reproduce them only at their recorded revisions.
Current AIDE 2/product commands are in the bridge and product documentation above.
The retained [native guest fixture](../../connector/runtime/guest-fixture/README.md)
is independent of AIDE; its Paper test is `connector/runtime/paper.test.mjs` with
optional `CRAFTMAX_RUNTIME_CAPTURE`. No historical capture is relabelled.
