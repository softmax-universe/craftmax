---
status: shipped
priority: medium
issue: 312
source: CraftMax Flightdeck multi-helper UX audit (FD-1 + FabricRuntime + Paper HelperBodies)
created: 2026-12-11
---

# Flightdeck: Loopback 1-click `[+ Helper]` spawning and body-class picker (`Allay` / `Silicon Golem` / `Villager`)

- **Subsystem:** examples, adapter
- **Depends on:** [2026-12-11-flightdeck-redesign.md](../specs/active/2026-12-11-flightdeck-redesign.md) (`FD-1`, `FD-5`), `golem-body.md` (#37, shipped), `fabric-26-3-adapter.md`
- **Tracking issue:** [#312](https://github.com/softmax-universe/craftmax/issues/312)

## Problem / Motivation

Once `FD-1` unpins the Command Deck from a single `CRAFTMAX_BODY` and exposes `max-helpers-per-owner` on Fabric alongside Paper's `HelperBodies`, Flightdeck can monitor and Target-Lock `1..N` live helpers (`1`–`9` hotkeys). However, **spawning** an additional helper (e.g., adding a 9-stack walking `Silicon Golem` hauler named `Dot` alongside a flying `Allay` builder named `Pip`) still requires typing manual `/helper` server/RCON commands outside the UI.

## Proposed Design

1. **Opt-In Loopback `POST /api/helper/spawn` Route (`examples/aide-command-deck/`):**
   - Guarded by exact loopback `Host`/`Origin`, `Cache-Control: no-store`, and enabled **only** when the local deck has configured RCON / local dev-spawn authority (`hud.mjs` RCON client or adapter admin hook); when unconfigured (e.g. hosted/unprivileged client sidecar), the endpoint returns `403 spawn_unavailable` and the UI hides `[+ Helper]` cleanly.
   - Accepts strictly validated JSON `{kind: "allay" | "golem" | "villager", name?: string}`:
     - Validates `name` against a strict short alphanumeric/ASCII display allowlist (`1..16` chars, passed through `OwnerTextGate` / `sanitize()`, zero raw RCON command interpolation or metacharacters).
     - Enforces `CRAFTMAX_OWNER` online status and checks live roster count against advertised `max_helpers_per_owner` before issuing the parameterized `helper spawn` command for `CRAFTMAX_OWNER`.
2. **Top Bar `[+ Helper]` Body-Class Picker (`FD-5` Roster Extension):**
   - Renders a compact `+ Helper` button at the end of the Top Bar Fleet Roster whenever `spawn_available === true` and `ownerBodies.length < maxHelpersPerOwner`.
   - Clicking opens a 1-step popover with body-class cards (**`Allay · Fly`** for aerial/creative building vs **`Silicon Golem · Walk (9-stack)`** for excavation/hauling, plus **`Villager`** where supported) and an optional short name field (`Dot`, `Bolt`), then waits for the authenticated `body.appeared` / `mc_bodies` stream confirmation before auto-selecting the new `h_...` body (never fabricating a roster pill before adapter confirmation).

## What Not to Take / Non-Goals

- Arbitrary RCON command pass-through from browser requests (strictly enumerated `kind` + character-allowlisted `name` bound to host-pinned `CRAFTMAX_OWNER`).
- Spawning helpers above the server's configured `max-helpers-per-owner` limit or for any player other than `CRAFTMAX_OWNER`.

## Acceptance Criteria

- [x] Security & sidecar tests prove `POST /api/helper/spawn` enforces exact loopback `Host`/`Origin`, rejects non-allowlisted `kind` or shell/RCON metacharacters in `name` (`\n`, `\r`, `;`, quotes, selectors `@a`/`@e`), fails closed when RCON/spawn authority is disabled or `max-helpers-per-owner` is reached, and never leaks RCON credentials in errors or traces.
- [x] UI & integration fixture tests prove `[+ Helper]` hides when `spawn_available` is false or roster is full, and on valid spawn waits for `mc_bodies` stream confirmation before enrolling and Target-Locking the new helper.
- [x] `node --test examples/aide-command-deck/test/*.test.mjs` and `node --test driver/test/send-site-census.test.mjs` pass.


## Implementation

Paper and Fabric expose an opt-in console spawn hook that shares their
player-spawn policy for Allays and Silicon Golems. The picker displays Villager
as unavailable on both adapters because their existing villager commands create
unowned fixtures. The Deck uses the authenticated fleet stream for enrollment
and target locking. [Launcher configuration](../../examples/aide-command-deck/README.md#local-helper-spawning)
