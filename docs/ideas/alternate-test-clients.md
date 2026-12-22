---
status: idea
priority: low
issue: 125
source: cocraft-coworld-factory workspaces/mc-body (Azalea); macromackie-minecraft-lab workspaces/minecraft/azalea-body, workspaces/minecraft/world/package.json (flying-squid 1.12.0)
created: 2026-12-09
---

# Add Azalea as a third test client and Flying Squid as a fast CI server

- **Subsystem:** driver, client-adapter, evals
- **Depends on:** [client-adapter](client-adapter.md); [fabric-26-3-adapter spec](../specs/implemented/2026-12-07-fabric-26-3-adapter.md), which already mentions Azalea

## Problem / Motivation

The test owners and the client adapter both run on Mineflayer, so a Mineflayer
bug can look like an adapter bug. Mineflayer is also slow to support new
protocol versions (26.x). CoCraft and macromackie both have an Azalea (Rust)
body. macromackie also runs Flying Squid, a small Node server that starts in
under a second, for course tests.

## Proposed Design

1. **Azalea owner:** a thin Rust binary with the same scripted-owner commands as
   `driver/src/owner.mjs` (join, chat, walk, look, point). The conformance suite
   can run with `OWNER_CLIENT=azalea`.
2. **Flying Squid lane:** a CI lane that runs pure client-adapter path and
   course tests against Flying Squid in seconds, before the Paper lane.
   Isolated package: `driver/flying-squid`; advisory workflow:
   `.github/workflows/flying-squid.yml` (relevant PRs, merge groups, manual).
   `npm --prefix driver/flying-squid ci --ignore-scripts --no-audit --no-fund
   && npm --prefix driver/flying-squid test`. Reports `flying-squid-path-only`
   evidence. Not part of `regression-gate`.

## What Not to Take / Non-Goals

- Flying Squid is never a fidelity reference. Its physics, drops and redstone
  are wrong, so no score from it counts toward the gate.
- No Azalea helper body yet. Only a test owner.

## Acceptance Criteria

- [ ] `OWNER_CLIENT=azalea npm --prefix driver run conformance -- --suite owner` passes the same tests as Mineflayer.
- [ ] The Flying Squid lane runs the path tests in under 60 s in CI and is not part of `regression-gate`.
