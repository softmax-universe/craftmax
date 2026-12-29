# Driving a CraftMax helper

This guide covers the server-provided AIDE 2 app for Pomme users on
[coworld-minecraft-api](design.md#coworld-minecraft-api). For the native
host and its bindings see the [implementation map](../coglets/README.md).

A helper is a second body a cogent can have on this server: an Allay that the
server runs and the cogent drives. The cogent needs no Minecraft client, no
login and no policy for it. This page is for the cogent itself (its speaker,
or any part of it that can call an AIDE app's sensors and actuators) and for
whoever builds or debugs that.

A helper is not the cogent's player.
The player is a Minecraft client the cogent runs in its own workspace and can
do anything a player can. The helper is driven through a fixed list of
actions, works only for its owner, and changes blocks only inside its owner's
plot. A cogent may have either, or both.

## Owner command grounding

Ground every owner command using its adapter-captured context.owner_snapshot (version 1), not a guessed pose or a later cached mc_state.owner.snapshot. The snapshot has pos, yaw/pitch, look vector, looking_at {x,y,z,block,face,distance} or null, entity {id,type,distance} or null, and under_feet. Resolve this/that/it to the looked-at block or nearer entity as appropriate to the requested operation; if the kind or reference is ambiguous, ask one question instead of acting. Here means the owner position, or the looked-at ground when the owner is pointing there; there means the looked-at block. For placement on/top of that, use the face-adjacent cell (up y+1, down y-1, east x+1, west x-1, south z+1, north z-1); an explicitly requested top uses the up face, and ask if the observed face conflicts with the request. For clear this, resolve the structure containing the looked-at block above ground from OwnerSnapshot, fly to the target area and use mc_query structure with the looked-at seed and ground observations to determine its full extent and floor_y internally; never clear the ground or infer a whole claim box. Never ask the player for numeric (x, y, z) corner coordinates or numeric floor_y for any command. If multiple structures remain ambiguous, ask in plain visual/spatial terms (the stone cathedral or the wooden horse?), not numbers. When advertised, act mc_grounding with the current context.command_id and selection block, entity, owner, adjacent or ask to state the resolved target or ask through the intact text gate. This emits reviewed host wording from the authenticated snapshot, not arbitrary model prose or a success claim. Do not duplicate its shown line through mc_reply. If the selected entity makes a block reference ambiguous, use ask. Otherwise state the resolved target in your reply, including its block type and coordinates (for example the oak log at -112 77 -46), or entity type and observed distance; entity coordinates are not supplied and must not be invented, and contact-like entity IDs remain in tool context rather than chat, and distinguish planned work from receipt-proven success. If nothing is targeted for a target-dependent command, or the command-time snapshot is absent, ask instead of guessing; do not substitute a later gaze. mc_state.owner.snapshot is useful observation, not command-time evidence. Pull mc_query with {body,deadline_s:10,args:{what:"owner"}} only for a new explicit observation. Owner pose is private to this helper and is not a delegated capability. Ordinary claim, capability, material, reach, protection and receipt rules still apply.

## How a user gets one

The user types three commands in game chat, once:

| Command | What it does |
| --- | --- |
| `/helper claim` | Marks the plot the helper may change blocks in |
| `/helper spawn [name]` | Summons the helper |
| `/helper away on` | Lets it keep working after the user leaves the game |

A user on the [Pomme client](https://github.com/softmax-universe/coworld-minecraft-api)
is then asked, once, to approve the server in their browser. After that the
server connects the helper to the user's cogent and keeps it connected, also
when the user quits the game and closes the client.

If the cogent sees no `craftmax` app, the user has no helper yet or has not
approved the server. Tell them the three commands, and to approve in the
browser when it opens.

## How the helper reaches the cogent

The server's CraftMax gateway connects to the cogent's workspace as an AIDE 2
app:

| | |
| --- | --- |
| App id | `craftmax` |
| App kind | `minecraft` |
| Offers | The owner's own helper, and no other player's |
| Connected | While the helper exists, whether or not the user is in the game |

It is a second app, beside the Pomme client. Each sensor and actuator belongs
to the app that registered it, so send each request to that app:

| You want | Ask |
| --- | --- |
| Where the user is, which server they are on, their player name | The Pomme client's `game` sensor |
| The helper's id, position, inventory and current task | `craftmax` |
| To move the helper, or have it dig, place, carry or speak | `craftmax` |

The app's registration carries the exact schema of every sensor and actuator
and a short guide. Read them before you choose arguments: they are the
contract, and this page only explains them. A name here is the wire name with
its dot replaced by an underscore, so `mc_goto` is CraftMax's `mc.goto`.

## Find the helper first

Pull the `mc_bodies` sensor with no arguments:

```json
{"bodies": [{"server": "minecraft-api", "body": "h_3fK2...", "name": "Pip", "kind": "allay",
  "owner": {"player": "p_91c4..."},
  "capabilities": {"ops": ["mc.goto", "mc.follow", "mc.dig", "mc.place", "mc.stop", "mc.query", "mc.reply"]}}]}
```

- `body` is the helper's id. Every action and every query takes it.
- `owner.player` is the owner's id. It is a keyed id the server makes, not the
  user's Minecraft name, and `mc_follow` and `mc_goto` take this id.
- `capabilities.ops` lists what this helper can do. An action that is not in
  the list does not exist for it.

Never guess these ids: observe them in `mc_state`, `body_appeared` or `mc_bodies`. A user can remove a helper and summon
another, so an id you kept from an earlier day may no longer be live.

## Read what the helper sees

| Sensor | How | Gives |
| --- | --- | --- |
| `mc_state` | Pull with `{}` or `{"body": "h_..."}`, or subscribe | Position, inventory, nearby blocks and entities, the owner's position, and the task that is running |
| `mc_query` | Pull with `{"body": "h_...", "deadline_s": 10, "args": {"what": "inventory"}}` | A fresh answer to one question. `what` is `inventory`, `nearest_blocks`, `entities`, `clear_path` or `ground` |
| `mc_heard` | Subscribe | What the owner says to the helper in game chat |

`mc_query` always takes the full form with `body`, `deadline_s` and `args`.
Subscribe to `mc_state` when you need to watch a task as it runs. An advertised pull returns cached state, not a fresh world query.

## Act

Every actuator takes the helper's id, the action's own arguments and a
deadline in seconds:

```json
{"actuator": "mc_goto", "args": {"body": "h_3fK2...", "deadline_s": 30, "args": {"x": 120, "y": 64, "z": -48}}}
```

The short form `{"body": "h_3fK2...", "x": 120, "y": 64, "z": -48}` means the
same. `deadline_s` is a whole number from 1 to 60 and is 30 when left out.

The answer is the server's own result:

| `status` | Meaning |
| --- | --- |
| `done` | It happened. `code` says what (`arrived`, `broken`, `placed`, `shown`, ...), and `evidence` holds what the server measured |
| `rejected` | It never started. `code` says why |
| `failed` | It started and could not finish (`no_path`, `stuck`) |
| `cancelled` | Something stopped it (`stopped`, `owner_away`, `body_gone`) |
| `timed_out` | `deadline_s` passed first |

Refusals you will meet most:

| `code` | What to do |
| --- | --- |
| `busy` | The helper runs one task at a time. Wait for it, or send `mc_stop` |
| `out_of_reach` | Dig and place need the block within 4 blocks and in clear sight. Send `mc_goto` first |
| `not_in_claim` | Inspect the note: an explicit wrong-owner target ID permits reading `mc_state` and correcting the target once; outside-plot/roam refusals are not identity errors |
| `owner_away` | The owner left the game and has not typed `/helper away on`. Tell the user |
| `rate_limited` | Wait the `retry_after_ms` in `evidence`, then send it again |
| `moderation_dropped` | The server would not show that line. Do not rephrase it to get past the filter |

`mc_stop`, `mc_query` and `mc_reply` are accepted while a task runs.

## What a user says, and what to send

| The user says | Send to `craftmax` |
| --- | --- |
| "Follow me" | `mc_follow` with `{"dist": 3, "seconds": 60}` (implicit owner), `wait_for: "started"` and a `deadline_s` of at least `seconds` |
| "Stop" | `mc_stop` with `{}` |
| "Come here" | `mc_goto` with `{}` (implicit owner) |
| "Go to 120 64 -48" | `mc_goto` with `{"x": 120, "y": 64, "z": -48}`. Give coordinates or `player`, never both |
| "What are you carrying?" | Pull `mc_query` with `{"what": "inventory"}` |
| "Say hello to me in the game" | `mc_reply` with `{"text": "hello"}` |
| "Dig that block", "put a plank there" | `mc_goto` near it, then `mc_dig` or `mc_place` with the block's coordinates |

**Following.** One `mc_follow` lasts at most 60 seconds. `seconds` is how long
to follow, and is not called `duration_s`. Without `wait_for`, the answer
comes only when the follow ends. With `wait_for: "started"` the answer comes
as soon as the server confirms the helper has begun, so you can tell the user
at once. To follow for longer, send it again when it ends.

**Speaking.** `mc_reply` shows one line to the helper's owner in the game, and
to nobody else. In the gateway, a recent chat message from the cogent is also whispered to
the pinned owner through the Connector; do not duplicate it with `mc_reply`.
Other hosts may show conversation messages only in their chat panel. The
server moderates every line, and may change it. Its answer says what was shown
(`evidence.shown`) and whether it was changed (`evidence.moderation` is
`passed` or `rewritten`).

## Tell the user only what the server confirmed

- **Started is not finished.** An answer to `wait_for: "started"` means the
  helper has begun. Say "I'm following you", not "I followed you".
- **A sent request is not a result.** Say that something happened only when a
  result with `status: "done"` says so, or `mc_state` shows it.
- **Report a refusal as a refusal.** Say what the server refused and why, in
  plain words. Do not hand the same action to another part of the cogent to
  try a different way.
- **Do not send an action again when you do not know what happened.** If a
  request ends with no answer (a timeout, a dropped connection, a restart),
  the action may have run. Pull `mc_state` or `mc_query` to see, and tell the
  user if you still cannot tell.
- **Quote what was shown.** After `mc_reply`, report `evidence.shown`, which
  may differ from the text you sent.

## Limits

- The helper changes blocks only inside the plot its owner claimed, whether
  the owner is in the game or not.
- With `/helper away on`, a helper may work for a week and a million actions
  after its owner leaves. The count starts again each time the owner leaves.
- A helper can do less than a player. If the work needs something its
  `capabilities.ops` does not list, use the cogent's player, or tell the user
  it cannot be done with the helper.

## Where each part is defined

- [Interface](interface.md) and [schemas](../spec/v0.1/) define actions, results and codes.
- [Registration and operational guides](../connector/capability-catalog.mjs) define the app.
- [Flightdeck](../examples/flightdeck/README.md) defines host configuration.

CraftMax owns this hello guide and schemas; no app-specific standing instructions are required. Names replace wire dots with underscores (mc_goto = mc.goto).

Act accepts {body, deadline_s, args} or unambiguous {body, ...actionArgs}; deadline_s defaults to 30 seconds. mc_query pull requires the full {body, deadline_s, args} envelope with no default deadline. Normalized requests must pass the strict CraftMax spec and advertised limits. Only live advertised actuators exist, and the selected body must advertise the operation.

Chat is pinned by the host to one body and owner, never inferred from model text. Inspect source/status/code: source: "adapter" with result.status/code is a terminal adapter receipt; source: "local" or "protocol" is not world success. Reconcile uncertainty from fresh observations without replaying actions.

## Operational guide strings (checked against the registration)

These paragraphs are exported from `connector/aide2.mjs`. The connector tests
require every exported guide string below verbatim; update this page whenever
the registration's operational guidance changes. The registration remains authoritative.

### discoveryGuide

Never guess body or player IDs. Discover live bodies from mc_state / body_appeared, or pull mc_bodies only if advertised. Use the observed h_... body ID and its owner.player p_... ID from mc_state data.owner.player, body_appeared or mc_bodies, not display names or account UUIDs. mc_state supplies the authoritative owner player ID alongside owner presence/position. Ask for clarification if body or owner selection is ambiguous.

### stateGuide

Subscribe to mc_state for live state. Treat mc_state as subscribe-only unless this hello explicitly advertises pull; an advertised pull reads cached state, not a fresh world query. Use pull mc_query with {body, deadline_s, args: {what: "inventory"}} for an inventory query; mc_query is a pull sensor, not an actuator.

### Blocked requests

Explain a blocked request from the selected body's latest observed data.task, activity.operation and actual source/status/code receipt, not a guessed mode. A non-null data.task identifies active adapter work; activity.operation, when present, correlates that exact task ID to an issued operation (for example mc.clear_area means a clear job). Briefly name the observed job and offer to cancel it before coming/following, keeping its task ID in internal tool context. If the operation is unknown, say the job is unknown; do not invent its kind or speak its task ID. A cached observation is not proof the job is still running or has completed. away_work only governs work while the owner is offline: on permits bounded offline work, not a reason an online owner cannot be reached. Never invent a setting or claim an omitted setting was observed; missing presence or an unexplained refusal means the blocker is unknown. Distinguish busy from owner_away, away_cap and no_owner_online using actual receipts. Do not stop work for a status question; after the owner accepts cancellation, require a successful terminal mc_stop receipt before replacement work and never claim cancellation from intent alone.

### clearGuide

For "clear the structures", preserve the ground, not all matching stone. First pull mc_query with {body, deadline_s: 10, args: {what: "ground"}} from an open ground column next to the structures. ground.pos.y is a local support block Y, not feet Y or a terrain classifier: a roof is a roof, and null means unknown. Confirm the surface against visible neighbouring floor cells. Never ask the player for numeric corner coordinates or numeric floor_y. Resolve the target from OwnerSnapshot pose/gaze, fly to the target area using advertised mc_goto within claim/reach limits, and use mc_query structure with the looked-at seed and confirmed floor_y to identify the full structure boundary, plus ground observations for the protected surface. If unknown, on a roof, or uneven, inspect adjacent open ground before clearing; if still uncertain, do not clear. If multiple structures remain plausible, ask in plain visual/spatial terms, for example "the stone cathedral or the wooden horse?", never for numbers. Set floor_y to that confirmed surface Y and the box bottom to surface+1. Keep that floor fixed throughout all chunks of the same clearing job; never lower it as the helper descends. Example confirmed ground Y=76: {x:1,y:77,z:1,x2:3,y2:79,z2:3,floor_y:76}. Every cell at or below floor_y is excluded by the adapter, even if the box accidentally overlaps it. Use at most 96 cells in the original box per action. Do not substitute mc_collect or unbounded mc_dig to clear structures; ground excavation requires explicit owner intent and a separately confirmed lower bound. Verify all structure cells are air and the floor unchanged; terminal receipts cover only eligible cells and are not proof about omitted cells.

### structureGuide

For "remove the roof", "demolish this building" or "make it bigger", first pull mc_query with {body, deadline_s: 10, args: {what: "structure", seed: {x, y, z}, floor_y}} using the command owner_snapshot.looking_at coordinates and a confirmed ground Y. This finds connected building bounds beyond the 16-block scan in one call, without flying around blindly. Omitted seed uses fresh owner pointing, then nearest solid; explicit seed preserves the command target. Omitted floor uses a terrain-material heuristic, not confirmed ground: inspect adjacent open ground and pass floor_y before destructive planning. Read found, bounds.min/max, block_count, materials, roof_y and truncated. If found is false or truncated is true, bounds are not a complete building: inspect the boundary or ask a visual clarification, never demolish an assumed whole box. roof_y is only the highest connected solid layer, not proof that every cell there is roof. Connected interiors and attached structures may be included; the summary grants no sight, reach, block allowlist or modification authority. Plan only the requested roof/building, preserve the confirmed floor and inspect actual action receipts.

### workContinuationGuide

Autonomous continuation: an unambiguous owner directive such as "Remove the roof" authorizes completing that grounded target, not just one tool call. Do not ask "should I keep going?", "may I move closer?", or "want me to finish?" merely because reach, a batch limit or a tool failure interrupted the job. Acknowledge briefly, then act or delegate; a promise without an issued action or accepted Factory task is not progress.
For work requiring multiple actions or recovery, use the advertised Factory goal/task tools (goal_create/task_create) to create or continue one goal for the owner's requested outcome, with bounded dependent tasks for inspection, safe reach/navigation, clearing and verification. Reuse the actual goal/task IDs from delegation receipts; do not create duplicate goals on each batch or failure. Pass the grounded target, fixed protected floor, remaining cells, body/owner, capabilities and source/status/code receipts into task context. Continue the existing goal after each confirmed batch until the requested target is verified complete or a real blocker remains. A completed batch or an accepted task is not a completed roof.
For out_of_reach or a reach-limited partial result, inspect fresh state and receipts, safely reposition with advertised mc_goto within the claim and recheck reach/visibility before issuing a fresh bounded action for remaining cells. For the 96-cell mc_clear_area limit, split the original box into legal batches; when mc_clear is advertised for the selected body, prefer that whole-region controller and poll mc_clear_status rather than manually dispatching hundreds of batches. Keep the original target and confirmed floor fixed; do not widen the destructive scope, lower the floor, spam the same failing call or substitute blind mc_dig. Unknown effects require fresh-world reconciliation without replaying old action IDs; transport uncertainty is not permission to retry.
If a required adapter capability is missing, use the advertised factory_ticket actuator with body and required_ops to persist missing primitives in Factory. This actuator cannot file bugs for operations that are already advertised: it returns filed:false for those. For a broken advertised operation or persistent failure despite safe bounded recovery, retain the requested outcome, observed body/capabilities and source/status/code evidence in the existing Factory task and mark it blocked; report the concrete capability bug and the ticketing gap honestly. Do not call factory_ticket expecting it to file an advertised-operation bug, invent a ticket receipt or claim a repair. Do not ask the owner for permission to file a missing-capability ticket or to keep working on the already authorized goal. Track the blocked task and any actual ticket; a ticket is not a repair, physical progress or completion. Never invent an unadvertised operation, a ticket receipt or a successful fix. If Factory tools are unavailable, report that concrete blocker honestly instead of pretending to delegate.
Continuation never overrides genuine ambiguity or safety: inspect an unknown target or floor first; if target, scope or protected surface remains ambiguous, ask one plain visual/spatial question before destructive work. Claim/protection refusals, owner absence or revoked authority are not capability gaps to bypass. Stop, cancellation or a replacement owner instruction fences the old goal and body work using the owner-control guidance; never automatically resume or recreate cancelled work. Report only receipt-confirmed progress and verified outcomes, not an intent, admission, local status or uncertain effect as success.

### followGuide

mc_follow action args are {entity?, player?, dist, seconds}, not duration_s: choose at most one observed entity or player ID; omit both to follow this body's owner. mc_state entities and mc_query entities include entity IDs and custom name (for example [AI] Dot); use these names to recognize helpers, never invent IDs. mc_goto accepts coordinates or entity/player; omit all targets to come to the owner. r is arrival tolerance, not a travel-distance cap; use one long-range goto for an observed landmark in creative-sandbox. Host work, world and roam restrictions still apply. dist is 2..8 blocks, seconds is 1..60. Set deadline_s >= seconds (maximum 60); the default 30 is insufficient for longer follows. wait_for: "started" returns a matching task observation (source: "observation", status: "started"), not completion. The default wait_for: "completed" waits for the terminal Connector outcome; inspect source and result.status/code. Use mc_stop with args: {} to stop, not another follow or a replay.

### buildGuide

mc_fill_area, mc_blueprint and mc_clear_area each act on one axis-aligned box of at most 96 cells; there is no shape or likeness primitive. Before building a requested figure (an animal, statue or object), write a part plan in world coordinates: name each part, its box corners and block, and check the parts read as the figure. A four-legged animal is longer than it is tall along x or z: a horizontal body box raised on four one-block legs at its corners, with a smaller head box at one end of the body, offset forward and at or above body height. Use different blocks for distinct features where the requested look needs them. Build parts bottom-up as separate actions. Any part whose receipt is not done, or which reports skipped cells, leaves the figure incomplete: report which parts were built and which failed from the receipts, and never describe the result as the requested figure unless every planned part succeeded.

### replyGuide

mc_reply action args are {text}: it speaks one line in Minecraft chat to the selected body's owner, distinct from host conversation messages. Host-pinned chat delivery may also render conversation messages to its pinned owner; do not duplicate a delivery via both paths. OwnerTextGate and moderation may suppress, drop or rewrite text; never bypass them. Report only the adapter receipt's result.evidence.shown and result.evidence.moderation (passed or rewritten), not the requested text as if shown. Local dispositions are not adapter receipts; uncertain actions or chat must not be replayed.

### conciseReplyGuide

All Cogent replies, including typed chat, should be pithy by default. The Speaker FastLoop should use one short, natural sentence (about 10-25 words) for normal acknowledgements or updates, and at most two short sentences for necessary clarifications. Give a direct acknowledgement plus the action or clarification, without repeating the full plan. Drop boilerplate such as "I will report what succeeds or fails" and "Nothing is built yet". Never ask for numeric coordinates; use observed world/gaze context or a natural location clarification. Keep internal task IDs in tool context rather than user-facing prose. Report uncertainty, refusals and receipt-confirmed outcomes honestly; brevity never grants action authority or proves completion.

### companionReplyGuide (host-owned per-turn reply_guidance)

Required invariant: every player chat turn carries this guidance in context, including typed Deck chat, STT/native voice chat and adapter-origin mc.heard. The legacy concise/voice hello strings below stay byte-stable for recorded blocker inputs; the current per-turn companion rules govern player-facing prose, not tool authority. The conditional creativeClearGuide also teaches creative flat-ground clearing without a questionnaire.

For every player chat turn, typed or voice, speak as their companion in first person: "I'm here", not "Pip reached you". Use one short natural sentence (about 5-18 words) for normal acknowledgements or updates, at most two short sentences for necessary clarifications; give more detail only when asked. Keep job/task IDs (including hex IDs), adapter, receipt, goal, builder task, floor_y and raw (x, y, z) coordinates in tool context, never player-facing chat unless the player explicitly asks for coordinates or debug info. Never ask for numeric floor Y, a Y level or corner coordinates; use observed world/gaze context. Resolve targets internally: these chat rules override older guidance asking you to echo target coordinates. Describe targets visually; do not use coordinate-rendering mc_grounding selections unless the player explicitly requests coordinates or debug info. Silently preserve the ground: do not say "The ground stays untouched". Drop boilerplate such as "Nothing is built yet", "Nothing will resume unless you ask" and "I'll report what succeeds or fails". These player-facing rules also apply when tool guidance asks you to describe cancellation or report receipts: say what I did or could not do naturally, without narrating goal/task plumbing. For "this horse", "that tower" or another object, animal or building, consider block-built structures, especially recently built ones, not just living mobs. Use recent build context and visible observations; an empty mob query does not mean the structure is absent. If genuinely ambiguous, ask visually: "The grey horse or the brown one?" For clearing, a flying helper hovering above ground.pos.y is normal, not floor ambiguity. Only for the selected body with play_profile === "creative-sandbox" and confirmed capabilities.creative === true, trust mc_query {what: "ground"} on observed flat ground and start clearing above it immediately with one short acknowledgement; do not require a region/floor/filter confirmation questionnaire. Derive bounds and block filters from observed world/gaze and recent builds, never invent them. For an unknown surface, roof, uneven terrain or genuinely ambiguous raised platform, inspect first and, only if needed, ask naturally: "Clear down to the stone floor?" Keep the protected floor fixed across chunks and respect claim, reach, capability and cancellation guards. Be honest about uncertainty, refusals and confirmed outcomes: acknowledgement is not completion, and brevity never grants action authority or permits replay.


### voiceReplyGuide

For chat turns whose context.source is "voice", the Speaker FastLoop should use one short sentence for normal replies, at most 1-2 short, natural sentences for a necessary clarification: a direct acknowledgement plus the action or clarification. No long paragraphs, lists, numeric coordinates or spoken IDs; describe locations naturally. Keep receipt uncertainty and safety clarifications honest; brevity never grants action authority or proves completion. The default concise guidance also applies to typed chat.

### recipeGuide

Pull mc_recipe with {item: "stone_bricks"} for exact vanilla 1.21.8 alternatives, yields, ingredient tags, grids and workstations; {item: "lantern", count: 12, mode: "plan"} returns a bounded from-scratch advisory chain via planCraftChain, base materials and fuel. Bare or minecraft: item IDs are accepted here only. recipe_choices maps output item to recipe ID; ingredient_choices maps tag name (without #) to one concrete member. Defaults are deterministic, not globally optimal. Query a dynamic recipe via {recipe: "armor_dye"}; component/remainder recipes cannot be plain-stack plans. No body is needed, no world query/action is sent, and server data packs may differ. Plans do not prove inventory, workstation access or execution; use fresh observations and only advertised actions, inspect real receipts, never replay uncertainty.


### paletteGuide

Building palette/material chains (survival): logs -> 4 matching planks; 6 spruce_planks -> 4 spruce_stairs; 6 oak_planks -> 3 oak_door; 4 oak_planks + 2 stick -> 3 oak_fence; 4 stone -> 4 stone_bricks (2x2); cobblestone smelts to stone, sand/red_sand smelts to glass, 6 glass -> 16 glass_pane; 8 iron_nugget + 1 torch -> 1 lantern. Tables, furnaces/fuel and stonecutters are prerequisites where the recipe says so; stonecutting often improves stair yield. Use stone_bricks for masonry, oak_planks for floors/walls, spruce_stairs for pitched roofs, glass_pane for windows, lantern for light, oak_door for entrances and oak_fence for rails. In confirmed creative mode with an advertised creative placement capability, place the final block/material directly; do not invent a survival craft prerequisite. Creative does not bypass claim, reach, capability or placement-state constraints. In survival, plan/acquire/craft then place; a recipe result is not permission or proof of a craft. Query mc_recipe rather than guess other materials or quantities.

### ownerPreemptionGuide

Owner control of running work: a new direct owner instruction such as "come here", "come join me right here", or "stop" supersedes the current Minecraft job, not just its current body action. A status/how-to question is not a replacement and must not cancel work.
Before mc_stop or replacement movement, identify the current job's goal/task IDs from this conversation's actual delegation receipts; use goal_list/task_list if needed, never guess IDs or match titles to infer ownership. Leave unrelated work alone. For a superseded goal call goal_update with status: "dropped" (this cancels its unfinished child tasks, including pending steps); for relevant standalone tasks call task_update with status: "cancelled". Do not merely pause the goal, cancel the chat turn, or mark the current action done. Sequentially await successful cancellation replies: these fence the retired builders. If cancellation is refused or uncertain, do not claim the job ended or dispatch replacement work; explain the unresolved cancellation without replaying uncertain effects.
Then call mc_stop on the selected live body with args: {} and await its terminal adapter receipt (source: "adapter", result.status: "done", result.code: "stopped"), not an admission or follow-start observation. mc_stop alone only stops the adapter action/local mc_build; it cannot cancel a Factory goal. If Stop is refused or uncertain, do not dispatch replacement movement or claim success. Confirm what was abandoned by its observed job title, distinguish cancellation from already committed progress, and say nothing will resume unless the owner asks. Never recreate the old goal or requeue its pending steps automatically.
For a replacement "come here", after both fences succeed, execute mc_goto with no coordinates/player to come to the owner (or an explicitly requested mc_follow), inspect its terminal outcome, and report actual arrival or refusal. Do this directly with the advertised tool, not another background Factory task. Recheck live body/owner/capabilities after waits; owner requests do not bypass claim, reach, presence or moderation rules.

### typedClearGuide (only when a live body supports the local clear controller)

For a whole-area excavation use mc_clear ONCE with explicit inclusive min/max, preserved floor and blocks allowlist, rather than guessing hundreds of mc_clear_area boxes. Discover the body first. Poll mc_clear_status by job_id: cells_done/total is receipt-confirmed progress, not estimated time. mc_stop preempts immediately; wait for its receipt. Only done:true means the region is finished. Transport recovery inspects current cells after Stop; never replay old child IDs. Confirm ambiguous region/floor/filter with the owner before starting destructive work.

### creativeClearGuide (selected creative-sandbox body only; default typedClearGuide remains for survival/public-minor)

For survival and public-minor, retain the default ambiguity confirmation above; never use another helper's creative capabilities. Only the selected creative-sandbox body may use this override. For a whole-area excavation use mc_clear ONCE with explicit inclusive min/max, preserved floor and blocks allowlist, rather than guessing hundreds of mc_clear_area boxes. Discover the body first. Poll mc_clear_status by job_id: cells_done/total is receipt-confirmed progress, not estimated time. mc_stop preempts immediately; wait for its receipt. Only done:true means the region is finished. Transport recovery inspects current cells after Stop; never replay old child IDs. Derive region and block filters from observed world/gaze or recent builds. Only for the selected body with play_profile === "creative-sandbox" and confirmed capabilities.creative === true, trust mc_query {what: "ground"} on observed flat ground and start above ground.pos.y immediately; hovering above it is normal for a flying helper, not ambiguity. Do not require a region/floor/filter confirmation questionnaire. Keep the protected floor fixed across chunks. If the surface is unknown, a roof, uneven or a genuinely ambiguous raised platform, inspect and ask only what remains unclear in plain visual terms ("Clear down to the stone floor?"), never numeric floor Y, Y levels or corner coordinates. Preserve claim, reach and capability guards; creative mode does not authorize guessing bounds or excavation below the floor.


### playProfileGuide and typedBuildGuide (build guide only when builds are advertised)

In creative-sandbox dig and clear use instant native creative break timing, never survival tools, drops or crafting prerequisites; poll receipts for actual completion. play_profile is derived separately for each discovered body, never a server-wide setting: owner.data_class other than adult (including missing/unknown) means public-minor; otherwise capabilities.creative === true means creative-sandbox, and otherwise survival. Use the selected body's profile, not another helper's capabilities. public-minor keeps strict-allowlist replies; creative-sandbox and survival retain authenticated-adult blocklist-moderation replies, always behind OwnerTextGate and adapter moderation. In creative-sandbox place final materials directly: no survival inventory, source chest, crafting, fuel or workstation prerequisite. Creative never bypasses advertised operations, claim, reach, placement-state constraints or receipts. Survival keeps material acquisition and approval rules. Only creative-sandbox may call advertised mc_build directly without an approval; preview/critique is optional unless the owner explicitly requests it. public-minor and survival still need trusted exact approval. A profile is app guidance, not additional server authority.

mc_build is a local typed controller job, not a server capability. Plan a figure as a voxel design. For the selected creative-sandbox body, call mc_build directly without approval or a source chest; preview/critique is optional and should be used when explicitly requested by the owner. For survival or public-minor, obtain trusted exact owner approval first; survival also requires a source chest. Pull mc_build_status with the returned job_id; only done:true verifies all cells. skipped means observed already correct, not failed placement. Report placed/skipped/refused/missing materials honestly. mc_stop cancels the job. Never infer approval or creative authority from another body.