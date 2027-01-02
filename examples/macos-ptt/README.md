# macOS Push-to-Talk for Pip

A local companion for unmodified vanilla Minecraft (1.21.8, 26.4, or Pomme).
No client mod, injection, Minecraft key automation, or second adapter connection.
The server still needs CraftMax and a running `craftmax-coglet-companion --daemon`
runtime with its helper/owner pinned (server-side voice is needed only for cloud STT/TTS).
The runtime default is http://127.0.0.1:25801; Flightdeck is an optional read-only observer
and no longer sits on any voice path. Start the runtime first; join the server as the pinned owner.
This companion does not install/start Paper, the runtime, or a model provider.
When `Softmax.app` (`com.softmax.app`) is running with a live Face route, the driver yields
Right Option to it (`V` is unaffected; `--check-yield` verifies this without device access) and
standalone TTS stays silent while the runtime reports `face_present: true`.

## Launch

Requires macOS, Node.js 22+, and Xcode Command Line Tools (`xcode-select --install`).
From this checkout, one command compiles a private temporary Swift executable
and starts the companion (no npm install, ffmpeg, or provider key on the client):

```sh
bash examples/macos-ptt/launch.sh
```

Allow microphone access, focus Minecraft, then hold Right Option and speak.
Live text appears in the terminal and the optional Minecraft subtitle HUD.
Double-tap Right Option to cycle the live Flightdeck helpers in roster order,
without stopping another helper's work. Each tap must be shorter than 250 ms;
the second press must begin within 400 ms of the first release. Quick taps are
discarded rather than sent to STT. The helper name briefly confirms in the HUD
and terminal. A longer second hold still records voice (after the 250 ms tap window).
Native capture sends <=100 ms PCM16 mono 24 kHz chunks over stdout to the
credential-free companion; the deck forwards them to OpenAI Realtime STT.
Release commits the tail and admits one transcript. Quiet Tink/Pop cues mark
capture start/stop (`CRAFTMAX_PTT_EARCON=0` disables them). The 120-second cap
requires a physical release before rearming. Ctrl-C and handled signals clean
up capture and playback. An unresponsive native child is reaped after bounded grace.

Required invariant: at most one launcher-owned native capture process per
`${TMPDIR:-/tmp}`. A second launch requests shutdown of the previous session and
waits for its native driver to exit before starting a replacement. Suggested
mechanism: `craftmax-ptt.pid` is an atomically published private lock directory
containing a PID/start-identity record and authenticated local takeover socket.
Dead/recycled PID records are reclaimed only after the old unique native path
is absent; PIDs from disk are never blindly killed. Unresponsive owners fail
closed after eight seconds rather than starting duplicate capture. `--check`
does not take the lock or interrupt a running session. Keep TMPDIR consistent
between launches; separately configured temporary roots are separate instances.

Configuration is environment-only; for example:

```sh
CRAFTMAX_PTT_KEY=v bash examples/macos-ptt/launch.sh
```

| Variable | Default | Meaning |
| --- | --- | --- |
| `CRAFTMAX_PTT_KEY` | `right-option` | `right-option` or physical `v` (mac keycode 9) |
| `COGLET_DAEMON_URL` / `CRAFTMAX_DECK_ORIGIN` | `http://127.0.0.1:25801` | Exact HTTP loopback origin of the coglet runtime, no trailing slash/path; must match its Host/Origin configuration |
| `CRAFTMAX_PTT_TTS` | on | Set `0` to disable streaming new helper replies as 24 kHz PCM into native AVAudioEngine playback; skipped while a Softmax Face is present |
| `VOICE_STT_MODEL` (deck server) | `gpt-4o-transcribe` for PCM | Or `gpt-4o-mini-transcribe`; `VOICE_STT_REALTIME_MODEL` takes precedence for PCM only. Server-only OpenAI key required |
| `CRAFTMAX_PTT_EARCON` | on | Set `0` to disable quiet system start/stop sounds |

## macOS permissions and focus

In System Settings → Privacy & Security, grant your launching terminal
(Terminal/iTerm/etc.) Microphone and Input Monitoring permissions; depending on
macOS/terminal attribution, also enable Accessibility or the named CraftMax PTT
executable. Speech Recognition permission is no longer needed. Nothing records
while waiting for microphone permission; held keys at launch do not start a turn.
No device permissions are requested in `--check` mode.

Right Option automatically yields while Softmax.app (`com.softmax.app`) is running
and either the runtime reports `face_present: true` or a process listens on the Hub
socket (`COGLET_HUB_DOMAINS_SOCK`, else `$SOFTMAX_HUB_ROOT/domains.sock`, else
`~/Library/Application Support/Softmax/hub/domains.sock`), including when this
begins after this companion started. An active turn is discarded and speech stops.
Otherwise (`Face: absent`) the companion keeps Right Option. After Softmax quits or
the Face and Hub go away, a fresh press resumes PTT without restarting.
`CRAFTMAX_PTT_KEY=v` is unaffected. Activation/launch/termination notifications plus
100 ms polling refresh the gate; native `--check-yield` tests the key policy without
requesting microphone permission.

Required invariant: only a fresh press while the frontmost app's name or
executable basename is exactly Minecraft, java, or pomme-client
(case-insensitive) can start recording. Launchers, terminals and browsers do not
qualify. App switching discards an active recording and stops speech; returning
while still holding the key never rearms. The listen-only CGEventTap never
suppresses keys in any application. Consequently V still reaches Minecraft:
unbind its vanilla action if needed, and do not hold it while typing in-game
chat. The companion cannot distinguish chat/menu/gameplay inside an unmodified
client. Right Option is the safer default. macOS Secure Input or missing event
permissions can prevent the tap; a disabled tap fails closed and exits.

Suggested mechanism: native AppKit activation notifications, a 100 ms focus
poll, a listen-only event tap, and a 120-second deadline. AVAudioConverter
resamples microphone input to signed 16-bit little-endian mono at 24 kHz.
At most eight converted input callbacks await main-loop delivery. A stalled
consumer cancels the turn rather than accumulating an unbounded queue.
Focus loss/new press/exit fences queued callbacks. No temporary audio file or
whole-turn base64 WAV is created by the native driver.

## Admission, privacy, and optional speech

Required invariants: capture is hold-to-talk only. The exact-Origin loopback
`POST /api/voice/pcm` is full duplex NDJSON: `pcm` frames while held, `commit`
on release, and `partial`/`result` responses. Server-only credentials open
`wss://api.openai.com/v1/realtime?intent=transcription`. Server VAD splits at
natural pauses, never timed mid-word slices. English and Minecraft building
vocabulary guide recognition. Listening and provider partials project directly
to the server HUD as well as returning NDJSON to the companion; partials never
admit chat. Final segment completions are joined in input order.
If all segments have completed before release, cached text is admitted without
another provider request. A nonempty tail still requires its final provider
round-trip (bounded to four seconds); zero acoustic key-up latency is not promised.

The deck retains at most 5.76 MB of PCM (120 seconds) solely for fallback. Only
Realtime connection/transcription failure invokes batch HTTP STT, once, using
a same-turn 24 kHz WAV assembled on the server. Admission errors never trigger
fallback or replay. Both paths use start-time pinned chat admission and recheck
the conversation before sending. Focus loss aborts HTTP but cannot undo an
already admitted turn. A new physical press is a new explicit turn.

Each fresh focused key-down also fires a best-effort `POST /api/voice/prewarm`
with empty JSON and the exact loopback Origin. The deck refreshes owner/gaze
observations while you speak; failure or a slow read never gates recording or
upload. Voice turns request 1–2 short, natural Speaker sentences rather than
spoken coordinates or IDs. Neither prewarm admission nor reply guidance proves
freshness, completion, or a measured end-to-end latency improvement.
The request never retries and is aborted on focus loss, a new hold, or exit.

The companion has no provider credentials. Audio now leaves the Mac during
the hold via the deck's OpenAI provider; obtain consent and check retention
before enabling voice. Optional TTS also sends reply text. Terminal stderr may
retain transcripts if redirected; no companion transcript file is created.
The driver never continuously listens or sends audio outside a hold.

TTS is on unless `CRAFTMAX_PTT_TTS=0`. It consumes `/api/stream`, ignores the initial snapshot/history,
deduplicates new assistant/cogent message IDs, and calls `/api/voice/tts` with

`{"id":"<retained reply ID>","format":"pcm"}`. The runtime answers `409` when a Face
is present (it owns speech output). Otherwise it verifies the pinned
conversation and streams raw 24 kHz signed-16 little-endian mono PCM. Complete
samples are forwarded immediately over the native driver's stdin; AVAudioEngine
and AVAudioPlayerNode play them without MP3 files or a playback subprocess.
Playback is serial, with at most five queued replies. The bridge schedules at
most three 100 ms buffers, using played-back receipts for backpressure and final
drain. No whole-reply buffering or minimum prebuffer is required. A new hold or
focus loss flushes the native player immediately on its own run loop and changes
a generation fence, so late Node commands cannot restart stale audio. It also
aborts synthesis and discards queued replies. Replies received while recording
or uploading are silent. Stream loss discards recording, pending upload and
queued speech, then reconnects with 250 ms–5 s capped exponential backoff and
clear reconnecting/reconnected status lines. Each connection waits up to 20 s
for a fresh snapshot; snapshot history is remembered but never spoken. Only
post-snapshot new replies qualify for speech. No chat/STT request is retried:
a new physical press after reconnection starts a new turn, and a hold begun
before/during the outage cannot submit on release.

Speech interruption never stops Minecraft jobs; use the existing deck Cancel
or in-game Stop separately. Text replies remain available if audio fails.

The companion sends best-effort voice HUD updates to the deck's loopback
`/api/voice/hud` hook: Listening, partial transcript, Heard/Thinking (wire state `sending`), then clear on
completion/cancel/focus loss/exit. Updates coalesce at 150 ms, use a single bounded
HTTP request, and refresh every second while held. Unsupported/offline HUDs never
block recording or admission. If the deck has its optional RCON HUD configured,
these appear in Minecraft's ActionBar, yielding to task intent on admission or
after 3 seconds without a refresh. The companion has no RCON credentials or
server-console authority; the existing deck HUD writer owns all display updates.

## Tests and proof boundary

```sh
node --test examples/macos-ptt/test/*.test.mjs
# On macOS: compile/link/import smoke, with no GUI/microphone permission needed
bash examples/macos-ptt/launch.sh --check
```

CI runs portable real-loopback HTTP/state-machine tests and compiles/executes
the native import smoke (including Speech) and real signal shutdown on macOS.
Portable tests exercise SIGKILL escalation, real SSE reconnect/no-history-replay,
and concurrent launcher takeover with real subprocesses (mock compilation).
These are not an acoustic or interactive
Minecraft qualification. To verify locally: hold/release in Minecraft, observe
one transcript in the deck and Pip's reply, hold beyond 120 seconds (one send),
switch to a terminal during a hold (no send), return while held (no restart),
and enable TTS to verify a new reply speaks once while history stays silent.
Check live partials, final admission without `/api/voice/stt`, permission denial
and `CRAFTMAX_PTT_STT=cloud` fallback, earcon opt-out, and Ctrl-C releasing the
microphone indicator. The 400 ms bound is a finalize deadline, not a measured
50–120 ms latency guarantee; recognition accuracy/latency require a real mic.
No claim
of physically testing all listed Minecraft versions is implied by CI.

PCM tests prove first-chunk delivery before HTTP EOF, split-sample decoding,
bounded scheduling/drain, cancellation, provider truncation and prewarm isolation.
They do not measure speaker latency. Roughly 250 ms time-to-first-audio is a
target, not a measured guarantee; it depends on provider/network/engine startup.
