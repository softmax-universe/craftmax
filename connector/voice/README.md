# Optional browser voice ingress

Vanilla Minecraft players can dictate short helper turns from a WebM-capable
browser. This is not a new action or reply channel: Paper emits ordinary
`mc.heard`; the existing runtime performs grounding and `minds/reply-filter/`,
and Paper still moderates every `mc.reply`. No client mod is required.

## Required invariants

- Opt-in on both sides. Paper must use online-mode authenticated UUIDs, the
  player's server-maintained class must be adult, and both `voice.enabled` and
  `voice.allow-adults` must be true. Helpers must belong to that UUID, be valid,
  available, in the same world, and allowed by opening/kill/audit policy.
- Browser identity fields are never authoritative. Only the authenticated
  adapter control connection can bind a grant to a helper. Fresh Paper checks
  run before pairing, after persistence, on each turn and at `mc.heard` emission.
- Pair codes expire after five minutes and are consumed before asynchronous
  persistence, even on write failure. Browser confirmation waits for an fsynced
  atomic record AND Paper's fresh authorization acknowledgement. Sessions also
  expire five minutes after code creation; expiry is not extended by pairing.
- Exact Origin allowlist on POST `/session` and WS `/audio`: missing, literal
  `null`, lookalike and unlisted origins return 403. `/adapter` is a separate
  bearer-authenticated server endpoint and rejects all browser Origin headers.
- Provider and adapter credentials never enter browser code. The browser only
  holds its short-lived session bearer in memory (first WS frame, not URL).
- `/helper unpair`, browser unpair/close, logout, adapter disconnect, policy
  revocation and expiry fence grants. Late STT cannot revive them. Restart never
  restores grants from disk. Persisted records contain opaque IDs, not raw UUIDs,
  audio, transcripts, bearer tokens or provider keys.

## Suggested deployment mechanism

Run Node 22+ with `npm --prefix connector ci` and a host-managed HTTPS/WSS reverse
proxy. Keep the loopback listener private; expose only `/`, `/client.js`,
`/session` and `/audio` to browsers. Proxy `/adapter` only to the trusted Paper
host. Preserve Origin exactly; never inject or rewrite it to pass the allowlist.
Use access controls/TLS for the adapter route and disable request-body/token
logging. TLS deployment is a host responsibility, not supplied by this module.

Create a private random adapter credential file (at least 32 URL-safe characters)
and provision the same credential to Paper. Launch with host environment:

```
VOICE_ORIGINS=https://voice.example.org
VOICE_ADAPTER_TOKEN_FILE=/private/voice-adapter-token
VOICE_STATE_DIR=/private/voice-state
OPENAI_API_KEY=<server-side secret supplied by host secret manager>
node connector/voice/run.mjs
```

The listener binds `127.0.0.1:8787`; `VOICE_PORT` changes the port.
`VOICE_STT_ENDPOINT` (HTTPS only) and `VOICE_STT_MODEL` optionally select an
OpenAI-compatible STT provider. Audio goes to that provider; obtain appropriate
consent and configure provider retention. There is no TTS or helper audio reply
in this slice. Do not grant microphone access unless this egress is acceptable.

Paper config (default is disabled and adults disallowed):

```yaml
voice:
  enabled: true
  allow-adults: true
  url: wss://voice.example.org/adapter
  token-file: /private/voice-adapter-token
```

Loopback `ws://127.0.0.1:8787/adapter` is supported for local development only.
Restart after configuring. Use the ordinary host `/helper class` policy to
classify an eligible player adult; voice does not infer age or elevate class.

Open the HTTPS page, create a code, then run `/helper pair ABCD-EFGH [helperName]`
as the logged-in owner. Omit the approved helper name only when exactly one
owned helper is loaded. Wait for pairing confirmation, then record turns of at
most ten seconds (the browser client still stops at ten; the socket accepts up to 120 s of audio). `/helper unpair` immediately revokes the owner's grant.

## Bounds and evidence

One adapter, up to 128 sockets, 1,000 pending sessions, 24 MB audio messages,
one in-flight STT per socket, 60-second provider deadline, 256-character turns,
one turn/second and at most 120 turns per socket. These are defensive bounds,
not a production capacity or abuse-resistance qualification. Reverse-proxy
connection/rate limits and private state-directory custody remain necessary.

`node --test connector/test/voice*.test.mjs` covers expiry, single consumption,
Origin 403, durable confirmation, late-STT revocation and browser recording
races. Adapter `HelperBodiesCommandTest` drives the actual Java WS bridge and
`HelperBodies` emission into a real Node sidecar with mock STT/model, production
grounding/reply-filter reducers, and Paper's real moderation class. Bukkit is
mocked: this is offline integration evidence, not a running Paper/browser or
live-provider acceptance claim. `VoiceAuthorityTest` isolates UUID ownership,
policy/expiry and stale grant rejection.

## Wispr-style pipeline

Flightdeck maps live state to product-neutral coglet-llm `VoiceContext` fields. The
trusted-local companion exposes `voice.realtime_session` (ephemeral token, URL,
GA session update, ASR hint) and `voice.clean_transcript` (raw/cleaned/timing/fallback).
`realtime-stt.mjs` only transports PCM and ordered transcript events. It takes a
`realtimeSession` RPC function, not a provider key or a JS prompt builder.

Only concise helper proper names enter ASR hints; goals, recent chat, builds and
vocabulary are cleaner-only context. Full JSON context must never enter an ASR
prompt. The same bounded hint is used by the same-turn WAV fallback.

The dedicated `--voice` companion inherits operator credentials/configuration;
no keys enter RPC requests or guest journals. Provider I/O cannot stall the body
companion's Stop/Factory work. The cleaner is fail-open, has a 600 ms provider
budget (700 ms transport deadline), and never retries. Env: `VOICE_CLEANER_MODEL`
(default coglet-llm `gpt-4.1-nano`), `VOICE_CLEANER_TIMEOUT_MS` (1..600),
`VOICE_CLEANER=off`. Cancellation and conversation/helper custody checks still
run after RPC waits. Fixtures are not live-provider/acoustic proof.
