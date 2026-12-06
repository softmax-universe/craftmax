---
status: in-progress
priority: high
created: 2026-12-06
source: docs/specs/active/2026-12-06-coglet-duplex-village.md
---

# Full-duplex laptop voice + multi-Coglet Living Village

- **Subsystem:** adapter, connector, minds, examples
- **Active spec:** [2026-12-06-coglet-duplex-village.md](../specs/active/2026-12-06-coglet-duplex-village.md)
- **Depends on:** AIDE 2 connector (#287, shipped), Living Village adapter ops (#297, shipped)

## Problem / Motivation

Enable a player to talk in full-duplex voice on their laptop (with barge-in and spatial villager audio) to control their Allay and Golem helpers in a village where every villager is an independent Coglet running its own FastLoop and memory inside `cogletd`.

## Proposed Design

Implemented in 4 slices inside `craftmax` (keeping `softmax-universe/coglet` product-neutral):
1. CraftMax ADR-0051 `minecraft.*` intent catalog + `coglet-hub` Surface Adapter + Paper `max-helpers-per-owner`.
2. `coglets/minecraft-helper` WASM guest (FastLoop immediate directives + WorkLoop multi-step skills).
3. `coglets/minecraft-villager` WASM guest (5 isolated instances w/ own memory & coglet-to-coglet conversations) + `demo/coglet-village.sh`.
4. `examples/voice-companion/` full-duplex WebRTC voice tab with gaze/proximity routing and spatial villager TTS.

## Acceptance Criteria

- [ ] Slice 1: `minecraft.*` catalog + Surface Adapter + `max-helpers-per-owner` merged with green unit & conformance tests.
- [ ] Slice 2: `coglets/minecraft-helper` WASM guest merged with deterministic fast-loop & work-loop tests.
- [ ] Slice 3: 5x `coglets/minecraft-villager` WASM guests + `demo/coglet-village.sh` merged with multi-coglet conversation tests.
- [ ] Slice 4: `examples/voice-companion/` full-duplex WebRTC tab merged with barge-in & proximity-routing tests.
