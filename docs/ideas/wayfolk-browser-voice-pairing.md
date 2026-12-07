---
status: proposed
priority: medium
created: 2026-12-07
source: monofuel/wayfolk@0db23d9 (native/voice/, docs/voice.md)
---

# Zero-client-mod browser-paired voice sidecar for helpers

- **Subsystem:** connector, adapter, examples
- **Depends on:** `coglet-duplex-village.md` (in-progress)

## Problem / Motivation

CraftMax already explores local laptop voice (`coglet-duplex-village`), but real players on a Minecraft Paper server need a **zero-client-mod** way to speak to their helper from any browser without installing mods or exposing model API keys. Wayfolk's `native/voice/` implements a clean, secure browser-pairing flow that routes speech into the exact same authenticated chat pipeline as typed in-game messages.

## Proposed Design

Add an opt-in browser voice sidecar (`examples/` or `connector/` optional module) with strict host-server safety boundaries:

1. **Single-use in-game pairing flow:**
   - Player opens the HTTPS/WSS voice page, which displays a 5-minute single-use pairing code and command: `/helper pair ABCD-EFGH [helperName]`.
   - The Paper adapter verifies the player's authenticated UUID (and `adult`/host-allowed voice policy) against the helper's owner—the browser can never choose or claim a player or helper.
   - Pairing confirmation is emitted only after durable session persistence succeeds; failed writes invalidate the code cleanly.
2. **Strict web/API security:**
   - Exact `Origin` header allowlist on session creation and WebSocket upgrade (missing/`null`/unlisted origins return `403`).
   - All STT/TTS API keys stay strictly server-side; the browser only streams audio and receives transcripts/TTS audio.
3. **Unified moderated pipeline:**
   - Transcribed speech enters the exact same `mc.heard` → instruction grounding → `minds/reply-filter/` → Paper moderation path as typed owner chat (never bypassing closed-vocabulary or minor-safety rules).
   - Recheck player authority on every recognized turn; support `/helper unpair` and browser-side unpair.

## Acceptance Criteria

- [ ] Unit tests verify pairing-code expiry (5 min), single-use consumption, exact `Origin` rejection (`403`), and server-side UUID ownership checks.
- [ ] End-to-end offline/mock-STT test proves a paired browser voice turn traverses the standard `mc.heard` grounding + `minds/reply-filter/` pipeline and respects revocation/unpair immediately.
- [ ] `npm --prefix connector test` and `bash scripts/check.sh fast` pass.
