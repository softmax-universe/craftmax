# Helper interface v0.1: wire messages

Dec 4, 2026 · Draft for the reference demo

This makes [interface.md](../interface.md) concrete: the exact JSON messages for the allay subset and click-driven villagers. The JSON Schema files in `spec/v0.1/` are the source of truth; this doc explains them. The demo choices are folded into interface.md's [reference allay wire profile](../interface.md#reference-allay-wire-profile-v01-proposal); they remain proposals for the host server, not production agreement.

Two sides: the **adapter** (inside the server mod, serves the endpoint) and the **runtime** (connects to it and drives helpers).

## Connection

- `ws://` or `wss://`: one JSON object per text frame. `tls://`: one JSON object per LF-terminated UTF-8 line. Limits are asymmetric: runtime → adapter requests are at most 65,536 bytes; adapter → runtime receipt frames/lines are at most 1,048,576 bytes (1 MiB), sufficient for 2,000-cell composites. Sizes exclude the LF. State retains its negotiated `state_bytes_max` limit of at most 65,536 bytes. No unterminated final line is processed; over-limit records close with 1009 and malformed UTF-8 with 1007. Fragmentation and coalescing do not change message boundaries.
- Encrypted endpoints verify the server certificate chain and hostname. Authentication is configured by the operator: a bearer token in `hello`, or mutual TLS on `wss`/`tls`. Mutual TLS requires a client certificate chained to the configured client CA and completes before application reads; it does not require a bearer token. `ws` is only the disposable fixture's plaintext transport, never mutual TLS.
- Messages are framed as [JSON-RPC 2.0](https://www.jsonrpc.org/specification): requests, responses and notifications. Batches are not used.
- The runtime's first request is `hello`. The adapter answers with its version and limits. Authentication and version errors close the connection. An invalid params error leaves it open for another hello.
- After `hello`, the adapter sends a `body.appeared` notification for every helper on the server, then events as they happen.
- Liveness uses WebSocket ping/pong on `ws`/`wss`. The TLS socket uses JSON-RPC notifications `transport.ping` (adapter → runtime) and `transport.pong` (runtime → adapter), both with empty `params`. The adapter pings every 10 s and closes after 30 s of silence (checked each ping). These are transport controls, not helper events: they have no event sequence, ID or action result. Application traffic also refreshes liveness.
- TLS preserves close reasons with a final `transport.close` notification whose sole parameter is integer `code` (1000–4999), then EOF. An abrupt EOF without it is abnormal loss (1006). Controls use `spec/v0.1/transport/control.json` and are consumed by framing, never helper dispatch. Unknown fields or wrong-direction controls are invalid. WebSocket transports use their standard control frames.
- On disconnect the adapter cancels that connection's running tasks. Only one runtime has custody. A valid first `hello` on a new connection replaces and closes the active connection.
- **Close codes:** `4001` unauthorized, `4002` unsupported version, `4003` replaced by a newer connection.

## Framing

Unknown fields are an error on both sides, at every level except inside the explicitly opaque `villager.clicked.data.quest_state` object.

| Message | JSON-RPC form | Direction | Content |
| --- | --- | --- | --- |
| Handshake | Request, `method: "hello"` | runtime → adapter | `params`: `version` (`"0.1"`), optional `token` (required by token-auth endpoints), optional `extensions` (currently `["owner_snapshot_v1"]`). `result`: `version`, `server` (name), `limits` (`deadline_s_max`, `scan_radius_max`, `reply_chars`, `actions_per_s_connection`, `actions_per_s_body`, `state_bytes_max`, `state_per_s_max`), and the enabled `extensions` if any. |
| Action | Request, `method` is the operation (`mc.goto`) | runtime → adapter | `id`: a string chosen by the runtime, unique per connection, up to 128 chars. `params`: `body` (helper ID), `deadline_s` (1 to 60), `args` |
| Result | Response to the action's `id` | adapter → runtime | `result`: `status`, `code`, `note`, `evidence` |
| Event | Notification (no `id`), `method` is the operation (`mc.heard`) | adapter → runtime | `params`: `seq` (increases by 1 per connection), `at` (ms since epoch), `body`, `data` |
| Protocol error | Error response | adapter → runtime | `error`: `code`, `message`, `data.code` (see below) |

```json
{"jsonrpc":"2.0","id":"hello-1","method":"hello","params":{"version":"0.1","token":"…"}}
{"jsonrpc":"2.0","id":"hello-1","result":{"version":"0.1","server":"demo-a","limits":{"deadline_s_max":60,"scan_radius_max":16,"actions_per_s_connection":200,"actions_per_s_body":20,"state_bytes_max":65536,"state_per_s_max":20,"reply_chars":{"minor":120,"adult":300}}}}
{"jsonrpc":"2.0","method":"body.appeared","params":{"seq":1,"at":1796352000000,"body":"h_7f3a…","data":{"kind":"allay","name":"[AI] Pip","owner":{"player":"p_19c2…","data_class":"adult"},"pos":{"x":8,"y":78,"z":8},"capabilities":{"moves":"fly","inventory_stacks":1,"ops":["mc.goto","mc.follow","mc.dig","mc.place","mc.query","mc.stop","mc.reply"],"handoff":false,"data_class":true}}}}
{"jsonrpc":"2.0","id":"a-41","method":"mc.goto","params":{"body":"h_7f3a…","deadline_s":20,"args":{"x":12,"y":80,"z":8}}}
{"jsonrpc":"2.0","id":"a-41","result":{"status":"done","code":"arrived","note":"","evidence":{"pos":{"x":12,"y":80,"z":8}}}}
{"jsonrpc":"2.0","id":"a-42","method":"mc.dig","params":{"body":"h_7f3a…","deadline_s":10,"args":{"x":40,"y":77,"z":8,"expectedBlock":"minecraft:dirt"}}}
{"jsonrpc":"2.0","id":"a-42","result":{"status":"rejected","code":"not_in_claim","note":"outside the owner's plot","evidence":{}}}
```

**Results and errors are different things.**

- **A result** means the adapter understood the action and judged it. Every refusal that comes from a rule or from the world (`not_in_claim`, `busy`, `killed`, `moderation_dropped`) is a normal `result` with `status: "rejected"`, never a JSON-RPC error. This is the "exactly one result per action" in interface.md.
- **An error** means the message was not a valid action, so there was nothing to judge and nothing is logged against a helper:

| JSON-RPC `code` | `data.code` | When | Connection |
| --- | --- | --- | --- |
| -32700 | `parse_error` | Not JSON | Stays open |
| -32600 | `bad_message` | Not a JSON-RPC request, a batch, or a request before `hello` | Stays open |
| -32601 | `unknown_op` | The method is not an operation in this interface version | Stays open |
| -32602 | `bad_args` | `params` fail the operation's schema: a missing or unknown field, or a value out of range | Stays open |
| -32001 | `unauthorized` | A bad or missing token in `hello` on a token-auth endpoint | Closed, `4001` |
| -32002 | `unsupported_version` | A version the adapter doesn't serve | Closed, `4002` |

Other rules:

- **An `id` runs once.** The JSON-RPC `id` is the idempotency key, playing the role of the upstream body API's `tag`; no second action tag is sent. Sending an action `id` again returns the stored result (or nothing new while it is still running); the world never changes twice. Stored results last for the connection.
- **The adapter never sends requests,** only responses and notifications, so the runtime never has to answer anything.
- **IDs.** A helper is `h_` plus its stable ID. A player is `p_` plus a keyed hash of the account ID, so the runtime never sees account IDs or names.
- **Positions** are `{x, y, z}` integer block coordinates. A helper's own position is the block its body's centre is in. The optional version-1 owner snapshot is the measured exception: fractional feet position, yaw/pitch, unit look vector, eye-to-hit distances, selectable block/face, nearest unoccluded living entity and cell directly below feet. See [owner context](../interface.md#reference-allay-wire-profile-v01-proposal); no other player's gaze is shared.
- **Owner query:** `mc.query {what:"owner"}` captures the owning player's snapshot at handling time, answered as `{what:"owner",owner_snapshot}` (nullable when unavailable). Normal host policy can refuse, including owner-away policy. It never stops a task, accepts a client pose or reuses a previous state snapshot. Delegated owner queries and previews are refused before private context reads; delegated chat captures only the speaker's legacy grounding, never the owner's snapshot.

Every `mc.*` action name is `mc.` plus an upstream body act kind with two explicit aliases: **`mc.sleep`** maps to upstream `bed`, and **`mc.reply`** is the CraftMax-only non-act exception: moderated chat to the helper's owner only, never nearby or public chat. It must still be advertised as a capability and uses the same request, result and idempotency rules.

## Negotiated limits

Reference defaults are placeholders: 200 actions/s per connection, 20 per body,
65,536 bytes per whole UTF-8 `mc.state` notification, 20 states/s per body.
All four are required positive integers in hello. The byte cap includes envelope,
sequence, timestamp and body ID; its supported range is 2,048–65,536 bytes.
State frequency is 1–20/s per body. Reference operators configure `limits` and restart;
hello reports the actual enforced values, not the defaults.

Action admission uses rolling 1,000 ms monotonic windows. Each new valid action,
including stop/query/reply and later world refusals, consumes both budgets; a rate
refusal consumes neither and never runs or queues a world operation. A duplicate
ID replays its original result without spending admission again. A refused ID stays
refused: use a new ID after `retry_after_ms`, which is advice, not a reservation.
Hello and protocol errors are not actions. Repeated hello on the same connection
neither resets budgets nor restores refused IDs. A new connection starts new budgets.

The state cap drops farthest scan observations first (stable order for equal distances),
then entities in reverse observation order, then near as a last fallback. It never
drops pos, hp, inventory, owner or task; any removal sets `data.truncated: true`.
An absent flag means no byte-cap truncation. Pending states coalesce into a fresh
snapshot at the next allowed tick; intermediate pictures need not be delivered.
The current query result has its own fixed observation-count bounds and is not
covered by the state-only byte cap.

The connector offers `new Connector({...endpointConfig(config), pace: true})`.
It reads hello and spaces sends conservatively against both action budgets; queued
actions start deadlines/timeouts when sent and fail if disconnected. No automatic
retry occurs. `request()` and default/unpaced `act()` remain raw for fault tests;
do not mix raw action sends with paced sends on a connection expecting a guarantee.

## One task at a time

`mc.goto`, `mc.follow`, `mc.dig`, `mc.place`, `mc.take`, `mc.store`, `mc.give`, `mc.view_container`, `mc.pickup`, `mc.clear_area`, `mc.fill_area` and `mc.blueprint` and all nine optional survival/farming operations are **tasks**: a helper runs one at a time. A task sent while another runs is `rejected` / `busy`. `mc.stop`, `mc.query`, `mc.preview`, `mc.reply`, `menu.open` and `villager.say` are **instant**: they are accepted at any time and don't interrupt a task (except that `mc.stop` cancels it).

## Events

Request optional server telemetry with `hello.params.capabilities: ["server.health"]`.
A supporting adapter echoes it in `hello.result.capabilities` and sends events
only for that session. Omit the request for legacy peers.
`server.health` shares the connection's contiguous `seq` and epoch-ms `at`, but has
no `body` or `data`: params are `{seq, at, tps, mspt}`. TPS is the one-minute
average (0..20); MSPT is average tick execution time in milliseconds (>=0).
Paper samples on the first server tick at or after each five-second elapsed-time
deadline. The event timestamp is epoch time.
Absence is unknown, never a zero/healthy measurement. Other adapters may omit it.


| Method | `params.data` | Sent when |
| --- | --- | --- |
| `body.appeared` | `kind`, `name`, `owner` (`player`, `data_class`, `online`, `away_work`), `pos`, `capabilities` | The helper is created or released from a kill, and after every `hello` |
| `body.departed` | `server` (destination) | After the old task ends `cancelled` / `crossing`; old-server actions then return `not_here` |
| `body.arrived` | `server` (this server) | The new adapter accepts the same helper ID; followed by `body.appeared` and fresh state |
| `body.stopped` | `reason`: `owner_stop`, `stop_epoch` (string, 1–36 chars) | Owner-menu Stop barrier, before the cancelled task receipt; also emitted when idle |
| `body.gone` | `reason`: `killed` (kill switch), `removed` (dismissed by its owner or staff), `died` | The helper stops existing or is latched off |
| `mc.state` | `pos`, `hp`, `inventory`, `owner`, `near`, `scan`, `entities`, `task` (running action `id` or `null`) | After results (coalesced to `state_per_s_max` per body); after visible blocks or inventory change (checked once a second) |
| `mc.clicked` | `player`, `data_class`, `owner_pos`, `looking_at` | The owner right-clicks the helper. Other players' clicks are not sent |
| `mc.heard` | `player`, `data_class`, `text`, `owner_pos`, `looking_at`, optional `region` | The owner addresses the helper by name in chat, or whispers to it |
| `menu.chosen` | `player`, `data_class`, `job`, `params`, `owner_pos`, `looking_at`, optional `region` | The owner selects a job from the current chest menu; no event for close or Stop |
| `villager.clicked` | `player`, `data_class`, `villager`, `quest_state`, `click` | A player right-clicks a villager; one unique session-bound token per click, no owner position or ray |
| `server.health` | Top-level `tps`, `mspt`, `at` (no helper body/data) | Optional server-wide tick health; advertised in hello capabilities |
| `mc.stuck` | `task`, `pos`, `reason` (`blocked`, `no_progress`) | A running task has made no progress for 3 s. The task keeps running until it ends or its deadline |

`mc.state` carries the helper's position and health (`pos`, `hp`), what it carries (`inventory`), owner availability and visible position (`owner`), reachable blocks (`near`), visible points of interest (`scan`), visible players and mobs with player data classes (`entities`), and its current task. `mc.query` returns the requested observation in its result; it does not emit a separate scene event.

**Visible** means a clear line from the helper's eye to the block or entity within the scan radius. Blocks behind others are left out.

### Pointing and the reference region tool

Allay owner input events contain `owner_pos` (integer feet block) and `looking_at` (`{x,y,z,block}` or explicit `null`). The adapter snapshots the owner's actual eye ray on the server thread when it processes the event, out to 6 blocks, against block collision shapes, ignoring fluids. Empty sky or a farther block yields null. A looked-at block is an observation, not permission to act: action claim/reach checks still apply.

The reference adapter's stand-in UI is **two main-hand right-clicks on blocks with a stick**. This is not the host server's production UI. The owner needs a helper, a claim and a connected runtime. The tool is read-only and acknowledges each corner privately. It normalizes the two corners, intersects the box with the claim (including world height), and refuses an empty intersection or a clipped inclusive volume over 96 cells. A new first corner discards a pending selection, even if its replacement is refused.

A completed box is attached as `region: {min:{x,y,z}, max:{x,y,z}}` to the next addressed chat/whisper `mc.heard` or accepted `menu.chosen`, then consumed. Both ends are inclusive. An ordinary chat or helper click neither carries nor consumes it. Opening or closing a menu does not consume a selection. Selection is ephemeral: claim changes, world changes, logout, kill, runtime replacement/disconnect, dismissal or restart discard it. No cross-world coordinates are carried. The instruction eval's place-input contract can read these fields without guessing; job inference and validation remain separate work.

## Actions

| Method | `params.args` | Ends `done` when | `evidence` on `done` |
| --- | --- | --- | --- |
| `mc.goto` | `x`, `y`, `z` **or** `player` (owner only); optional `r` (1 to 8, default 1) | The helper is within `r` blocks of the target (`arrived`) | `pos` (where it ended) |
| `mc.follow` | `player` (owner), `dist`, `seconds` | The requested duration ends while it is following (`deadline_reached`); the runtime sends it again to keep following | `pos` |
| `mc.dig` | `x`, `y`, `z`, optional `expectedBlock` | The block is air (`broken`) | `changed` (`[{pos, from, to}]`), inventory evidence |
| `mc.place` | `x`, `y`, `z`, `block`, optional `face`, optional `state`, optional `expectedBlock` | A mismatched current block refuses placement with `target_changed`. The block is there (`placed`); `state` is a Bukkit block-data string or `[properties]` suffix matching `block`, with explicit properties overriding `face`. Invalid native properties reject `bad_args`. One cell per action, including door halves and bed parts. | `changed`, inventory evidence |
| `mc.take` | `x`, `y`, `z`, `item`, `count` | At least one item moved from an authorized container (`taken`) | `item`, positive actual `count`, `held` (stack or null) |
| `mc.store` | `x`, `y`, `z`, `item`, `count` | At least one held item moved into the container (`stored`) | `item`, positive actual `count`, `held` |
| `mc.give` | `item`, `count` (integer 1–64) | Items transferred only to the authenticated helper owner (`given`) | `item`, positive actual `given` (1–64) |
| `mc.view_container` | `x`, `y`, `z` | Authorized container inspected (`container_viewed`) | `items`: occupied `{slot,item,count}` entries, at most 54; slots 0–53 |
| `mc.pickup` | none | Fitting dropped items within 8 blocks gathered (`picked_up`) | `item`, positive actual `count`, `held` |
| `mc.collect` | `block`, `count` (1–64 blocks) | Visible snapshot exhausted or count blocks broken (`collected`); shortfall in note | `changed`, `skipped`, `completed`, optional `held` |
| `mc.clear_area` | inclusive box `x,y,z,x2,y2,z2` | Top-down bounded clear finishes (`area_cleared`) | `changed`, `skipped`, `completed`, optional `held` |
| `mc.fill_area` | box, `block`, optional `hollow` | Empty selected cells filled (`area_filled`) | Same bounded progress |
| `mc.blueprint` | `shape`, `x,y,z`, `size:{x,y,z}`, `block` | Named shape built (`blueprint_built`) | Same bounded progress |
| `mc.craft` | Output `item`, requested output `count` (1–64; rounded up to a whole recipe) | Confirmed output gained (`crafted`) | Actual output `item`, `count` (1–4096) |
| `mc.trade` | `mode:list`, or `mode:buy`, `index` (0–63), `times:1`, exact `expected` offer | Visible offers or one confirmed purchase (`traded`) | `mode`, `offers` (`index`, `give`, `get`, `remaining`), exact whole-inventory `delta` |
| `mc.smelt` | Input `item`, `count` (1–64) | Confirmed output collected (`smelted`); Fabric optional-survival uses an idle nearby furnace and automatically selects carried coal/charcoal | Actual output `item`, `count` |
| `mc.seal_liquid` | `liquid`, `radius` 1..4, `block` dirt/stone/cobblestone | Optional visible reachable sources then flow; carried blocks, safe dry support, never digs (`sealed`) | `pos`, `changed`, `descended` |
| `mc.escape_liquid` | none | Optional nearest visible dry standable cell within 8; no digging (`escaped`) | `pos`, `changed`, `descended` |
| `mc.dig_down` | `dist` 1..16 | Optional descent; refuses liquid neighbours and requires immediate safe support, stricter than drop <=3 (`descended`) | `pos`, `changed`, `descended` |
| `mc.vein_mine` | `x,y,z`, optional `expectedBlock`, `radius` 0..8, `max` 1..64 | Optional Fabric survival act: sequential protected timed digs of one connected block kind (26-neighbour BFS), visible reachable cells only (`vein_mined`) | Confirmed `changed` block rows, `held` |
| `mc.torch` | optional `force` | Torch confirmed or nearby visible torch made placement unnecessary (`lit`) | `placed`, `pos` when placed |
| `mc.harvest` | `crop` (wheat/carrots/potatoes/beetroots), `count` (1–64) | Authorized ripe crops harvested (`harvested`) | Confirmed integer `changed`, `replanted` counts |
| `mc.till_sow` | `x,y,z`, `seed` | Authorized soil tilled and seed planted (`sown`) | Soil `pos`, `seed` |
| `mc.explore` | `seconds` (1–60), optional `dir` (north/south/east/west), `distance` (16–64), `block`, `entity` | Bounded surface outing completed or target perceived (`explored`) | Final `pos`, `found` |
| `mc.claim_subzone` | Instant; Fabric only, idle body: `name`, inclusive integer `min`/`max` AABB, or `name` and `release:true` | Soft sibling reservation (`subzone_claimed`); duplicate name/overlap is `subzone_conflict` | `name`, `released` |
| `mc.spawn_entity` | Instant; Fabric creative-sandbox only: passive `entity`, `count` 1..8, integer `x,y,z`, grounded inside claim and sandbox radius | Animals admitted (`spawned`) | `spawned`: entity IDs, kind, centered positions |
| `mc.feed` | Farm `animal` (cow/sheep/pig/chicken/rabbit) | One adult fed (`fed`) | `animal`, `fed: 1` |
| `mc.breed` | Farm `animal` (same whitelist) | Two distinct adults fed (`bred`), not offspring proof | `animal`, `fed: 2` |
| `mc.interact` | `x,y,z`, optional `action`: toggle (default), pulse, ignite; or legacy `open` boolean (never both) | Stationary advertised block interaction (`interacted`); legacy player fence-gate state set retained | Modern: `pos`, `action`, `before`, `after`, `changed` (0 or 1); legacy: `pos`, `open`, `changed` |
| `mc.ignite` | `x,y,z` bottom minimum-coordinate interior cell, `axis` x/z | Light a validated 2x3-interior obsidian portal with flint and steel (`ignited`), optional player capability | `pos`, `axis`, `lit:true` |
| `mc.attack` | Hostile `mob`, optional `kill` | Authorized hostile attacked, requested kill confirmed (`attacked`) | `mob`, `killed` |
| `mc.eat` | optional food `item` | Confirmed safe food consumed (`eaten`) | Actual `item`, `count` |
| `mc.sleep` | none or complete `x,y,z` | Slept in an owned perceived bed and woke (`slept`) | `slept: true` |
| `mc.preview` | Optional: `op` show/begin/append/commit/status/consume/check/cancel; show has `source`, <=256 world `placements`, `revision`; begin has `source`, `revision`, total `count` (1..4096); append has exact `upload`, next `offset`, <=256 `placements`; commit has `upload`; cancel optionally matches one expected `upload`, `approval` or `lease`; consume needs exact owner `approval` + `digest`; check needs `lease` + `digest`; status accepts `cursor` | Translucent draft mask/owner approval lifecycle (`previewed`); never places terrain or consumes stock | `preview`: uploading/upload/count/received until complete commit (no partial ghosts); then state/id/revision/digest/source/count, <=64 paged cells, next_cursor; confirmed approval or consumed lease/context. Owner confirms/edits through server UI, never wire-supplied player identity. |
| `mc.query` | `what`: `nearest_blocks`, `inventory`, `entities`, `clear_path`, `ground`, `owner`, `structure`, `heightmap`, `can_reach`, `voxel_projection`, `blocks` or `nearest_open` | The read-only question is answered (`queried`) | The answer in the result, not a separate event |
| `mc.stop` | optional `owner_stop_epoch` string; optional envelope `preview_lease` | Bare emergency Stop cancels current work (`stopped`); an epoch-scoped Stop requires the current native owner Stop epoch, and a preview-scoped Stop requires the current lease and matching active-task lease. A stale scope returns `rejected` / `authority_revoked` with no successor effects. Endpoints without owner Stop epochs reject epoch-scoped Stop. The cancelled task gets its own result: `cancelled` / `stopped` | `cancelled` (the task's `id` or `null`) |
| `mc.reply` | `text` | The owner was shown a line (`shown`) | `shown` (the text after moderation), `moderation` (`passed` or `rewritten`) |
| `villager.say` | `villager`, `player`, `click`, `text` (1–1000 chars) | The clicker was shown one moderated answer (`shown`) | `shown`, `moderation` (`passed` or `rewritten`), exactly as for `mc.reply` |
| `villager.move` | integer `x,y,z` | Ground-only arrival inside configured village bounds (`arrived`); one movement task per mobile villager | actual floored `pos` within one block |
| `villager.look` | `target`: nearby villager/helper `h_` or online player `p_` | Instant same-world facing (`looked`), no persistent tracking | empty object |
| `villager.say_local` | `text` (1–1000 chars), no click/player | Nearby listeners shown one minor-moderated ambient line (`shown`) | `shown`, `moderation` |
| `menu.open` | `title`, `items` (`slot`, `icon`, `label`, `job`, `params`) | The owner sees the chest menu (`menu_opened`) | `slots` (job item count, excluding Stop) |

### Block interaction compatibility

`mc.interact` performs no navigation and requires an advertised capability. Modern
arguments are `{x,y,z,action?}`: omit `action` for `toggle`, or request `pulse` or
`ignite`. Creative `ignite` is only a safe observer pulse: it never creates fire
or primes TNT and its receipt still says `action: "ignite"`, not `"pulse"`.
Immediate native dust output is retained; observer-action updates do not schedule
repeaters or comparators, nor fan out observer/dust shape updates into additional
observer pulses. Ordinary world/player updates remain unaffected.
This is distinct from the optional portal operation `mc.ignite` above.

Modern done evidence is `{pos,action,before,after,changed}`. Pulse receipts snapshot
activation, not the later release. Admission includes a bounded native-style
release (20 ticks for stone buttons, 30 for wooden buttons, 2 otherwise), which
survives Stop/owner loss. A chunk ticket keeps the admitted release loaded; plugin
disable releases early. Cleanup only resets the exact written state, never a
replacement, and never creates fire. This is not crash-durable recovery.
Both snapshots are
`{block,state,powered?,open?}` with a namespaced `block`. `state` is the authoritative
`BlockData.getAsString()` value, including its block properties, not a synthesized
material/boolean summary. `changed` is integer 0 or 1; `action` records the actual
requested/defaulted action. For example, an observer ignition receipt can contain:

```json
{"pos":{"x":2,"y":77,"z":0},"action":"ignite","before":{"block":"minecraft:observer","powered":false,"state":"minecraft:observer[facing=north,powered=false]"},"after":{"block":"minecraft:observer","powered":true,"state":"minecraft:observer[facing=north,powered=true]"},"changed":1}
```

Legacy `{x,y,z,open:true|false}` retains the stationary, empty-hand, ordinary
fence-gate player operation: set the requested state idempotently, with `changed:0`
if already matching or `changed:1` after inbound native confirmation. Its existing
`{pos,open,changed}` evidence is accepted unchanged. `open` and `action` together
are invalid, even when `open` is false. Schemas accept both evidence versions;
capability advertisement and adapter enforcement still determine support.

Behaviour the adapter guarantees:

- **Preview custody.** `preview_lease` is optional envelope metadata on approved
  ordinary build actions, never inside `args`. It binds live owner/session/claim,
  exact cells/materials and source; leased takes cannot exceed the net material
  bill. A stale/mismatched scoped Stop is refused before menu/task mutation.
  Bare emergency Stop revokes all current preview custody. `mc.preview cancel`
  may match one expected `upload`, `approval` or `lease`; absence succeeds without
  mutating a successor, and confirmed custody rejects unscoped wire cancellation.

- **Reach.** `mc.dig` and `mc.place` need the helper within 4 blocks of the target (`x`, `y`, `z`), with a clear line to it. The adapter doesn't move the helper for them; the runtime flies it there first.
- **Break time** is the block's hardness × 1.5 s (× 5 for blocks that need a tool), which is the vanilla bare-hand time. The crack animation shows while it runs.
- **Inventory in the reference allay fixture** is one stack. Breaking a block puts its drop in the helper's hand. A drop that doesn't fit (a different item, or a full stack) fails the break before it starts with `inventory_full`. Placing takes one item from the hand.
- **`mc.place`** needs a solid neighbour block and an empty target that no entity occupies; optional `face` selects the placement face.


The v0.1 observation payloads are concrete, strict objects:

- `inventory` is an array of `{item, count}` stacks (empty when carrying nothing). Capacity is declared by `body.appeared.capabilities.inventory_stacks`; the reference allay still has one stack. The same multi-stack shape is accepted in `mc.query` inventory results.
- `body.appeared.kind` accepts `allay` and `player`. Capabilities describe `moves` (`fly` or `walk`), `inventory_stacks`, supported `ops`, `handoff` and `data_class`. Optional `bare_hand_drops` distinguishes the reference fixture's `block` drops from tool-dependent `vanilla` drops; legacy reference allays may omit it. The conformance rig requires an explicit drop rule for a player. Walking arrival targets are on the ground rather than in open air.
- `owner` is `{online, away_work: "on"|"off", pos?}`; `pos` is included only when the owner is visible. For owner-bound allay actions, the adapter checks that `player` is this helper's owner; the schema only checks the pseudonymous ID shape.
- `near` and `scan` are arrays of `{pos, block}`; `entities` is an array of `{kind, pos, player?, data_class?}`. All positions are integer blocks and names are namespaced resource IDs. Arrays are bounded by the schema and the negotiated state byte cap (at most 64 KiB).
- `mc.query` evidence includes `what` and exactly its answer field: `blocks` for `nearest_blocks`, `inventory` for `inventory`, `entities` for `entities`, boolean `clear` for `clear_path`, or `owner_snapshot` for `owner`. The visibility-bounded scan (or the owning player's explicit context) determines the read-only answer; no separate event cursor is returned.
- `nearest_blocks` accepts optional boolean `include_state`. Omitted or false returns `{pos, block}` rows. With true, Paper can add a canonical `state` string for visible blocks with properties. Other query kinds reject the argument. Fabric and the client adapter return plain rows and reject `mc.place` with `state` as `unsupported`.
- `mc.dig` and `mc.place` result evidence retains `held` (`{item,count}` or `null`) beside `changed`; the full post-action inventory arrives in `mc.state`.
- `mc.follow` requires `player`, `dist` (2–8 blocks) and `seconds` (1–60). Its duration is distinct from `deadline_s`: expiry of the latter first is `timed_out` / `deadline`.
- `mc.place` accepts optional `face`: `top`, `bottom`, `north`, `south`, `east`, `west` or `side`.

## Owner-away work

The reference adapter always includes `online` and `away_work: on|off` in
`body.appeared.owner` and `mc.state.owner`. For backward-compatible v0.1 readers,
legacy producers may omit the new fields; absent `away_work` means off, never
permission for offline work. `/helper away on|off` changes only the caller's
persistent setting (default off); it does not require operator permission. The
creative-sandbox demo defaults it on (`CRAFTMAX_AWAY_WORK=off` opts out), while
ordinary server fixtures remain off. This changes no offline caps or protection
authority. Flightdeck can admit chat and work while the owner is offline with
`away_work:on`; Minecraft private replies, menus and owner-targeted movement
still require the player to be online.

Off: observed logout synchronously cancels the active task with `cancelled` /
`owner_away`, before further mutations. Fresh work is `rejected` / `owner_away`.
On: fixed-coordinate work may continue strictly inside the claim, through the
same protection events. Owner-targeted movement still needs a live owner;
`mc.reply` and `menu.open` always return `no_owner_online` while absent.
`mc.stop` remains available and consumes no away budget.

Reference placeholders `away-work.minutes: 15`, `away-work.actions: 100`
(launcher `CRAFTMAX_AWAY_MINUTES`, `CRAFTMAX_AWAY_ACTIONS`) bound each helper's
continuous offline episode. The monotonic clock starts at logout. An active task
counts once at logout; otherwise each fresh wire action reaching work dispatch
counts once, including rule-refused attempts and ordinary queries (not busy/unsupported,
private-delivery refusals, Stop or ID replays). The read-only `what:"owner"` query
uses observation admission: it spends no physical-action budget but still obeys
owner-away, time and exhausted-budget refusals. A composite counts as one bounded
wire action. The last admitted action may finish within the time cap; subsequent
actions are `rejected` / `away_cap`. Time expiry cancels active work as
`cancelled` / `away_cap`, including after a synchronous protection callback.
The durable terminal action log identifies the last admitted result and cap
refusals. Owner return clears the episode budget without cancelling surviving
work. Neither reconnect nor toggling settings replenishes it.

Online helpers retain their normal chunk ticket. Offline helpers retain it only
while on, under the time cap and with budget remaining (or a final admitted task
still running). Off/cap/kill/exclusion release the ticket, preserving other
helpers' tickets on shared chunks. Disallowed helpers also stop world scans (block reads can refresh temporary chunk tickets). `/helper status` reports actual plugin ticket
count for the fixture. Offline protection uses the last real owner Player only
for event attribution, never presence, position, chat or UI. Server restart or
cross-server recovery without that actor fails closed (`away_cap`) until the
owner joins that server; persistent opt-in alone cannot recreate authority.
These are reference-fixture limits and callback semantics, not production policy.

## Optional composites

The four executable capabilities are independent and disabled by default. The reference
operator sets `optional-acts.clear_area`, `.fill_area`, `.blueprint`, `.collect` and
restarts (`CRAFTMAX_CLEAR_AREA`, `CRAFTMAX_FILL_AREA`, `CRAFTMAX_BLUEPRINT`,
`CRAFTMAX_COLLECT` in the disposable launcher). `body.appeared` lists only enabled
operations. A disabled operation returns `unsupported`; it never silently starts
another task. Owner delivery uses the required `mc.give` primitive, not chest delivery.

Collect uses one ordinary visibility-bounded `nearest_blocks` query snapshot,
filters the requested block, deduplicates positions, sorts descending y then x,z,
and considers at most the configured `area-max-cells` candidates (default 96, maximum 2000). It stops after `count` confirmed breaks or
snapshot exhaustion; a shortfall note states the actual blocks removed. Count is
blocks, not item drops; the normal dig receipt/hand proves drops deposited. There
is bounded flying or walking auto-approach to observed candidates, but no hidden search, storage or collection of unrelated dropped stacks.
A changed target or other primitive refusal stops the composite with confirmed
progress. Foreign candidates skip before any direct target read and report
`not_in_claim`. New IDs take a fresh snapshot; old IDs replay only. The driver
fallback composes `mc.query` and expected-block-fenced `mc.dig`, without a privileged
reader. Observation and receipt latency share its absolute monotonic deadline.

### Area planning

Boxes are inclusive, corners normalize independently, and the enclosing volume
(not just selected boundary cells) must fit `area-max-cells` (default 96, clamped to 1–2000). Clear visits descending y
then ascending x,z. Fill visits ascending y,x,z; `hollow:true` selects the six
boundary faces, including floor and roof. Blueprint grows positively from its
corner: `floor` requires size.y=1; `wall` size.z=1; `pillar` size.x=size.z=1;
`hut` is the hollow enclosing box. Every size is positive and the same configured cell
envelope/coordinate bounds apply. Invalid envelope/dimensions is `invalid_region`
before any world change.

For structure clearing, first query `mc.query {what:"ground"}` in an open column
and confirm its local support Y against the neighbouring floor. It returns
`{what:"ground",ground:null|{pos,block}}`: same column, first solid cell within
16 cells below the helper feet voxel, loaded/claimed and visible only. A roof is
not the natural ground below it; null/uneven/ambiguous observations need owner
clarification. Set the box bottom to surface+1 and `floor_y` to the confirmed
surface block Y, fixed across all chunks. `mc.clear_area` excludes every cell
`y <= floor_y` before reads, approach planning or primitive creation. The original
box volume still must fit the cap. Receipts count only eligible cells; protected
cells are not reported as skipped. Omitting `floor_y` retains explicit excavation
behaviour; do not use collect or unbounded dig to circumvent a structure floor.

These composites do not navigate, acquire material, replace occupied blocks or
unload a full hand. They reuse the single-step reach, sight, item, break timing
and protection-event rules. Claim checks precede every cell read, and run again
during breaks/commit. Foreign cells are skipped with `{pos,code:not_in_claim}`
without reading their contents; already-empty clear cells use `already_air`,
occupied fill/shape cells use `occupied`. Other failures stop as `failed` /
`interrupted`, with the refusal in note and confirmed progress in evidence.
`done` may include claim/occupancy skips; it is not a promise that every requested
cell changed. `completed` counts only this invocation’s committed mutations,
matching `changed.length`; the bounded `skipped` list accounts for exclusions.
Timeout/stop/kill/disconnect preserve committed progress and cancel the pending
block. Reposition/replenish explicitly if necessary, then resend with a NEW ID:
air/occupied checks avoid repeating completed mutations. Reusing the old ID only
replays its old result, as for every action. There is no durable cursor.

The driver `executeOptional` chooses the advertised area action or the same
ordered required dig/place calls. The fallback conservatively dispatches only
when at least one whole wire-deadline second remains: `deadline_s: 1` therefore
returns `timed_out` without reads or actions. Observation waits are bounded by
the composite deadline; late observations never dispatch a primitive. Primitive
receipts remain transport-owned and are checked against that same elapsed budget.
Native progress must account for distinct planned cells; counts match confirmed
mutations, and rejected primitives cannot claim changes. Its fallback requires a trusted host-owned
`readBlock` callback that checks claim and visibility before reading; missing
query observations are never treated as air. It does not add observation or
mutation authority. The optional fixture needs explicit operator restart command
arrays in its config; they must target an owned disposable server and honour the
three CRAFTMAX_CLEAR_AREA/FILL_AREA/BLUEPRINT environment booleans.
The conformance reader uses privileged RCON solely as
disposable test scaffolding, not a production host implementation.

## Container subset

Chests (including both halves of double chests), barrels and shulker boxes must be inside the owner's claim, within reach 4 and visible to the helper. Unsupported blocks are `not_a_container`; foreign claims and locks are refused before reading contents. Covered chests (including sitting cats on either half) and blocked shulker lids cannot be accessed. The reference fixture conservatively refuses all locks rather than bypassing keys. The owner must be online in the same world. Container transfers never move the body.

Take/store move up to the requested count, bounded by available items and actual item stack limits (at most 64); partial success reports the count actually moved. Item components are retained, and only identical stacks combine. Shulker boxes cannot be stored inside shulker boxes. Empty source/wrong item is `no_item`, a non-fitting hand is `inventory_full`, and a destination without room is `container_full`.

Pickup chooses a deterministic fitting item kind and gathers it from visible drops within 8 blocks, inside the claim, honouring pickup delay and item ownership. Empty/no fitting candidates is `no_item`; a full hand is `inventory_full`. Protection callbacks may refuse a transfer (`failed` / `interrupted`) without disclosing contents or changing items. Cancellation and deadlines also fence those callbacks.

## Job menus

`menu.open` is an instant owner-only operation, not a movement task. The adapter opens a vanilla 27-slot chest view; slots 0–25 hold up to 26 runtime jobs, and slot 26 is always the adapter's fixed barrier **Stop**. Each job specifies a unique `slot`, an item `icon` (namespaced resource ID), a moderated `label`, a `job` identifier and a flat `params` object. Unknown/non-item/air icons and duplicate slots are `rejected` / `unsupported`, without replacing an existing menu. The schema rejects reserved/out-of-range slots and unknown fields.

Title (1–120 chars) and labels (1–300 chars) pass the same class-specific moderator as replies, before any UI opens. Refused text returns `moderation_dropped`; safe long labels may be rewritten to the class limit. A refused replacement leaves the safe old view intact. Job identifiers are 1–64 lowercase identifier chars; params have at most 16 keys (1–64 identifier chars) and flat string (at most 256 chars), number (absolute value at most 9007199254740991), boolean or null values. No nested objects/arrays or client-supplied item metadata are accepted.

An ordinary left/right job click emits one `menu.chosen`, taking the job/params from the server's stored choices, not a client item. The event has the owner's pseudonymous ID and current data class, ray and position; a pending clipped region is consumed once. Choosing closes the view; closing by itself emits nothing. A second open replaces the first, and cached action IDs return results without reopening. Shift, number-key, drop, double-click and drag operations cannot transfer items or select jobs; stranger packets cannot authorize choices by guessing a window ID.

Stop rotates the body's opaque `stop_epoch` and emits `body.stopped` (`reason: owner_stop`, `stop_epoch`) **before** cancelling its task as `cancelled` / `stopped`, so a task receipt cannot wake a controller before the Stop barrier. It emits no `menu.chosen` and needs no runtime round trip. The epoch is initialized once per native body incarnation, stays stable across observations and reconnects, and changes on every owner-menu Stop, even while idle or disconnected. The reference adapter includes it as `owner.stop_epoch` in `body.appeared` and `mc.state`; legacy producers may omit it. Disconnected Stops are not replayed as events: reconnect discovery carries the current epoch. This event/epoch is distinct from a runtime `mc.stop` request. On runtime loss, existing tasks already cancel as `disconnected`; the old menu keeps its local Stop usable, but all job choices are inert and never queued/replayed. A new runtime closes old views. Claim changes, kill, dismissal, logout, world changes and restart also invalidate menus. Offline/different-world owners receive `no_owner_online`. The menu content is not a job executor: job dispatch and model-free skills remain separate work.

## Villager clicks and answers

The reference adapter also supports explicitly mobile staff-spawned villagers:
`/cmvillager spawn NAME X Y Z PROFESSION` (weaponsmith, butcher, librarian,
cleric, farmer, or another vanilla profession). Omitting profession preserves
the legacy stationary spawn. `villager.move` uses the existing bounded ground
navigation with no terrain writes, a required 1–60 s deadline, and cancellation
on disconnect, replacement, kill or removal. Destination and intermediate
footprints must fit `villagers.yml` bounds (default x/z -32..32 and feet y 76..86,
inclusive cells). Bounds spans are capped at 128/64/128 cells. Out-of-bounds is
`not_in_claim`; a busy walker returns `busy`; an obstacle can exhaust `deadline`.
`villager.look` only faces targets within speech radius in the same world;
missing, remote and self targets return `out_of_reach` without revealing position.
These operations do not grant helper inventory, trades or terrain authority.

`villager.say_local` is a separate, unsolicited ambient surface, never a relaxed
click gate. Broadcasts reach only same-world players within speech radius
(default 16, configurable 1–32), always under the minor moderation policy.
No nearby listeners returns `no_owner_online`; dropped text is never shown.
The same endpoint action rate limits apply, plus a monotonic rolling budget of
one ambient attempt per villager and four globally each second, surviving runtime
replacement. `rate_limited` includes `retry_after_ms`. Audit, dedupe and kill
boundaries remain in force. Production text clients with no trusted ambient
provenance suppress this surface; the adapter conformance transport can probe it.
The following click-bound contract is unchanged.

Villagers expose `villager.clicked` and the instant `villager.say`, not `mc.*` acts. They do not accept allay movement, inventory, owner chat or menu actions. A click event uses standard `seq`, `at`, `body`, `data`; `body` and `data.villager` are the same stable `h_` ID. Data contains only the clicking player's pseudonymous `p_` ID, current `data_class` (`minor` or `adult`), `villager`, server-owned `quest_state`, and `click`. There is no `owner_pos` or `looking_at`. `quest_state` is an opaque object with at most 32 top-level properties; children may be arbitrary JSON, bounded in total by the 64 KB frame limit. A snapshot is context, never permission to mutate quests or grant rewards.

The adapter issues a unique opaque `click` string (1–128 chars) for each occurrence, binding it to the villager, player and current runtime session. A reply must echo that token in required `args.click`, plus the same `args.villager` and `args.player`. The handler checks that `params.body == args.villager` and that the full click binding matches; JSON Schema checks shapes, not cross-field equality or token eligibility. A body/villager mismatch is refused before delivery. Missing required wire fields are `bad_args`; a well-shaped token missing from pending state, expired, consumed or invalid for the session returns `rejected` / `too_late`.

The response window defaults to **3 s**, configurable by the server. It starts at the click and uses a **monotonic deadline**, not the event's wall-clock `at`. `deadline_s` retains its standard required 1–60 shape and cannot extend click eligibility. Each click allows **one answer**, runtime or scripted fallback. Overlapping clicks by the same player remain independently eligible with distinct tokens; a late answer to an older click cannot answer a newer click. Consuming one token does not consume another. Retrying an action ID returns the stored result without redisplaying; a different action ID cannot reuse a consumed token.

Only the clicker sees the moderated runtime or scripted line, never nearby players or public chat. Both paths use the clicker's class-specific moderation and length limits, just like `mc.reply`; `done` / `shown` includes `shown` and `moderation` evidence. Refused text yields `rejected` / `moderation_dropped`, without displaying it. If no eligible runtime answer is shown before the window closes, the server may show its moderated scripted fallback once. Runtime disconnect or replacement invalidates response eligibility for that session but does **not** cancel the local fallback. Clicks are never queued or replayed to a new runtime, and new `hello` does not revive old tokens. There is no unsolicited villager chat.

```json
{"jsonrpc":"2.0","method":"villager.clicked","params":{"seq":8,"at":1796352000000,"body":"h_villager","data":{"player":"p_clicker","data_class":"minor","villager":"h_villager","quest_state":{"intro":{"complete":false}},"click":"click-8"}}}
{"jsonrpc":"2.0","id":"v-8","method":"villager.say","params":{"body":"h_villager","deadline_s":3,"args":{"villager":"h_villager","player":"p_clicker","click":"click-8","text":"Welcome to town."}}}
{"jsonrpc":"2.0","id":"v-8","result":{"status":"done","code":"shown","note":"","evidence":{"shown":"Welcome to town.","moderation":"passed"}}}
```

### Required owner delivery

`mc.give` has no recipient argument: only the authenticated helper owner can receive.
The owner must be online in the same world and within four blocks; both helper and
recipient must be in the owner's claim. Wrong item is `no_item`; no owner storage
space is `inventory_full` with no transfer. Partial positive progress is `done` /
`given`, with `evidence.item` and the actual `evidence.given`. Components and total
counts are preserved; nothing is dropped. Armor/offhand/cursor are not storage.

The reference adapter offers helper-interaction and recipient inventory open/click
protection callbacks before transfer, then rechecks live owner/body identity,
claims, reach, both inventory snapshots, cancellation and deadline before one
main-thread commit. A veto or changed snapshot is `failed` / `interrupted`.
Standard task-slot, Stop/disconnect and connection-local idempotent receipts apply.

Fabric `mc.claim_subzone` reserves disjoint named boxes per owner and dimension.
Names match `[A-Za-z][A-Za-z0-9_-]{0,47}`; each body holds at most 16 boxes, each
with spans at most 96 and volume at most 32768 cells. Admission checks every cell
against loaded chunks, world bounds and native claim/interaction policy. The
reservation grants no authority and never loads chunks. Same-body identical
retries are idempotent. Sibling block/container mutations are fenced, including
multipart companion cells; own and unreserved cells retain ordinary policy.
Reservations release on terminal area builds (`mc.fill_area`, `mc.clear_area`,
`mc.blueprint`), explicit name release, Stop, disconnect or body loss. They are
volatile coordination, not persisted protection against other owners or players.

## Status and reason codes

`status` is one of `done`, `failed`, `rejected`, `cancelled`, `timed_out`. `rejected` means the action never started. `code` is stable; `note` is for people and may change.

| `status` | `code` | Meaning |
| --- | --- | --- |
| `done` | `arrived`, `deadline_reached`, `broken`, `placed`, `queried`, `stopped`, `shown`, `taken`, `stored`, `given`, `container_viewed`, `picked_up`, `menu_opened`, `area_cleared`, `area_filled`, `blueprint_built`, `collected`, `crafted`, `smelted`, `traded`, `lit`, `harvested`, `sown`, `explored`, `attacked`, `fed`, `bred`, `interacted`, `ignited`, `eaten`, `slept`, `looked`, `previewed`, `spawned`, `sealed`, `escaped`, `descended`, `vein_mined`, `subzone_claimed` | See the table above |
| `rejected` | `bad_args` | Block-state properties are invalid or do not match the requested placement material |
| `rejected` | `unknown_body` | No such helper on this server |
| `rejected` | `not_here` | The helper has left for another server |
| `rejected` | `owner_away` | Owner offline with away work off |
| `rejected` | `away_cap` | Offline action/time budget exhausted or actor unavailable after recovery |
| `cancelled` | `owner_away` | Owner logged out with away work off |
| `cancelled` | `away_cap` | Offline elapsed-time cap reached |
| `rejected` | `authority_revoked` | Delegated grant absent or epoch stale |
| `cancelled` | `authority_revoked` | Delegated authority revoked during work |
| `rejected` | `switched_off` | Owner excluded by the operator staged-opening control |
| `rejected` | `killed` | The kill switch is on for this helper or for all |
| `rejected` | `unsupported` | The helper doesn't report this operation |
| `rejected` | `busy` | Another task is running |
| `rejected` | `rate_limited` | Rolling-second connection or body budget exhausted; positive `evidence.retry_after_ms` tells when capacity can next open |
| `rejected` | `not_in_claim` | The position is outside the owner's claim |
| `rejected` | `subzone_conflict` | A sibling reserves these cells or the owner already uses this subzone name |
| `rejected` | `invalid_region` | Composite envelope exceeds configured area-max-cells or named-shape dimensions are inconsistent |
| `rejected` | `out_of_reach` | Too far, or no clear line to it |
| `rejected` | `inventory_full`, `no_item`, `occupied`, `no_support`, `unbreakable`, `not_a_container`, `container_full` | The world doesn't allow it |
| `rejected` | `no_blocks`, `unsafe`, `no_exit`, `hazard`, `missing_materials`, `no_workstation`, `none_found`, `protected`, `blocked`, `not_night`, `hostile_near`, `already_satisfied` | Optional survival/farming precondition refused; no safety bypass |
| `rejected` | `target_changed` | The block isn't the `expectedBlock` block |
| `rejected` | `moderation_dropped` | The line was refused; nothing was shown |
| `rejected` | `too_late` | Villager click is unknown/missing from pending state, expired, consumed or invalid for this runtime session |
| `rejected` | `no_owner_online` | Owner unavailable for follow, reply, containers or menu (menu also requires the same world) |
| `failed` | `no_path`, `interrupted`, `stuck`, `none_found` | It started and couldn't finish; `evidence` says how far it got |
| `cancelled` | `switched_off` | Owner removed from staged opening; task stopped in place |
| `cancelled` | `stopped`, `killed`, `disconnected`, `crossing`, `body_gone` | Something ended the task early |
| `timed_out` | `deadline` | The deadline passed first |

## Points to fold back

Folded into interface.md's [reference allay wire profile](../interface.md#reference-allay-wire-profile-v01-proposal), without changing its action vocabulary or scope. operator agreement remains open:

- [x] **JSON-RPC 2.0 framing** over the WebSocket: actions are requests, results are responses, events are notifications. Refusals are results; JSON-RPC errors are only for messages that aren't valid actions. The request `id` is the idempotency key playing the role of the source protocol's `tag`.
- [x] **Who speaks first.** The runtime sends `hello` with the token (or without it after mutual TLS); the adapter answers with its version and limits. Capabilities are per helper, in `body.appeared`.
- [x] **Event sequencing and retention:** a `seq` on every event; stored results retained for the connection.
- [x] **Task completion codes:** `mc.follow {player,dist,seconds}` ends `done` after its requested duration, bounded by its deadline; the runtime repeats it for a longer job.
- [x] **Task scheduling:** one task per helper, `busy` for a second one; stop, query and owner reply remain instant.
- [x] **Reach implementation:** the demo does not move a helper automatically for `mc.dig` or `mc.place`; it returns `out_of_reach` if needed.
- [x] **Observation limits:** exact visibility bounds and payload schemas for `mc.state` and query results. State fields and push timing follow interface.md.
- [x] **Inventory subset:** one-stack hand, container take/store/view and dropped-item pickup are implemented. Hauling remains a multi-step skill, not a new operation.
- [x] **The reason code list** above.

## Staged opening

Opening is operator-owned, not a wire action. When an owner leaves the active
cohort, the adapter cancels its task (`cancelled` / `switched_off`), sends
`body.gone` with reason `switched_off`, and suppresses its observations. New
actions reject as `switched_off`. Re-entry sends `body.appeared` and current
state with the same body ID; old tasks never resume. Independent kill latches
still take precedence. Other owners are unaffected. Persisted cohorts survive
restart; the reference commands and hash are documented in adapter.md.

## Delegated authority (disabled by default)

Optional `owner.delegates` and `owner.delegation_epoch` on appeared/state describe
host-authorized delegation, not rights inferred from chat or model output.
A trusted host attaches `delegation: {player, epoch}` alongside `body`,
`deadline_s` and `args` on each delegated action. SDK/Connector `act` accept it as
an option, together with a restrictive `admit` callback checked at final socket
admission. `minds/limits/dispatch.js` binds these to the exact retained effect.
Never omit attribution on a delegated action: omission is legacy owner authority.
Stale/revoked authority returns `rejected`/`authority_revoked`; ticked delegated
work can terminate `cancelled`/`authority_revoked`. Delegate stops cannot cancel
owner movement. Server claim, minor, moderation and kill policy still apply.
Use authenticated owner `/helper delegate add|remove <player>` and explicit host
policy to enable; ordinary models/clients cannot manage the roster.
