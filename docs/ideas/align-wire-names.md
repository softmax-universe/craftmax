---
status: shipped
priority: high
issue: 23
source: docs/roadmap.md (M0); docs/launch.md
created: 2026-12-04
---

# Rename wire v0.1 and its schemas to the interface's action names

- **Tracking issue:** [#23](https://github.com/softmax-universe/craftmax/issues/23)
- **Milestone:** M0, Reference demo ([roadmap](../roadmap.md))
- **Subsystem:** core_design, spec
- **Depends on:** none
- **Stories:** US-SRV-02, US-DEV-08 ([stories](../stories.md))
- **Tests it must make pass:** `T-SCHEMA-names` ([tests](../tests.md))

## Problem / Motivation

The demo draft and schemas introduced a separate movement, digging and observation vocabulary. `docs/interface.md`, the contract the server operator reads, instead uses coworld-minecraft's names: `mc.goto`, `mc.dig`, `mc.query`, `expectedBlock`, and a `mc.state` carrying visible observations. PR #24 established the schemas from the earlier wire draft, so the names and argument shapes need aligning before later slices build on them.

## Proposed Design

- Align `spec/v0.1/` (ops, examples, `index.json`), wire.md, adapter.md, driver.md and the demo spec to interface.md: `mc.goto {x,y,z|player,r}`, `mc.follow {player,dist,seconds}`, `mc.dig {x,y,z,expectedBlock}`, `mc.place {x,y,z,block,face}`, `mc.query {what}`. Optional fields remain optional per schema.
- Return on-demand observations in the `mc.query` result, not a separate event. Push rich `mc.state` (`pos`, `hp`, `inventory`, `owner`, `near`, `scan`, `entities`, `task`).
- Keep JSON-RPC `id` as the connection-scoped idempotency key: it plays the role of coworld-minecraft's `tag`; no duplicate tag field.
- Check implemented operations against interface.md and each implemented act against coworld-minecraft's `bot/sdk/schema.js`. The demo is a subset, not a claim that M1's container, menu and villager operations already exist.
- **Binding exception:** `mc.reply` alone is a server-only non-act operation, for moderated owner-only chat. It still requires capability advertisement, a result and idempotency. No other non-act exception is permitted.

## What Not to Take / Non-Goals

- Changing interface.md's names to match the earlier demo draft.
- Adding operations the demo doesn't implement yet; container access comes later as `mc.take`, `mc.store`, `mc.view_container` and `mc.pickup`, not a job-level hauling operation.

## Acceptance Criteria

- [x] Legacy operation names are absent from repository-owned files in `docs/`, `spec/`, `adapter/` and `driver/`, including idea history and generated MCP tool names.
- [x] wire.md's "Points to fold back" has no item that contradicts interface.md, and records the `id`/`tag` relationship and the sole `mc.reply` non-act exception.
- [x] `T-SCHEMA-names` checks the implemented subset against interface.md and source acts, with only the explicit owner-only reply exemption; it does not require unimplemented M1 operations.
- [x] `npm --prefix driver test` passes, including updated valid/invalid fixtures, argument shapes, query-result evidence and rich state checks.
- [x] `repopt doctor --run-probes` passes.

## Implementation Notes

Verification: `npm --prefix driver ci && npm --prefix driver test` passes (157 tests, 0 failures); Java 21 `./gradlew --no-daemon test` passes (155 tests after integration with the wire endpoint slice); `repopt doctor . --run-probes` passes (87 checks). Repository-owned sources have no obsolete names; raw recursive grep after npm installation also traverses ignored third-party `node_modules` Minecraft protocol/sound names, which are not wire operations and are not edited. The pinned act list records SHA `5effc0c6668f554775ab3b50255d4ef414305e9a`, including imported skill kinds. Partner-doc clarifications are recorded on [#23](https://github.com/softmax-universe/craftmax/issues/23#issuecomment-7407150829). Later reference-demo slices and the server operator's adapter remain unimplemented.
