# Optional survival/farming body operations

This is an optional v0.1 profile, not a change to the minimum helper contract.
Schemas and operation-specific terminal evidence live in `spec/v0.1/ops/`.

These conservative profiles do not unlock every upstream gameplay skill. Stationary
player operations require fresh grounded admission; after native cleanup or a
teleport, observe subsequent physics ticks before starting another action. Clearing
native velocity can briefly produce `onGround:false` without changing position.
The physical fixtures wait for fresh ticks plus the actual expected grounded
position; production motion/claim fences remain unchanged.

Required invariants

- An operation absent from `body.appeared.capabilities.ops` is `rejected / unsupported`, not `unknown_op`, and must not acquire an executor or read target state.
- Inventory, claims, loaded chunks, line of sight and standard server protection apply to every affected cell. Recheck cancellation, deadline, snapshots and inventory after each synchronous protection callback.
- Harvest only ripe wheat, carrots, potatoes or beetroots. Preserve actual vanilla drops and report harvest/replant counts separately, including partial failure or cancellation.
- Tilling requires a carried hoe and seed. A one-slot allay cannot carry both and does not advertise `mc.till_sow`; the nine-slot golem can opt in, and so can an allay the host gives two or more stacks (`allay-inventory-stacks`).
- Exploration never digs or places scaffolding. A missing requested target is `failed / none_found`, not success; ordinary perception is the only target source.
- Player combat must never attack players, pets, named mobs, passive animals, villagers or golems. A disappearing entity is not death evidence. Player sleep must prove sleep and wake, not merely bed entry.
- Never infer crafting/smelting/consumption counts from requested counts or an upstream settled receipt. Evidence names actual output or actual consumption.

Reference Paper mechanism

`optional-acts.torch`, `.harvest`, `.till_sow`, `.explore` are independent false-by-default configuration keys. The disposable launcher exposes `CRAFTMAX_TORCH`, `CRAFTMAX_HARVEST`, `CRAFTMAX_TILL_SOW`, `CRAFTMAX_EXPLORE`; restart applies them. Survival work shares TaskRunner's one slot, monotonic deadline, Stop, owner-away and kill fences. It does not add a strategy planner.

Survival breaking (`survival-breaking`, false by default) is a separate host switch for the baseline `mc.dig` and for `mc.clear_area`, not an optional act. When on, the fixed plain-block list and the log-beside-a-build guard are replaced by a survival player's rules: any block with a non-negative hardness that is not air or a fluid, and that holds no items or bees, may be broken. The helper uses the carried item that makes the block drop, then the fastest; break time is 1.5 s per hardness point with that tool (5 s without the tool the block needs), divided by the tool's speed and scaled by `break-time-multiplier`. Drops are the server's own loot for that tool and must all fit, otherwise the dig is `rejected / inventory_full` and the block stays; the tool loses one durability. Neighbours update as for a player, and a waterlogged block leaves water. Claim, reach, sight and the owner-attributed `BlockBreakEvent` are unchanged, and placement is not affected (`creative-helper` still wins when set).

The native port obtains crop drops from the server loot table. It emits ordinary owner-attributed break/place protection events, and a hoe interaction event before tilling. Placement listeners inspect a temporary proposed block, which is restored before snapshot revalidation. Only the final fenced commit updates world and inventory. These are reference-fixture mechanisms, not a required implementation for another adapter.

Paper helper combat (`optional-acts.attack`, false by default): an allay or golem body stays where it is and strikes the nearest visible hostile of the requested kind within three blocks, inside the owner's claim. Only Bukkit `Enemy` mobs are eligible, and never a named, leashed, ridden or riding one; players, animals, pets, villagers and golems cannot be selected. A hit is the best carried weapon's base attack damage (a fist is 1) through the server's ordinary entity-damage event with the helper as attacker, at most once per 600 ms and never during the target's invulnerability; the weapon loses one durability per landed hit. `kill:false` returns after one landed hit. The default waits for a knocked-back target to return and reports `killed:true` only when the target dies from the helper's own hit; a target that vanishes or stops being eligible is `failed / interrupted`, a hit the server cancels is `rejected / protected`, and Stop or the deadline report `killed:false`. The helper never chases, and kills are mob kills: no experience or player-only loot.

Paper helper gate and portal acts (`optional-acts.interact`, `.ignite`, both false by default) keep the contract's narrow scope. `mc.interact` sets one fence gate within reach open or closed: an already matching gate is `changed:0` with no callback; otherwise the owner-attributed `PlayerInteractEvent` runs first and a denial is `protected`. Any other block is `blocked`. `mc.ignite` needs carried flint and steel and, in the overworld, six empty interior cells and ten obsidian frame cells that are all loaded and in the claim. After an owner-attributed `BlockIgniteEvent` and a full recheck it places fire in the named cell with block updates, so the server itself forms the portal; success requires all six interior cells to be portal blocks and costs one durability. If no portal forms, the fire is removed and nothing is consumed.

`mc.eat`, `mc.sleep` and `mc.trade` stay unadvertised for the Paper helper: a mob body has no hunger, cannot occupy a bed or pass the night, and cannot open a merchant screen. `mc.feed` and `mc.breed` are not implemented for it.

Verification

    npm --prefix driver ci
    npm --prefix connector ci
    npm --prefix minds ci
    npm --prefix driver test
    export JAVA_HOME="$(demo/jdk.sh home)"
    (cd adapter && ./gradlew --no-daemon test jar)
    node --test driver/conformance/survival.test.mjs

The physical test needs explicit owned restart command arrays and normal fixture connection configuration (`CRAFTMAX_CONFIG`); it resets only its disposable plot. It checks absent capabilities for all nine methods, actual native torch/farm/explore effects, owner-client plus RCON observations, duplicate IDs, immature-crop refusal, foreign claim refusal, protection denial, callback deadline and kill. It is imported by the existing heavy `optional` conformance suite; it is not added to PR paper-smoke.

Player eating profile

`createPlayerLifecycle({ ..., survivalOps: ['mc.eat'] })` explicitly enables eating; the default is still no survival capabilities. Only safe food with supported vanilla/literal-name components in hotbar slots36..44 is eligible. Main-inventory-only food is `unsupported`: native equip otherwise performs delayed lexical inventory clicks not covered by the pinned body's cancellation wrapper. Eating never silently acquires transfer authority. A same-name main-inventory stack does not displace the selected safe hotbar stack.

The existing pinned eat act owns the mechanics. The bridge revalidates policy before equipment/consume and every task-port observation, requires native inventory updates plus physiological improvement, and releases listeners on all exits. A bare receipt or local prediction cannot prove a bite. Stop/deadline/revocation releases use immediately and waits for the native consume promise; this opt-in profile uses a3s cleanup bound because pinned Mineflayer consume has a2.5s native timeout. Full hunger refuses `already_satisfied`.

Owned physical qualification (not PR paper-smoke): with `demo/server.sh up` and its environment, run `CRAFTMAX_CLIENT_SURVIVAL=yes COWORLD_DIR=<clean-pinned-checkout> node driver/spike/client-survival.mjs`. It checks actual hunger/inventory, replay, unsafe food, mid-bite revocation/Stop, and main-inventory refusal.

Player torch profile

`survivalOps:['mc.torch']` composes one pinned place act on a visible, empty, supported adjacent cell. It requires a safe hotbar torch and an empty crafting grid; main-inventory transfers are unsupported. Authorize the original torch request and synthetic `mc.place` requests for the target and floor. A native packet fence revalidates policy, target and exact support state after equipment/look awaits, forbids clearing, and stays permanently closed if executor cleanup is uncertain. Completion requires an inbound target torch update and exactly one selected-slot decrement without unrelated inventory changes. A nearby visible torch can return `lit` with `placed:false`.

`driver/spike/client-survival.mjs` also verifies server block/inventory, endpoint replay, no-op, mid-look policy loss and Stop, and an observed support replacement without opening a container. The fixture waits for the actual native replacement update before testing that fence. A server change not yet received can race a client interaction; an unexpected native menu never grants inventory-click authority and permanently fences the actor rather than claiming safe reuse.

Player sleep profile

`survivalOps:['mc.sleep']` maps to the pinned `bed` act. Only an already-reached, perceived, owned, unoccupied intact bed in the overworld is eligible. Empty hand, grounded stationary actor, exact bed-pair state, both-half authorization and selected-bed pinned placement custody revalidation at final send (the native ledger records only the explicitly placed half) are required; native navigation/movement is fenced rather than silently crossing claims. Success requires native own sleep and wake, not mere entry. Stop, policy loss and deadline wake through the native plugin and await an actual own wake animation or inbound standing-pose update before slot reuse. The bridge awaits the whole sleep promise as well as port cleanup. Uncertain unwind permanently fences the actor.

Compatibility: the pinned Mineflayer bed plugin emits legacy numeric wake action2 even when its protocol mapper requires `stop_sleeping`; its feature flag is stale for1.21.8. The bridge derives that mapping from the installed protocol, without replacing native mechanics. Own standing metadata also reconciles the plugin's stale animation-only `isSleeping` projection. `driver/spike/client-sleep.mjs` places a real owned bed through the pinned body before testing sleep+wake, replay, daylight refusal and cancellation.

Player explore profile

`survivalOps:['mc.explore']` composes bounded four-block gentle goto legs, never the upstream outing's broader clamps. Distance defaults to32 and stays within16..64; the inner seconds budget remains independent of the wire deadline. Only ordinary perceived blocks/entities can satisfy a target; entity witnesses additionally require current native identity, loaded cells and raycast LOS even within three blocks. Absence at inner exhaustion is `none_found`. There is no digging, scaffolding, inventory or combat authority.

The native physics projection and final movement packet both authorize a conservative swept player AABB (including support and diagonal corners). Discard only an unsent tracked local prediction on revocation; never rewrite an inbound server teleport or use prediction bookkeeping as completion evidence. Reconcile native deferred jump input as well as control states before reuse. Uncertain cleanup retains the permanent native deny fence. Internal leg IDs are fresh bounded IDs independent of wire IDs. Explicit server protection refusal wins over a newly perceived target.

Owned proof: `CRAFTMAX_CLIENT_SURVIVAL=yes COWORLD_DIR=<clean-pinned-checkout> node driver/spike/client-explore.mjs` with the disposable server environment. It compares actual movement to RCON, max-ID replay, target/no-target, Stop, policy and deadline.

Player attack profiles

`survivalOps:['mc.attack']` composes pinned single-hit `attack` acts with `kill:false`; the bridge repeats them for the wire's default `kill:true`. It never invokes the pinned PVP chase/loot path. Only a grounded stationary bare-handed actor with empty offhand/grid, no sword/axe/pickaxe/shovel anywhere in inventory, and no active use, mount or glide is eligible. Equip, pursuit, movement input and block/inventory interactions are fenced. This is intentionally not a general armed-combat profile.

Only unnamed, unattached hostile targets within2.75 blocks and ordinary perception are eligible. Reuse the pinned hostile classifier and exclude native `vehicle` attachments (the installed entities plugin's leash projection), players, passive animals, pets, villagers and golems. Native raycast LOS is mandatory even at close range: upstream marks entities within3 blocks visible without an occlusion test. Authorize target/actor occupied cells, then revalidate exact target identity, name, dimensions, position/reach and native LOS after the last policy callback, including at the actual `use_entity` write. Native speculative physics and outgoing movement are stationary-fenced; callbacks receive copied coordinates.

A settled act or disappearance never proves success. Require native target damage with this actor as both cause/direct source; default kill additionally requires the target's native death after its own latest damage, not another attacker's final hit. Retain a permanent native deny gate on uncertain unwind and await the entire composite on bridge close. `driver/spike/client-attack.mjs` checks real damage/death against RCON, max-ID replay, named/player/passive/behind-wall refusal, equipment refusal, and final-effect policy loss/Stop.

Opt-in mobile hostile-only combat

Trusted `survivalProfiles:['attack-mobile-v2']` additionally requires `survivalOps:['mc.attack']`. It admits one ordinarily visible unnamed, unattached hostile within16 blocks of the initial actor, not an arbitrary entity search. Barehand/loadout rails remain unchanged. The exact native entity is retained throughout; native single-hit selection of another same-kind hostile is refused, not silently accepted.

Compose at most eight fixed-waypoint pinned gentle goto legs under the Explore swept-AABB/support/final-packet claim fence, with no digging, door opening, scaffolding, inventory use or PVP pursuit. Recheck native target identity, metadata, occupied-cell authority, ordinary visibility and actual LOS throughout each leg. Both actor and target remain within16 blocks of the initial origin. At grounded arrival, attack remains stationary and within2.75 blocks, with final native send checks unchanged. For default kill, allow the native damage cooldown interval, then re-approach knockback only under the same rails; at most32 single-hit acts and the enclosing wire deadline bound the entire call. No weapon equip, loot pursuit, pets, players or passive targets are enabled.

`driver/spike/client-mobile-attack.mjs` is the separate owned-Paper qualification, using all nine operation fences together: actual approach and RCON position/health, native damage/death, replay, exclusions/LOS, policy/Stop/deadline/name/replacement during sent movement, final-hit revocation and fresh reuse. This remains a conservative barehand surface profile, not general armed or obstacle-breaking combat.

Player harvest profile

`survivalOps:['mc.harvest']` composes bounded pinned dig acts against ordinary perceived ripe wheat, carrots, potatoes and beetroots within four blocks. Admission requires a stationary grounded actor with empty hand, inventory, offhand and crafting grid. Crops must also pass the pinned no-grief custody check; a claimed field is not automatically this player's crop. The final native send revalidates both target/soil policy and upstream custody after every native await, including an identical ripe replacement during look.

This narrow profile does not walk, transfer inventory, equip tools, explicitly pick up drops or replant. Vanilla passive pickups remain possible; it stops further breaks if they fill inventory. `count` is an upper bound, actual `changed` counts only raw inbound air transitions and `replanted` is always zero. Harvest and replant progress remain distinct on failure, Stop and deadline. Strategy may issue a separately authorized till/sow operation.

The installed digging plugin finishes from a native timer and predicts air before server confirmation. Deny start packets by rejection before timer installation; deny finishing packets without throwing into the timer, cancel the native dig and suppress only its denied prediction. Never rewrite a native server update. An unconfirmed prediction permanently fences the actor rather than silently reusing stale world state. Raw single/section block updates feed both harvest evidence and the task-port guard. Close awaits the entire harvest composite.

Owned proof: `CRAFTMAX_CLIENT_SURVIVAL=yes COWORLD_DIR=<clean-pinned-checkout> node driver/spike/client-harvest.mjs` (optionally `--all-supported`). The fixture establishes ownership through real pinned seed placement, then matures crops; it never forges the placement ledger. Checks compare all four actual crop breaks with RCON, replay, immature/inventory refusal, final-effect revocation/Stop/deadline and loss of custody after an awaited look.

Player till/sow profile

`survivalOps:['mc.till_sow']` invokes the real pinned till/sow act for one already-reached visible dirt, grass or farmland cell. Both soil and the empty planting cell require authorization and native LOS. A safe carried hoe and one of the four supported seeds must be in the hotbar. The native item's ordinary Damage metadata is permitted, but effect-bearing components, arbitrary NBT, dirty crafting grids, offhand tools and hidden main-inventory transfers are not. The pinned near-foreign-build rail is checked again at each effect boundary.

Navigation, clearing, extra block interactions, inventory clicks and entity interactions are fenced. Seed selection waits for actual inbound farmland after tilling; success requires actual inbound crop plus exactly one selected native seed loss. Policy, Stop and deadline are checked after awaited look/equipment, and bridge close waits for the whole operation. Track unsent native predictions and retain a permanent deny gate if cleanup cannot reconcile them; never rewrite native teleports.

Owned proof: `CRAFTMAX_CLIENT_SURVIVAL=yes COWORLD_DIR=<clean-pinned-checkout> node driver/spike/client-till-sow.mjs` (optionally `--all-supported`). It compares all four seeds/soil and inventory with RCON, immutable replay, existing farmland, final-look revocation/Stop/deadline and real reuse. This is not a PR paper-smoke addition.

Policy boundary classification

After any authorization callback, recheck outer deadline and cancellation before interpreting a false answer as claim loss. Normal inner explore duration exhaustion must not mask an explicit false policy result or Stop, and cannot convert that denial into successful prior progress. Retain the authenticated task-port cancellation cause before it interrupts the native inner leg: port-first expiry must not be misclassified as body loss merely because the pinned executor's cancellation flag is now set. Death, outer expiry and protection refusal remain distinct.

Player crafting profile

`survivalOps:['mc.craft']` enables direct carried-material 2x2 inventory recipes only. Empty crafting grid, armor and offhand, plain native item components, a grounded stationary actor and five spare inventory slots are required. Table recipes, dependency gathering, smelting, navigation, equipment changes and world effects are unsupported; the pinned solver cannot silently broaden this authority. Actual mechanics remain the pinned body and native crafting plugin, including its lexical inventory continuations.

Authorize the current actor footprint at every final native click. Freeze the admitted recipe, restrict clicks to its own inventory/grid/result, require native full-frame reconciliation between clicks, native result-slot witnesses and exact ingredient/output deltas before success. Completion reports actual output (including recipe batch rounding), never requested executions or the upstream receipt. Reserve the entire promise across admission, task execution and cleanup; bridge close cannot release it early.

On interruption, await executor unwind, synchronize the real cursor/grid, check capacity, close the native inventory menu to return unfinished materials and synchronize again. Never synthesize an inventory correction or drop a cursor to clear it. If authority/unwind/synchronization cannot be established, retain a permanent native deny fence. Pinned `_syncWindow` has an incompatible timeout argument to `once`; the wrapper bounds its single-write read and removes only that read's listener on timeout (no future input continuation).

Owned proof: `CRAFTMAX_CLIENT_SURVIVAL=yes COWORLD_DIR=<clean-pinned-checkout> node driver/spike/client-craft.mjs` (optionally `--all-supported`). It compares real log/plank and stick output/count rounding against RCON; checks immutable replay, table refusal, policy/Stop/deadline, and actual revocation after cursor pickup, grid insertion and result pickup with native material return and actor reuse. It is not added to PR paper-smoke.

Opt-in table crafting widening

Trusted lifecycle/bridge configuration may additionally select `survivalProfiles:['craft-table-v2']` together with `survivalOps:['mc.craft']`. Defaults remain the direct 2x2 profile. Profiles are validated and copied before connecting/reserving an actor; a profile alone cannot grant an operation, and wire arguments cannot select profiles.

The table profile adds direct carried-material recipes for wooden, stone, iron, golden and diamond pickaxes, axes, shovels, hoes and swords, plus furnaces and chests. It requires an already reached, ordinarily visible table passing the pinned placement/no-grief custody rail, an empty selected hand, no sneak, empty armor/offhand/grid, plain stacks and spare inventory capacity. There is no dependency gathering, table placement, movement, armor crafting/equipping, repair, smithing or enchanting authority. Native activation rechecks the empty hand, actor/table claims, identity, custody and raycast after native look awaits. The actual pinned craft plugin owns table-window opening, ingredient/result clicks and closing; table and player slot layouts and fresh window IDs are validated separately. Native result pickups remain batch-capped before transmission, with exact final ingredient/output deltas after cleanup.

An interrupted opened-table transaction returns native unfinished grid/cursor materials where safe, then permanently retires the actor and closes its wire session. The pinned crafting plugin can retain a private lexical window reference when its error-close is denied; closing the real menu does not prove that private continuation reusable. Its unawaited native activation promise is rejection-owned; a denied activation must not crash Node or fabricate `windowOpen`. A native solver still waiting for that menu is quarantined and permanently retired even if activation was denied before a menu opened. There is no upstream patch, fabricated menu reset or silent reuse. Successful table transactions remain reusable. The original inventory-only profile retains its existing interruption/reuse contract.

Owned proof: `node driver/spike/client-table-craft.mjs` with the same explicit disposable environment proves all 25 tier/tool combinations plus furnace/chest, independent RCON inventory, replay and successful repeated reuse. Privileged fixture setup seeds the table and its placement ledger; it does not qualify production table placement. `--fault=policy|stop|deadline --at=10|1|0` injects after actual native source pickup, grid insertion or result pickup; it requires native material conservation and permanent retirement. Session retirement may preempt a Stop receipt with WebSocket close1011; that is not advertised as a successful Stop acknowledgement. `--fault=held|sneak` tests pre-open refusal. These heavy fixtures are not added to PR paper-smoke.

Player smelting profile

`survivalOps:['mc.smelt']` enables carried raw iron/gold/copper with carried coal, using an already reached, visible, owned, empty ordinary furnace. It grants no furnace placement, travel, digging, dependency gathering, alternate fuels or equipment authority. The actor must be grounded and stationary, empty-handed, with plain ore/coal/output inventory, empty grid/armor/offhand and three spare slots. Unsupported inputs/fuels are rejected, not silently substituted. Ownership uses the pinned body's placement rail, not proximity or an adapter-created ownership assertion.

The pinned `smeltItem` and native furnace plugin own all execution. Final native packet gates recheck actor footprint, furnace identity/LOS/custody and policy. Input/fuel deposits are capped before transmission; output pickup witnesses plus exact final native ore/coal/output deltas determine completion. Evidence identifies the output, not the requested input. Native transfer uses lexical clicks without a furnace acknowledgement await: bounded admitted predictions fence each continuation, then a real bounded full-frame sync is required at each transfer/putAway boundary. Predictions never prove completion. Incremental cursor/player/slot corrections update the gate; release-use (`block_dig` status5) remains allowed, while dig/drop/swap/build authority does not.

On interruption, await the actual executor, synchronize the menu, check real cursor-return capacity, and close/synchronize without fabricated corrections or drops. Furnace input/fuel may remain cooking; an interrupted opened-furnace transaction permanently fences this actor and ends its wire session instead of promising reusable cleanup. Fresh bridge admission on that actor is refused. Successful completion requires an empty furnace/cursor and exact final native inventory after cleanup. The whole promise remains owned across bridge close.

Owned proof: `CRAFTMAX_CLIENT_SURVIVAL=yes COWORLD_DIR=<clean-pinned-checkout> node driver/spike/client-smelt.mjs [--all-supported]`; `--fault=policy|stop|deadline` injects after actual source pickup and checks native cursor return, independent RCON materials, no later clicks and permanent actor retirement. Privileged fixture preparation seeds a fresh furnace and its placement ledger; it is not evidence of a production placement workflow. No heavy PR paper-smoke addition.

Opt-in smelt-input widening

Trusted `survivalProfiles:['smelt-inputs-v2']` together with `survivalOps:['mc.smelt']` additionally admits sand→glass, cobblestone→stone, stone→smooth_stone, clay_ball→brick, clay→terracotta, beef/porkchop/chicken/mutton/rabbit/cod/salmon→their cooked variants, and potato→baked_potato. Only the selected input, its exact output and coal may be carried. The reached owned empty-furnace, stationary actor, exact deposit/result caps, native synchronization, final inventory evidence and interruption-retirement rails are unchanged. Logs, other ores, fuels, arbitrary recipes and furnace types are not implicitly enabled. Session result validation uses the same explicit profile recipe map; an upstream receipt or different output cannot establish success.

Run the smelt fixture with `--expanded --all-supported` to qualify all additional inputs; `--expanded --input=sand --fault=policy|stop|deadline` exercises the wider profile's interrupted native transfers. No profile enables another operation.

Opt-in farming reach widenings

Trusted `survivalProfiles:['harvest-reach-v2']` with `survivalOps:['mc.harvest']`,
or `['till-sow-reach-v2']` with `['mc.till_sow']`, independently permits one
navigation-to-target leg before that operation. No wire argument selects a
profile, no profile grants another operation, and `mc.explore` is not required or
implicitly advertised. Defaults remain reached-only. Existing effect, inventory,
hoe/seed, custody and native confirmation requirements remain in force.

Select at most one visible ordinary `near`/`view` candidate within16 blocks of
admission (bounded8192 observation entries, at most 64 distance/coordinate-sorted
candidates). Tilling must match its exact supplied soil coordinate; harvest
selects a ripe matching crop on farmland. Harvest's stationary observer is
restricted to that same selected crop, so `count` remains an upper bound and a
reach operation never walks onward to another crop or substitutes a nearer crop
after arrival. A crop absent from ordinary view cannot be found by scanning the
native world. Initial admission and arrival must be grounded; arrival additionally
requires actual current target distance<=4, eye distance<=4.5 and native LOS, not
a settled goto receipt. A bounded750ms settle permits fresh grounded physics;
failure never invokes the stationary operation.

The real pinned `mc.goto` is gentle. The existing native physics/final-packet
exploration gate constrains the whole movement to the original16-block radius
and authorizes the conservative swept AABB, support and corner cells with
synthetic `mc.goto` policy requests. Digging, scaffolding, equipment/inventory
clicks and other world/entity effects remain denied during transit. A separate
movement policy does not reuse dig/place authorization for traversed cells.
Raw inbound target/soil updates (even identical replacement states) invalidate the
frozen target during transit. Recheck target/soil state IDs, current visibility, crop placement/no-grief custody
or pinned near-foreign-build protection before/during/after movement and after
policy callbacks. Stop, deadline and explicit native protection failures precede
arrival; uncertain movement cleanup retains the permanent deny fence. The
existing harvest/till composite promise owns navigation and stationary execution
across bridge close. Stationary final-send and native-effect evidence remain the
final authority after the movement gate releases.

Focused offline qualification:

```sh
node --test driver/test/client-survival-reach.test.mjs driver/test/client-survival-explore.test.mjs driver/test/client-survival-harvest.test.mjs driver/test/client-survival-till-sow.test.mjs
```

These unit and
installed-native exploration tests are **not** physical reach qualification.
Independent owned Paper arrival, farming effects, interruption, claim crossing
and reuse checks are still required before claiming the widening physically
qualified. Continuous target visibility is deliberately conservative: a detour
that temporarily occludes the admitted crop/soil refuses rather than searching
for a replacement target.

Farming reach validates the stationary operation's loadout before observing or navigating, and again after movement policy callbacks. An unsupported held tool, missing safe carried hotbar seed/hoe, offhand or dirty grid cannot gain incidental travel from a reach profile.

Opt-in player replant widening

Trusted `survivalProfiles:['harvest-replant-v2']` together with `mc.harvest` permits explicit `args.replant:true`. A matching safe carried hotbar seed and an empty selected slot are required. Each replant call handles at most one crop even if `count` is larger. Digging remains barehanded: the profile suppresses the upstream tool selector's attempt to equip a seed as a nominal best tool only after checking an empty hand and a natively hand-harvestable admitted crop. Native digging and placement still own all world effects; there is no inventory transfer, hoe or gathering authority.

Native seed selection and final placement revalidate soil/crop/claim/foreign-build rails. Ordinary center-of-air perception plus the actual native planting-face ray witnesses visibility: a neighboring full block may hide the recessed soil center without hiding its top face. Raw inbound air, age-zero crop and exact native selected-seed decrement establish distinct harvest/replant counts. Stop/deadline/policy loss during the awaited planting look retain confirmed harvest progress without claiming replanting. Duplicate native age-zero updates do not count twice. The existing upstream placement tracker owns crop custody; no ownership record is synthesized.

Owned qualification: `CRAFTMAX_CLIENT_SURVIVAL=yes COWORLD_DIR=<clean-pin> node driver/spike/client-farm-v2.mjs` under the explicit disposable server environment. It exercises four crop approaches and four replant types, combined reach/replant, raised visible-soil till/sow, RCON crop/material/position checks and replay, replant final-look policy/Stop/deadline, and reach policy/Stop after real sent movement. Reach is not a search guarantee: upstream near/view snapshots can omit crops (passable crops are usually not view-ray hits, and near has a forty-entry cap). Missing ordinary candidates refuse rather than scanning hidden world cells. The physical approach fixture uses an exposed platform with an uncapped crop witness and proves a roughly four-block starting distance, not a sixteen-block crop discovery claim.

A settled native place promise is not proof of a rejected placement. After a sent replant, require both native age-zero crop and exact seed decrement before actor reuse. Missing or partial witnesses, including the native five-second no-block-update timeout, retain a permanent native deny fence and report cleanup failure. Pre-send planting-look refusal still releases normally with confirmed harvested/replanted progress.

Implementation scope

The original survival/farming schemas define nine operations. Paper helper implementations remain limited to the mechanisms documented above; PR A adds five separately gated hazard operations below. Player profiles independently opt in to all nine methods, with the per-profile restrictions above. `mc.sleep` aliases the pinned upstream `bed` act. The explicit table/tool and smelt-input widenings do not imply arbitrary recipes/fuels or travel. Farming navigation requires the separate reach profiles above; player replant and mobile combat are not granted by reach profiles.

PR A: optional hazard and escape operations

`optional-acts.seal_liquid`, `.escape_liquid`, `.dig_down`, `.to_surface`, and
`.flee` are independent, false by default for Paper helpers. The disposable launcher
accepts matching `CRAFTMAX_SEAL_LIQUID`, `CRAFTMAX_ESCAPE_LIQUID`,
`CRAFTMAX_DIG_DOWN`, `CRAFTMAX_TO_SURFACE`, and `CRAFTMAX_FLEE` switches.
They share the ordinary task slot, Stop, monotonic deadline, disconnect,
owner-presence, delegation and kill fences. Disabled dispatch rejects
`unsupported` before body position, block observation, policy callbacks or executor
acquisition. No player-native implementation is advertised by this batch.

- `mc.seal_liquid {liquid,radius,block}` accepts water/lava and radius 1–4.
  It replaces visible sources before flow from dry, supported feet, never digs,
  and consumes actual carried plain dirt, stone or cobblestone even for a creative
  helper. Every replacement requires dry solid support, reach, visibility, an
  unoccupied cell and an owner-attributed placement event; callback changes to
  support, pose, claims or inventory deny the commit. At most 64 cells change.
  Completion means no matching liquid remains visible within the original radius;
  hidden liquid and later fluid updates are not covered. `changed` is the actual
  committed count, including on interruption.
- `mc.escape_liquid {}` searches observed cells within 8 blocks for the nearest
  dry supported exit. The conservative host supports shallow immersion and
  adjacent supported routes; it refuses deep swimming, new lava and unsafe
  swept footprints. It never digs or places a scaffold.
- `mc.dig_down {dist}` accepts 1–16 and uses the ordinary timed digging,
  protection, loot, tool and inventory rules. It descends one supported cell at a
  time. A safety-only neighbour check refuses liquids (including waterlogging),
  damaging blocks, gravity blocks, block entities, unavailable cells and any
  unsupported drop. This deliberately stops earlier than the contract's maximum
  three-block drop; it never searches or reports hidden block identities.
- `mc.to_surface {strategy?}` defaults to `walk`. `soft` may expose ascending
  steps through dirt/grass/netherrack; `stair` additionally breaks at most 6
  stone/cobblestone/deepslate blocks. It searches a bounded 16-block observed
  region, requires dry support and a clear upward sight ray for completion, and
  never pillars or excavates a blind shaft. `broken` counts confirmed native
  breaks; no-exit refusal retains that progress.
- `mc.flee {dist,from?}` accepts 1–32. Without `from`, only a currently visible
  nearby hostile supplies the threat point. A bounded, no-dig cardinal route must
  both travel the requested distance and increase distance from that point by the
  requested amount. Swept loaded/claim/collision/support checks apply at every
  edge, including the synchronous teleport-event boundary. `pos` is actual final
  body position; no route or an absent threat is a refusal.

Offline verification: `node --test driver/test/hazard-*.test.mjs`,
`npm --prefix driver test`, and `(cd adapter && ./gradlew --no-daemon test)`.
`driver/conformance/optional.test.mjs` includes all five absent Paper capability
checks when its physical fixture is available; the standalone driver tests prove
player-disabled no-observation/no-executor admission. Paper unit ports cover disabled zero-read
admission, source ordering, hazardous stops, timed digging, shared-slot exclusion,
callback Stop/deadline, retained partial progress, and the six-stone ceiling.
These mocks are not physical qualification: this checkout has no new lava-pool,
escape or seeded-pit fixture. Independent Paper/owner/RCON liquid, movement,
material-conservation and 20 seeded-pit checks remain unmeasured; no `hazards`
physical suite or reliability claim is made. The existing optional physical suite
requires a built adapter jar and a provisioned disposable server.
