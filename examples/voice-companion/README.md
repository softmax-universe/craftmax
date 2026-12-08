# Local full-duplex village voice companion

Launch and privacy: [getting started](../../docs/getting-started.md#full-duplex-laptop-voice--independent-coglet-village).

Required invariants

- One shared village/action connection and real native command-seat/physical
  WorkRouter grants. The browser receives neither adapter credentials nor an
  actuator RPC. `village-host.mjs` binds authenticated owner/body observations.
- Exact loopback Host and Origin plus bootstrap/session bearer capabilities;
  explicit consent and current adult owner before ephemeral OpenAI session mint.
  Permanent provider keys stay in the Node process. Session and replay tables
  are bounded; synthesis accepts only server-held moderated ambient event IDs.
- Barge-in is speech-only (`response.cancel`, output clear, item truncation).
  Stop is a distinct native helper command. No queued or in-flight helper job is
  connected to microphone interruption, tab disconnect or audio queue retirement.
- Fresh world/gaze/proximity and body authority are checked on dispatch. Unknown
  outcomes are not success or retry permission. Nearby spatial audio expires,
  rechecks location before play, and is suspended while the user speaks.

Suggested mechanism

`server.mjs` is an installable local HTTP server with injected trusted host and
provider capabilities. `provider.mjs` fixes OpenAI Realtime configuration and
server-side TTS endpoints. The browser negotiates directly with OpenAI using a
60-second ephemeral mint credential, then maintains its always-on WebRTC mic.
`turns.mjs` joins provider input/response IDs; receipt continuations are tagged
and cannot steal another user turn. `duplex.mjs` is deliberately unaware of work.
`spatial.mjs` owns bounded playback/cancellation and fresh attenuation.

Offline tests: `node --test driver/test/voice-companion.test.mjs`. Provider
transports and audio playback are explicit fixtures; no live keys in CI. Native
supervisor tests require the real built guest and local runtime (see the
villager README). Live provider/microphone and owned-Paper acceptance must be
reported separately, never inferred from offline fixtures.
Build the villager Wasm from inside `coglets/minecraft-villager/` so its
`.cargo/config.toml` applies the 256-page memory maximum. Running only
`cargo build --manifest-path ...` from the root ignores that config and native
package admission correctly fails with `MemoryExhausted`.
