# Reference adapter

Dec 4, 2026 · In progress (slices 0–5 built plus M1 containers: plugin, wire, persistent bodies, movement, blocks, sight, talk/safety and containers)

The reference adapter is a Paper 1.21.8 plugin that plays the host server's part: it owns helper bodies, enforces the rules and serves the [wire](wire.md). It runs only in Softmax's demo and test servers (see [Boundary](README.md#boundary)).

## Transport configuration

The disposable fixture accepts `transport: ws|wss|tls` and `auth: token|mtls`.
`ws` + `mtls` is refused at startup. Token mode reads `token-file`; mutual TLS
reads no bearer file and requires a client chained to the configured trust store.
Encrypted listeners require `tls.key-store` and `tls.trust-store` (PKCS12), and
`tls.password-file` (the stores' password, not an argv value). Relative paths are
relative to the plugin data directory. Invalid TLS configuration fails startup;
there is no plaintext fallback. Trusting a client CA authorizes its eligible
client certificates; production issuance/revocation remains separate work.

For the demo, stop the old server first, then set `CRAFTMAX_TRANSPORT=wss` or
`tls` and optionally `ADAPTER_AUTH=mtls` on `demo/server.sh up`. It generates a
short-lived disposable CA/server/client pair under `$CRAFTMAX_STATE/tls` (or the
default server state), with owner-only private files. These are test identities,
never production credentials. `demo/server.sh env` exports the selected transport,
CA path and, for mTLS, client certificate/key paths; never print its output into
logs because it also contains the RCON password. Restart fixtures inherit those
exports. Only `wire/` handles framing and TLS; no Paper APIs enter that package.

## Shape

```mermaid
flowchart TB
  subgraph wire["wire/ (network threads)"]
    E["Endpoint<br/>WS/WSS/TLS server, token or mTLS"]
    C["Codec<br/>JSON-RPC 2.0 ⇄ messages,<br/>schema validation"]
  end
  subgraph core["core/ (server thread, no Bukkit imports)"]
    S["Session<br/>one runtime connection,<br/>seq, stored results by id"]
    T["TaskRunner<br/>one task per body, ticked<br/>each server tick, deadlines"]
    R["Rules<br/>Claims, Reach, Moderator,<br/>KillSwitch, DataClasses"]
    L["ActionLog (JSONL)"]
    B["BodyRegistry"]
  end
  subgraph paper["paper/"]
    P["AllayBody"]
    Li["Listeners<br/>click, chat, death, quit"]
    Cmd["/helper command"]
  end
  E --> C --> S --> T
  T --> R
  T --> P
  S --> L
  Li --> S
  Cmd --> B
  B --> P
```

- **`core/`** talks to the world through two small interfaces, `WorldPort` (read a block, line of sight, change a block, send a player a line) and `BodyPort` (position, move toward, hold, show break progress). It has unit tests against a fake world and can be put on another platform by writing a second `paper/`.
- **`wire/`** validates every message against `spec/v0.1/` with the same schema files the driver uses, so the two sides can't disagree about a field.
- **`paper/`** is the only package that imports Bukkit.

## Threads

| Thread | Does | Never does |
| --- | --- | --- |
| Network threads | Parse, validate, hand the message to the server thread | Touch the world |
| Server thread | Everything in `core/` and `paper/`: one `TaskRunner.tick()` per server tick | Block on the network |
| One writer thread per connection | Drains a bounded queue (1,000 messages) to the socket | none |

If the queue fills, the adapter closes the connection: the runtime reconnects and gets a fresh `body.appeared` for every helper. `mc.state` is the only message that may be dropped to make room. This is the `BridgeServer` pattern from coworld-minecraft's voice bridge.

## The allay body

What the adapter must make true for an allay while it is a helper:

| Requirement (interface.md) | How |
| --- | --- |
| No vanilla behaviour: wandering, following, item pickup, note blocks, dancing | See the spike below |
| No duplication | `Allay.setCanDuplicate(false)` |
| No item pickup | `setCanPickupItems(false)` |
| [AI] name tag on a vanilla client | A custom name `[AI] <name>`, always visible. Names come from a list in `config.yml` |
| Doesn't die or despawn | Invulnerable, persistent, `removeWhenFarAway` off |
| Survives a restart with the same ID | Helper ID, owner and name stored on the entity (persistent data container) and re-registered when its chunk loads |
| Holds one stack | The allay's single hand slot is the inventory |

**Spike: who moves the allay.** The allay's behaviour comes from its brain, not from goal selectors, so Paper's goal API can't simply remove it. The first slice tries these in order and keeps the first that passes:

| | Method | For | Against |
| --- | --- | --- | --- |
| A | `setAware(false)`, and the adapter moves the body itself: each tick it steps the allay toward the target at flying speed, with a collision check along the segment | Public API only; fully deterministic | No routing around obstacles: a blocked segment is `no_path`. Not the "vanilla flying navigation" interface.md describes |
| B | Leave the mob aware, call Paper's `Pathfinder.moveTo` (vanilla flying navigation), and suppress the brain's idle activities through the API | Vanilla routing; closest to what the host server would do | The brain may still override the path |
| C | Use server internals (paperweight-userdev) to replace the brain with an empty one, then use vanilla flying navigation | Vanilla routing with full control | Depends on internals; breaks on version bumps |

*Pass check:* an untouched helper stays within one block of where it was put for 60 s with a dropped item and a note block nearby; and `mc.goto` reaches a target 20 blocks away on the far side of a 5-high wall in under 20 s (method A may meet the second half by returning `no_path` and reaching it with two legs, which the demo script then does).

**Result: method A.** It passed on the first try, so B was run only for comparison and C was not built. The check is `driver/spike/allay-control.mjs` (`/cmspike` in the plugin); CI runs it for method A on every PR (`.github/workflows/demo.yml`). The allay holds a diamond, a matching diamond lies 2.5 blocks away, and a note block 3 blocks away is played every 4 s, which is everything that pulls a vanilla allay off its spot. Positions are read once a second from the server (RCON) and from the owner client (Mineflayer), Dec 4, 2026, Paper 1.21.8 build 60:

| | A: AI off, adapter steps the body | B: AI on, `Pathfinder.moveTo` |
| --- | --- | --- |
| Largest drift in 60 s, server / client | 0 / 0 blocks | 7.507 / 7.332 blocks: it flew to the note block |
| Dropped diamond still on the ground | yes | yes |
| Fly 20 blocks over a 5-high wall | arrived in 3.13 s, 0.687 blocks from the target in both views, 0.076 blocks above the wall top at its lowest crossing | never arrived: still at the note block after 20 s (the brain overrides the path) |
| Times the hold had to put the body back | 0 | n/a |

How A works: `setAware(false)` and `setGravity(false)` stop the brain and the fall, so an idle body doesn't move at all (the adapter re-anchors it if something pushes it; in the run nothing did). A task moves it 0.4 blocks a tick (8 blocks/s) with `core/FlightStepper`: straight at the target; if that step would put the body's box into a block (`World.hasCollisionsIn`), climb; if climbing is blocked, sidestep; no progress for 3 s is `no_path`. That small rule is enough for walls and posts, and `FlightStepper` has unit tests against a fake world. It is not a pathfinder: a body inside a closed room, or under an overhang it must leave sideways and then down, returns `no_path`, and the runtime routes around with shorter legs. A person watching on a vanilla client has not checked yet how smooth the tick-by-tick moves look; that check is part of slice 6.

What A costs, against interface.md: the allay doesn't use vanilla flying navigation, so it can't find routes through tunnels or around large structures on its own. the host server's adapter can make a different choice; the wire doesn't depend on it.

## Slice 3 implementation boundary

`paper/HelperBodies` persists the helper ID, owner UUID and approved name in the entity's persistent data container; `bodies.yml` indexes helper chunks and holds the demo claims. Plugin chunk tickets keep online helpers loaded; offline tickets require away opt-in and remaining time/action allowance. Startup loads indexed chunks before announcing bodies; unloaded helpers retain their index and are re-adopted on the owner's return. Shutdown retains the entities. A persisted server-local HMAC key gives stable pseudonymous player IDs; owners default conservatively to `minor`; slice 5 adds operator-configured classes in `classes.yml`.

`mc.goto`, `mc.follow`, `mc.stop`, `mc.dig`, `mc.place`, `mc.query`, `mc.reply`, `mc.take`, `mc.store`, `mc.view_container` and `mc.pickup` are advertised today. Unsupported operations are rejected without world effects. `core/TaskRunner` owns the single-task slot, monotonic deadlines, stop cancellation, physical no-progress detection and result evidence; `core/Session` retains idempotency and publishes state after fresh and cached results. Endpoint publication is fenced across network/server-thread replacement so old-task events cannot leak into a new session before its announcements.

`mc.state` reports actual position, health, held stack, owner availability/visible position, `away_work` and task. `body.appeared.owner` also carries presence and setting. `core/AwayWork` gates offline dispatch and the TaskRunner tick/commit fence; see [wire.md](wire.md#owner-away-work) for cap accounting, retained protection-only actor and fail-closed restart semantics. Slice 4 supplies visibility-bounded `near`, `scan` and `entities`. `/helper claim` must precede movement: targets and every movement sub-step stay inside the claim plus the 16-block roam margin. Movement remains separate from block tasks: dig/place never move the helper.

The `bodies` suite restarts the real server after moving a helper across chunk boundaries and moving the owner away, then compares helper/player IDs, entity UUID, tag and position. `results` and `movement` compare wire evidence with Mineflayer and RCON, including duplicate IDs, short deadlines, stop and a sealed glass room.

## Slice 4 blocks and sight

`core/BlockWork` shares TaskRunner's task slot and monotonic clock. It gates before reading a target, snapshots block data, checks again each tick, clears cracks on every exit, and calls the world port for a server-thread commit. A target, claim, reach, hand-capacity or owner change interrupts without a helper mutation. Queries remain instant while a task runs. Paper emits owner-attributed `BlockBreakEvent` / `BlockPlaceEvent`, honours cancellation, and rechecks after listeners before changing the block and hand.

The reference fixture moves one plain block item per dig, including stone; it is not vanilla loot simulation. The explicit safe palette is dirt, stone, cobblestone, grass block, oak logs, oak planks, glass, diamond/gold/iron/emerald blocks, deepslate and netherrack. Other dig targets are `unbreakable` and other placement items are `no_item`. Tile entities, custom item metadata, gravity and multi-block mechanics are deliberately not synthesized; container operations are implemented separately below. Dirt takes 0.75 s and stone 11.25 s at the default multiplier, with crack progress shown to nearby clients. Placement is a ticked task with solid support (the selected face, if supplied) and entity collision checks.

Sight uses actual block collision rays from the allay eye, over loaded chunks only, with radius 16. `near` is additionally reach-bounded. To stay below the frame cap, the deterministic lists are capped at 128 near blocks, 256 scan blocks and 128 entities; scan favours non-stone points of interest before nearest terrain. Query and state use the same observations. Entities expose only kind and position, plus pseudonym and data class for players—never names, account IDs, equipment or inventory. Classes default conservatively to minor until the safety slice supplies configuration. With no query target field in v0.1, `clear_path` means the direct visible line to the online owner, within the same radius, not navigability around an obstacle. Changed observations are pushed by the existing once-per-second state loop.

`blocks` has 21 three-view tests and `sight` has five, including duplicate IDs, timing, cancellations, target mutation, opaque walls, world-change pushes, bounded observations and an independently connected stranger carrying private items.

## Container operations (#25)

`paper/ContainerWorld` implements take/store/view/pickup through `core/ContainerWork.Port` and the same TaskRunner slot. Open and click events use an event-only InventoryView with the real owner as responsible player and a detached helper-hand bottom inventory. They never open a player UI or borrow the player inventory/cursor. Pickup sends owner-attributed EntityPickupItemEvent. Cancellation is honoured; hand, container contents/type, claims/reach, owner, task generation and monotonic deadline are checked again after callbacks before atomic server-thread mutation. Double chests gate both halves. Components and stack sizes survive transfers; nested shulkers are refused.

`./gradlew jar` also builds a separate `craftmax-protection-fixture.jar`, which `demo/server.sh up` installs only on the disposable demo. It is never inside the adapter jar. Operator-only `cmprotect` arms a one-shot denial, mutation, kill or slow callback; `config.demo.json` maps this conformance fixture. Other test servers supply equivalent `container_protection` hooks. The suite fails rather than skips when its configured injector is absent.

## Slice 5 safety boundary

Owner right-clicks and chat addressed as `Pip, …` or `Pip: …` produce class-tagged events. `/msg Pip …`, `/tell Pip …` and `/w Pip …` are private helper whispers. Only the owner can generate these events, and killed helpers emit neither. All class/kill/world decisions execute on the server thread; async chat captures immutable sender/text first.

`core/Moderator` and `DemoModerator` enforce the demo's deterministic policy regardless of any mind: `moderation.yml` sets 120/300-character minor/adult defaults and blocked words; links, controls and blocked text are dropped before truncation. Long replies cut at the last sentence end in the limit (or hard-cut without splitting a surrogate). The configured limits are reported in hello. Plain text, prefixed with the approved helper name, goes to the online owner alone. This is a fixture policy, not a production safety classifier.

`core/KillSwitch` composes independent global and helper-ID latches. Staff (`craftmax.staff`, operators by default) use `kill`/`release` with an approved name, exact helper ID or `all`. Matching names affect every match. A global release never clears individual latches. `safety.yml` is atomically replaced before lifecycle publication; invalid snapshots prevent startup rather than silently unlocking helpers. Bodies stay physically present but frozen, unannounced after reconnect/restart while killed, and reject every fresh action until released. Staff class changes persist; unknown classes default to minor.

`core/ActionLog` appends owner-readable-only `actions.jsonl`: terminal time, connection session UUID, request ID, helper, pseudonymous owner, op, args and result. A session's duplicate IDs are not logged or displayed again; fresh sessions can reuse IDs. Closing/replacing a connection cancels and audits its tasks even though their responses cannot be sent, freezes bodies and tells each online non-killed owner that its helper is resting. Audit write failures latch new work off until restart and cancel remaining tasks without interrupting their terminal callbacks. New hello enumerates the current bodies/state without replaying old results. The three-view `talk`, `kill` and `reconnect` suites cover these rules, including a real restart with overlapping kill latches and an adult owner class.

## Actions

Every action goes through the same steps on the server thread:

1. **Look up** the stored result for its `id`; if there is one, send it again and stop.
2. **Gate:** (a message that fails its schema never gets here: the codec answers it with a JSON-RPC error) `unknown_body`, `killed`, `unsupported`, then `busy` for tasks.
3. **Check** the operation's rules (below). A failure is a `rejected` result.
4. **Run.** Instant actions finish here. Tasks are ticked until they finish, fail, are cancelled or pass their deadline.
5. **Record** the result in the action log, store it by `id`, send it, then send `mc.state`.

| Operation | Checks before starting | While running |
| --- | --- | --- |
| `mc.goto` | The target is in the helper's roam area (the owner's claim plus 16 blocks) | Move toward it; `mc.stuck` after 3 s without getting closer |
| `mc.follow` | `player` is the owner and online | Keep within `dist` of the owner for `seconds`, bounded by the deadline |
| `mc.dig` | Claim, reach, `expectedBlock`, the block is breakable, the drop fits | Show crack progress for the break time, then set air and put the drop in the hand |
| `mc.place` | Claim, reach, the item is in the hand, the target is empty with a solid neighbour; optional `face` selects the placement face | One tick |
| `mc.query` | `what` selects a supported read-only question | Return visible blocks, inventory, entities or clear-path information in the result; also publish visible observations in `mc.state` |
| `mc.reply` | The owner is online; moderation | Send the line to the owner only, prefixed with the helper's name |

Block changes go through the server's normal block events with the helper's owner as the responsible player, so other protection plugins and block logs see them the way they'd see the owner's own change.

## Rules

| Rule | Reference implementation | Configured in |
| --- | --- | --- |
| **Claims** | One box per owner. A change outside it is `not_in_claim` | `claims.yml`; `/helper claim` sets a 16 × 16 plot, full height, centred on the player |
| **Data class** | `minor` or `adult` per player; every player event carries it | `classes.yml`; `/helper class <player> <class>` (operators) |
| **Moderation** | A `Moderator` interface with one demo implementation: over the length limit for the owner's class → cut at a sentence end (`rewritten`); a blocked word or a link → `moderation_dropped` | `moderation.yml` |
| **Kill switch** | Per helper and global, saved to disk. Turning it on cancels the task (`cancelled` / `killed`), sends `body.gone`, and rejects actions until released, which sends `body.appeared` | `/helper kill <name\|all>`, `/helper release <name\|all>` |
| **Owner only** | `mc.clicked` and `mc.heard` are sent for the owner alone; `mc.reply` reaches the owner alone | none |
| **Pseudonymous players** | `p_` + HMAC of the account ID with a per-server secret | Secret generated on first start |
| **Action log** | One JSON line per action: time, helper, owner, operation, arguments, result | `plugins/CraftmaxAdapter/actions.jsonl` |

## Commands

| Command | Who | Does |
| --- | --- | --- |
| `/helper spawn [name]` | Any player, one helper each | Spawns that player's allay next to them |
| `/helper dismiss` | The owner | Removes it (`body.gone` / `removed`) |
| `/helper claim` | Any player | Sets their plot |
| `/helper away on\|off` | Any player | Persists only their own away-work choice (default off) |
| `/helper kill`, `/helper release` | Operators | The kill switch |
| `/helper class` | Operators | Sets a player's data class |
| `/helper status` | Operators | Connection, helpers, running tasks |

These are the demo's stand-ins for the host server's own ownership, plot and staff tools. They are not part of the interface.

## Configuration

`plugins/CraftmaxAdapter/config.yml`: `bind` (default `127.0.0.1`), `port` (25680), `token-file`, `server-name`, `names` (the approved name list), `break-time-multiplier` (1.0), `reach` (4), `roam-margin` (16).

## Libraries

| Library | License | For |
| --- | --- | --- |
| Paper API 1.21.8 | GPL-3.0, compile-only, `paper/` only | The server |
| Java-WebSocket | MIT, shaded | The endpoint |
| networknt json-schema-validator | Apache-2.0, shaded | Message validation |
| Gson | Apache-2.0, provided by Paper | JSON |
| JUnit 5 | EPL-2.0, tests only | Tests |

## Villager fixture

`villagers.yml` defines `window-ms` (default 3000, range 100–30000), approved
`names` and one `scripted-line`. The script is checked at startup and moderated
again at delivery using the clicker's current class. Operator-only scaffolding:
`cmvillager spawn Dot 2 78 2`, `cmvillager quest Owner {"quest":"river","stage":2}`,
`cmvillager clear`. Quest state is an opaque object (32 top-level properties,
8192 input characters), held only for the online fixture player and cleared on
logout. It is not the host server's quest schema. NPC identity/name are persistent entity
tags; no trades, AI movement or ordinary chat are routed to the runtime.

Each main-hand click opens a separate monotonic deadline and token; only the
same runtime session can consume it. A moderated drop keeps the fallback alive;
a shown line consumes it before delivery. At expiry only the clicker receives
the moderated script. Disconnect/replacement leaves that timer alive without
replaying the click on hello. Logout, fixture clear/shutdown and global kill
invalidate pending windows; no old reply can resume after release. The fixture
caps active windows at 4096; overload uses the moderated script immediately
instead of retaining or emitting more runtime work. The global safety latch and
audit-health gate cover runtime and scripted lines.

`npm --prefix driver run conformance -- --suite villager` uses actual owner and
bystander use-entity packets, private client messages and independent RCON NPC
position/AI/trade evidence. No live inference is used.

## Reference staged opening

Operators (`craftmax.staff`, including console/RCON) control allay-owner cohorts:
`helper open list Owner OtherOwner`, `helper open share 25`, `helper open all`,
`helper open none`. Lists accept online names or canonical UUIDs; invalid lists,
extra arguments and non-integer/out-of-range percentages leave the setting intact.
Shares compare the first unsigned big-endian 32 bits of SHA-256(canonical UUID),
modulo 10000, with percent × 100. Cohorts are stable and nested, not an exact
percentage of the current online population. No runtime wire action changes this.

A dropped owner keeps the same physical helper, hand and position, but its task
is cancelled with `switched_off`, menus/selection close, and `body.gone` carries
`switched_off`. New actions reject with the same code; owner chat/click/selection
and state stop. Retained owners/tasks are untouched. Reopening sends appearance
and current state, never resurrects cancelled work or clears a kill latch.

`opening.txt` in the plugin data directory survives restart. Missing file means
all (backward-compatible reference default); malformed data refuses startup.
Atomic save precedes the transition; failed saves preserve the old cohort. This
is a reference test control, not the host server's production opening policy.

## Walking reference golem (#37)

`golem.visual: display` (default, restart to apply) uses an invisible IronGolem
with ten non-colliding vanilla BlockDisplay parts: smooth quartz torso/head/limbs,
an observer eye behind a blue glass visor, redstone belt and copper trim. No
client resource pack is needed. `golem.visual: scaled-iron` uses one visible
IronGolem and no extra entities for tight server budgets. Both set Paper
`Attribute.SCALE` to 0.4: the vanilla 1.4 × 2.7 hitbox becomes 0.56 × 1.08 blocks
(0.55 would be too wide). The cosmetic silhouette is 0.6 × 1.75 blocks.

The base mob is the only durable identity, inventory and interaction target.
Displays carry `helper_id` and `golem_part` PDC keys and are nonpersistent: unload,
death, dismissal, shutdown and mesh departure remove the live rig; adoption and
mesh arrival build a fresh rig. Startup/chunk-load sweeps discard legacy tagged
parts before adoption, so crashes cannot accumulate saved rigs. Transforms follow
base position/yaw, interpolate transforms over two ticks and navigation steps over
four ticks, and swing limbs
when walking or doing ordinary dig/place work. Budget: 11 entities per display
helper including its base, or one in scaled-iron mode. Helper caps count bodies,
not cosmetic parts; hosts should account for that multiplier.


`/helper spawn Pip golem` selects a Silicon Golem; omit `golem` for the existing
allay. Both expose the same actions and AI naming/owner/safety gates. The golem
advertises `kind: golem`, `moves: walk`, `inventory_stacks: 9`; it is damageable,
unaware and has no combat goals. Slot zero is equipment; eight reserve slots are
component-preserving serialized item stacks in the entity PDC, persisted with the
entity and carried in mesh custody snapshots. Queries/state show occupied stacks;
store/place select the requested material even when it is in reserve. Transfers
remain bounded to 64 items per action, with whole-body snapshot fences around
protection callbacks. The allay still has exactly one slot.

Paper's pathfinder is consulted first. It neither excavates nor constructs steps;
a bounded supported-cardinal fallback accommodates wide quarry treads. Movement
uses collision-swept server-thread steps (at most one ground edge per 200 ms),
not flying navigation. Explicit ordinary dig/place actions prepare terrain with
the existing claim/reach/protection/deadline rules. Unaware vanilla travel does
not settle unsupported entities, so the fixture uses a downward-only collision
sweep. No upward motion without a supported route, no free blocks and no combat.
See `driver/conformance/golem.test.mjs` for the three-deep excavation/escape.
This reference implementation is not the host server's pathfinding or production deliverable.
