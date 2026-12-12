# macOS Push-to-Talk for Pip

A local companion for unmodified vanilla Minecraft (1.21.8, 26.4, or Pomme).
No client mod, injection, Minecraft key automation, or second adapter connection.
The server still needs CraftMax and a running [Command Deck](../aide-command-deck/README.md)
with its helper/owner pinned (server-side voice is needed only for cloud STT/TTS). The deck default
is http://127.0.0.1:25800. Start that first; join the server as the pinned owner.
This companion does not install/start Paper, the deck, or a model provider.

## Launch

Requires macOS, Node.js 22+, and Xcode Command Line Tools (`xcode-select --install`).
From this checkout, one command compiles a private temporary Swift executable
and starts the companion (no npm install, ffmpeg, or provider key on the client):

```sh
bash examples/macos-ptt/launch.sh
```

Allow microphone and Speech Recognition access, focus Minecraft, then hold Right Option and speak.
When on-device recognition is supported for the Mac's current locale, words
appear live as `Listening: "..."` on one replaceable terminal line. Release sends
text directly to the deck, without a WAV upload. Quiet Tink/Pop cues mark capture
start/stop; `CRAFTMAX_PTT_EARCON=0` disables them.
Release sends one turn; the cap sends after 120 seconds and requires a physical
release before rearming. Ctrl-C in the terminal exits and cleans temporary audio. SIGTERM/SIGINT use the
same native cleanup (recording, engine, recognition, event tap); the companion
escalates an unresponsive native child to SIGKILL after 1.5 seconds and bounds
its final wait to another 1.5 seconds.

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
CRAFTMAX_PTT_KEY=v CRAFTMAX_PTT_TTS=1 bash examples/macos-ptt/launch.sh
```

| Variable | Default | Meaning |
| --- | --- | --- |
| `CRAFTMAX_PTT_KEY` | `right-option` | `right-option` or physical `v` (mac keycode 9) |
| `CRAFTMAX_DECK_ORIGIN` | `http://127.0.0.1:25800` | Exact HTTP loopback origin, no trailing slash/path; must match deck Host/Origin configuration |
| `CRAFTMAX_PTT_TTS` | off | Set `1` to stream new helper replies as 24 kHz PCM into native AVAudioEngine playback |
| `CRAFTMAX_PTT_STT` | on-device when available | Set `cloud` to skip Speech Recognition and use the existing deck WAV STT path |
| `CRAFTMAX_PTT_EARCON` | on | Set `0` to disable quiet system start/stop sounds |

## macOS permissions and focus

In System Settings → Privacy & Security, grant your launching terminal
(Terminal/iTerm/etc.) Microphone and Input Monitoring permissions; depending on
macOS/terminal attribution, also enable Accessibility or the named CraftMax PTT
executable. Speech Recognition permission enables local streaming; denial or
unavailable on-device recognition automatically selects cloud STT. The startup
diagnostic reports the selected mode. If the tap cannot start, grant permission and fully quit/relaunch
the terminal, then launch again. No permission prompts occur in `--check` mode.
The embedded microphone/Speech Recognition usage descriptions explain capture. Nothing records
while waiting for permission; held keys at launch do not start a recording.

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

Suggested mechanism: native AppKit activation notifications plus a 100 ms focus
poll, a listen-only event tap, and a 120-second deadline timer. On-device mode
streams AVAudioEngine input buffers into an on-device-only Speech request.
Release stops capture and ends audio, then waits at most 400 ms for a final
result, otherwise using the latest nonempty partial. Empty results are discarded.
Early final results are retained until release, never submitted mid-hold.
Focus loss, shutdown, and a new press retire pending recognition callbacks.
Cloud mode uses the same 120-second AVAudioRecorder bound.
A 120-second turn is ~3.8 MB as mono 16 kHz signed-16 PCM WAV (~23 MB at 48 kHz stereo). Native WAV, the
companion frame reader (`MAX_NATIVE_FRAME`, ~32 MB of base64 JSON), the deck STT route and the connector voice
socket share the 24 MB cap in `connector/voice/limits.mjs` (`examples/macos-ptt/limits.mjs` mirrors it),
below OpenAI's 25 MB transcription upload limit. An oversized native frame is dropped through its newline
with a warning, the turn is cancelled and the companion keeps listening; it never exits. Microphone files live in private temporary directories
and are removed on release, discard, normal exit, and handled signals. A force
kill/power loss can leave temporary files; macOS temporary-directory cleanup
remains the fallback. The driver exits when its parent's stdin closes.

## Admission, privacy, and optional speech

Required invariants: recording is hold-to-talk only. On-device recognition uses
`requiresOnDeviceRecognition = true`; only a final transcript is POSTed once to
`/api/chat`. Partials are display-only. No WAV file/upload is made on this path.
Cloud fallback POSTs raw WAV once to `/api/voice/stt`. Both use the exact
loopback Origin; redirects are refused. This
reuses the deck's host-pinned chat admission, not synthetic `mc.heard` or direct
Minecraft actions. A successful transcript admission is not helper completion
or world success. Timeout/disconnect/refusal is never automatically retried.
Focus loss aborts pending HTTP but cannot undo a turn the deck already admitted.
A new physical press is a new explicit turn, not an uncertain-turn replay.

Each fresh focused key-down also fires a best-effort `POST /api/voice/prewarm`
with empty JSON and the exact loopback Origin. The deck refreshes owner/gaze
observations while you speak; failure or a slow read never gates recording or
upload. Voice turns request 1–2 short, natural Speaker sentences rather than
spoken coordinates or IDs. Neither prewarm admission nor reply guidance proves
freshness, completion, or a measured end-to-end latency improvement.
The request never retries and is aborted on focus loss, a new hold, or exit.

The companion has no provider credentials. On-device audio stays on this Mac;
the transcript goes to the deck's normal chat/model pipeline. Cloud fallback
sends audio to the deck's configured speech provider, and optional TTS sends
reply text: obtain consent and check retention before enabling either. Recognition
errors never restart capture mid-hold; subsequent holds use cloud STT after an
on-device task error. Relaunch to retry local recognition. Transcripts are shown
on stderr, so redirected terminal output can retain them; no companion transcript
file is created. It does not continuously listen or send ambient audio.

TTS is opt-in. It consumes `/api/stream`, ignores the initial snapshot/history,
deduplicates new assistant/cogent message IDs, and calls `/api/voice/tts` with

`{"id":"<retained reply ID>","format":"pcm"}`. The deck verifies the pinned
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
