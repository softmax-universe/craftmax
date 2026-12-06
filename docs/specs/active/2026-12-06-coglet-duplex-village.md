# Full-Duplex Laptop Voice + Multi-Coglet Living Village

- **Status:** active
- **Created:** 2026-12-06
- **Idea doc:** [docs/ideas/coglet-duplex-village.md](../../ideas/coglet-duplex-village.md)
- **Subsystems:** `adapter`, `connector`, `minds`, `examples`, `demo`

## 1. Problem

Today a player can either type chat commands to a single helper or watch a single centralized Node script (`examples/demo-village.mjs`) puppet 5 AI villagers. That falls short of the target experience:

1. **No hands-free full-duplex voice:** Players have to stop moving and type in Minecraft chat instead of talking naturally on their laptop mic with barge-in while playing.
2. **Centralized puppetry instead of real Coglets:** All 5 villagers share one Node process rather than running as independent **WASM Coglets** (`coglet-runtime`, `coglet-fast-loop`, `coglet-memory`) with isolated memory, authority, and fast-loop reasoning.
3. **Single-helper ceiling:** Paper currently caps each owner to 1 active helper (`helper: already has a helper`), preventing an owner's Coglet from directing both an **Allay** and a **Golem** together in the village.

All Minecraft-specific runtime components belong in **`craftmax`**, keeping `softmax-universe/coglet` product-neutral while strictly following the Coglet architecture (ABI 1.0 WASM guests, ADR-0010 barge-in/truncation, ADR-0048 scoped memory, ADR-0051 `WorkRouter` `intent.assign` → `intent.complete`).

## 2. Black-Box Contract

- **Paper Adapter (`adapter/`):**
  - Supports configurable `max-helpers-per-owner` (default `1` for backwards compatibility; Demo Village preset sets `3`) so one owner can spawn and control both an Allay and an Iron Golem simultaneously.
  - Continues enforcing all claim, reach, pacing, and moderation invariants on `mc.*` and `villager.*`.
- **CraftMax Surface Adapter (`connector/runtime/`):**
  - Exposes a digest-pinned ADR-0051 `minecraft.*` intent catalog (`minecraft.helper.act`, `minecraft.helper.query`, `minecraft.villager.move`, `minecraft.villager.look`, `minecraft.villager.say`, `minecraft.villager.say_local`) over `coglet-hub`'s `WorkRouter`.
  - Enforces strict per-body authority: an owner Face can only assign work to its own helper Coglet(s); each villager Coglet (`coglet:tavi`, `coglet:mira`, `coglet:ada`, `coglet:cora`, `coglet:oren`) can only act on its assigned `h_<villager>` body ID.
  - Broadcasts nearby `villager.said` events (with speaker ID, position, and moderated text) so sibling villager Coglets and the laptop voice companion can hear local village speech.
- **Helper Coglet (`coglets/minecraft-helper/`):**
  - WASM guest using `coglet-fast-loop::FastLoop` + `coglet-memory`.
  - Fast loop executes immediate voice directives (`follow`, `stop`, `status`, `menu`, `come here`) with sub-second dispatch; work loop executes multi-step skills (`build-shelter`, `gather-wood`, `scout-stash`) and emits structured `intent.complete` receipts back to the Face.
- **Villager Coglet (`coglets/minecraft-villager/`):**
  - Reusable WASM guest instantiated 5 times (`Tavi`, `Mira`, `Ada`, `Cora`, `Oren`), each with isolated `/data/memory-state.json` and persona config.
  - Each instance independently runs its `FastLoop` to stroll between landmarks (`villager.move`), face nearby speakers (`villager.look`), and hold emergent coglet-to-coglet conversations (`villager.say_local`) when crossing paths or when addressed by a player.
- **Laptop Full-Duplex Voice Companion (`examples/voice-companion/`):**
  - Zero-mod browser WebRTC tab (OpenAI Realtime or Gemini Live API) with always-on mic, server VAD, far-field noise suppression, and ADR-0010 barge-in truncation (interrupts speech without cancelling active helper builds).
  - Routes voice tool calls and transcripts via player gaze (`looking_at`) + 12-block proximity to either the owner's Helper Coglet or the addressed Villager Coglet.
  - Renders nearby `villager.said` events with per-villager TTS voices and distance-attenuated Web Audio volume.

## 3. Executable Verification

1. **Slice 1 (Surface + Multi-Helper):**
   - `(cd adapter && ./gradlew --no-daemon test)` verifies `max-helpers-per-owner` (`1` default, `3` allows Allay + Golem for same owner, `4th` rejected).
   - `npm --prefix connector test` verifies digest-pinned `minecraft.*` catalog validation, per-body authority isolation (villager A cannot act on villager B; non-owner cannot act on owner helper), and `villager.said` fan-out.
2. **Slice 2 (Helper Coglet):**
   - Deterministic offline tests (`cargo test` / `npm --prefix minds test`) against recorded-reply model port proving fast-loop immediate `follow`/`stop` dispatch, work-loop `build-shelter` completion receipt, and zero cross-owner memory leak.
3. **Slice 3 (5x Villager Coglets + Launcher):**
   - Deterministic offline multi-Coglet test proving 5 isolated `minecraft-villager` instances move between landmarks, hear each other's `villager.said` events, exchange bounded multi-turn conversations, and persist per-villager memory independently.
   - `demo/coglet-village.sh` smoke check verifies clean startup/teardown wiring Paper + `cogletd` + 6 Coglets.
4. **Slice 4 (Full-Duplex Voice Companion):**
   - Offline unit tests (`driver/test/voice-companion.test.mjs`) verifying WebRTC session minting/auth, barge-in speech cancellation (without cancelling active `mc.blueprint` / `mc.follow`), gaze/proximity routing (`helper` vs `villager`), and distance-attenuated proximity TTS queue.

## 4. Subsystem Touch-Sets

- **Slice 1:** `adapter/src/main/java/com/softmax/craftmax/adapter/paper/{HelperBodies,AdapterPlugin}.java`, `adapter/src/main/resources/config.yml`, `adapter/src/test/...`, `connector/runtime/minecraft-surface.*`, `connector/test/minecraft-surface.test.mjs`.
- **Slice 2:** `coglets/minecraft-helper/**` (WASM guest + manifest + tests).
- **Slice 3:** `coglets/minecraft-villager/**` (WASM guest + 5 persona manifests + tests), `demo/coglet-village.sh`.
- **Slice 4:** `examples/voice-companion/**` (server + browser WebRTC client + tests), `docs/getting-started.md`.

## 5. Decomposition

| Slice | Card Scope | Depends On | Parallelism |
| --- | --- | --- | --- |
| **Slice 1** | CraftMax ADR-0051 `minecraft.*` intent catalog, `coglet-hub` Surface Adapter, `villager.said` fan-out, and Paper `max-helpers-per-owner` | — | Root (starts immediately) |
| **Slice 2** | `coglets/minecraft-helper` WASM guest (FastLoop immediate voice ops + WorkLoop multi-step skills + `intent.complete` receipts) | Slice 1 | Parallel with Slice 3 |
| **Slice 3** | `coglets/minecraft-villager` WASM guest (5 independent instances w/ isolated `coglet-memory` + `FastLoop` coglet-to-coglet banter) + `demo/coglet-village.sh` | Slice 1 | Parallel with Slice 2 |
| **Slice 4** | Laptop Full-Duplex Browser Voice Companion (`examples/voice-companion/`: WebRTC VAD/barge-in, gaze/proximity routing, per-villager spatial TTS) | Slice 2, Slice 3 | Final integration |
