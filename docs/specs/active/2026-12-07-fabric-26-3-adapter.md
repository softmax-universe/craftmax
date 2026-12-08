# Fabric Server Adapter for Minecraft 26.3 & Java 25

- **Status:** active
- **Created:** 2026-12-07
- **Idea doc:** [docs/ideas/fabric-26-3-adapter.md](../../ideas/fabric-26-3-adapter.md)
- **Subsystems:** `adapter`, `driver`
- **Milestone:** `M1` (Complete Contract, Adapters & Conformance Rig)

## 1. Problem & Measurable Target

CraftMax's wire contract ([spec/v0.1/](../../../spec/v0.1/)), connector, minds, and conformance kit (`demo/kit.sh`) are already server- and version-agnostic, and `adapter/core/` (1,377 LOC) plus `adapter/wire/` (1,055 LOC) already enforce zero Bukkit/Paper/Minecraft imports via `coreHasNoBukkit` in [adapter/build.gradle](../../../adapter/build.gradle).

However, CraftMax currently only ships a **Paper 1.21.8 / Java 21** reference adapter (`adapter/paper/`, Gradle 8.14.3). Studios running **Fabric on Minecraft 26.3 and Java 25** (where Mojang ships unobfuscated server bytecode and Fabric uses Gradle 9 + non-remapping `net.fabricmc.fabric-loom`) have no reusable `adapter-core` library, no Fabric 26.3 reference mod, no pluggable host-integration SPI for wiring custom claims/moderation/economy/mesh hooks, and no Fabric conformance target in `demo/`.

**Measurable targets:**
1. `adapter/core/` + `adapter/wire/` build as a standalone, platform-free Java 21+ library (`adapter-core`) with zero regressions to the existing Paper 1.21.8 build (`(cd adapter && ./gradlew --no-daemon test jar)` continues to emit `adapter/build/libs/craftmax-adapter.jar` and pass all existing Paper suites).
2. A server-side-only Fabric mod (`adapter/fabric/`, Gradle 9 + Java 25 + `net.fabricmc.fabric-loom` + Minecraft 26.3 + Fabric Loader/API) consumes `adapter-core` with zero duplicated wire/core logic and builds cleanly into `adapter/fabric/build/libs/craftmax-fabric-adapter.jar`.
3. A disposable Fabric 26.3 server launched by `demo/fabric-server.sh up` passes the CraftMax conformance kit (`demo/kit.sh`) on the Allay v1 MVP contract (and subsequently full-contract parity: Golem, Villagers, Menus, Away, Optional acts) with vanilla Minecraft 26.3 clients (zero client mods required).
4. A small, documented Java **Host Integration SPI** (`CraftmaxHostSpi`) lets any Fabric studio embed or extend the adapter with its own plot claims, moderation filter, kill switch, age-class resolver, and mesh handoff without forking `adapter/core/` or `adapter/wire/`.

## 2. Black-Box Behavioral Contract & Edge Cases

### Shared Core & Wire Library (`adapter-core`)
- **Zero platform coupling:** `core/` and `wire/` remain strictly free of `org.bukkit`, `io.papermc`, `net.kyori`, `net.minecraft`, and `net.fabricmc` imports (enforced by Gradle check).
- **Java 21 bytecode compatibility:** `adapter-core` compiles with `--release 21` so both Java 21 (Paper 1.21.8) and Java 25 (Fabric 26.3) hosts consume the exact same artifact without duplication.
- **Paper backwards compatibility:** Existing `adapter/gradlew` commands, artifact path (`adapter/build/libs/craftmax-adapter.jar`), `craftmax-protection-fixture.jar`, and `demo/server.sh` remain untouched in behavior.

### Fabric 26.3 / Java 25 Server Mod (`adapter/fabric/`)
- **Server-side only (`"environment": "server"` in `fabric.mod.json`):** Vanilla Minecraft 26.3 Java clients connect with zero client mods and zero required resource packs.
- **Toolchain isolation:** `adapter/fabric/` uses its own Gradle 9 wrapper (`adapter/fabric/gradlew`), Java 25 (`demo/jdk.sh --major 25`), and non-remapping `net.fabricmc.fabric-loom` against unobfuscated Minecraft `26.3` + `fabric-loader` + `fabric-api`. It consumes `adapter-core` directly (via Gradle composite build / shared source dependency) and bundles/relocates `Java-WebSocket`, `json-schema-validator`, Jackson, and SnakeYAML so it never conflicts with other Fabric mods on the server classpath.
- **Wire contract fidelity (`spec/v0.1/`):**
  - Serves authenticated WebSocket / WSS / TLS endpoints identical to the Paper reference adapter (token file or mTLS).
  - Enforces all safety invariants server-side: `[AI]` name tags, owner-only replies, mandatory moderation hook, persisted kill switch (`/helper kill <name|all>` / `release`), staged rollout (`/helper open ...`), per-player data class (`minor` default / `adult`), disconnect cancellation without replay, and `actions.jsonl` audit log.
  - All world mutations and entity ticks execute strictly on the Minecraft server thread (`MinecraftServer#execute`); WebSocket I/O stays off-thread.
- **Allay v1 MVP scope (Slice FB-2):**
  - Brigadier `/helper` command tree (`claim`, `spawn`, `dismiss`, `status`, `away`, `open`, `class`, `kill`, `release`, `help`) with permission checks.
  - Vanilla `Allay` helper body with vanilla item pickup/following/note-block delivery/duplication disabled.
  - Required wire ops: `mc.goto`, `mc.follow`, `mc.stop`, `mc.dig`, `mc.place`, `mc.take`, `mc.store`, `mc.view_container`, `mc.query`, `mc.reply`.
  - Events: `body.appeared`, `body.gone`, `mc.state`, `mc.heard`, `mc.stuck`.
- **Full-contract parity & Host SPI (Slice FB-3):**
  - `CraftmaxHostSpi` (service-loader or programmatic registration) allowing a host server's own Fabric mod to override `ClaimPolicy`, `Moderator`, `AgeClassProvider`, `KillSwitchListener`, and `MeshBridge` while inheriting the full wire server, schema validator, rate limiter, and action runner.
  - Walking Silicon Golem body (vanilla quartz `Display.BlockDisplay` rig + half-size `scale` fallback) + ground navigation, AI Villagers (`villager.*`), Chest Job Menus (`menu.open` with adapter-owned Stop in slot 26), Away mode (`AwayWork`), and disabled-by-default optional area acts (`mc.collect`, `mc.clear_area`, `mc.fill_area`, `mc.blueprint`).
- **Edge cases & refusal paths:**
  - Unclaimed or out-of-claim block/container targets fail closed (`not_in_claim`) before mutating world state.
  - Disconnected client or killed helper cancels active tasks immediately with no uncertain replay.
  - Missing Java 25 on host fails fast in `demo/jdk.sh --major 25` with a checksum-verified Temurin 25 download or clear error.

### Non-Goals
- No client-side Fabric mod or custom protocol packets.
- No Mineflayer (`client-adapter/`) upgrade to MC 26.3 (server-side adapters do not depend on Mineflayer).
- No changes to the `spec/v0.1/` wire protocol schema.
- No bundled LLM runtime or host-server production deployment scripts.

## 3. Executable Acceptance / Blind-Check Command

```sh
# 1. Paper 1.21.8 / Java 21 remains 100% green and backwards-compatible
export JAVA_HOME="$(demo/jdk.sh home)"
(cd adapter && ./gradlew --no-daemon check test jar)

# 2. Fabric 26.3 / Java 25 compiles, passes unit tests, and produces server mod jar
export JAVA_HOME="$(demo/jdk.sh --major 25 home)"
(cd adapter/fabric && ./gradlew --no-daemon check test jar)

# 3. Live disposable Fabric 26.3 server passes CraftMax conformance kit
demo/fabric-server.sh up
eval "$(demo/fabric-server.sh env)"
npm --prefix driver run conformance -- --config conformance/config.demo.json --suite wire --suite allay
demo/fabric-server.sh down
```

## 4. Subsystem Touch-Set

- **`adapter`** (`adapter/build.gradle`, `adapter/settings.gradle`, `adapter/core/`, `adapter/fabric/`): Shared `adapter-core` extraction, `CraftmaxHostSpi`, and Fabric 26.3 / Java 25 mod implementation + unit tests.
- **`driver`** (`demo/jdk.sh`, `demo/fabric-server.sh`, `demo/kit.sh`, `.github/workflows/demo.yml`): Java 25 JDK bootstrap, disposable Fabric 26.3 server launcher, conformance kit `--target fabric` support, and CI smoke job.

## 5. Decomposition Slices

| Slice | Subsystem | Depends On | Scope & Acceptance |
| --- | --- | --- | --- |
| **FB-1** | `adapter` | none | Extract `core/` + `wire/` into reusable `adapter-core` library module (Java 21 bytecode, `coreHasNoBukkit` enforced, zero Bukkit/MC/Fabric imports) + `CraftmaxHostSpi` hook interfaces, keeping `(cd adapter && ./gradlew --no-daemon test jar)` and `craftmax-adapter.jar` 100% backwards-compatible for Paper 1.21.8. |
| **FB-2** | `adapter`, `driver` | **FB-1** | Add `--major 25` support to `demo/jdk.sh` (pinned Temurin 25 checksums) and scaffold `adapter/fabric/` (Gradle 9 + Java 25 + `net.fabricmc.fabric-loom` + MC 26.3 + Fabric Loader/API) implementing the server-side-only **Allay v1 MVP** (`BodyPort`, `BlockWork.Port`, `ContainerWork.Port`, Brigadier `/helper` commands, chat/tick/disconnect hooks, shaded/relocated `adapter-core` deps) with unit tests passing `(cd adapter/fabric && ./gradlew --no-daemon check test jar)`. |
| **FB-3** | `adapter` | **FB-2** | Add **Fabric 26.3 full-contract parity & Host Integration SPI**: wire `CraftmaxHostSpi` (pluggable claims, moderation, age-class, kill switch, mesh hooks), Silicon Golem body (`Display.BlockDisplay` + half-size fallback + ground navigation), AI Villagers (`villager.*`), Chest Job Menus (`menu.open`), Away mode, and disabled-by-default optional area acts (`collect`/`clear_area`/`fill_area`/`blueprint`). |
| **FB-4** | `driver` | **FB-2** | Add `demo/fabric-server.sh` (disposable Fabric 26.3 + Java 25 server launcher with pinned Fabric installer/API checksums), `--target fabric` support in `demo/kit.sh`, and a `fabric-26-3-smoke` CI workflow job running the conformance kit against a real Fabric 26.3 server (expanded to full parity suites once FB-3 lands). |
