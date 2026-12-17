# the host server–Softmax helper interface and adapter

Dec 4, 2026 · David Bloomin (Softmax) · Draft v0.1 for discussion

This is the interface between the CraftMax Paper plugin (or any compatible server adapter) and Softmax: the messages each side sends, the rules the interface follows, and what the host server's side (the **adapter**) does for each helper. The [integration doc](integration.md) covers why, who commits to what and the plan. Nothing here is agreed yet; the open points are listed at the end.

Softmax's own Minecraft bots, in Softmax's own world, already use this interface, so helper skills can be built and tested before the host server's side exists.

## How the pieces connect

```mermaid
flowchart LR
  P["Players on vanilla clients"] <--> S["the host server server + the host server mod<br/>(the adapter: bodies and rules)"]
  H["Softmax helper runtime<br/>(on our machines or yours)"] -- "connects to the host server's endpoint<br/>(WebSocket or TLS socket)" --> S
```

- **The adapter** is part of the host server's mod. It owns the helpers' bodies and enforces every rule. No Softmax code runs inside the host server's server.
- **The adapter serves an endpoint,** and Softmax's helper runtime connects to it directly. Nothing of Softmax's runs inside the host server's server.
- **the host server decides where the helper runtime runs:** on Softmax's machines or on the host server's. The connection and messages are the same either way.
- **The connection is one of two kinds,** to be agreed: a WebSocket (`wss://`, one message per text frame) or a plain TLS socket (each message prefixed with its length as a 4-byte big-endian integer). The messages are the same either way.
- **Authentication** is a credential the host server issues to Softmax (a token in the first message, or mutual TLS). the host server can revoke it at any time.
- **If the connection drops,** the adapter cancels that connection's running tasks (each gets a `cancelled` result) and the helpers wait idle. Softmax reconnects, and the adapter resends `body.appeared` and a fresh `mc.state` for every helper on that server. Events from the gap are not replayed. See [When Softmax is slow or away](#when-softmax-is-slow-or-away).

## Messages

- **Encoding.** JSON, described by a published JSON Schema, so any Java JSON library works with it.
- **Unknown fields are rejected,** on both sides, so a mismatch shows up as an error rather than as silently ignored data.
- **Versioning.** The runtime's first request names the interface version (`0.1`); the adapter replies with its version and limits. Capabilities are per helper in `body.appeared`. A new minor version only adds optional fields and operations.
- **Every body operation names the helper's `body` ID,** which stays the same when the helper crosses servers.

### Reference allay wire profile (v0.1 proposal)

The [reference wire contract](demo/wire.md) makes the allay subset concrete for testing and discussion. Its [JSON Schemas](../spec/v0.1/README.md) define the exact payloads; this profile adds no action names or whole-job operations. It is not the host server approval of the demo defaults. The production transport, authentication, launch limits, owner-away setting, handoff and player UI remain open below.

**Connection and framing.** The reference uses WebSocket, one JSON object per text frame, at most 64 KiB for runtime requests and 1 MiB for outbound receipts (state remains negotiated at <=64 KiB), framed as JSON-RPC 2.0 without batches. The runtime speaks first: a `hello` request with `params: {version: "0.1", token}`. The adapter replies with `version`, `server` and `limits` (`deadline_s_max`, `scan_radius_max`, `reply_chars`, `actions_per_s_connection`, `actions_per_s_body`, `state_bytes_max`, `state_per_s_max`), then sends `body.appeared` and fresh state for each helper. Capabilities belong to each helper's `body.appeared`, not the handshake. The reference enforces rolling-second connection/body action budgets and whole-UTF-8-state byte/frequency caps; these configurable demo defaults are not the host server launch numbers. Over-budget actions are rejected without execution or queuing, with `rate_limited` and positive `retry_after_ms` evidence. State is coalesced and bounded by dropping far `scan` entries, then `entities`, then `near` as fallback, retaining `pos`, `inventory`, `owner` and `task` and marking `truncated: true` when cut. The adapter pings every 10 seconds and closes after 30 seconds of silence. A valid first `hello` on a new connection replaces and closes the old connection, cancelling its tasks.

| Message | JSON-RPC shape |
| --- | --- |
| Action | Request: `method` is the operation; `params` contains `body`, `deadline_s` (1–60) and `args` |
| Result | Response with the action's `id`; `result` contains `status`, `code`, `note`, `evidence` |
| Event | Notification, no `id`: `method` is the event; `params` contains `seq`, `at` (epoch milliseconds), `body`, `data` |

An action `id` is a runtime-chosen string, unique per connection, at most 128 characters. It is also the idempotency key: a repeat returns the stored result, or nothing new while the task is running, and never changes the world twice. Results are retained for that connection only. Event `seq` increases by one per connection; neither it nor stored results provide replay across reconnects. The adapter sends only responses and notifications, never requests.

A rule or world refusal is a normal action result (`rejected`), not a protocol error. Invalid messages are JSON-RPC errors with `error.code`, `error.message` and `error.data.code`, not helper action results or helper log entries:

| JSON-RPC code | `data.code` | Meaning |
| --- | --- | --- |
| -32700 | `parse_error` | Not JSON |
| -32600 | `bad_message` | Not a request, a batch, or a request before `hello` |
| -32601 | `unknown_op` | Unknown method |
| -32602 | `bad_args` | Missing or unknown fields, or out-of-range arguments |
| -32001 | `unauthorized` | Bad hello token; close `4001` |
| -32002 | `unsupported_version` | Unsupported hello version; close `4002` |

Other protocol errors leave the connection open. Replacement closes with `4003`. Unknown fields are rejected at every level.

**Scheduling and reach.** Movement, dig/place and container/pickup operations occupy the helper's single task slot; another task is `rejected` / `busy`. Stop, query and owner reply are instant and do not interrupt it, except that stop cancels it. `mc.follow {player,dist,seconds}` uses `dist` 2–8 blocks and `seconds` 1–60: completing that duration is `done` / `deadline_reached`; an earlier `deadline_s` expiry is `timed_out` / `deadline`. Repeat follow for a longer job. Dig and place require clear sight within 4 blocks and never move the helper automatically; the runtime sends goto first or gets `out_of_reach`.

**Observations.** Positions are integer blocks; the helper's position is the block containing its body's centre. Visible means clear line of sight from its eye within the negotiated scan radius (demo maximum 16), excluding blocks behind others. State fields and push timing remain as specified in [What a helper knows](#what-a-helper-knows); the strict reference shapes are:

- `inventory`: an array of `{item,count}`, empty or one stack for the allay (up to its advertised `inventory_stacks` where the host configures more).
- `owner`: `{player?,online,pos?,away_work?,delegates?,delegation_epoch?,snapshot?}`. `player` is the authoritative owning player ID (also available while offline); legacy `pos` is an integer cell, only when visible. Optional `snapshot` is the adapter-captured owner context below, never a nearby player's gaze.
- `near` and `scan`: arrays of `{pos,block}`; `entities`: an array of `{kind,pos,player?,data_class?}`. Blocks/items use namespaced resource IDs. Arrays have schema bounds and share the negotiated state byte cap (at most 64 KiB).
- `task`: the running action `id` or `null`.
- Query evidence contains `what` and exactly its answer: `blocks` for `nearest_blocks`, `inventory`, `entities`, boolean `clear` for `clear_path`, nullable `ground` for `ground`, or `owner_snapshot` for `owner`. World answers use the visibility-bounded scan, not a separate event or cursor. Ground is the first visible solid block in the same X/Z column within 16 cells below the helper feet voxel, loaded and claimed only; it is local support (possibly a roof), not natural-terrain classification.
- `nearest_blocks` accepts optional boolean `include_state`. Omitted or false returns `{pos, block}` rows. With true, Paper can add a canonical `state` string for visible blocks with properties. Other query kinds reject the argument. Fabric and the client adapter return plain rows and reject `mc.place` with `state` as `unsupported`.

Owner context extension (snapshot version 1, additive within the reference profile):

- To receive owner pose in events, include `extensions: ["owner_snapshot_v1"]` in the first successful `hello`. The adapter echoes the enabled extension in `result.extensions`. A plain hello omits the echo and gets legacy event payloads. A legacy adapter may answer `bad_args` (-32602) to the extended hello. In that case the runtime can retry once with a plain hello on the same connection before sending actions. Repeated successful hellos on one connection report the original session and extensions and preserve its pacing and task custody.
- Without the extension, owner Y must fit the legacy -2048..2047 range. An unrepresentable optional state owner position is omitted; an interaction requiring that position is not published to that legacy session. Coordinates are never clamped or fabricated. Opted-in sessions retain the measured flight position.
- With the extension enabled, `mc.heard`, `mc.clicked` and `menu.chosen` may include `data.owner_snapshot`. `mc.state` may include the same shape in `data.owner.snapshot`, subject to its byte cap. Omission means the pose is unknown. Legacy `looking_at` and `owner_pos` remain available on the three interaction events. `mc.state.owner.presence_epoch` is an opaque presence-custody token that changes on owner connection loss, including a loss/return coalesced between state publications. It is distinct from the menu Stop epoch and does not stop authorized away work; plain-hello projections omit it. Adapter snapshots also carry `presence_epoch`. A caller may copy it to restrictive `mc.reply.args.owner_presence_epoch`; both native ports recheck it after moderation and before display, so a stale reply is refused even before the next state packet. The field grants no permissions.
- Snapshots also carry opaque `stop_epoch` cancellation custody. Copying it to optional `mc.reply.args.owner_stop_epoch` restricts delivery to that cancellation epoch, checked after moderation immediately before display. Native owner Stop changes it (other cancellation may also change it); it is independent of presence and grants no authority. A delayed pre-Stop reply cannot inherit a fresh command's custody.
- `version: 1`, `captured_at` (adapter epoch milliseconds), exact fractional feet `pos: {x,y,z}` (coordinates within ±30 million, including flight above build height), `yaw` in [-180,180) and `pitch` in [-90,90] degrees, and unit `look: {x,y,z}`. Minecraft yaw 0 faces +Z, positive yaw turns toward -X; positive pitch looks down.
- `looking_at` is null or `{x,y,z,block,face,distance}` for the first selectable block within six blocks of the owner's eye, ignoring fluids. `face` is up/down/north/south/east/west; `distance` is eye-to-hit distance in blocks. `entity` is null or `{id,type,distance}` for the nearest ray-intersecting living entity before that block (helper `h_`, hashed player `p_`, otherwise opaque entity `e_` ID). No custom entity names are included. Both fields may be present: the entity is in front of the block.
- `under_feet` is null outside world bounds, otherwise `{x,y,z,block}` for the cell at floor(x), floor(y-0.01), floor(z). It may be air while flying; it is not a ground-height scan.
- Snapshot rays use selectable outlines with an empty shape context on both native ports. Legacy Fabric `data.looking_at` retains its collision-shape ray; use `owner_snapshot.looking_at` for cross-port command grounding. Invisible and spectator entities are not targets.
- Unit-vector length and entity-before-block occlusion are native producer guarantees, not cross-field constraints enforced by JSON Schema. Schema validation bounds each numeric component; it does not establish physical truth or authorize a caller-supplied snapshot.
- Owner commands capture context on the adapter's server thread as the command is handled, not from a previous state packet. `mc.query {what:"owner"}` returns fresh `evidence: {what:"owner",owner_snapshot}` without occupying or stopping a running task. A successful query returns null if the owner is unavailable; normal host work policy may instead refuse (for example `owner_away` when away work is off). It never returns a stale saved pose. Frontends cannot supply a pose in the query. State snapshots are observations, not command-time evidence.
- Only the helper's own owner is sampled. Other players' gaze is not added to entity observations. Delegate utterances do not include the owner's snapshot. Delegated owner queries never disclose pose: ordinary safety, away-work and owner-priority admission may refuse first (for example `busy` during owner work); otherwise they refuse with `authority_revoked`. Owner pose is not a delegated capability. All targets remain subject to ordinary capability, claim, reach and protection checks.
- Command frontends can request `mc.query {what:"owner"}` before forwarding owner text. The adapter captures this snapshot; browser-supplied pose fields do not establish authority. Failed capture or changed owner/session routing must not reuse a cached pose. A null snapshot means unavailable; absence from a legacy command is unknown, never permission to reuse another player's gaze.

Helper IDs use `h_` plus a stable ID; player IDs use `p_` plus a keyed hash of the account ID, never account IDs or player names. The adapter checks that an action's player target is the helper's owner.

**One-stack inventory.** Dig/place evidence carries `changed` (`{pos,from,to}` entries) and `held` (`{item,count}` or `null`); full post-action inventory is in state. Container take/store/view and dropped-item pickup are implemented in the reference subset. Containers must be authorized, visible and within 4 blocks; foreign claims and locks are refused before reading contents. Take/store move up to the requested count, bounded by available items, matching stack components and actual stack limits (at most 64), and report the positive count actually moved plus `item` and `held`. View returns occupied `{slot,item,count}` entries (at most 54, slots 0–53). Pickup gathers fitting visible drops within 8 blocks inside the claim, respecting pickup delay and ownership. The owner must be online in the same world for container access. None of these transfers moves the helper. Hauling is a sequence of existing operations, not a new operation. [Wire details](demo/wire.md#container-subset) specify blocked lids, double chests and protection callbacks.

**Stable result codes.** `rejected` means the action never started; `note` is explanatory text, not a stable API. The reference list is below; `rate_limited` is an implemented refusal. Launch-only `owner_away` (cancellation) still needs its later schema extension.

| Status | Codes |
| --- | --- |
| `done` | `arrived` (goto), `deadline_reached` (follow), `broken`, `placed`, `queried`, `stopped`, `shown` (owner reply), `taken`, `stored`, `container_viewed`, `picked_up` |
| `rejected` | `unknown_body`, `not_here`, `killed`, `unsupported`, `busy`, `not_in_claim`, `out_of_reach`, `inventory_full`, `no_item`, `occupied`, `no_support`, `unbreakable`, `target_changed`, `moderation_dropped`, `no_owner_online`, `not_a_container`, `container_full`, `rate_limited` |
| `failed` | `no_path`, `interrupted` (evidence records progress) |
| `cancelled` | `stopped`, `killed`, `disconnected`, `crossing`, `body_gone` |
| `timed_out` | `deadline` |

## Rules the interface follows

- **Integer action positions.** Action targets and block observations use integer block coordinates. Owner snapshot position, angles, direction and ray distances are measured numbers.
- **The same names as Softmax's own bots.** Each action is `mc.` plus the action name Softmax's bots already use, with the same arguments and the same result shape. A skill written for one runs on the other.
- **Observations are pushed.** The adapter sends events; Softmax can't read the world directly. `mc.state` is the regular picture of what the helper can see. An on-demand question is `mc.query`, answered in its result.
- **Only what a player could see.** World observations carry only what a player standing at the helper could see. The explicit owner snapshot shares what its own online owner sees in the same world, for that owning helper only. No x-ray, no other players' inventories, nothing from private plots the helper's owner can't see.
- **The adapter can refuse or rewrite.** It refuses any action that breaks a rule, and it moderates every line a helper says: it can change or drop it before players see it.
- **Every action gets exactly one result:** a status (`done`, `failed`, `rejected`, `cancelled` or `timed_out`), a stable reason code, a short note and, where useful, evidence such as the blocks changed.
- **Short tasks.** Each action has a deadline of at most 60 seconds. Longer jobs are sent as a series of tasks. A task that runs out of time reports how far it got, and sending it again carries on from there.
- **One task at a time per helper.** `mc.stop`, `mc.query` and `mc.reply` are accepted while a task runs.

## Operations

| Group | Events (the host server → Softmax) | Actions (Softmax → the host server) |
| --- | --- | --- |
| `mc` (helpers) | `mc.clicked`, `mc.heard` (its owner's chat addressed to it), `mc.state`, `mc.stuck` | Every helper: `mc.goto`, `mc.follow`, `mc.dig`, `mc.place`, `mc.take`, `mc.store`, `mc.view_container`, `mc.pickup`, `mc.query`, `mc.stop`, `mc.reply`. Optional: `mc.preview`, `mc.collect`, `mc.clear_area`, `mc.fill_area`, `mc.blueprint`, `mc.spawn_entity` (Fabric creative-sandbox only), `mc.give`, `mc.craft`, `mc.smelt`, `mc.trade`, `mc.torch`, `mc.harvest`, `mc.till_sow`, `mc.feed`, `mc.breed`, `mc.interact`, `mc.ignite`, `mc.explore`, `mc.attack`, `mc.eat`, `mc.sleep` |
| `villager` | `villager.clicked` (player, data class, villager, quest state) | `villager.say` (to the clicking player only); optional reference extensions: `villager.move`, `villager.look`, `villager.say_local` |
| `menu` | `menu.chosen` (player, helper, job, parameters) | `menu.open` (a vanilla chest menu of jobs) |
| `body` | `body.appeared` (helper, kind, owner, claim, capabilities); `body.gone` (helper, reason, such as killed or switched off); optional `body.arrived` and `body.departed` (helper, server) | none |

**Actions every helper supports.** These are the small steps; with them alone Softmax can run any job.

| Action | Arguments | Meaning | The adapter checks |
| --- | --- | --- | --- |
| `mc.goto` | `x`, `y`, `z` or `player` (its owner only), and a stop distance `r` | Move there, however the body moves: an allay flies, a golem walks | The target is somewhere the helper may go |
| `mc.follow` | `player` (its owner), `dist`, `seconds` | Stay near its owner for that long, then end `done`. Softmax sends it again to keep following | The owner is online |
| `mc.dig` | `x`, `y`, `z`, optional `expectedBlock` | Break one block within reach. The drop goes into the helper's inventory | The owner's claim; reach; break time scales with hardness; the block is still the expected one |
| `mc.place` | `x`, `y`, `z`, `block`, optional `face` | Place one block within reach | The owner's claim; reach; the block comes from the helper's inventory |
| `mc.take`, `mc.store` | `item`, `count`, and the container's `x`, `y`, `z` | Take items out of a chest, barrel or shulker box, or put them in | The owner may open that container; reach; inventory space |
| `mc.give` | `item`, `count` (integer 1–64) | Transfer to its authenticated owner only; `done` / `given` reports positive actual `given` | Online owner in same world within four blocks; both positions claimed; protection veto; space; exact components and no drops |
| `mc.view_container` | `x`, `y`, `z` | List what is in a container | The owner may open that container |
| `mc.pickup` | none | Pick up dropped items within 8 blocks | The owner's claim |
| `mc.query` | `what`: `nearest_blocks`, `inventory`, `entities`, `clear_path`, `ground` or `owner` | A read-only question, answered in the result | Helper visibility for world queries; fresh own-owner context for `owner` |
| `mc.stop` | none | Cancel the current task | none |
| `mc.reply` | `text` | A line of chat to the helper's owner only: an answer, an explanation of what it's doing, or a report that a job is done or stuck | Moderation; the owner is the only recipient; length and topic limits for the owner's data class |

**Optional actions.** These are composites or survival mechanics done by the body in one task. A helper that reports one saves a network round trip per block; for a helper that doesn't, Softmax does the same job with the small steps above. An adapter can start without any of them and add them later for speed.

| Action | Arguments | Meaning |
| --- | --- | --- |
| `mc.collect` | `block`, `count` | Break visible blocks of one kind and pick up the drops |
| `mc.clear_area` | a box `x`, `y`, `z` to `x2`, `y2`, `z2` (up to 96 blocks), optional `floor_y` | Break eligible blocks top down; never read/dig cells at or below `floor_y` |
| `mc.fill_area` | a box, `block`, optional `hollow` | Fill the empty cells of the box with a block the helper carries |
| `mc.blueprint` | a named shape (`floor`, `wall`, `hut`, `pillar`), a corner, a size | Place a small standard shape. Designs saved by players come later (see the open points) |
| `mc.spawn_entity` | `entity`, `count` (1..8), integer `x`, `y`, `z` | Fabric creative-sandbox only. Allowlisted passive animals at a free supported cell, within claim and 64 horizontal / 32 vertical blocks of helper; receipt `spawned` rows contain entity IDs, kind and centered positions (may be fewer than requested on admission refusal). |
| `mc.craft`, `mc.smelt` | `item`, `count` | Optional survival recipe or furnace work with carried materials; actual output evidence |
| `mc.preview` | `op`: show/begin/append/commit/status/consume/check/cancel; bounded world cells, source/revision, staged upload ID/offset; exact approval/lease IDs | Optional non-mutating ghost draft, owner-authenticated confirmation and revocable exact-design lease. Staged uploads reserve count at begin and render only on complete commit. The server chooses its owner UI and count/lifetime limits; unsupported servers do not promise this capability. |
| `mc.interact` | `x,y,z`, optional `action`: toggle/pulse/ignite; legacy player `open` boolean (never both) | Optional stationary block interaction with before/after state; creative ignite only pulses observers, never fire/TNT. Legacy player selector remains gate-only. |
| `mc.ignite` | `x,y,z` bottom minimum-coordinate interior, `axis` x/z | Optional stationary flint-and-steel lighting of a validated 2x3-interior obsidian portal; no generic fire or traversal |
| `mc.trade` | `mode:list`, or `mode:buy`, exact observed offer, index and `times:1` | Optional visible villager offers and a single purchase with authoritative inventory delta; advertised only when supported |
| `mc.torch` | optional `force` | Place a carried torch, or report a nearby visible torch |
| `mc.harvest` | `crop`, `count` | Harvest only ripe authorized crops, report harvest and replant separately |
| `mc.feed`, `mc.breed` | `animal` (cow/sheep/pig/chicken/rabbit) | Optional stationary native player feeding: one/two distinct unnamed adults, native love status and exact food loss; `bred` does not assert an offspring |
| `mc.till_sow` | `x,y,z`, `seed` | Till authorized soil with a carried hoe and plant carried seed |
| `mc.explore` | `seconds`, optional `dir`, `distance`, `block`, `entity` | Bounded surface outing, no digging/scaffolding and no hidden search |
| `mc.attack` | `mob`, optional `kill` | Hostile-only combat; never players, pets, named mobs, passive animals, villagers or golems |
| `mc.eat` | optional `item` | Consume safe carried food |
| `mc.sleep` | none or complete `x,y,z` | Sleep in an owned perceived bed until waking; explicit alias for upstream `bed` |

The same claim, reach and inventory checks apply to every block an optional action touches.
For preview-approved work, optional `preview_lease` is an action-envelope field,
not an operation argument. It binds source, material bill and exact cells to live
owner/session/claim custody, rechecked before effects. Bare `mc.stop` remains an
explicit emergency cancellation; a scoped Stop must match the current lease and
active task's original lease or return `authority_revoked` without touching a
successor. Preview cancel may carry one expected `upload`, `approval` or `lease`;
an already-absent expected ID succeeds without cancelling the current successor.

**Optional survival profile.** Survival/farming operations are never baseline helper requirements. Each adapter explicitly opts in and advertises only operations it actually implements in `body.capabilities.ops`; absent capabilities return `unsupported`. Trading remains outside this profile. Guarding (a golem watching its plot and telling its owner) needs a new action and comes with the golem.

`mc.say` (speaking to anyone nearby) is part of the interface for Softmax's own bots, but the host server's helpers never report it as a capability, so Softmax never sends it to the host server. A helper only ever talks to its owner.

## What a helper knows

A helper can only do what its owner means if it knows where things are. The adapter tells it three ways.

**`body.appeared`** carries the helper's owner, the bounds of the owner's claim (a list of boxes), the helper's position and its capabilities. It is sent again whenever the claim changes.

**`mc.state`** is the regular picture, in the same shape Softmax's own bots use, cut down to what a helper needs:

| Field | Content |
| --- | --- |
| `pos`, `hp` | Where the helper is and its health |
| `inventory` | What it carries |
| `owner` | Whether the owner is online and, if the helper can see them, where they are |
| `near` | Blocks within reach |
| `scan` | Things worth knowing about in sight: chests, ores, logs, hazards such as lava |
| `entities` | Players and mobs in sight, with each player's data class |
| `task` | The running task, if any |

The adapter sends it after every result and at most once a second while something in it changes. It also sends it when a block changes within reach or the helper's inventory changes, so the helper doesn't have to keep asking.

**`mc.heard` and `mc.clicked`** carry where the owner is standing and the block the owner is looking at, so "dig here" and "put it in that chest" mean something. Marking a whole region ("clear this area") needs a way for a player to pick two corners; see the open points.

**Talking with a helper.** The owner talks to their own helper in chat (addressed by name, or in a whisper); the adapter sends that as `mc.heard`. The helper answers with `mc.reply`, which goes to the owner only, like a whisper, after moderation. Other players never see it. What the helper may say depends on the owner's data class:

| Owner | Helper replies |
| --- | --- |
| `minor` | Short, about the game: the job, the build, crafting, directions |
| `adult` | Free conversation with their own helper, if the host server allows it outside 18+ zones (see the open points); otherwise the same as `minor` |

## What each helper reports it can do

When a helper appears, the adapter says what it can do. Softmax's skills check these capabilities, never the kind of mob.

| Capability | Allay | Silicon golem |
| --- | --- | --- |
| Actions | The list of actions it accepts, including any optional ones | The same |
| Moves | Flies | Walks |
| Inventory | 1 stack unless the host server sets more | Set by the host server |
| Talk | `mc.reply` to its owner | `mc.reply` to its owner |
| Works while its owner is away | The owner's setting (see [A helper's life](#a-helpers-life)) | The same |
| Handoff events | Yes | Yes |
| Players' data class | Yes | Yes |

Optional parts stay optional: every Softmax skill works without handoff events or a data class, so an adapter can start without them.

## Players' data class

Every event that involves a player carries that player's class:

| Class | Who |
| --- | --- |
| `minor` | Under 18 |
| `adult` | 18 or over |

Softmax sees player IDs only in pseudonymous form.

## Jobs and server borders

A job is sent as short tasks. Softmax keeps sending tasks until the job is done. When a helper crosses from one mesh server to another:

1. The old server's adapter cancels the current task, sends `body.departed` and stops accepting actions for that helper.
2. The mesh moves the mob (and a golem's display entities), keeping its entity ID.
3. The new server's adapter accepts the helper and sends `body.arrived`.
4. Softmax sends the next task to the new server.

```mermaid
sequenceDiagram
  participant A as Server A adapter
  participant M as the host server mesh
  participant B as Server B adapter
  participant S as Softmax
  S->>A: mc.goto (task, deadline ≤ 60 s)
  Note over A: the helper reaches the border
  A->>S: result: cancelled (crossing)
  A->>S: body.departed
  A->>M: hand off the mob (same entity ID)
  M->>B: mob arrives
  B->>S: body.arrived
  S->>B: next task
```

An action sent to the old server after `body.departed` gets `rejected` with reason `not_here`, and Softmax resends it to the new server.

## A helper's life

| Moment | What happens |
| --- | --- |
| A player gets a helper | the host server decides how (see the integration doc's questions on ownership). The adapter creates the body, picks its name from the host server's list and sends `body.appeared` |
| The owner dismisses it, or staff remove it | `body.gone` with reason `removed` |
| The server restarts, or the helper's chunk loads again | The helper keeps its ID. The adapter sends `body.appeared` again |
| The helper's chunk unloads | The running task is `cancelled` and the adapter sends `body.gone` with reason `unloaded` |
| The helper dies | `body.gone` with reason `died`. Whether helpers can be hurt at all is an open point |
| The owner logs off | Depends on the owner's setting, below |

**Working while the owner is away** is the owner's choice, set from the helper's menu and enforced by the adapter.

| Setting | When the owner logs off |
| --- | --- |
| Off | The adapter cancels the running task with reason `owner_away` and refuses new ones until the owner is back. The helper waits where it is |
| On | The helper finishes the job it was given, inside the claim and inside the host server's caps on helper work. It can't talk, because there is nobody to talk to; it reports when the owner returns |

The adapter says which setting applies in `body.appeared` and in `mc.state`. Whether the host server allows the "on" setting, for how long and at what cost in loaded chunks is an open point.

## When Softmax is slow or away

Players should never see a helper freeze without knowing why.

- **No connection.** Helpers wait where they are. If an owner talks to their helper or clicks it, the adapter tells the owner in the host server's own words that the helper is resting. Nothing is queued for later.
- **A villager click with no answer in time.** The adapter shows the villager's scripted line instead. We propose 3 seconds; the limit is the host server's to set.
- **"Stop" always works.** An owner's stop, from the menu or in chat, is handled by the adapter itself: it cancels the task and tells Softmax. It never waits for Softmax.
- **After a reconnect,** the adapter sends `body.appeared` and `mc.state` for every helper. Softmax picks each job up from what it sees, not from what it remembers.

## Sizing for launch

The target is helpers for real players, thousands at a time across the mesh. That adds four things to the interface:

- **Limits in the first reply.** The adapter states the most actions per second it accepts on a connection and per helper. Softmax stays under them, and an action over the limit is `rejected` with reason `rate_limited`.
- **A cap on `mc.state`.** Its size and rate are bounded so a server with hundreds of helpers doesn't flood the connection.
- **A staged opening.** The adapter can turn helpers on for a list of owners, then a share of players, then everyone, and the host server can turn the share back down at any time.
- **A staging server** that runs the host server's mod, with test accounts, where both sides run load tests before each stage.

The numbers (helpers per server, servers in the mesh, limits) are in the integration doc's questions.

## What the adapter does for each helper

### Every helper

- **[AI] name tag** that shows on a vanilla client, such as "[AI] Pip", from a the host server-approved name list.
- **Kill switch:** one per helper and one global, latched in the adapter. A kill cancels every task, sends `body.gone`, and refuses actions until the host server releases it.
- **Contact rules for minors,** applied before any event or line reaches a player.
- **Moderation** of every `mc.reply` and `villager.say`.
- **The owner's claim** bounds every change to the world.
- **the host server's safety and block logs** record helper actions like a player's. Softmax keeps its own record of every helper action. A the host server report names the helper's ID and a time, and Softmax returns that helper's actions and lines for that time; how the host server asks and how fast we answer is an open point.

### The allay (first)

1. Turn off its vanilla behavior while it's a helper: item collecting, following, note-block delivery and dancing.
2. Turn off duplication, so helper allays can't be farmed with amethyst shards.
3. Keep mining fair: break time scales with block hardness, and it carries one stack at a time.
4. Move it with vanilla flying navigation toward each `mc.goto` target, and let it take from and put into chests.
5. Decide what it can break and what drops. A vanilla allay holds no tool, and stone and ores broken by hand drop nothing; see the open points.

### AI villagers

The disposable reference additionally supports optional mobile NPC operations:
`villager.move` walks to integer coordinates within staff-configured village
bounds without changing terrain; `villager.look` faces a nearby villager, helper
or player; `villager.say_local` broadcasts nearby ambient speech without a click,
under minor moderation and per-villager/global rolling rate limits. These are
separate from private click answers, not authority to bypass them. See
[wire details](demo/wire.md#villager-clicks-and-answers). Production adoption and
trusted ambient text provenance remain host-owned decisions.

The adapter sends `villager.clicked` where a staff-defined NPC would show its next scripted line, and shows the moderated `villager.say` reply to the clicking player only. Trading stays the host server's scripted trader.

`villager.clicked` carries what the villager needs to say something true:

- **The villager:** its name, its role and where it stands (the town or area).
- **The player's quest state,** in a shape to be agreed.
- **How many times this player has clicked it in a row,** so a second click continues instead of repeating.

What a villager knows about the world (lore, quests, directions) comes from the host server as data Softmax loads ahead of time; the format is an open point. In the 18+ zone, free conversation also needs the player's typed line sent to Softmax, which is a later addition.

### The silicon golem (later)

the host server builds the whole body: entity type, recipe, display-entity model and animations. Softmax asks only for:

- A hitbox no bigger than a player's (0.6 × 1.8 blocks), so it fits through doors and suits the pathfinder.
- The capabilities above, reported in `body.appeared`.
- Its display entities moved with it at a border, keeping the base mob's entity ID.

Golems walk, so the adapter moves them with the host server's pathfinding. Softmax's own bots use mineflayer-pathfinder (MIT); if the host server's pathfinding behaves like it, a `mc.goto` with the same goal means the same thing for both. Softmax can supply saved test worlds and mineflayer-pathfinder's paths to compare against.

## Conformance

Softmax publishes a conformance suite that the host server runs against its adapter, with no Softmax services needed. It covers the connection, message encoding, reconnects, one result per action, refusals, moderation, the kill switch, data classes, rate limits, the owner-away setting and a simulated border crossing. Softmax's own bot adapter passes the same suite, which keeps the two from drifting apart.

## What Softmax supplies

- This interface as JSON Schema.
- The conformance suite.
- The helper runtime that connects to the host server's endpoint, hosted by Softmax or packaged for the host server to run.
- Later, saved test worlds for comparing pathfinding.

the host server builds the Java side: the adapter, the endpoint and pathfinding.

## Open points

These are in the integration doc's [questions for the host server](integration.md#questions-for-ck); the ones that change the interface are:

- [ ] **Where the helper runtime runs:** on Softmax's machines or the host server's.
- [ ] **Connection:** WebSocket or TLS socket; token or mutual TLS; one endpoint per mesh server or one for the mesh.
- [ ] **Server software and Minecraft version.** Display entities need 1.19.4 or later; the half-size iron golem fallback needs 1.20.5 or later.
- [ ] **Whether helper actions respect `mobGriefing`.**
- [ ] **Guarding:** whether a guarding golem may fight hostile mobs, or only watch and report.
- [ ] **Tools:** whether a helper allay breaks blocks as if it held a tool (and which tier), carries a real tool in a second slot, or is limited to blocks that drop by hand.
- [ ] **Pointing and regions:** how a player marks a block or a box for a job, and whether `mc.heard` can carry the block the owner is looking at.
- [ ] **Designs:** whether the host server has, or wants, a format for designs players save, beyond the named shapes in `mc.blueprint`.
- [ ] **Working while the owner is away:** whether it's allowed, the cap, and whether the host server keeps the helper's chunks loaded.
- [ ] **Damage:** whether helpers can be hurt or killed, and what the owner gets back if one dies.
- [ ] **Limits:** actions per second per connection and per helper, and the size and rate of `mc.state`.
- [ ] **Villager knowledge:** the shape of quest state, and how the host server hands over lore, quests and directions.
- [ ] **Report lookup:** how the host server asks for a helper's record and how fast Softmax must answer.
- [ ] **Showing progress:** how a player sees what their helper is doing and how far along it is (action bar, particles, a menu page).
- [ ] **Owner chat:** whether an owner chatting with their own helper (`mc.heard` and `mc.reply`, owner only, moderated) is allowed under the bot chat rules, and whether adult owners may have free conversation with their own helper outside 18+ zones.