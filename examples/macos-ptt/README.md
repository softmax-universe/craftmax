# macOS Push-to-Talk for Pip

A local companion for unmodified vanilla Minecraft (1.21.8, 26.4, or Pomme).
No client mod, injection, Minecraft key automation, or second adapter connection.
The server still needs CraftMax and a running [Command Deck](../aide-command-deck/README.md)
with its helper/owner pinned and server-side voice configured. The deck default
is http://127.0.0.1:25800. Start that first; join the server as the pinned owner.
This companion does not install/start Paper, the deck, or a model provider.

## Launch

Requires macOS, Node.js 22+, and Xcode Command Line Tools (`xcode-select --install`).
From this checkout, one command compiles a private temporary Swift executable
and starts the companion (no npm install, ffmpeg, or provider key on the client):

```sh
bash examples/macos-ptt/launch.sh
```

Allow microphone access, focus Minecraft, then hold Right Option and speak.
Release sends one turn; the cap sends after ten seconds and requires a physical
release before rearming. Ctrl-C in the terminal exits and cleans temporary audio.

Configuration is environment-only; for example:

```sh
CRAFTMAX_PTT_KEY=v CRAFTMAX_PTT_TTS=1 bash examples/macos-ptt/launch.sh
```

| Variable | Default | Meaning |
| --- | --- | --- |
| `CRAFTMAX_PTT_KEY` | `right-option` | `right-option` or physical `v` (mac keycode 9) |
| `CRAFTMAX_DECK_ORIGIN` | `http://127.0.0.1:25800` | Exact HTTP loopback origin, no trailing slash/path; must match deck Host/Origin configuration |
| `CRAFTMAX_PTT_TTS` | off | Set `1` to speak new streamed helper replies via deck TTS and native `afplay` |

## macOS permissions and focus

In System Settings → Privacy & Security, grant your launching terminal
(Terminal/iTerm/etc.) Microphone and Input Monitoring permissions; depending on
macOS/terminal attribution, also enable Accessibility or the named CraftMax PTT
executable. If the tap cannot start, grant permission and fully quit/relaunch
the terminal, then launch again. No permission prompts occur in `--check` mode.
The embedded microphone usage description explains the capture. Nothing records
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
poll, a listen-only event tap, and AVAudioRecorder's ten-second duration bound
plus an independent deadline timer. Local mono 16 kHz signed-16 PCM WAV fits the
existing 1 MB deck limit. Microphone files live in private temporary directories
and are removed on release, discard, normal exit, and handled signals. A force
kill/power loss can leave temporary files; macOS temporary-directory cleanup
remains the fallback. The driver exits when its parent's stdin closes.

## Admission, privacy, and optional speech

Required invariants: recording is hold-to-talk only. Raw WAV is POSTed once to
`/api/voice/stt` with the exact loopback Origin; redirects are refused. This
reuses the deck's host-pinned chat admission, not synthetic `mc.heard` or direct
Minecraft actions. A successful transcript admission is not helper completion
or world success. Timeout/disconnect/refusal is never automatically retried.
Focus loss aborts pending HTTP but cannot undo a turn the deck already admitted.
A new physical press is a new explicit turn, not an uncertain-turn replay.

Each admitted key-down also starts one best-effort `/api/voice/prewarm` request
with empty JSON and the exact loopback Origin. The deck refreshes owner/gaze
observations while you speak; failure or a slow read never gates recording or
upload. Voice turns request 1–2 short, natural Speaker sentences rather than
spoken coordinates or IDs. Neither prewarm admission nor reply guidance proves
freshness, completion, or a measured end-to-end latency improvement.

The companion has no provider credentials. The configured deck sends audio and
helper reply text to its speech provider: obtain consent and check provider
retention before enabling it. No transcript or audio is written to companion
logs. It does not continuously listen or send ambient audio.

TTS is opt-in. It consumes `/api/stream`, ignores the initial snapshot/history,
deduplicates new assistant/cogent message IDs, and calls `/api/voice/tts` with
only a retained reply ID. The deck verifies the pinned conversation and returns
bounded MP3 (the endpoint buffers synthesis; this is not token/audio streaming).
Playback is serial, with at most five queued replies. A new hold/focus loss
interrupts speech and discards late synthesis. Replies received while recording
or uploading are silent. Stream loss exits rather than reconnecting/replaying.
Speech interruption never stops Minecraft jobs; use the existing deck Cancel
or in-game Stop separately. Text replies remain available if audio fails.

The optional RCON Listening ActionBar overlay is not enabled by this example:
there is no RCON password, broad server console authority, or new HUD writer.
The terminal reports Listening/Transcribing; existing HelperHud continues
showing the helper's actual activity.

## Tests and proof boundary

```sh
node --test examples/macos-ptt/test/*.test.mjs
# On macOS: compile/link/import smoke, with no GUI/microphone permission needed
bash examples/macos-ptt/launch.sh --check
```

CI runs portable real-loopback HTTP/state-machine tests and compiles/executes
the native import smoke on macOS. These are not an acoustic or interactive
Minecraft qualification. To verify locally: hold/release in Minecraft, observe
one transcript in the deck and Pip's reply, hold beyond ten seconds (one send),
switch to a terminal during a hold (no send), return while held (no restart),
and enable TTS to verify a new reply speaks once while history stays silent.
Check permission denial and Ctrl-C release the microphone indicator. No claim
of physically testing all listed Minecraft versions is implied by CI.
