# Connector transport foundation (Part of #41)

`index.mjs` is the endpoint-facing library. The separate [authenticated runtime
binding](runtime/README.md) reuses a byte-pinned actual coglet SDK, CBOR protocol
and durable custody. Neither component runs helper minds, chooses models or
installs anything on a host server.

Install and verify from the repository root (Node 22+):

    npm --prefix driver ci
    npm --prefix connector ci
    npm --prefix connector test
    npm --prefix connector run it

The shared v0.1 validator is imported from `driver/src/schema.mjs`; retain the
checkout layout and driver dependencies. There is no copied second schema set.

`actionObservation(result)` returns frozen `{op, body, click}` metadata for an
actually dispatched completed result, bound to that exact result object's identity
in a WeakMap. `click` is present only for villager speech. This host-only diagnostic
comes from the admitted JSON snapshot, never by re-reading caller args or getters.
It changes neither results nor wire messages; unknown/local results return undefined.
Metrics consume it after completion and never expose body/click as labels.

## ExpectedDelta no-repeat admission

Required invariant: a helper cannot dispatch a fourth identical expected mutation
on the same live route after three consecutive terminal surprises. Identity is
`(op, args)` from the validated JSON snapshot, with object keys sorted recursively
and array order preserved; transport IDs and deadlines are excluded. An adapter
receipt with non-`done` status, or an explicit zero mutation delta, is a surprise.
Protocol rejections count too; local pacing/disconnection is not an adapter receipt.

`expected-delta.mjs` tracks block operations (dig/place/collect/clear_area/fill_area/
blueprint/harvest/interact), inventory take/store/pickup/craft/smelt/eat, owner give,
and optional till_sow/ignite/attack/sleep/torch and trade buy (not trade list).
It uses `changed` array length/numeric value, `count`, `given`, trade `delta`,
or forced torch `placed: false`; missing evidence is not invented zero. Unforced
torch may legitimately report `placed: false`, and attack `killed: false` can
still be progress: only non-done receipts surprise for those cases. A successful nonzero result resets the
streak. A different admitted mutation starts a new streak. Reads, speech, previews
and Stop neither count nor clear it. Routes/body incarnations are isolated.

Further identical attempts return `source: local`, `status: cancelled`,
`code: stall_detected`, and `evidence: {op, surprises: 3, limit: 3}` without a send.
Expected mutations on one route serialize until terminal custody (`paced` while
pending), so concurrent calls cannot run ahead of the cap. Other bodies and Stop
remain available. No queue, retry, elapsed-time watchdog, or new wire code exists.
Tests (pure Node and loopback dispatch, not Paper):
`node --test connector/test/expected-delta*.test.mjs`.

## Optional streaming model adapter

`model-stream.mjs` exports `streamingModelBackend({url, model, headers,
inactivityTimeoutMs, maxWallMs, clock, fetchImpl})`, a host-supplied live
model-port adapter. Import it explicitly and pass it as `backend` to
`createModelPort({mode: 'live', backend})`; it is not selected by default and
does not change the Minecraft `Connector`, AIDE bridge, or recorded demos.
Only the host supplies credentials; no automatic retry or redirects are allowed.
HTTPS is required except on loopback, and URLs cannot contain credentials,
queries, or fragments. Keep secrets in host headers, never prompts/logs.

The adapter requests OpenAI-compatible chat-completions SSE and strict JSON
schema output. It recognizes `content`, `reasoning`/`reasoning_content`, and
single-tool `function.arguments` deltas. Only parsed nonempty token fields
refresh inactivity, not network bytes, SSE comments, role/name/usage frames, or
empty deltas. `[DONE]` is mandatory; truncated/malformed or multiple-choice/tool
streams fail closed. It buffers bounded output and returns JSON only after full
completion; the model port still applies the requested schema before delivery.

Required invariant: inactivity defaults to 30s (maximum 120s), with a separate
absolute wall cap defaulting to 10min (maximum 1h). Timeout codes are
`model_inactivity_timeout` and `model_max_wall_timeout`; failed calls expose no
partial output. Abort releases the reader and request; all timers are per-call.
Suggested mechanism: use the shared host deadline implementation described in
[`minds/model-port/README.md`](../minds/model-port/README.md). Standalone adapter
`complete(request, {signal})` calls are also bounded by adapter options. The
model port consumes its normalized `stream` instead, so port/config limits are
authoritative without nested timers. Provider `length`/`content_filter` or
unknown finish reasons fail closed even if the buffered JSON parses. No live models in tests:
`node --test connector/test/model-stream.test.mjs`.

## AIDE 2 app bridge

The optional trusted-approval `mc_build` local controller job and its paginated
`mc_build_status` sensor are documented in [creative-build.README.md](creative-build.README.md).
They use ordinary Connector acts; no server build operation or free stock is added.

Owner stop/come replacement ordering and its recorded/real-harness Paper tests:
[owner-preemption.README.md](owner-preemption.README.md). Cancel delegated work
before stopping the body; a body Stop alone does not retire Factory producers.

### App-owned registration boundary

Required invariant: CraftMax's `hello` `guide`, sensor/actuator descriptions and
self-contained JSON schemas, together with `coworld-minecraft-api`, supply all
Minecraft operational semantics to a generic Speaker. App-specific guidance is
never baked into the AIDE v4 harness. No Minecraft standing prompt or harness tool description is
required. In `aide-harness-v4` PR #15 (`2e6b007c`), the Speaker alone owns hello
registrations; `coworld.new` / `registration.changed` wakes no longer exist.
PR #16 (`4fee46d7`) uses free-text `task_create` `reason`, not a fixed
`missing_skill` enum. Capability changes still use replacement hello catalogs.
The generated catalog contains public app/wire semantics, not internal runtime
names. Suggested mechanism: canonical `registrationDigest` suppresses unchanged
unions; descriptions and guides have no timestamps or route insertion order.

- Never guess `h_...` bodies or `p_...` players. Discover bodies through live
  `mc_state` / `body_appeared`, or `mc_bodies` if advertised. Owner player IDs
  come from `body_appeared.data.owner.player` / `mc_bodies` metadata, not state
  owner presence/position. Ask when body/owner selection is ambiguous.
- Subscribe to `mc_state`. Treat it as subscribe-only unless the current hello
  advertises pull. This bridge preserves its advertised cached-state pull;
  it is not a fresh world query. Pull `mc_query` with
  `{body, deadline_s, args: {what: "inventory"}}` for inventory queries.
- Blocker explanations use the selected body's latest `data.task` and actual
  action `source/status/code`, not a guessed mode. The app-only `activity` beside
  `data` adds `task_id` and, only for an exact current-route pending action match,
  `operation` (for example `mc.clear_area`). Unknown tasks retain only their ID;
  idle state has no `activity`. Cached observations are not terminal receipts or
  freshness guarantees. No extra wire fields or raw action arguments are added.
  Name the clear job/task and offer to cancel before coming. Status questions do
  not cancel work; replacement requires owner agreement and a successful Stop
  receipt. `away_work: on` permits bounded offline work, never prevents coming to
  an online owner. Do not claim omitted settings were observed or invent a reason
  for an unexplained refusal. This guidance lives in this app's hello and tool
  descriptions, not the generic harness.
- `mc_follow` action args are `{player, dist, seconds}`, not `duration_s`.
  Set `deadline_s >= seconds` (maximum 60); default 30 cannot cover longer
  follows. `wait_for: "started"` returns `source: "observation"`,
  `status: "started"` for a matching task, not completion. Default `completed`
  waits for the terminal Connector outcome. Stop with `mc_stop`, `args: {}`.
- `mc_reply` action args are `{text}`: owner-only Minecraft chat, distinct from
  conversation `send_message`. Host-pinned conversation delivery may also render
  chat, so do not duplicate delivery via both paths. OwnerTextGate/moderation
  can suppress/drop/rewrite; report adapter `result.evidence.shown` and
  `result.evidence.moderation`, never assume requested text was shown. Inspect
  `source` and `result.status/code`; local dispositions are not world success.
  Never replay uncertain actions or chat.

`aide2.mjs` is the app-facing AIDE 2 entrypoint. It uses `aide.2`, authenticates
with the first `{auth:{token}}` frame, waits for the relay binding and registers
with `hello` on `/v2/workspaces/{workspace_id}/aide/2/frontend`. It follows
`softmax-universe/aide-harness` commit
`aed968bd6d28cd81dd81c54accaff313a32beb89` (`aide/contract.js`, `registration.js`,
`client.html`, `aide/GUIDE.md`) for historical 0.5.x interop; the current contract
is AIDE 2 `0.6.0`, as specified below. The AIDE 1.0.0 Python shim has been removed.
Frozen legacy captures are historical evidence only, not AIDE 2 qualification.

Required invariants:

- Authorize every server/helper on this Connector for the target workspace.
  A registration is a capability union, NOT a new authorization grant. Never
  share one bridge/Connector with unrelated workspaces or a second lifecycle owner.
- Every world query, act and cogent chat delivery uses `Connector.act`: advertised body
  capabilities, schema/length/deadline limits, pacing, `OwnerTextGate` and Paper
  moderation still apply. No raw adapter-send callback is exposed.
- Never retry an uncertain action or chat automatically. Relay loss or backend
  presence replacement stops the owned Connector (and thus its adapter session),
  invalidates old replies and discards subscriptions. Reconnect registers fresh
  capabilities; the harness must subscribe again. Disconnect is not world rollback.

### Offline recipe graph and material plans

`mc_recipe` is a local read-only pull sensor, not an actuator or subscription.
It needs no body and stays advertised without live helpers. Examples:

    pull {sensor: "mc_recipe", args: {item: "stone_bricks"}}
    pull {sensor: "mc_recipe", args: {item: "lantern", count: 12, mode: "plan"}}
    pull {sensor: "mc_recipe", args: {recipe: "armor_dye"}}

Item/recipe identifiers accept bare names or `minecraft:` names at this boundary;
the response uses qualified names. Unknown identifiers fail `not_found`; invalid
fields/counts fail `invalid`. Count is a total requested quantity, maximum 1,000,000.
Recipe queries preserve every fixed-output alternative, exact shaped grids,
resolved tag members, yields, workstations and cooking times. Recipe-ID queries
also expose native dynamic/smithing definitions without inventing fixed outputs.
The graph contains all 1,407 vanilla 1.21.8 recipe definitions and 37 referenced
item tags; `minecraft-data` validates the versioned item registry. See
[`data/README.md`](data/README.md) for provenance and reproducible generation.
Server data packs and later game versions are not included.

Required invariant: plans are advisory, not observations, access grants or crafting
receipts. The sensor performs no adapter request or world mutation. The app-owned
hello includes the architectural palette and creative-versus-survival guidance.
Creative direct placement still requires confirmed mode, advertised capability,
claim/reach and placement-state checks; recipes never imply an actuator exists.

Suggested mechanism: `mode: "plan"` selects a deterministic bounded recipe DAG,
then calls `minds/crafting/plan.js` with explicitly hypothetical base materials and
required existing workstations. `plan.status: "planned"` returns dependency-ordered
steps, `base_materials`, `workstations` and assumptions. It does not use inventory,
build workstations, mine materials or execute a furnace controller. Whole batches,
shared surplus and fresh coal per smelt step are conserved. Default plans use
ordinary stick/torch/nugget and raw-metal recipes rather than equipment recycling;
compression-cycle resources such as raw metals/coal/wheat are supplied base stock.
This is neither an alternate-recipe search nor a global minimum-cost optimizer.
Unsupported component/remainder transformations and unresolved cycles return
`status: "blocked"`, a blocker and no partial steps.

Override choices with `recipe_choices: {stone_brick_stairs:
"stone_brick_stairs_from_stone_stonecutting"}` or `ingredient_choices:
{smelts_to_glass: "red_sand"}` alongside `mode: "plan"`. Tag keys omit `#`;
values must be real members, recipe outputs must match their keys, and cycles are
rejected. Planning supports plain-stack crafting, furnace smelting and stonecutting;
other recipe kinds remain queryable. The underlying planner still accepts only
trusted snapshots and never normalizes its own literal item identifiers.

Suggested embedding (the host supplies authenticated configuration and text context):

    import { Connector } from './connector/index.mjs';
    import { Aide2Bridge } from './connector/aide2.mjs';
    const connector = new Connector({servers, textSafety});
    const bridge = new Aide2Bridge({connector,
      platformURL: 'https://platform.example', workspaceId,
      token: process.env.AIDE_APP_TOKEN, // broker-injected; never put it in argv/logs
      app: {id: 'craftmax', name: 'CraftMax'},
      chatBody: trustedBodyId, chatOwner: trustedOwnerId,
    });
    bridge.start();
    // On SIGTERM/shutdown: bridge.stop();

Chat is disabled unless BOTH `chatBody` and `chatOwner` are pinned by the host.
Only that body's authenticated addressed-owner `mc.heard` is sent as `chat.send`.
Only new `chat.message` notifications in the acknowledged thread with role
`cogent` become `mc.reply` to that pinned body, provided its advertised owner
matches. User echoes, foreign threads, duplicate sequence numbers and chat history
are never rendered to players. A busy chat delivery is dropped, not queued;
`chat-result` exposes its real Connector disposition. No chat safety context means
no text dispatch. Other helpers' addressed chat remains available as a subscribed
sensor, not implicitly part of this chat thread.

AIDE 2 names must match `[a-z][a-z0-9_]{0,63}`: upstream rejects dots. Therefore
wire `mc.goto` is registered as `mc_goto`, `mc.state` as `mc_state`, and so on.
The operations and schemas under `spec/v0.1/` are unchanged. Registration inlines
all schema references (no remote fetches), registers all live supported ops except
read-only `mc.query` as actuators, and refreshes when the capability union changes.
Act accepts canonical `{body, deadline_s, args}` or unambiguous flat
`{body, ...actionArgs}`; omitted `deadline_s` defaults to 30 seconds. Explicit
invalid deadlines and mixed flat/nested fields are rejected. The normalized
request must pass the unchanged strict wire schema before dispatch.
For structure clearing, pull `mc_query` with `args:{what:"ground"}` from an open
column beside the structure. Its nullable `ground:{pos,block}` is the first visible
solid cell within 16 blocks below the helper feet voxel, in the same X/Z column,
loaded and claimed only. A roof sample is not natural ground. Confirm the surface
against neighbouring floor observations, or ask the owner if null/ambiguous/uneven.
For "remove the roof", "demolish this building" or "make it bigger", first query
`mc.query {what: "structure", seed: {x,y,z}, floor_y}` using the owner gaze and
confirmed surface. It returns the loaded, claimed connected component beyond the
16-block scan: `found`, `bounds`, `block_count`, `materials`, `roof_y`, `truncated`.
A truncated result is partial, and `roof_y` is only the highest solid layer, not
a semantic roof classifier. The aggregate includes occluded connected blocks but
never grants action sight/reach or permission to clear every cell in its box.
Omitted floor uses a terrain-material heuristic; always confirm it for demolition.

Set `mc_clear_area` box bottom to surface+1 AND `floor_y` to the surface block Y.
Keep that floor fixed through all chunks; never lower it as the helper descends.
The adapter excludes cells `y <= floor_y` before reads, approaches or dig creation.
The original box still must fit 96 cells; receipts cover eligible cells only.
Do not substitute collect/unbounded dig for clearing structures. Excavation needs
explicit owner intent and a separately confirmed lower bound. These are app-owned
hello/schema instructions; no Minecraft code or prompts belong in the harness.

`mc_query` pull still requires the complete canonical wire arguments:

    act  {"actuator":"mc_stop","args":{"body":"h_00000001","deadline_s":10,"args":{}}}
    pull {"sensor":"mc_query","args":{"body":"h_00000001","deadline_s":10,"args":{"what":"inventory"}}}
    act  {"actuator":"mc_goto","args":{"body":"h_00000001","x":4,"y":78,"z":2}}
    pull {"sensor":"mc_bodies","args":{}}
    pull {"sensor":"mc_state","args":{"body":"h_00000001"}}
    subscribe {"sensor":"mc_state","interval_ms":100}
    unsubscribe {"sensor":"mc_state"}

Discovery pulls return `{value:{bodies:[...]}}`. `mc_bodies` lists live IDs, names,
kinds, owners and capabilities (plus server); `mc_state` returns the latest
received state per live helper, optionally filtered by body. Unknown bodies or
helpers with no received state return an empty list, never an invented snapshot.
Gone/disconnected helpers and backend lifecycle resets discard cached metadata.
Act returns `{result: connectorOutcome}`; `mc_query` returns `{value: connectorOutcome}`.
Both preserve `source`, request `id`, and the original adapter `result` (or explicitly
local/protocol disposition); neither fabricates a success from transport admission.
Invalid/unsupported AIDE requests return JSON-RPC `-32000` and `error.data.code`.

Subscribe sensors: `mc_state` reports `{bodies:[{server,...eventParams}]}`, one latest
`mc.state` per live helper; `mc_heard`, `menu_chosen`, `villager_clicked`,
`body_appeared`, `body_gone` report ordered `{server,...eventParams}` events. `sense`
notifications carry `sensor`, subscription-local `seq` (starting at 1), and either
`value` or `events`/`dropped`. Replacement subscribe resets sequence/interval.
Minimum interval is 50ms; events retain at most 64 pending entries per sensor and
report overflow. Initial state is pushed immediately, then only on changes;
state snapshots retain at most 256 bodies. Under the 0.6.0 contract, catalog-only
hello retains subscriptions to still-registered sensors. Presence changes or
connection loss end subscriptions and discard pending events, without replay.

Transport bounds: fatal UTF-8/lexical-depth/node/string checks, 64KiB incoming
frames, 100 frames/s (burst 200), 1MiB outgoing/backpressure ceiling, bounded RPC
and handshake timers. Up to 1,024 unique inbound request IDs are retained per
backend connection for duplicate suppression, including in-flight actions; once
full, fresh requests return `busy` until reconnect (new work only, never replay
uncertain effects). Production relay TLS is mandatory off loopback. Credentials
and private frame contents are not logged by this bridge.

Connector already sends WebSocket pings every 10s and treats budgeted ping/pong
control frames as receive liveness, fenced to the current socket. Idle helpers
therefore do not need actions or fabricated state events to stay registered.
A peer that stops replying still enters silence backoff (default 30s).

Verification (fake adapter endpoint, real loopback WebSockets; NOT physical Paper):

    npm --prefix driver ci
    npm --prefix minds ci --ignore-scripts
    npm --prefix connector ci
    npm --prefix connector test
    npm --prefix driver test
    CRAFTMAX_AIDE_IDLE_MS=310000 node --test --test-name-pattern="idle ping/pong" connector/test/aide2.test.mjs

The blocker regression is also discovered by `npm --prefix connector test`:
`NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node evals/blockers/run.mjs`.
It replays eight explicitly authored synthetic replies against the actual hello
guide/schema and online/active-clear state (away off, omitted, and on). Three
golden replies name the clear job/task and offer cancellation; five negative
recordings include the reported away-mode excuse, an unobserved setting, appended
false settings and the wrong job. Exact golden grading rejects extra unsupported
prose; it is a finite regression oracle, not semantic moderation, live-model
accuracy, or a Paper reproduction. Tests never regenerate recordings. Explicit
authoring only: `node evals/blockers/author-recordings.mjs`; review full request
and purpose/prompt/schema hash changes before replacing recordings.

The long idle test uses production ping/silence intervals, asserts zero
re-registration/backoff over 310s, then disables pongs to prove failure detection.

Optional independent upstream-wire check (otherwise explicitly skipped):

    # Clean aide-harness-v4 checkout pinned to a95c88151e4b7ad1cbe33f611f37be59cb43a2a1
    # Node >=24.12 is required by the upstream TypeScript/SQLite backend.
    npm --prefix ../aide-harness-v4/controller ci
    AIDE2_HARNESS_V4="$PWD/../aide-harness-v4" node --test connector/test/aide2-v4.test.mjs

This runs the actual unmodified v4 Controller, AIDE interface, Message Router and
demo relay, with a deterministic registered test coglet (no model or Paper).
It checks FL-1 discovery/flat acts,
subscribe/sense/unsubscribe, exact error envelopes, backend chat idempotency,
UUID chat notifications reaching the pinned-owner text gate, and frontend close.

The pinned harness repository is private. Public CI runs the self-contained wire
regressions on Node22 and Node24; it does not claim backend interop. The actual
backend test is opt-in with an authorized clean checkout, and reports a skip
without `AIDE2_HARNESS_V4`. No harness source or cross-repository credentials are
published here.

The bridge speaks AIDE 2 0.6.0 (`aide-sdk` tag `v0.6.0`, `PROTOCOL.md`):
`aide.presence`, `chat.message` and `chat.state` dispatch by method even with IDs;
outbound requests and every `sense` get fresh UUIDs. Notifications get no replies.
Legacy id-less notices remain accepted, without granting extra action authority.
The slim bridge is retained instead of adopting the SDK: the v0.6.0 SDK automatically
reads chat history and retries delivery, unlike this live-only, no-replay host.
Its Node >=24 engine also exceeds CraftMax's Node22 baseline; npm returned 404
for `@softmax-universe/aide@0.6.0` during evaluation. No dependencies or upstream
source are vendored. IngressBudget/maxPayload, strict Connector schemas, host
chat pins and terminal 1008/4001/4003 stops remain in force.

Historical 0.5.x interoperability remains separately opt-in:

    # Clean checkout pinned to aed968bd6d28cd81dd81c54accaff313a32beb89
    npm --prefix ../aide-harness ci --ignore-scripts
    AIDE2_HARNESS=../aide-harness node --test connector/test/aide2-upstream.test.mjs

This starts the unmodified upstream relay and compiles the entire generated
registration with upstream's parser/compiler. Its hosting command is stubbed and
its backend is a deterministic protocol peer: no Docker/inference/real cogent or
physical Minecraft claim is made. The standard loopback suite covers all four
verbs, overflow/coalescing, duplicate act IDs, capability withdrawal, chat gates,
relay reconnect and backend replacement. Existing demo/Paper CI remains separate.

## Factory Ticket Sink (CM-1)

`createTicketSink(config)` in `ticket-sink.mjs` returns `{submit(ticket)}`.
It is an opt-in library, not an automatic chat-to-issue pipeline. The trusted
host selects the destination, credentials and publication policy. Player text
may be private: obtain appropriate consent before publishing it to an issue or
webhook. Never place credentials in tickets, config URLs, argv or logs.

    import { createTicketSink } from './connector/ticket-sink.mjs';
    const sink = createTicketSink({kind: 'file', path: './private/tickets.jsonl'});
    const result = await sink.submit({
      dedupe_key: 'trade-v1', gap_kind: 'missing_capability',
      target_repo: 'example/adapter', player_request: 'Trade with a villager',
      missing_ops: ['mc.trade'], advertised_ops: ['mc.stop'], body_kind: 'allay',
      summary: 'Add villager trading', created_at: new Date().toISOString(),
    });
    // {ticket_id: string, url: string | null, status: 'created' | 'duplicate'}

All listed fields are required; extra fields are rejected. `gap_kind` is
`missing_capability` or `synthesis_failed`; repo is `owner/repo`; ops are unique
arrays of dotted operation names (unknown future ops are allowed); `created_at`
is UTC ISO-8601 with seconds and optional three-digit milliseconds. Body kind is
a nonempty bounded string, permitting future body classes. Text/array bounds
are enforced before I/O. The host owns dedupe-key stability and scoping.

Configurations:

- `file`: `path` required. Creates parent directories and a private JSONL file,
  appending the ticket plus receipt. Reads prior keys after restart; serializes
  cooperating writers across sink instances/processes using an exclusive sibling
  `.lock` directory and fsyncs each record, including previously visible records
  before duplicate acknowledgement after a failed file sync. Directory entries
  are not fsynced: this is not a power-loss durability guarantee for newly
  created paths. Corrupt/incomplete JSONL fails closed.
  A crashed writer may leave a lock: inspect the file and confirm the writer is
  gone before manually removing it; locks are never stolen automatically.
- `webhook`: `url`, optional `bearerEnv` naming a credential environment variable.
  Sends JSON via POST and a SHA-256 `Idempotency-Key` derived from `dedupe_key`;
  requires a JSON receipt with the shape above. The receiver MUST durably enforce
  that key for duplicate suppression across restarts/processes. The sink caches
  successful receipts within an instance, including concurrent submissions.
- `github`: `repo`, optional `labels` (default `[]`), `GITHUB_TOKEN` environment
  credential. Lists all issue states with pagination, checks a hashed dedupe
  marker, then creates an issue with the structured ticket. Closed issues still
  suppress duplicates; PRs do not. `target_repo` must equal the configured repo.
  An optional `apiUrl` supports GitHub Enterprise or loopback tests. List/create
  is serialized across local instances, but GitHub offers no atomic issue-create
  idempotency: use one writer per repo across hosts/processes. Do not mistake
  this for distributed exactly-once delivery.

Remote endpoints require HTTPS (loopback HTTP is allowed for tests), no URL
credentials, and no redirects. `timeoutMs` defaults to 10 seconds (max 120s);
responses are capped at 2 MiB. Errors do not include response bodies, credentials
or endpoint URLs. There are no automatic POST retries: a failed/timeout request
can have committed remotely; reconcile its dedupe key before a manual retry.
Keep successful-receipt cache lifetime bounded by the host's sink lifetime.

Live AIDE refresh uses `registrationDigest(registration(connector))`: canonical
object keys, SHA-256, spec-ordered union of known live actuator capabilities.
`body.appeared`, `body.gone` and server status/reconnect updates trigger the
existing `hello` refresh path, including changes while hello is in flight.
Unchanged unions (including reordered ops or another server providing the same
ops) do not churn subscriptions. Every fresh relay/backend still requires its
initial hello even if capabilities match the previous connection.

Verification: `node --test connector/test/ticket-sink.test.mjs
connector/test/aide2.test.mjs` uses local files, child writers and loopback HTTP/WS,
without external issue creation or live credentials.

## Mesh membership and bearer files (Part of #45)

The opt-in `MeshDiscovery` host component reads a server operator-published file or
HTTPS URL every second (configurable 10 ms–10 s). Snapshot version 1 is:

    {"version":1,"servers":[{"id":"reference-a","url":"wss://adapter.example/","tokenFile":"reference-a.active"}]}

No inline tokens are allowed. `tokenFile` is relative to a separately mounted,
trusted absolute secret root. Separate files support per-server credentials;
several rows may reference the same file for per-mesh credentials. The entire
root and its ancestors must be operator-owned (do not allow untrusted directory
replacement or symlinked ancestors). Secret leaves are private regular files,
not symlinks/FIFOs; reads are bounded. Publish snapshots and secrets by atomic
rename. URL fetches use normal HTTPS verification, a bounded deadline/64 KiB
body and no redirects. Invalid snapshots retain the last-good membership and
emit only `discovery_failed`, never the parser input or credential/path details.
The source itself is trusted control-plane configuration, not a game observation.
Use network/OS ACLs to restrict which endpoints its publisher can reach.

    import { MeshDiscovery } from './connector/mesh.mjs';
    const connector = new Connector({servers: [], log: durableWireSink});
    const discovery = new MeshDiscovery(connector, {
      source: '/operator/mesh.json', secretRoot: '/operator/secrets',
      onError: reportDiscoveryError,
    });
    connector.start();
    await discovery.start();
    // On shutdown: discovery.stop(); connector.stop();

`reconcileServers` validates the whole snapshot before modifying membership.
Removing an entry or changing its endpoint URL immediately fences new admissions
(`draining` is an explicit local disposition). Existing requests keep their
original socket until every result finishes. Credential-only changes instead
mark `rotating` without disabling healthy helpers: work stays admitted on OLD
while long-lived receipts finish, and an idle boundary switches the connection
to NEW. Keep the overlap ring valid until NEW is verified ready; sustained
nonempty pending work may delay activation, not helper availability. Then the old
connection closes and the new credential authenticates; fresh announcements
repopulate routes. Re-adding an
unchanged entry before drain completes withdraws the removal. Every dial's
generation increases even after an ID is removed/re-added. Other servers stay
connected. There is no replay, hidden work queue, or fabricated drain result.
Ordinary network/timeout failures still have the existing explicit uncertain
local outcome: graceful drain is not a guarantee against failed servers.

The reference adapter rereads a one/two-line token ring on each bearer hello,
for WS, WSS and TLS; malformed/missing/private-mode violations deny new hellos.
It never logs the file contents. This is a reference fixture, not the host server's adapter.
the host server retains credential ownership and chooses its own issuance/secret-store path.
For disposable/operator-generated bearer credentials, the value-suppressing
utility writes atomic fsynced mode-0600 files OUTSIDE this checkout:

    node connector/credentials.mjs issue /operator/secrets/a.ring
    node connector/credentials.mjs activate /operator/secrets/a.ring /operator/secrets/a.active
    node connector/credentials.mjs issue /operator/secrets/a.next
    node connector/credentials.mjs overlap /operator/secrets/a.ring /operator/secrets/a.next
    node connector/credentials.mjs activate /operator/secrets/a.next /operator/secrets/a.active
    # Observe connector health: new generation ready and expected body routes present.
    node connector/credentials.mjs revoke /operator/secrets/a.next /operator/secrets/a.ring

Provision the ring at the adapter's external `token-file` and active file at the
connector's `tokenFile`; on different machines distribute via your existing
secret store, never copy credentials through logs/argv. `issue` refuses overwrite.
This utility generates application tokens, not broker-vended credentials.
Do not use it to persist a broker-vended value. Keep OLD accepted until NEW is
verified healthy. Revoke denies OLD on subsequent authentication; it does not
cancel existing authenticated sessions. For an active compromise use the existing
operator kill/session shutdown too. TLS certificate issuance/rotation is not
implemented by this bearer utility. Historical bearer strings remain in memory
for log redaction, including echoed values/keys after their membership is gone;
rotate the process under supervisor custody to reclaim that history.

Verification: `npm --prefix connector run it` includes socket discovery/rotation
regressions. `TokenFileTest` exercises actual Java Endpoint + Node Connector
(23 admitted results), not Paper behavior. `npm --prefix connector run paper:mesh`
owns one isolated disposable Paper server and actual owner; it proves 24 unique
results, two world/client/audit-checked placements, held-receipt rotation and
removal with zero cancellations. Run `node connector/paper/verify-mesh.mjs DIR`
on its evidence directory. The heavy proof runs on main/schedule/manual only.
[Capture and remaining scope](../docs/evidence/mesh/README.md).

The authenticated runtime binding still uses its immutable supervisor snapshot;
this opt-in host component does not bypass its enrollment or grant fences.
Production runtime integration and a real runtime-image secret scan remain open;
no source archive/JAR scan is misrepresented as an image scan. Issue #45 stays open.

## Host API

Security controls and operational limits are frozen in [ADR-001](../docs/adr/001-connector-security.md). Default ingress: 65,536 bytes/message, depth32, strings/keys16,384 units, 8,192 values, 2,000 frames/s with burst4,000 (including ping/pong), and 10,000 aggregate routes. Compression/binary/invalid UTF-8 and credential-bearing URLs are refused. Trusted host options `ingressRate`, `ingressBurst`, `maxRoutes` tune finite ceilings; they never change negotiated action admission. See [security evidence](../docs/evidence/connector-security/README.md) for fuzz, audit and all-layer checks.

    import { Connector } from './connector/index.mjs';
    const connector = new Connector({
      servers: [{ id: 'demo-a', url: 'ws://127.0.0.1:25680', token }],
      log: (entry) => durableWireSink(entry),
    });
    connector.on('notification', ({ server, message }) => dispatch(server, message));
    connector.on('status', (status) => observe(status));
    connector.start();
    // Wait for body.appeared; act never queues while disconnected.
    const outcome = await connector.act('mc.stop', helperId);
    connector.stop();

`token`, `durableWireSink`, `dispatch`, `observe`, and `helperId` above are host
inputs, not provided credentials or a new runtime protocol. Load credentials from
a protected token file/secret source, never CLI arguments or a committed config.
Only loopback `ws` is permitted; remote endpoints require `wss` and normal TLS
certificate verification. Config IDs are trusted server identities. An endpoint's
reported hello server name cannot replace its configured identity.

## Semantics

- A connection authenticates before it owns routes. Equal-jitter exponential
  backoff waits 1–2 s initially and caps at 2–4 s so a long outage cannot leave
  a returned endpoint sleeping through the 10 s route-recovery budget. The 4 s
  retry ceiling leaves room for the default 5 s handshake and fresh announcements;
  it is not a hard SLA under host stalls or an unresponsive endpoint. TCP success
  alone never resets backoff. A valid hello does. Authentication/version/replacement
  close codes 4001/4002/4003 disable automatic reconnect to avoid credential/replacement loops.
- Every dial has a new generation. Closing a connection clears only its routes,
  settles its pending calls once, and fences late callbacks. Reconnect requires
  fresh hello/body announcements; no uncertain action is resent.
- The last valid `body.appeared` owns a route. A late `body.gone`, notification or
  close from a previous owner cannot remove or publish into the new owner's route.
  This is not a border-transfer protocol: current v0.1 has no arrived/departed
  event schemas. Automatic crossing resend remains unimplemented.
- `act` allocates a fresh connection-scoped wire ID, validates the action and
  capability, and checks advertised deadline/reply limits. Replies conservatively
  use the smaller class budget; no owner-class cache is kept.
- No hidden queue. Every successful hello negotiates smooth admission from
  `actions_per_s_connection` and `actions_per_s_body`: minimum gaps are
  `1000 / rate + 5` ms (a conservative timer/transport margin), independently per
  endpoint and per body on that endpoint. `minIntervalMs` (default 100 ms) may
  tighten the connection gap, never relax either advertised budget. The pending
  cap (default 1,000) still applies. Early calls return local `paced` immediately;
  they are not scheduled or retried. Idle time earns no burst credit.
  Admission is rechecked after the synchronous log hook, immediately before send;
  cadence starts after serialization/send completes. A reentrant log hook may
  consume admission and cause the outer logged attempt to return local `paced`
  without a wire send. Outbound log entries therefore describe attempts, not proof
  of transmission/application. Reconnect discards old admission timestamps and
  requires fresh hello budgets/routes; it never releases old calls or replays
  uncertain actions. Expired body timestamps are pruned on admission checks.
  The optional monotonic `now` function is an admission-only deterministic test
  seam; production defaults to `performance.now()` (liveness/deadline timers are
  unchanged). The driver's queued `pace:true` is a different client contract.
- Return values include `source: adapter|protocol|local`. Only `adapter` results
  came from the host server's endpoint. `local` dispositions (`disconnected`, `paced`,
  `bad_args`, `unsupported`, `limit_exceeded`) are host API values, not v0.1 wire
  responses and not evidence of world success or rollback. `protocol` carries
  the endpoint's JSON-RPC error. A missing receipt closes the connection at the
  action deadline plus 5 s grace; uncertain work must be reconciled from fresh
  world state by the future host, not replayed by this library.
- WebSocket ping/pong, handshake and silence timers bound dead transports.
  Invalid frames/sequence regressions fail closed. Completed duplicate responses
  cannot generate a second returned outcome. No completion history grows forever.
- Capture the `status` event's `backoff` record to diagnose reconnect loops. Its
  additive fields identify `cause` (result/silence/handshake timeout, peer close,
  socket error, protocol failure, control rate limit, refused safety stop, or
  generic transport), `receiveAgeMs`, pending count and, when present, one
  `pendingAction` (`id`, `op`, monotonic `ageMs`, requested `deadlineMs`). For a
  result timeout this is the exact expired action; otherwise it is the oldest
  pending action. Peer-close records include only `closeCode`, not the peer's
  untrusted reason text. Diagnostic fields are credential-redacted; they are not
  wire receipts. The event still runs only after fencing and scheduling retry.
  A 30s action deadline + 5s result grace can terminate with 1006 despite healthy
  pongs: do not confuse receipt loss with silence or weaken cancellation/replay
  fences based on a close code alone. Non-retrying shutdowns do not emit backoff.
  With owned Paper and both optional builds enabled, `npm --prefix connector run
  paper:build-liveness` checks 95s of repeated fill/blueprint/pull activity through
  the real Aide2Bridge and a scripted relay. It runs in the main/scheduled/manual
  `paper-stories-and-soak` matrix, not fast PR smoke. See the scoped, unreproduced
  incident report in `docs/evidence/ws-build-investigation/`.
- The synchronous log hook receives each session-valid inbound and every outbound
  JSON message with server/generation/direction. Token strings are redacted,
  including an echoed credential; sink failure disables the connection. A no-op
  hook is allowed for tests. Durable format, retention, privacy and trace IDs
  belong to #44; this library does not claim a durable complete wire log yet.

## Mandatory text custody (Part of #71)

`act` is this library's only public send method. For `mc.reply`, `menu.open`,
and `villager.say`, it now requires host text safety; omission fails closed with
local `text_suppressed`. There is no `unsafe`, raw-frame or per-call bypass.
Non-text actions keep their existing behavior. This change does NOT guard the
separate `driver/src/client.mjs` fixture client, its CLI/MCP/examples, or all
future runtime integrations. The universal #71 acceptance box stays open.

Configure an authenticated synchronous host lookup, never action/model fields:

    textSafety: {
      root: '/host-owned/private/persistent-text-state',
      context: (body, {server, generation}) => trustedCurrentContext(body, server, generation),
    }

The lookup returns `{owner, available, policy}` with current owner identity,
`owner_online`, `reply_allowed` and `data_class` in `policy`. Villager responses
also require current `{villager, click}` bound to the clicked player/owner.
The gate replaces `policy.reply_chars` with the authenticated route's hello
budgets; pre-existing conservative smaller-class reply admission still applies.
All Connector instances/helpers for one owner MUST share the same persistent
local root, also shared with other `OwnerTextGate` hosts. The parent must exist;
the gate creates/checks a private 0700 root and owner-hashed safety directories.
Never use a per-helper/session temporary root in a real host. Directory I/O and
corrupt state fail closed. See [custody contract](../minds/reply-filter/README.md).

Every visible field uses the shared pure filter and durable owner reservations.
Replies use `answer` purpose: arbitrary prose and unproven progress/completion
become the reviewed redirect, never a model-asserted job result. There is no
per-call template privilege. Menus preserve reviewed job/label semantics or
suppress the whole display; villagers currently permit only the welcome fallback,
not arbitrary pack prose. General skill template/pack semantics remain open.

A busy owner returns local `text_busy`, not a hidden queue or automatic retry.
Context, session, route, admission and hello budgets are reread at the durable
send boundary; text authority is checked again after the reentrant logging hook
and before the socket effect. A changed context aborts rather than sending old
text. Valid adapter drops ban the sent fields durably. Missing/protocol/malformed
receipts, disconnects and uncertain failures return local `text_safety_error`
and retain reservations, never manufacture an endpoint success/drop. Some
pre-effect aborts conservatively retain fences too; there is no automatic fence
cleanup or retry. Only authenticated matching adapter receipts release them.

    node --test connector/test/text-safety.test.mjs
    npm --prefix connector test

These tests inspect actual loopback socket frames with explicitly synthetic
endpoint receipts; they are NOT Paper/reference-moderator story-rate evidence.
The prototype API inventory catches a newly introduced public request/raw method;
it does not enumerate all repository send sites or sandbox a malicious host that
can modify transport internals. Intentional hostile driver conformance probes
remain unchanged and unfiltered.

## Evidence boundaries

Tests use real loopback WebSocket sockets with fake game endpoints. The 100-body
simulation checks two independent connections, route repopulation within 10 s and
200 unique applied request IDs; it does not restart Paper or prove physical-world
exactly-once effects. No fake-clock hour is described as a wall-clock hour.

## Real Paper faults (Part of #41)

With an owned disposable Paper server running and its environment loaded:

    eval "$(demo/server.sh env)"
    npm --prefix connector run paper:faults

Seven checks use this library for every helper action, the shared fault proxy,
and independent owner-client/RCON/equipment/audit observations: duplicate place,
running dig drop, actual 70-second held timeout, default missing-receipt fencing,
reordered state, kill mid-dig, and a truncated place frame. The driver connection
is used only to establish the shared fixture, then closed before Connector starts.
Reorder fails closed instead of delivering out-of-order state. A killed helper
has no route, so further actions return an explicit local disconnected disposition.
The long-delay check explicitly extends `resultGraceMs` to observe the real server
result; a separate check proves the default deadline+5s disconnect and no replay.
No audit row is converted into a fabricated wire result. This suite runs only in
the heavy main/scheduled/manual CI lane, not PR smoke.

Runtime binding and actual pinned coglet conformance commands/proof boundaries
are in [runtime/README.md](runtime/README.md). Negotiated admission is implemented
in the endpoint library and applies to runtime dispatch through that library.
The deterministic admission oracle sends 10,000 unique actions for 100 fixture
bodies over real loopback sockets with synthetic admission time and independently
checks rolling-second budgets. It is not Paper or a wall-clock-hour measurement.
The actual-hour acceptance is verified separately below; runtime conformance
remains a separate obligation. Issue #41 stays open.
Real dual-server restart proof is a separate bounded acceptance slice below.

## Actual wall-hour measurement (Part of #41-D)

    npm --prefix driver ci
    npm --prefix connector ci
    export JAVA_HOME="$(demo/jdk.sh home)"
    (cd adapter && ./gradlew --no-daemon jar -x test)
    CRAFTMAX_HOUR_OUT="$PWD/hour-evidence" npm --prefix connector run paper:hour
    node connector/paper/verify-hour.mjs hour-evidence

The [committed raw capture and provenance](../docs/evidence/connector-hour/README.md)
verify 3,600,257 ms wall time, 25,011 unique authoritative actions, 42 recorded
owner-visible replies and zero `rate_limited` at source
`6fed2541e5ebe57844cbd86fb257896c97f97628`. This historical capture is not
relabeled as a run of later integrated source. Run the offline verifier with
`--gzip` on `docs/evidence/connector-hour/20261205-41d-durable-v2`.

The capture command owns one disposable Paper server on loopback ports 29665/29675/29685 and
refuses occupied ports. It measures at least 3,600 real seconds using both
monotonic and wall timestamps, without the connector's admission-clock seam.
A real owner client remains online. Fixed authored text from
`paper/hour-replies.json` is the only reply source; no model or provider is called.
The fixture grants replies only to its pinned owner/body using the authenticated
current `body.appeared` owner/class/online data and live owner client. Its private
world-wide ledger supplies the mandatory production `OwnerTextGate`; no template
privilege or filter bypass exists. The corpus consists of the two existing reviewed
answer lines, not live-model completions or assertions of unobserved job progress.
Paired inventory-query attempts exercise immediate local `paced` refusals; only
Connector admits actions under the actual hello budgets. Each iteration awaits
receipts then sleeps 100 ms, so reply spacing (every 600 iterations) includes real
server latency, not a promised 60-second cadence. Nothing is queued or replayed.

Raw events preserve hello limits, every redacted wire attempt/receipt/state,
local dispositions, independent owner-visible replies and begin/end timestamps.
Independent adapter audit rows must reconcile one-for-one with transmitted IDs.
The verifier checks sustained activity/state delivery, rolling-second connection,
body and state budgets, complete UTF-8 state-envelope sizes, corpus hashes,
executed plugin identity and zero `rate_limited`. Synthetic verifier negative
controls are not an actual-hour capture. This single-helper recorded workload
is not multi-helper capacity, a model benchmark or coglet runtime conformance.
The command is intentionally not added to PR smoke or the full PR workflow.

For a bounded first-reply compatibility check (not an hour), after the same build:

    CRAFTMAX_HOUR_SMOKE_OUT="$PWD/hour-smoke-evidence" npm --prefix connector run paper:hour-smoke

This owns fresh loopback Paper ports 29765/29775/29785, reuses the hour's exact
Connector configuration, and checks every recorded line unchanged at the minor
owner's client plus independent action audit. An unsafe negative is redirected,
never echoed. Socket regressions also retain missing/offline/wrong-owner,
moderation-drop and uncertainty controls. Required invariant: legitimate authored
recorded replies cross the unchanged production safety gate and remain owner-visible;
the bounded smoke is a suggested mechanism, not the missing 3,600-second acceptance.
`verify-hour.mjs` remains unchanged and must reject a short or incomplete capture.

## Real 100-helper dual-server restart (Part of #41)

Required invariant: 100 real helper bodies on two disposable Paper servers; all 100
routes current within 10 s of authoritative server return; audit, blocks and consumed
items independently exclude double application, including an uncertain receipt.

Suggested mechanism (run from repository root, Node 22 and the demo JDK):

    npm --prefix driver ci
    npm --prefix connector ci
    export JAVA_HOME="$(demo/jdk.sh home)"
    (cd adapter && ./gradlew --no-daemon jar -x test)
    CRAFTMAX_RESTART_OUT="$PWD/restart-evidence" npm --prefix connector run paper:restart
    node connector/paper/verify-restart.mjs restart-evidence

The harness owns fresh temporary state and loopback ports 28665/28666,
28675/28676 and 28685/28686. It stops only its two servers, retains their state,
and writes timestamped wire/status/RCON/client assertions, full action audits,
server logs and a summary to the selected output directory (default: under its
printed temporary state path). Never commit token, RCON or player-key files.
An occupied port fails closed; do not stop another worker's server.

Fifty real spawn commands per server create 100 unique allay identities. Each
owner is an actual vanilla-protocol client; owners join sequentially to preserve
the default 20-player cap. All 100 helpers coexist and remain advertised with
owners offline. Each receives two distinct place actions, one before and one
after restart, with dirt 2→1→0 and two independently observed blocks. One
successfully applied receipt is held at the proxy, then Paper is stopped while
that request remains pending. The local disconnected disposition is not success:
its single authoritative audit row and preserved block/item delta reconcile it.
It is never resent.

Authoritative return is the first independent authenticated RCON `helper status`
reporting 50 loaded helpers after restart. Every new-generation `body.appeared`
has its own monotonic timestamp and is checked against that boundary; routes may
appear before the RCON probe. The other 50 routes must retain their generation.
Reconnect uses the real library's backoff with deterministic minimum jitter
(`random: () => 0`), not a shortened clock. This is an observed restart proof,
not a worst-case 10-second guarantee across all backoff phases. Harness action
spacing is not negotiated-admission or one-hour-limits evidence.

[Raw capture and provenance](../docs/evidence/connector-restart/README.md) are
verified offline by the regular connector tests, including corrupted-evidence
negative controls. The physical command runs in a separate main/schedule/manual
CI job, never PR smoke. Historical capture verification is not a fresh Paper run.

## Versioned file log and causal lookup (#44)

The optional `wireLog: new WireLog(freshPath)` constructor option writes the
[versioned NDJSON envelope](../spec/v0.1/log/README.md). The host owns the file and
must close it after stopping the Connector. Use an owned private directory and a
fresh path per process; creation is exclusive (0600), writes loop until complete
and fsync before dispatch/result release. Schema, size or I/O failure disables
the endpoint and fences dispatch. An incomplete crash tail must be reported,
never repaired by inventing a result. The legacy `log` callback remains a
separate host/custody hook, not this file format; old captures are not relabelled.

```js
import { Connector } from './connector/index.mjs';
import { WireLog } from './connector/wire-log.mjs';
const wireLog = new WireLog('/owned/private/session.jsonl');
const connector = new Connector({ servers, wireLog });
connector.on('notification', async ({ message, trace }) => {
  // Host serializes per helper and supplies its real step/model-port outputs.
  // Do not add model I/O or game logic to Connector itself.
  if (message.method !== 'mc.heard') return;
  const decision = wireLog.decision(trace, decisionData);
  // When a real host model call occurs, record its request/outcome (hash only):
  // wireLog.modelCall(decision, { request, outcome });
  await connector.act('mc.stop', message.params.body, {}, { trace: decision });
});
connector.start();
// On owned shutdown: connector.stop(); wireLog.close();
```

Contexts are immutable per-writer capabilities. Clones, other writers, other
helpers and stale server generations cannot bind an action. For direct/operator
actions without a triggering event, the action ID is its own root; no decision or
model call is invented. The receipt inherits request context while in flight; adapter/protocol outcomes
expose `outcome.trace`, so the next decision can cite the actual received result.
Local transport dispositions have no received-result context.
Multiple decisions on one trigger have distinct `cause_seq` branches; lookup
selects the target's ancestors and only model calls recorded before dispatch on
those decisions, not sibling actions or future model calls. Record a model call
before dispatching its dependent action; reuse a decision only when the earlier
calls remain applicable. Every observed same-session receipt for the action ID
is printed only for the same server/generation, including late duplicates with a
different root correlation. Reader and writer enforce causal parent roles and
request/receipt ID equality. Credential removal preserves schema-defined keys,
validated public framing and generated action IDs; the legacy callback retains
its conservative value scrubbing. Tiny synthetic bearers cannot corrupt the file
envelope or its join IDs.

    node connector/bin/trace.mjs /owned/private/session.jsonl action-<uuid>

The CLI emits ordered JSON rows (trigger, decision, model call if recorded, action,
received result if present); missing/ambiguous IDs, malformed rows, gaps, broken
causes and incomplete tails exit nonzero. Empty/missing receipts never imply done.
No report credential, report endpoint, production mind host or live model is added.
The runtime binding's separate durable admission ledger is unchanged.

Checks:

    npm --prefix connector test
    # With owned reference Paper running and demo/server.sh env loaded:
    npm --prefix driver run conformance -- --suite wire-log

The second command exercises actual Connector sockets plus the existing recorded
model port, and compares all recorded-window action IDs/results against real
`actions.jsonl` (including a server refusal). Negative oracle tests refuse lost,
extra, duplicate or altered records. The suite runs in the heavy demo CI lane,
not PR smoke; it is excluded from the partner-only kit because it imports the
Connector, model port and private server audit, not just the adapter interface.

AIDE 2 continuous follow confirmation
------------------------------------
mc_follow additionally advertises bridge-only wait_for: started|completed
(default completed), outside its nested args. started requires deadline_s >=
args.seconds and returns source: observation, status: started only after the
same live route incarnation emits mc.state with task equal to the action's
wire ID. This is not a synthetic mc.result or terminal completion. The option
never crosses onto the adapter wire. Connector's optional onStarted callback
provides that observation while its normal act promise and pending/deadline
remain responsible for the eventual terminal result/disconnect. Replaced
bodies cannot confirm old tasks; duplicate bridge IDs never replay actions.
