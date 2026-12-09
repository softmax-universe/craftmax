# CraftMax Command Deck

A local browser console and observation sidecar for the CraftMax Paper 1.21.8
adapter. Runs from this checkout on Node 22+, without a separate demo checkout,
model key, copied runtime, CDN or build step. The default mode offers helper
selection, observed state, inventory queries, Stop, explicit JSON actions and real
receipts. An optional AIDE 2 relay adds live conversation through
`connector/aide2.mjs`.

## Start with Paper

From the repository root:

```sh
npm --prefix driver ci
npm --prefix connector ci
npm --prefix minds ci --ignore-scripts
export JAVA_HOME="$(demo/jdk.sh home)"
(cd adapter && ./gradlew --no-daemon test jar)
demo/server.sh up
eval "$(demo/server.sh env)"
node demo/command-deck/server.mjs
```

Open http://127.0.0.1:25800 (use that exact host, not `localhost`). Join Paper
with a vanilla 1.21.8 client, run `/helper claim`, then `/helper spawn Pip`, and
keep the owner online. Select the discovered helper in the deck. Do not guess
helper/player IDs. Stop the deck with Ctrl-C and Paper with `demo/server.sh down`.
Only one adapter client can own a session: stop other demos, drivers or MCP
clients first. Connecting a second client replaces the first.

Configuration is host-owned environment, not browser input:

| Variable | Default / meaning |
| --- | --- |
| `ADAPTER_TOKEN_FILE` | Required path supplied by `demo/server.sh env`; token never appears in argv or the browser |
| `ADAPTER_URL` | `ws://127.0.0.1:${ADAPTER_PORT}`; `ADAPTER_PORT` defaults to 25680 |
| `COMMAND_DECK_PORT` | 25800; HTTP binds only to 127.0.0.1 |
| `COMMAND_DECK_TEXT_ROOT` | `~/.craftmax-text-safety`; shared private owner text ledger, not a disposable per-run bypass |

Off-loopback adapter connections require `wss:` and normal TLS verification.
The deck does not provision TLS identities or accept a skip-verification option.
Do not expose, tunnel or reverse-proxy the HTTP listener: it is a trusted local
operator surface, not a multi-user authenticated service. Other local processes
can control it. Exact Host/Origin checks and same-origin JSON requests protect
against browser cross-origin writes/DNS rebinding, not malicious local software.

## Optional AIDE 2 conversation

Supply an already-running compatible AIDE 2 0.6.0 relay/backend. This repository
does not install or launch that service. It registers the CraftMax app and its
app-owned guide/schemas using the existing bridge, first-frame authentication,
`aide.2`, and `/v2/workspaces/{id}/aide/2/frontend`.

Set all three relay settings, plus both chat pins to enable conversation:

```sh
export AIDE_PLATFORM_URL=https://relay.example
export AIDE_WORKSPACE_ID=your-workspace
export AIDE_APP_TOKEN_FILE=/absolute/private/relay-token
export COMMAND_DECK_BODY=h_00000001
export COMMAND_DECK_OWNER=p_observed_owner_id
node demo/command-deck/server.mjs
```

The IDs above are placeholders, not usable IDs: read the actual body and
`owner.player` from live discovery before restarting with pins. Credential files
must contain one nonempty token; keep them private and outside Git. No credential
or credential-file path is returned by the HTTP API. There is no provider key
endpoint. Use HTTPS off loopback. Without relay settings the controls still work;
without both chat pins conversation stays disabled. Select the pinned helper to
send chat; selecting another helper never repins the trusted owner.

The backend must read the registered guide and use the advertised schemas. Chat
acknowledgement is only admission, not turn completion or world success. Live
conversation messages are observations; only a separate `chat.receipt` with the
actual adapter evidence proves what was shown in Minecraft. Owner text filtering
(strict allowlist), live owner presence/class, capabilities and Paper moderation
remain mandatory; text may be suppressed or rewritten. Cancel conversation calls
`chat.cancel` (generation only); Stop helper dispatches `mc.stop` through the
Connector's bounded safety-stop slot. Disconnect is not proof of world rollback.

This is the permanent UI/server home and a text-input seam for future
Push-to-Talk / Full-Duplex work. Microphone capture, transcription, speech
synthesis, automatic task orchestration and voice interruption are not implemented
or claimed here.

## API and authority

Required invariants:

- Every world action passes through `Connector.act`; no raw adapter send or RCON
  action path is exposed. Body capabilities, schemas, deadlines, pacing, owner
  authority and server-side protections still apply.
- No offline queue, action retry, chat-history replay, or inferred success. Inspect
  `source`, `result.status`, `result.code` and evidence. A local/protocol result is
  not an adapter receipt; reconcile unknown outcomes from fresh observations.
- State is a latest received observation, not a fresh query or proof of task
  completion. Gone/replaced/disconnected routes drop their cached metadata/state.
- The bridge exclusively owns Connector lifecycle in relay mode; relay loss and
  backend replacement fence the adapter session as usual.

Suggested mechanisms (implemented here): same-origin `GET /api/overview` and
`GET /api/stream` snapshots; bounded JSON `POST /api/action` with
`{op, body, args, deadline_s}`; `POST /api/chat` with `{body, text}`;
`POST /api/cancel` with `{}`. Actions exposed by this console are `mc.query`,
`mc.goto`, `mc.follow`, `mc.stop`, `mc.dig`, `mc.place`; the wire schemas stay
canonical. For follow use `{player, dist, seconds}` and a deadline at least as
long as `seconds`. Invalid requests are rejected, never repaired or retried.

Snapshots retain only 100 events in memory, not private durable conversation
history. SSE reconnect sends the current snapshot, never reissues commands. Slow
streams are disconnected; ingress, request size/depth, HTTP concurrency and event
clients are bounded. All configured adapter/relay credential occurrences are
redacted from snapshots, receipts and SSE, including nested keys/values.

## Verify

```sh
node --test demo/command-deck/test/*.test.mjs
node --test connector/test/aide2.test.mjs
npm --prefix connector test
npm --prefix driver test
```

The unit/integration tests use real loopback HTTP/WebSockets and the production
Connector, plus schema-conforming test adapter receipts. They do not constitute
physical Paper, real backend/model or voice acceptance. The repository's required
Paper CI gates remain unchanged. A manual Paper check is: select a live helper,
query inventory, dispatch a short movement inside its claim, compare actual
position in-game, then Stop; inspect each adapter receipt and confirm controls
become unavailable after the helper disconnects.
