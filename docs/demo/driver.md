# Test driver

Dec 4, 2026 · In progress: schema validator, allay spike, connector and connection/bodies/results/movement/blocks/sight/talk/kill/reconnect/containers/pointing/menu/villager/haul/faults/mcp/examples suites and scripted story/terminal drive built; vanilla-human check pending

The driver plays Softmax's side of the [wire](wire.md) against an adapter. It has four parts, all in `driver/` (Node 22+, plain ESM, no build step):

| Part | File | What it is |
| --- | --- | --- |
| Connector client | `src/client.mjs` | Opens one session, sends `hello`, validates adapter messages against `spec/v0.1/`; reconnect with a fresh client. `act(op, body, args, deadline)` returns a promise of the one result; events arrive on an emitter. This is the first version of the connector in [design.md](../design.md#what-softmax-builds) |
| Owner client | `src/owner.mjs` | A Mineflayer player (4.39.0, the coworld-minecraft pin) that joins as the helper's owner. It runs `/helper` commands, clicks the allay, chats to it, and records what a player sees: block changes, the allay's position and name tag, lines sent to it |
| Conformance suite | `conformance/*.test.mjs` | `node:test` suites that drive an adapter through the connector client and check the world through the owner client |
| Demo script | `demo/allay-demo.mjs` | A short scripted story for people to watch |

There is also `bin/craftmax-drive.mjs`, which sends one action from the command line and prints the events and result, for poking at an adapter by hand.

## Mandatory product text boundary (Part of #71; not universal acceptance)

`src/client.mjs` applies `OwnerTextGate` to `mc.reply`, `menu.open` and
`villager.say` through ALL of `act`, `request` and `sendRaw`. Configure only in
trusted host code:

```js
const client = new Connector({url, token, pace:true,
  textSafety:{root: privateOwnerStateRoot, context: body => trustedCurrentContext(body)}});
```

The synchronous lookup returns `{owner,available,policy}` with current
`policy.data_class`, `owner_online:true`, `reply_allowed:true`; authenticated hello
supplies `reply_chars`. Villagers additionally require the current authenticated
`villager` and `click`, matching action body, clicked player/owner and token.
Missing/unknown/revoked context, async lookup, stale click or unavailable policy
suppresses text with a rejected promise (`WireError`), never a fabricated adapter
receipt. Replies default to answer purpose; there is no per-call template/raw/
unsafe permission. Menus are atomic, reviewed job/label pairs; no partial display
or relabeling. Villager prose has only the reviewed role-only welcome fallback.

Use the SAME persistent private local root and authenticated owner ID across
helpers, Connector/driver/other gates, processes and restarts. Existing
`minds/reply-filter/owner.js` hashed 0700/0600 ledger format is unchanged. Actual
correlated drops persist before returning; ambiguous receipts, I/O failure,
disconnect, timeout and process death retain uncertainty. No retry, expiry,
eviction or automatic reconciliation. Text request IDs cannot be reused within
this client, including reuse of a non-text ID; non-text replay remains supported.
A Connector is single-session: repeated/concurrent `open()` or `connect()` rejects,
including after close or a failed connection. Reconnect with a NEW Connector using
the SAME owner state root. This prevents queued work from inheriting another
socket's hello authority. Only responses received from the issuing socket AFTER
the text ID's actual issuance can settle that text request. Unknown/premature
responses remain diagnostic inbox entries, never delivery evidence or grounds to
clear an uncertain reservation; later genuine responses can still settle it.

ALL three text entrypoints cross `ActionPacer` first, even with `pace:false`
(which preserves only legacy non-text behavior). Context is
read at admission and again immediately before the socket effect, after tracing.
No second queue follows the gate. Cadence anchors after actual synchronous send;
admission resumes then, not after the receipt. A reentrant trace/context hook
that changes permission/session or sends another action supersedes the outer
text attempt. Queued caller data is snapshotted before admission.

`sendRaw` is now a canonical single request OBJECT API, not arbitrary bytes:
serialized strings, buffers, batches and ambiguous envelopes fail locally. Await
its text promise (including receipt validation/durable moderation outcome).
Non-text raw writes retain synchronous semantics; hello and physical actions
still work without textSafety. Outgoing text also requires successful hello.
`strict:false` never disables this boundary.

Intentional hostile/malformed conformance probes explicitly import
`driver/test-support/fixture-client.mjs`. It is a separate test-only transport,
not a constructor opt-out or product export. Do not import it from CLI, MCP,
examples or other product modules. Kit builds package its probe capability
separately and copy the exact reviewed text-gate dependencies under
`driver/vendor/reply-filter/`; archive-only import relocation keeps the kit
source-only without shipping model ports/recordings or legacy callback hosts. Product import graphs cannot
reach the fixture capability; extracted-kit regressions exercise the real gate.

`AgentSession` now installs that constructor vocabulary for the CLI, MCP and
examples, using one host-owned `~/.craftmax-text-safety` root. Endpoint/tool JSON
cannot provide owner/class/presence/permission. The host ingests validated adapter
notifications synchronously before dequeue and again at final admission. Current
helper ownership, class, online state and advertised text capabilities supply
helper authority; `body.gone`, observed offline/class changes, disconnect and
session replacement invalidate it. A private session/body custody epoch prevents
value-equal ownership or presence ABA from reviving old semantic evidence.

Villager authority is the latest authenticated `villager.clicked` snapshot plus
current local session/click/deadline checks. The local speech deadline is at most
2.5 seconds and discounts already-aged event timestamps; it is NOT a server
lease. Silent server-only revocation has no wire notification: the adapter remains
final authorization and may normally return `too_late`. That result consumes the
local click and is not retried. No helper-state polling invents authority for
arbitrary villager clickers.

Arbitrary tool replies remain answer-only. Fixed example acknowledgment and
follow-completion effects use an internal exact-action, clone-stable single-use
grant, bound to root/owner/session/body custody and checked against the frozen
reviewed vocabulary. Only an actually observed owner utterance or a confirmed
current follow receipt can create those effects; tool payloads cannot select
template privilege. Released internal IDs fail closed rather than becoming new
fallback requests. There is still only ONE final durable gate after pacing.

Recorded engineering exception (card ruling39058, amending only ruling38614's
frozen-vocabulary clause): the two pre-existing example strings `I heard you.`
and `Done following.` are the only additions. Removing them silences meaningful
positive examples; relabeling heard/follow as move-block completion is false.
They require single-use authenticated heard/follow evidence under current private
custody; plain CLI/MCP replies containing either stay answer-only and are rewritten.
The provenance regression hashes the entire frozen rules object after removing
exactly these two entries, so any third string or pattern/policy edit fails.

Product setup APIs (not MCP/CLI tools) create private `DirectMindHost`/`MemoryHost`
controllers and a `VillagerHost`. Install their shared pack/schema dependency with
`npm --prefix minds ci` as well as `npm --prefix driver ci` before using product
villager setup or running driver unit tests; the source kit resolves that same
validator from its bundled driver dependency tree. Controllers accept typed move-block jobs, not raw
reducer events/actions or caller-provided completion receipts. Only the actual
correlated socket result advances work; logical IDs are mapped to fresh wire IDs.
Memory persists structured facts/logical IDs/custody before effects, never trusted
prose. Loaded/legacy/uncertain entries are suppressed, not replayed. Physical job
resumption is not implemented. The owner-wide text uncertainty/drop ledger remains
shared across all surfaces/processes independently of these helper checkpoints.

The villager producer retains primary lines/citations/quest projection through the
existing validator/reducer/cache. Its distinct internal grant accepts only the
content-pinned reviewed demo-town pack, never an arbitrary pack path or a caller's
policy/allow callback. Current clicked player/class/click/custody and negotiated
length/diagnostic/drop checks still apply at the final durable boundary. Two-line
hint/role and cached primary-only variants stay intact; invalid/late model replies
leave the adapter's fallback armed. Other packs require separate vocabulary review.

The runtime body adapter (`connector/runtime/minecraft-body-surface`) sends only
the reviewed `answerApproved` lines, on the owner state the game server reports.
Configuration and grants are routing permissions, not owner/class speech authority.

The automatic AST/import census covers driver/connector/minds/evals/ops plus local
import closure. Every executable AST/invocation/import identity is review-pinned;
new raw sends, aliases, dynamic imports, re-exports and fixture reachability have
mutation controls. This is a conservative reviewed capability fence, not a JS
sandbox: dependencies, embedded executable strings, native/Python/shell internals
and runtime monkeypatching are outside its AST proof. Extracted product import
closure and actual sockets are checked separately. Fixtures retain hostile raw
transport; pure reducers have no product effect owner of their own.

Explicit uncovered semantics (product-fail-closed): program/haul/build/mine/small
jobs/limits/guard/team status vocabularies beyond the frozen reviewed templates;
new `minds/menu` multi-page `menu.*` jobs/titles/labels are likewise unsupported by
product projection (whole menus suppress; frozen simple job/label pairs remain);
legacy `minds/memory/index.js` and `minds/villager/runtime.js` callback delivery,
which the product graph cannot import; physical-memory resume and non-demo packs.
Unsupported jobs return a suppression reason, never a relabeled completion.
No universal acceptance or full story-rate claim is made; #71 stays OPEN and both
boxes remain unchecked. Loopback receipts are synthetic, not Paper moderation;
the separate real Paper pack proof covers both classes/hint/role/cache only.
Raw negative controls remain unchanged.

Verification: `node --test driver/test/text-safety.test.mjs` (including actual
SIGKILL/restart, both classes/all surfaces/routes and extracted-kit checks),
`npm --prefix driver test`, plus unchanged guarded owner gate suites.

## Three views of every check

A conformance test passes only when three independent views agree:

1. **The wire:** the result's `status`, `code` and `evidence`, and the events around it.
2. **The player:** what the owner client observed through the Minecraft protocol.
3. **The server:** a block read back over RCON.

So `mc.place` passing means the adapter said `placed`, the owner's client received the block update, and the server reports that block at that position. A second Mineflayer player, `Stranger`, joins for the tests that check what other players must not see.

## Encrypted transports

`npm --prefix driver run conformance -- --transport ws|wss|tls` selects the
transport for every suite; the server must already be serving that mode.
`endpointConfig` reads `CRAFTMAX_TRANSPORT`, `ADAPTER_AUTH` (`token` or `mtls`),
`ADAPTER_CA_FILE`, `ADAPTER_CERT_FILE`, `ADAPTER_KEY_FILE`, alongside the existing
host/port/token file. Config-file counterparts are `transport`, `auth`, `ca_file`,
`cert_file`, `key_file`. Missing a required file fails rather than downgrading;
server CA and hostname verification are always on. Mutual TLS omits the bearer
from hello. The connection's unknown fields, action/result schemas and cancellation
rules are unchanged. Only `connection` makes transport-specific assertions; the
fault proxy adapts framing below the other suites and forwards liveness end to end.
`SecureEndpointTest` exercises the actual Java encrypted endpoints for both auth
modes, rejects wrong/absent client certificates before any application response,
and checks framing bounds and slow-reader shutdown. Full main/scheduled Paper
conformance shards run all three transports; PR smoke stays bounded.

For a disposable encrypted demo (choose one transport and optional mTLS):

```sh
demo/server.sh down
CRAFTMAX_TRANSPORT=tls ADAPTER_AUTH=mtls demo/server.sh up
eval "$(demo/server.sh env)"
npm --prefix driver run conformance -- --transport tls
```

## Conformance suite

The `build` suite runs typed shapes, a 200-cell roof measurement and chest-removal/restock through the public pure reducer. `node evals/jobs/run.mjs --only build-shape` / `build-roof` / `build-restock` select individual gates. The roof prints measured timing, not launch clearance: #36 has not set a budget.

| Suite | Checks |
| --- | --- |
| `connection` | `hello` and its answer; a wrong token and a wrong version are refused and closed with the right close code; not-JSON, an unknown method and an unknown field each get the right JSON-RPC error and the connection stays open; a second connection replaces the first; `seq` increases by one |
| `bodies` | `body.appeared` after spawn and after every `hello`; capabilities match the schema; the [AI] name tag is visible to the owner client; `body.gone` on dismiss |
| `results` | Exactly one result per `id`; a resent `id` returns the stored result and the world changes once; a second task is `busy`; an operation the helper doesn't report is `unsupported` |
| `movement` | `mc.goto` arrives within `r` and the owner client sees the allay there; `mc.follow {player,dist,seconds}` stays within `dist` of the moving owner and ends `done` after `seconds` (no later than its deadline); `mc.stop` cancels with one result each; a short deadline gives `timed_out`; a walled-in target gives `mc.stuck` |
| `blocks` | Break and place inside the claim, seen by all three views; `not_in_claim` outside it and the world is unchanged; `out_of_reach`; `target_changed`; `inventory_full`; `no_item`; break time for stone is at least five times that for dirt |
| `sight` | `mc.query {what: "nearest_blocks"}` result and `mc.state` list a visible block and leaves out one hidden behind a wall; it never lists the stranger's inventory |
| `talk` | The owner's click sends `mc.clicked`; the stranger's click sends nothing; chat addressed to the helper sends `mc.heard` with the owner's data class; `mc.reply` reaches the owner and not the stranger; an over-long line for a `minor` is `rewritten`; a blocked line is `moderation_dropped` and nothing is shown |
| `kill` | A kill during a task gives `cancelled` / `killed` and `body.gone`; actions are `killed` until release; release sends `body.appeared` |
| `faults` | Duplicate place, mid-dig loss, real 70 s delayed timeout with progress, reordered state/seq, held kill cancellation and frame truncation; independent world, inventory and audit checks |
| `containers` | Take/store/view chests, barrels and shulker boxes; partial counts, no foreign-claim disclosure, reach/lock/capacity gates, pickup, idempotency and 100 seeded conservation steps, with three views; owner-attributed protection denial/mutation/kill/deadline injection |
| `reconnect` | Dropping the socket during a task cancels it (seen in the action log and by the allay stopping); reconnecting gets `body.appeared` again; the old `id`'s result is not replayed as new |
| `villager` | Click class/opaque quest state; token-bound moderated private answers, exact-once scripted fallback and late refusal; independent simultaneous/repeated clicks; offline/replacement, kill and operator fences; client/operator NPC views |
| `limits` | Audited per-body burst refusal with exactly accepted owner displays; real 5,000 light-block scene under the negotiated state byte cap with truncated=true; paced Paper actions and state byte/cadence checks |
| `menu` | Owner-only open/choose/close/replace; moderation, fixed local Stop, disconnect/replacement fences, duplicate slots, no item transfers, stranger window spoofing and single-use region; wire/client/operator evidence |
| `pointing` | Owner eye ray and position match the player and RCON; reference stick box is claim-clipped, volume-bounded and consumed once by an addressed instruction; refusals, stranger isolation and lifecycle resets cannot reuse stale selections |
| `haul` | The public pure mind (not a fixed action script) transfers ten mixed stacks over 12 blocks; 50 seeded real jobs inject protection/capacity/disappearance/kill/replacement faults and preserve every per-item total. Actual wire receipts, owner container/equipment packets and RCON agree; empty-plan replies use the recorded port only |
| `mcp` | An SDK stdio client initializes the actual MCP process, lists every action plus helpers/events, moves dirt with tools alone, checks inventory/world through owner and RCON, handles a rule refusal and concurrent stop, and long-polls owner chat |
| `examples` | The move-block, follow-owner and answer-owner scripts exit 0, with actual wire results and independent owner/RCON observations |

Install `npm --prefix minds ci --ignore-scripts --no-audit --no-fund` alongside driver dependencies before running the default suite. `demo/run.sh` does this automatically. Select individual job gates with `node evals/jobs/run.mjs --only haul` or `node evals/jobs/run.mjs --only conservation`; `--only memory` remains offline. Typed jobs are supplied directly; this does not implement natural-language chat grounding.

**Running it against someone else's adapter.** The suite needs to cause things only the server's operator can do (give a player a helper, set a data class, flip the kill switch). Those are not part of the interface, so they come from a config file that maps each fixture step to a command the suite sends over RCON or as the owner's chat:

```json
{
  "endpoint": "ws://127.0.0.1:25680", "token_file": "…",
  "minecraft": {"host": "127.0.0.1", "port": 25665, "version": "1.21.8"},
  "rcon": {"port": 25675, "password_file": "…"},
  "fixtures": {
    "spawn_helper": {"as": "owner", "chat": "/helper spawn Pip"},
    "claim_here":   {"as": "owner", "chat": "/helper claim"},
    "set_class":    {"as": "rcon",  "command": "helper class {player} {class}"},
    "kill":         {"as": "rcon",  "command": "helper kill {name}"},
    "release":      {"as": "rcon",  "command": "helper release {name}"}
  }
}
```

`conformance/config.demo.json` is this file for the reference adapter. The body suite also requires explicit `restart.stop` and `restart.start` command arrays: the local config invokes `demo/server.sh down|up`, while another operator supplies its own controlled restart mechanism. The runner executes suites serially because they share a disposable world and the owner account. The body suite intentionally restarts the server; never point this config at a production server. the host server would write its own. The suite itself needs no Softmax service: only Node, the endpoint, a test server that lets two bot accounts join, and RCON.

## Fault injection

`src/faultproxy.mjs` exports `FaultProxy({upstream, rules})`. It binds loopback on an ephemeral port by default; `await proxy.start()` exposes `proxy.url`, and `await proxy.close()` destroys both transports and cancels held/timed messages. It forwards ping/pong end to end rather than hiding a silent runtime. It records only fault direction/action/count/time, never payloads or credentials.

Rules match `direction` (`up` client-to-adapter, `down` adapter-to-client), optional `method`, `id`, `match(message)` and 1-based `nth`. The first eligible rule wins. Rules count per connection; `repeat: true` applies from `nth` onward. Actions are `drop`, `delay {ms}`, `hold {key}` / `proxy.release(key)`, `duplicate {copies}`, `reorder` (swap a pair starting at `nth`), `truncate {bytes}` (incomplete WebSocket frame followed by EOF), and `throttle {ms}` (minimum message spacing). Rules may be armed after observing actual task progress. No recovery policy or synthetic timeout result lives in the proxy.

```js
const proxy = await new FaultProxy({upstream: adapterUrl, rules: [
  {direction: "up", method: "mc.place", action: "duplicate"},
]}).start();
// Pass proxy.url to any WebSocket client, including the later connector or minds.
```

`npm --prefix driver run conformance -- --suite faults` runs six real-world cases: duplicate place, drop during dig, a genuine `timed_out` movement result delayed by 70 wall-clock seconds with unchanged progress, swapped state notifications detected by `seq`, kill while cancellation is held, and truncated place. Checks use the owner client, operator world/equipment reads, and fresh-baseline action-log rows; a disconnect is never interpreted as proof that nothing executed.

`eval "$(demo/server.sh env)"; node driver/conformance/repeat-faults.mjs` runs 20 invocations serially and writes TAP transcripts plus `runs.json` to `docs/evidence/faults/`, failing immediately on any failure or wrong count. `npm --prefix driver run conformance -- --proxy` runs every suite through an additional fault-free proxy; demo CI uses this gate. `CRAFTMAX_PROXY_URL` can route clients through an externally managed proxy. Never use these destructive fixtures against the host server or a production server.

## Demo script

`demo/allay-demo.mjs` runs after the conformance suite and prints each step as it happens. Each step is also asserted, so the demo can't quietly go wrong.

1. `Owner` joins, claims a plot and spawns **[AI] Pip**. The driver connects and prints `body.appeared`.
2. Owner clicks Pip → `mc.clicked`. Owner says "Pip, move that dirt onto the pillar" → `mc.heard`.
3. The driver answers with `mc.reply` ("On it."), then `mc.query {what: "nearest_blocks"}`, and finds the dirt block and the pillar in its result.
4. `mc.goto` the dirt, `mc.dig`, `mc.goto` the pillar, `mc.place` on top. The owner client sees each change.
5. The driver tries to break a block outside the claim → `not_in_claim`, and replies "I can't work outside your plot."
6. An operator flips the kill switch mid-flight → `cancelled`, `body.gone`. Release → `body.appeared`.
7. `mc.follow` while the owner walks ten blocks, then `mc.reply` "Done."

The "mind" here is a fixed script. Nothing in the demo calls a model.

## Driving it from a coding agent

Two ways, both thin layers over the connector client.

**Scripts.** A Node script imports `driver/src/client.mjs`, calls `act(op, body, args, deadline)` per step and awaits the one result. `driver/examples/` holds three short ones to copy: fetch a block and place it, follow the owner and report, answer the owner's chat. `AGENTS.md` gets a "drive the allay" section pointing at them.

**MCP.** `bin/craftmax-mcp.mjs` is a stdio MCP server that holds one connection to the adapter.

| Tool | From | Does |
| --- | --- | --- |
| `mc_goto`, `mc_follow`, `mc_dig`, `mc_place`, `mc_query`, `mc_stop`, `mc_reply` | Generated: one tool per action schema in `spec/v0.1/ops/`, with the schema's `args` as the tool's input plus `body` (optional when there is one helper) and `deadline_s` | Sends the action, waits for its result, returns the result. `mc_query` returns observations in its result |
| `helpers` | Hand-written | Lists the helpers seen in `body.appeared`, with capabilities and last `mc.state` |
| `events` | Hand-written | Returns events since a cursor, optionally filtered by `op`, waiting up to `wait_s` for the first one |

- **Adding an action to the spec adds its tool.** Nothing in the MCP server names an operation. The wire and MCP are both JSON-RPC 2.0, so a tool call maps field for field onto an action request and its result.
- **Events are the one part that isn't a straight mapping,** because MCP tools are call-and-return and events are pushed. The server keeps the last 1,000 events in memory and `events` reads them with a cursor, so an agent waits for the owner to speak with `events {op: "mc.heard", wait_s: 30}`.
- **A tool call lasts as long as its action,** at most 60 s. Rejections and failures come back as normal results with their `status` and `code`, not as MCP errors, so the agent can read the reason and react.
- **It adds no power.** Every call goes over the same wire and through the adapter's rules; the agent can't do anything the runtime couldn't.

## Watching it

- **The transcript** printed by the demo script: every wire message, with what the owner client saw beside it.
- **A person on a vanilla 1.21.8 client.** `BIND=<tailnet-ip> demo/server.sh up` listens on the tailnet instead of loopback and turns on the whitelist; `demo/run.sh --hold` leaves the server up after the script so someone can join, spawn their own allay with `/helper spawn`, and drive it with `craftmax-drive`.

## Paced endpoint acceptance

Use `new Connector({...endpointConfig(config), pace:true})` for negotiated admission.
Normal conformance fixtures enable pacing; the limits burst explicitly disables it.
Raw `request()`/unpaced `act()` intentionally remain available for fault tests; don't
mix them with paced action sends on a connection expecting a pacing guarantee.
`npm --prefix driver ci` is now also a prerequisite for Gradle's Node22 integration
check. `PacedEndpointTest` runs `conformance/paced-endpoint.mjs` into the actual Java
Endpoint and 100 server-agnostic fixture bodies: 10,000 actions/zero rate refusals.
This is not a 100-helper Paper scale test. Deterministic pacing unit tests additionally
check independent rolling windows and stalled timers without waiting for wall time.

## Commands

```sh
demo/run.sh                 # build the jar, start Paper, run conformance, run the demo, stop. Exit 0 = all passed
demo/run.sh --hold          # the same, then leave the server and adapter running
demo/server.sh up|down|wipe|env|status
npm --prefix driver test    # schema fixtures and client unit tests; no server needed
npm --prefix driver run conformance -- --config conformance/config.demo.json
(cd adapter && ./gradlew test jar)
```

### Agent-control implementation (slice 7)

The commands and examples are in [AGENTS.md](../../AGENTS.md#drive-the-allay).
The entrypoint is `driver/bin/craftmax-mcp.mjs`, backed by the pinned official
MCP SDK (stdio, initialization and tools protocol). `src/mcp.mjs` projects the
argument constraints and resolves references from every action schema, so tool
inputs are self-contained; no second operation list exists. `src/agent-session.mjs`
drains notifications independently of action promises, maintains live helpers
(including their last state), and retains only the most recent 1,000 events.

`events` returns `{events, cursor, truncated}`; each event has a process-local
monotonic cursor and the original wire notification. Read after the last returned
cursor, optionally filter by `op`, and wait 0–60 seconds. A gap is explicit after
ring overflow; cursors reset when MCP restarts. An action waits for the adapter's
result and returns its status/code/evidence unchanged; malformed tool arguments
are MCP tool errors, whereas rule refusals are normal results. Calls are concurrent
so `mc_stop` can cancel a pending task. EOF/SIGINT/SIGTERM closes the adapter
connection, and adapter loss makes tools fail closed; restart explicitly rather
than replaying pending actions. Stdout contains MCP only; credentials are never
printed.

The scripts are `move-block.mjs SOURCE_JSON DESTINATION_JSON`,
`follow-owner.mjs [seconds=2]`, and `answer-owner.mjs [wait_s=30]`. They require
an already claimed/spawned helper and an online owner, not operator credentials.
The last script waits for owner chat rather than simulating it or invoking a model.
The `mcp` and `examples` conformance suites create the disposable fixtures and
verify the actual processes and world, not mocked tools.

### Opening conformance

`npm --prefix driver run conformance -- --suite opening` (`T-CONF-opening`)
checks list/share up/share down/none/all on Paper, two concurrent owners,
sub-second withdrawal, retained-task completion, no excluded observations or
actions, persistent identity/cohorts, operator permissions and kill independence.
It restarts the disposable server and restores all before cleanup. Registered
in the default reference suite and the main/schedule/dispatch interaction shard;
not added to the heavy PR smoke. Client-adapter policy explicitly skips this
reference-only operator fixture; the six required client gates remain unchanged.
## Two-server border

`npm --prefix driver run conformance -- --suite border` runs a four-crossing,
16-item required-action haul against two real Paper adapters and Velocity.
Without `CRAFTMAX_MESH_MANIFEST` it owns an isolated temporary loopback mesh;
with a manifest it uses that explicitly prepared fixture. See
[`demo/mesh.md`](../../demo/mesh.md) for startup, ports, custody invariants and
non-goals. Main/scheduled CI runs this heavy fixture once, not on PR smoke.

Walker conformance: `npm --prefix driver run conformance -- --suite golem` uses
`/helper spawn Pip golem`, real owner/RCON views, nine-slot conservation, a Paper
restart and a three-deep pit plus excavated ramp. It runs in the main/scheduled
build shard across transports, not fast PR Paper smoke. It is reference-only; the
player-body client policy explicitly skips it without weakening its six required
suites.

## Product controller setup (partial #71)

`AgentSession` has host-only factories, not MCP/CLI action arguments:

- `createMindHost(body, {durable, claim, reach})`: typed move-block, haul,
  build and mine. Mine needs explicitly reviewed claim geometry/reach plus the
  current authenticated position and movement/inventory capabilities.
- `createSmallJobsHost(body, {claim: [box]})`: typed follow/come/wait and
  oak-log collect. `start({kind, params})` admits work; `snapshot()` is detached
  diagnostic state, not proof of delivery. Following renews bounded tasks; wait
  crosses a real stop barrier. Collection counts fresh inventory gain, never
  baseline contents, and will not approach above the admitted claim.
- `createProgramHost(body, {claim, named_places, allowed_blocks, capabilities,
  port})`: authenticated owner chat through checked move-block/come grounding;
  no raw program offers. Completion requires a subsequent observed world goal,
  not tree exhaustion or the place receipt alone.
- `createOwnerRepliesHost(body, {claim, named_places, allowed_blocks,
  capabilities, port})`: authenticated owner chat through the existing pure
  owner-replies boundary, private pending text and mandatory durable product
  gate. Exact status needs no inference; model-answer text remains closed to
  approved game answers/redirects. Real hello length limits and authenticated
  helper name are supplied by TextAuthority. This does not yet prove all minor
  stories: the reviewed-product prose fence redirects hostile ask/decline/answer
  variants, but the complete MIN02/MIN04 Paper corpora remain unexecuted.
- `createLimitsHost({bindings, config, metricsKey, port})`: one runtime per
  session across its configured helpers. Bindings carry body and the same
  trusted instruction context as above. All three numeric budgets and the
  private metrics key are explicit host setup, not defaults or player input.
  Authenticated exact stop bypasses exhausted inference/instruction budgets.
- `createGuardHost(body, {claim})`: passive authenticated observations and
  private owner reports. Omission does not prove that a visitor left.
- `createTeamHost({params, helpers: [{body, claim, reach}]})`: one owner and
  one or two current helpers, using the existing five-wide, at-most-three-high
  shared-build profile. Only completion of every region emits shared completion;
  a member's finished region is not the whole job.

Ports in these proofs are recorded or explicitly scripted; no provider/model is
selected. Claim geometry, named places and reach are reviewed host configuration:
the current wire does not advertise them and the server remains the final rule
authority. These contexts are not freshness leases or a mesh/restart contract.

Physical controllers reserve their bodies for the session. A second controller
or external physical action is refused; public `session.act('mc.stop', body, {})`
fences continuations and stops every member of the shared controller. Observed
owner/class revocation also cancels all affected current physical generations.
Stop-only authority survives owner offline, never body removal/replacement.
Unconfirmed cleanup retains reservations. `host.close()` alone invalidates local
continuations; use the real stop API when physical cancellation is required.

Durable direct-host records retain structured uncertainty, including concurrent
mine/stop entries; restored records are diagnostic only and never replay text or
physical work. Restock/resume, persistent quotas, away summaries, storage aliases,
give and general job-switch lifecycle remain separate work. Typed job setup is
not general natural-language grounding, and controller availability is not a
story pass: `evals/replies/story-map.json` retains per-ID execution gaps. No full
story-set moderation rate or production/operator acceptance is claimed.
