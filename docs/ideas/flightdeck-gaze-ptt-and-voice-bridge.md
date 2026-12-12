---
status: shipped
priority: high
issue: 309
source: CraftMax Flightdeck gameplay UX audit (voice-ui.mjs + macos-ptt + owner_snapshot.entity)
created: 2026-12-11
---

# Flightdeck: Look-and-Talk gaze target routing, live `macos-ptt` partial bridge, warm PTT mic & streaming PCM TTS

- **Subsystem:** examples, connector
- **Depends on:** [2026-12-11-flightdeck-redesign.md](../specs/active/2026-12-11-flightdeck-redesign.md) (`FD-1`, `FD-5`), `wayfolk-browser-voice-pairing.md` (shipped)
- **Tracking issue:** [#309](https://github.com/softmax-universe/craftmax/issues/309)

## Problem / Motivation

Today, browser voice (`examples/aide-command-deck/voice-ui.mjs`) and the in-game `Right Option` companion (`examples/macos-ptt/`) behave as disconnected paths with four concrete gameplay frictions:

1. **Helper switching forces unlocking the Minecraft cursor:** While playing Minecraft with 2–4 helpers (`Pip`, `Dot`, `Ada`), retargeting Push-to-Talk to another helper without saying its name requires pressing `Esc` in Minecraft, moving the cursor to the browser roster, clicking the helper, and re-focusing Minecraft — even though `owner_snapshot.entity` already raycasts which entity the owner's crosshair is pointing at.
2. **`macos-ptt` has zero live feedback inside Flightdeck:** `macos-ptt` already posts 150 ms coalesced partial transcripts to `/api/voice/hud`, yet Flightdeck neither displays whether `macos-ptt` is connected nor mirrors live partial words inside the composer while `Right Option` is held in-game.
3. **Cold `getUserMedia` clips first syllables & `10s` hard-cuts build prompts:** `voice-ui.mjs` calls `navigator.mediaDevices.getUserMedia({audio: true})` cold on every `V` keydown (clipping the first ~150–300 ms syllable while macOS opens the audio input) and hard-stops after `10,000 ms`, truncating multi-room architectural prompts mid-sentence.
4. **Buffered MP3 TTS adds full-reply wait latency:** Browser PTT calls `/api/voice/tts` for a buffered full-message MP3 rather than streaming sentence-chunked PCM (`voice-pcm.test.mjs` pre-EOF PCM forwarding).

## Proposed Design

1. **Look-and-Talk gaze target routing (`owner_snapshot.entity`):**
   - When a voice turn begins (`Right Option` in `macos-ptt` or `Hold V` in Flightdeck) without an explicit spoken helper-name prefix, check the prewarmed/command-time `owner_snapshot.entity` against live bodies verified to belong to `CRAFTMAX_OWNER`.
   - If the owner is looking directly at one of their own live helpers (e.g., `h_dot`), bind `context.body` for that turn to the looked-at helper (and optionally shift `activeBody` Target Lock when `Look-to-Target` is enabled), while spoken name prefixes (`"Pip, ..."`) continue to take precedence and foreign/non-helper entities are ignored.
2. **`macos-ptt` companion presence & live partial mirror in Flightdeck:**
   - Project `/api/voice/hud` updates (`Listening`, sanitized partial transcript, `Sending`, `clear`) over `/api/stream` so Flightdeck displays a compact `macos-ptt · Right ⌥` badge when active and mirrors live partial words directly in the composer whisper/input preview without admitting partials as chat turns.
3. **Warm muted PTT audio track & 30-second hold ceiling:**
   - While `Voice: PTT` is explicitly selected in the browser, hold one muted (`track.enabled = false`) `MediaStreamTrack` warm (releasing it immediately on `Voice: Off`, `pagehide`, or explicit revoke) so pressing `V` toggles `track.enabled = true` + `MediaRecorder.start(250)` with near-zero startup latency.
   - Raise the browser PTT hold ceiling from `10s` to `30s` (still bounded `<= 2 MB` WebM/Opus, displaying a 5-second countdown in the final `5s` and requiring physical key release before re-arming).
4. **Sentence-chunked PCM TTS playback:**
   - Stream helper replies through the bounded pre-EOF PCM TTS pipeline (`/api/voice/tts?format=pcm` / `voice-pcm`) with instant barge-in cancellation on new `V` / `Right Option` press, keeping helper world jobs unaffected on speech interruption.

## What Not to Take / Non-Goals

- Ambient always-on recording outside explicit `Duplex` mode or holding an active mic when `Voice: Off` is selected.
- Routing turns to foreign owners' helpers or unauthenticated entities observed in `owner_snapshot.entity`.
- Automatic retry/replay of uncertain STT uploads (`/api/voice/stt` remains at-most-once per physical press).

## Acceptance Criteria

- [x] Unit tests prove `owner_snapshot.entity` matching a live `CRAFTMAX_OWNER` helper routes an unprefixed voice turn to that helper, spoken name prefixes override gaze entity, and foreign/unknown entities fall back to `activeBody`.
- [x] Sidecar + UI tests prove `/api/voice/hud` partials from `macos-ptt` render live in Flightdeck's composer preview without creating chat turns until final `/api/chat` admission, and clear cleanly on cancel/timeout.
- [x] Browser voice tests prove `Voice: PTT` reuses a warm muted track (`track.enabled = false` between holds, `stop()` on `Voice: Off` / `pagehide`), enforces the `30s` / `2 MB` cap with countdown feedback, and cancels PCM TTS cleanly on barge-in.
- [x] `node --test examples/aide-command-deck/test/*.test.mjs examples/macos-ptt/test/*.test.mjs` and `node --test driver/test/send-site-census.test.mjs` pass.
