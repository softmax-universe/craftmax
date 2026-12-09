# CraftMax Command Deck

A self-contained operator/observability sidecar for a prepared AIDE v4 workspace.
Ported from `aide-harness-v4`'s MIT-licensed `craftmax-last` archive (parent of
`afe8a483a8084b9bf029082cc293113ce9a44f56`), with the retired native/shadow-app
routing removed. The harness remains coworld-neutral.

## Required invariants

- Exactly one app (`craftmax`), one live `Aide2Bridge`, and one conversation.
  Deck `chat.send`, `chat.cancel` and `chat.history` are injected using that
  frontend's identity. In-game addressed owner `mc.heard` uses the same identity.
  There is no second `hello`, operator app or fake world capability catalog.
- The local relay requires first-frame token authentication and `aide.2` on the
  exact AIDE endpoints. It is loopback-only, not a hosted platform replacement.
  Internal RPC replies (including histories larger than 64 KiB) are consumed
  before forwarding to the bridge. Pending calls fail on disconnect, never replay.
- `Sidecar.pinThread(thread)` rejects foreign/unpinned message and busy-state
  events with diagnostics. A changed thread requires an explicit deck restart.
- The host pins `CRAFTMAX_BODY` and `CRAFTMAX_OWNER` to observed `h_...` / `p_...`
  identifiers. The helper selector cannot change these identities mid-session.
  Connector schema, capability, pacing, text-safety and adapter moderation remain
  authoritative. Direct controls never use RCON or bypass the Connector.
- HTTP success means local admission, not model completion or world success.
  Chat does not wait for Speaker idle/completion and permits mid-turn steering.
  Direct follow uses `wait_for: "started"` semantics via Connector `onStarted`;
  the observation and terminal adapter receipt are shown separately. Other
  actions also admit immediately and stream their receipts. Never replay an
  uncertain admission. Stop is a distinct action, not a follow renewal.
- Action chips derive their status from the inner Connector/adapter receipt, not
  RPC completion. Only adapter `done` is displayed as done. Rejected, failed,
  stuck and cancelled chips show the result code in red; hover for the note or
  expand for the receipt. Follow observations say started, not done. The strip
  counts active Factory tasks and coglet calls, not successful world actions.
- All rendering is local safe DOM/textContent, including Markdown and capability
  chips. GET `/` hydrates an escaped JSON boot snapshot. Host and Origin must
  match the loopback URL. Never expose the port through a tunnel or proxy.
  Event/error/chat/notice buffers and terminal-builder transcript cache are bounded.

## Suggested setup mechanism

Use Node >=24.12 (required by the v4 Controller), a checkout of
`softmax-universe/aide-harness-v4`, and an already prepared workspace with
`registry.json`, `coglets.git`, dependencies and configured Speaker/Factory model
routing. Stop that workspace's existing Controller before starting this launcher;
this process owns its Controller, but does not stop any external process. It does
not provision providers, request inference keys, mutate registry/model config,
spawn a fixture owner, start Paper, or change the world's terrain during setup.
Use the current coworld-neutral v4 registry; a retired native `craftmax` entry is
refused.

From the CraftMax root:

    npm --prefix connector ci
    npm --prefix driver ci
    npm --prefix minds ci --ignore-scripts
    export AIDE2_HARNESS_V4=/absolute/path/to/aide-harness-v4
    export AIDE_WORKSPACE=/absolute/path/to/prepared-workspace
    export ADAPTER_TOKEN_FILE=/private/path/to/adapter.token
    export ADAPTER_URL=ws://127.0.0.1:25680
    export CRAFTMAX_BODY=h_observed_body
    export CRAFTMAX_OWNER=p_observed_owner
    node examples/aide-command-deck/run.mjs

Open the printed `http://127.0.0.1:25800` URL. `COMMAND_DECK_PORT=0` selects a free
port. Join Paper and claim/spawn the pinned helper normally. Obtain IDs from
trusted live discovery (not display names or account UUIDs). The private relay
bootstrap is temporary, mode 0600, and never replaces the workspace bootstrap.
SIGINT/SIGTERM closes the owned Controller, bridge, SSE clients and relay.

The cockpit has a persistent Current Task / Active Goal strip, HP/position/owner
and distance HUD, inventory sync, chat, running work, bus/actions and diagnostics.
At 1440px it is split-stage; at 900px it is compact; below 860px helper controls
move into an opaque focus-trapped drawer with a dismissible backdrop.

Direct reflex controls: Follow owner, Go to observed owner XYZ, Stop, Inventory.
The operation's accepted ID links to streamed outcomes. `/api/history` retrieves
and projects public shared-thread history; it never sends history to the bridge.
Factory observation is read-only and optional when its SQLite store is absent.
Terminal transcript projections are cached; active transcripts remain live.

See also [AIDE fast loop](../aide-fast-loop/README.md) for the separate latency
benchmark and its physical-proof boundaries, and [Connector](../../connector/README.md)
for transport/owner-text custody. Do not attach two Connectors to one adapter:
a second adapter connection replaces the first.

## Verification and proof boundary

    node --test examples/aide-command-deck/test/*.test.mjs
    npm --prefix connector test
    AIDE2_HARNESS_V4=/path/to/aide-harness-v4 node --test examples/aide-command-deck/test/*.test.mjs
    repopt doctor . --run-probes --quiz

The default suite runs offline real HTTP/WS + real Connector/Aide2Bridge fixtures,
safe-DOM execution tests and redaction/thread/escaping/buffer/cache regressions.
Timing assertions measure local chat admission (<15ms) and warmed loopback direct
admission (<50ms), not Speaker inference or Paper completion; host load affects
latency. The opt-in v4 test exercises the actual Controller and message-router
with a fake adapter and no inference. It proves shared history for deck/in-game
owner messages, not live model behavior, physical Minecraft movement or launch
readiness. CI runs the default suite in `driver-unit`.
