---
status: shipped
closed_at: "2026-12-16T20:11:56+00:00"
actuals:
  slices: 1
  runs: 1
  judge_revisions: 0
  lead_time_minutes: 0.0
  cost_ratio_vs_p50: null
evidence_hashes: {}
evidence_commit: c3289483cb12469cab85b2fa2e9ebfb5b90f2175
previous_spec_paths: [docs/specs/active/2026-12-07-fabric-26-3-adapter.md]
---

# Fabric Server Adapter for Minecraft 26.3 & Java 25

- **Status:** shipped
- **Created:** 2026-12-07
- **Idea doc:** [docs/ideas/fabric-26-3-adapter.md](../../ideas/fabric-26-3-adapter.md)
- **Subsystems:** `adapter`, `driver`
- **Milestone:** `M1` (Complete Contract, Adapters & Conformance Rig)

## 1. Problem & Measurable Target

CraftMax's wire contract ([spec/v0.1/](../../../spec/v0.1/)), connector, minds, and conformance suites (`driver/conformance/`) are server- and version-agnostic, and `adapter/core/` (1,377 LOC) plus `adapter/wire/` (1,055 LOC) already enforce zero Bukkit/Paper/Minecraft imports via `coreHasNoBukkit` in [adapter/build.gradle](../../../adapter/build.gradle).

However, CraftMax currently only ships a **Paper 1.21.8 / Java 21** reference adapter (`adapter/paper/`, Gradle 8.14.3). Studios running **Fabric on Minecraft 26.3 and Java 25** (where Mojang ships unobfuscated server bytecode and Fabric uses Gradle 9 + non-remapping `net.fabricmc.fabric-loom`) have no reusable `adapter-core` build, no Fabric 26.3 reference mod, no pluggable host-integration SPI for wiring custom claims/moderation/economy/mesh hooks, and no Fabric conformance fixture in `demo/` + `driver/conformance/`.

**Measurable targets:**
1. `adapter/core/` + `adapter/wire/` remain at their existing `adapter/src/main/java/com/softmax/craftmax/adapter/{core,wire}` paths (preserving all existing Dockerfiles, evals, and `.repopt/repo-loop.yaml` probes) and build as an isolated, pure-Java `--release 21` library (`adapter/core-lib/`, free of `paper-api` and Gradle 8-only `shadow` plugins) consumable by both Gradle 8.14.3 (`adapter/`) and Gradle 9 (`adapter/fabric/`), with zero regressions to `(cd adapter && ./gradlew --no-daemon check test jar)`.
2. A server-side-only Fabric mod (`adapter/fabric/`, Gradle 9 + Java 25 + `net.fabricmc.fabric-loom` + Minecraft 26.3 + Fabric Loader/API) consumes `adapter/core-lib/` with zero duplicated wire/core logic and builds cleanly into `adapter/fabric/build/libs/craftmax-fabric-adapter.jar`.
3. A disposable Fabric 26.3 server launched by `demo/fabric-server.sh up` passes the CraftMax conformance suites (`driver/conformance/run.mjs --config driver/conformance/config.fabric.json`) for the Allay v1 MVP (`connection`, `bodies`, `results`, `movement`, `blocks`, `sight`, `talk`, `kill`, `reconnect`, `containers`, `pointing`, `limits`, `opening`), and subsequently full-contract parity (Golem, Villagers, Menus, Away, Optional acts), with vanilla Minecraft 26.3 clients (zero client mods required).
4. A small, documented Java **Host Integration SPI** (`CraftmaxHostSpi`) lets any Fabric studio embed or extend the adapter with its own plot claims, moderation filter, kill switch, age-class resolver, and mesh handoff without forking `adapter/core/` or `adapter/wire/`.

## 2. Black-Box Behavioral Contract & Edge Cases

### Shared Core & Wire Library (`adapter/core-lib/`)
- **Path preservation & Gradle 8/9 isolation:** Keep `core/` and `wire/` Java sources in `adapter/src/main/java/com/softmax/craftmax/adapter/{core,wire}` (and unit tests in `adapter/src/test/`) so `demo/kit-selftest.Dockerfile`, `evals/stories/d1-evidence.mjs`, and `.repopt/repo-loop.yaml` require zero path changes. Add an isolated pure-Java Gradle build (`adapter/core-lib/build.gradle` + `settings.gradle`) that points its `sourceSets.main.java` at `../src/main/java` filtered to `core/**` and `wire/**` (plus the `spec/v0.1` manifest) with zero `paper-api` or `com.gradleup.shadow` dependencies, so Gradle 9 (`adapter/fabric/`) can `includeBuild("../core-lib")` cleanly without evaluating Gradle 8-only plugins.
- **Zero platform coupling:** `core/` and `wire/` remain strictly free of `org.bukkit`, `io.papermc`, `net.kyori`, `net.minecraft`, and `net.fabricmc` imports (enforced by `coreHasNoBukkit` in both `adapter/` and `adapter/core-lib/`).
- **Java 21 bytecode compatibility:** `adapter/core-lib/` compiles with `--release 21` so both Java 21 (Paper 1.21.8) and Java 25 (Fabric 26.3) hosts consume the exact same compiled classes.
- **Paper backwards compatibility:** Existing `adapter/gradlew` commands, artifact path (`adapter/build/libs/craftmax-adapter.jar`), `craftmax-protection-fixture.jar`, and `demo/server.sh` remain untouched in behavior.

### Fabric 26.3 / Java 25 Server Mod (`adapter/fabric/`)
- **Server-side only (`"environment": "server"` in `fabric.mod.json`):** Vanilla Minecraft 26.3 Java clients connect with zero client mods and zero required resource packs.
- **Toolchain isolation:** `adapter/fabric/` uses its own Gradle 9 wrapper (`adapter/fabric/gradlew`), Java 25 (`demo/jdk.sh --major 25`), and non-remapping `net.fabricmc.fabric-loom` against unobfuscated Minecraft `26.3` + `fabric-loader` + `fabric-api`. It consumes `adapter/core-lib/` via `includeBuild("../core-lib")` and bundles/relocates `Java-WebSocket`, `json-schema-validator`, Jackson, and SnakeYAML so it never conflicts with other Fabric mods on the server classpath.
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
- **Conformance fixture & MC 26.3 test owner connectivity (Slice FB-4):**
  - `driver/src/owner.mjs` currently connects with Mineflayer `4.39.0` pinned to `1.21.8`, which a vanilla MC 26.3 server rejects at login.
  - `demo/fabric-server.sh` bridges test-owner login cleanly without modifying `client-adapter/` by either (a) running a pinned local protocol-translation proxy (e.g. ViaProxy / ViaBackwards) in front of the disposable Fabric 26.3 loopback server for the 1.21.8 Mineflayer test owner, or (b) adding an opt-in MC 26.3 owner-client backend in `driver/src/owner.mjs` (such as an Azalea-based harness). Real players still connect directly to Fabric 26.3 with vanilla 26.3 clients.
  - `driver/conformance/config.fabric.json` points `audit_log` to Fabric's `actions.jsonl` and `restart` to `["bash", "demo/fabric-server.sh", ...]`, and `adapter/fabric/` provides a disposable Fabric protection-fixture mod for the `containers` suite.
- **Edge cases & refusal paths:**
  - Unclaimed or out-of-claim block/container targets fail closed (`not_in_claim`) before mutating world state.
  - Disconnected client or killed helper cancels active tasks immediately with no uncertain replay.
  - Missing Java 25 on host fails fast in `demo/jdk.sh --major 25` with a checksum-verified Temurin 25 download or clear error.

### Non-Goals
- No client-side Fabric mod or custom protocol packets.
- No `client-adapter/` (Mineflayer bot-body bridge) port to MC 26.3; server-side adapters do not depend on `client-adapter/`.
- No changes to the `spec/v0.1/` wire protocol schema.
- No bundled LLM runtime or host-server production deployment scripts.

## 3. Executable Acceptance / Blind-Check Command

```sh
# 1. Paper 1.21.8 / Java 21 remains 100% green and backwards-compatible
export JAVA_HOME="$(demo/jdk.sh home)"
(cd adapter && ./gradlew --no-daemon check test jar)

# 2. Isolated pure-Java adapter-core builds cleanly on Java 25 + Gradle 9, and Fabric 26.3 mod passes tests
export JAVA_HOME="$(demo/jdk.sh --major 25 home)"
(cd adapter/fabric && ./gradlew --no-daemon check test jar)

# 3. Live disposable Fabric 26.3 server passes CraftMax Allay MVP conformance suites
demo/fabric-server.sh up
eval "$(demo/fabric-server.sh env)"
npm --prefix driver run conformance -- \
  --config conformance/config.fabric.json \
  --suite connection --suite bodies --suite results \
  --suite movement --suite blocks --suite sight \
  --suite talk --suite kill --suite reconnect \
  --suite containers --suite pointing --suite limits --suite opening
demo/fabric-server.sh down
```

## 4. Subsystem Touch-Set

- **`adapter`** (`adapter/core-lib/`, `adapter/src/main/java/com/softmax/craftmax/adapter/core/`, `adapter/fabric/`): Isolated Gradle 8+9-compatible `adapter/core-lib/` build, `CraftmaxHostSpi`, Fabric 26.3 / Java 25 mod implementation, Fabric protection fixture, and unit tests.
- **`driver`** (`demo/jdk.sh`, `demo/fabric-server.sh`, `driver/conformance/config.fabric.json`, `driver/src/owner.mjs` if needed, `.github/workflows/demo.yml`): Java 25 JDK bootstrap, disposable Fabric 26.3 server launcher (with MC 26.3 test-owner connectivity), Fabric conformance config, and CI smoke job.

## 5. Decomposition Slices

| Slice | Subsystem | Depends On | Scope & Acceptance |
| --- | --- | --- | --- |
| **FB-1** | `adapter` | none | Add isolated pure-Java `adapter/core-lib/` Gradle build (compiling existing `adapter/src/main/java/.../{core,wire}` with `--release 21`, zero `paper-api`/`shadow`, `coreHasNoBukkit` enforced, zero file moves so existing Dockerfiles/evals/probes stay intact) + `CraftmaxHostSpi` hook interfaces in `core/`. Acceptance: `(cd adapter && ./gradlew --no-daemon check test jar)` remains green on Java 21 and `adapter/core-lib/` compiles cleanly on both Gradle 8 and Gradle 9. |
| **FB-2** | `adapter`, `driver` | **FB-1** | Add `--major 25` support to `demo/jdk.sh` (pinned Temurin 25 checksums) and scaffold `adapter/fabric/` (Gradle 9 + Java 25 + `net.fabricmc.fabric-loom` + MC 26.3 + Fabric Loader/API, consuming `includeBuild("../core-lib")`) implementing the server-side-only **Allay v1 MVP** (`BodyPort`, `BlockWork.Port`, `ContainerWork.Port`, Brigadier `/helper` commands, chat/tick/disconnect hooks, bundled/relocated wire deps) with unit tests passing `(cd adapter/fabric && ./gradlew --no-daemon check test jar)`. |
| **FB-3** | `adapter` | **FB-2** | Add **Fabric 26.3 full-contract parity & Host Integration SPI**: wire `CraftmaxHostSpi` (pluggable claims, moderation, age-class, kill switch, mesh hooks), Silicon Golem body (`Display.BlockDisplay` + half-size fallback + ground navigation), AI Villagers (`villager.*`), Chest Job Menus (`menu.open`), Away mode, disabled-by-default optional area acts (`collect`/`clear_area`/`fill_area`/`blueprint`), and the disposable Fabric protection-fixture mod for `containers`. |
| **FB-4** | `driver` | **FB-2** | Add `demo/fabric-server.sh` (disposable Fabric 26.3 + Java 25 server launcher with pinned Fabric installer/API checksums and test-owner 26.3 connectivity), `driver/conformance/config.fabric.json`, and a `fabric-26-3-smoke` CI workflow job running `driver/conformance/run.mjs` against a real Fabric 26.3 server (expanded to full parity suites once FB-3 lands). |

## Evidence & Outcome

FB-1..FB-4 delivered: adapter/core-lib + CraftmaxHostSpi (#50), adapter/fabric Allay MVP (#61), full-contract parity and Host SPI (#81, #83), demo/fabric-server.sh + driver/conformance/config.fabric.json + CI gate (#95). The Fabric target later advanced from MC 26.3 to 26.4 (#341, #114); 26.3 wording in the frozen text is historical. No cost, live-server or physical claim.

- Actuals: `cost unknown` · `0.0m` active (`0.0m` lead) · `1` run(s) · `0` judge revision(s)
