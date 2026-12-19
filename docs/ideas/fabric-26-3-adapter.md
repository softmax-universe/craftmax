---
status: shipped
priority: high
created: 2026-12-07
source: docs/specs/implemented/2026-12-07-fabric-26-3-adapter.md
---

# Fabric 26.3 / Java 25 Server Adapter & Pluggable Host SPI

- **Subsystem:** adapter, driver
- **Spec (shipped):** [2026-12-07-fabric-26-3-adapter.md](../specs/implemented/2026-12-07-fabric-26-3-adapter.md)
- **Depends on:** none

## Problem / Motivation

CraftMax's wire contract (`spec/v0.1/`), connector, minds, and conformance suites are server-agnostic, and `adapter/core/` + `adapter/wire/` already forbid Bukkit/Paper imports, yet CraftMax only builds a Paper 1.21.8 / Java 21 plugin. Studios running Fabric on Minecraft 26.3 and Java 25 need an isolated Gradle 8+9-compatible `adapter/core-lib/` build, a server-side Fabric 26.3 reference adapter with a pluggable Host Integration SPI (for custom claims, moderation, kill switches, and mesh handoff), and a Fabric conformance target in `demo/` + `driver/conformance/`.

## Proposed Design

- **Slice FB-1 (`adapter`):** Add isolated pure-Java `adapter/core-lib/` build (preserving existing `adapter/src/` paths) + `CraftmaxHostSpi` interfaces while keeping Paper 1.21.8 builds 100% backwards-compatible.
- **Slice FB-2 (`adapter`, `driver`):** Add Java 25 support to `demo/jdk.sh` and build `adapter/fabric/` (Gradle 9 + Java 25 + non-remapping `net.fabricmc.fabric-loom` + MC 26.3 + Fabric API) delivering the server-side-only Allay v1 MVP.
- **Slice FB-3 (`adapter`):** Add full-contract parity (Silicon Golem, AI Villagers, Chest Job Menus, Away mode, optional area acts, Fabric protection fixture) and `CraftmaxHostSpi` embedding hooks on Fabric 26.3.
- **Slice FB-4 (`driver`):** Add `demo/fabric-server.sh` (with MC 26.3 test-owner connectivity), `driver/conformance/config.fabric.json`, and a Fabric 26.3 conformance CI job.

## Acceptance Criteria

- [ ] `(cd adapter && ./gradlew --no-daemon check test jar)` remains green and backwards-compatible on Java 21 / Paper 1.21.8.
- [ ] `(cd adapter/fabric && ./gradlew --no-daemon check test jar)` builds `craftmax-fabric-adapter.jar` on Java 25 / MC 26.3 with zero duplicated `core/` or `wire/` code.
- [ ] `demo/fabric-server.sh up` passes the CraftMax Allay MVP conformance suites (`driver/conformance/run.mjs --config conformance/config.fabric.json`) with vanilla Minecraft 26.3 clients.

## Evidence & Outcome

Reconciled 2026-12-16 against main `c3289483c`; offline/CI evidence only, no live-server, physical or cost claim (cost unknown).

- **FB-1** shipped: `adapter/core-lib/`, `adapter/src/main/java/com/softmax/craftmax/adapter/core/CraftmaxHostSpi.java` (PR #50).
- **FB-2** shipped: `adapter/fabric/` Allay MVP and `demo/jdk.sh` Java 25 support (PR #61).
- **FB-3** shipped: full-contract parity, Host SPI wiring and protection fixture (PRs #81, #83).
- **FB-4** shipped: `demo/fabric-server.sh`, `driver/conformance/config.fabric.json`, Fabric CI job `fabric-26-4-smoke` in `.github/workflows/demo.yml` (PR #95).
- The Fabric target later moved from MC 26.3 to 26.4 (PRs #341, #114); the 26.3 wording above is historical.
