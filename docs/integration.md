# Softmax helpers in Minecraft Paper: server plugin integration

Dec 4, 2026 · David Bloomin (Softmax) · Draft for discussion

This is how Softmax proposes to integrate its AI helpers into Minecraft Paper servers, starting with the allay. It covers the interface between the host server's server mod and Softmax, who commits to what, the build order, and our requests and questions. Nothing here is agreed yet.

It responds to the CraftMax Paper plugin and wire contract and follows its rules for bots. [How this fits your design draft](#how-this-fits-your-design-draft) lists where it matches and the few places we ask for something different.

## In short

- **The allay comes first.** It's a vanilla mob that flies, so it needs no custom body and no pathfinding. AI villagers and then silicon golems follow.
- **The goal is real players, thousands at a time.** A joint play-test is a milestone on the way, not the launch. The plan includes load tests on a staging server and a staged opening that the host server controls.
- **the host server's mod is in charge.** It controls the helpers' bodies and enforces every rule: [AI] tags, contact rules for minors, the kill switch and moderation of everything a helper says. No Softmax code runs inside the host server's server.
- **the host server builds the Java side; Softmax supplies the minds.** the host server's mod implements the interface and exposes it as a network endpoint. Softmax's helper runtime, which runs the helpers' minds, connects to it directly. You decide where that runtime runs: on our machines or on yours. We supply the runtime, the interface spec and a conformance suite you can run without us.
- **No combat at launch, and helpers never hold or spend crowns or jewels.** Pricing, limits and ownership are the host server's call.

The interface is the one Softmax's own Minecraft bots already use in our Minecraft world, so the helpers' skills can be built and tested before the host server's side exists.

## The helpers

| Helper | Body | What it does | Talks? |
| --- | --- | --- | --- |
| Allay (first) | Vanilla allay | Flies to build up high, mines awkward spots, hauls one stack at a time across its owner's plot | Talks with its owner: answers questions, explains what it's doing and reports when a job is done or stuck. Owner only, moderated by the host server |
| AI villager | Vanilla villager | Gives quests, directions, crafting help and lore | On click, a line or two, moderated by the host server; free conversation only in 18+ zones |
| Silicon golem | A little quartz-and-glass golem made of display entities on a small invisible mob, built by the host server. Fallback: a half-size iron golem | Mines, builds, hauls, guards its plot, follows its owner | Same as the allay |

Every helper carries an [AI] name tag, such as "[AI] Pip", that shows on a vanilla client, and no partner name appears in the world.

![The helpers to scale: a player, the allay, the silicon golem concept, the half-size iron golem fallback and a vanilla iron golem](images/helpers-lineup.png)

*The helpers to scale, next to a player and a vanilla iron golem. Blocky renders from the vanilla model proportions, not Minecraft assets. The silicon golem is only a concept: you'd design the real body.*

| The allay at work | The silicon golem concept |
| --- | --- |
| ![An allay helper carrying a plank to a half-built roof, with the chest it hauls from on the ground](images/allay-building.png) | ![Silicon golem concept: a quartz body with a glass visor, observer eye and redstone trim, walking through a 1 × 2 doorway](images/silicon-golem.png) |
| Brings blocks from its owner's chest to a roof. | Quartz, glass, an observer eye and redstone trim; player-sized, so it fits a 1 × 2 door. |

**Why the allay first.** It's tiny and flies, so it reaches roofs and tight spots a walking helper can't, and it needs no new body. Its single inventory slot means it hauls in loads of up to 64. While it's a helper, its vanilla item collecting, following, note-block delivery and dancing are off, and so is duplication, so helper allays can't be farmed with amethyst shards. More: [Allay on the Minecraft Wiki](https://minecraft.fandom.com/wiki/Allay) · [Mojang on allay duplication](https://www.minecraft.net/en-us/article/allay-duplication-here).

**The silicon golem concept.** Nether quartz is silicon dioxide, so an AI helper made of quartz fits both the joke and your rule that new things use Minecraft's own blocks. Its body is built from block-display entities, which vanilla clients render (1.19.4+):

- A quartz body, a glass visor over an observer "eye", and redstone or copper circuit trim.
- Simple walk and arm animations, using the displays' built-in interpolation.
- The invisible base mob sets the hitbox, kept at or below a player's 0.6 × 1.8 blocks, so it fits through doors and suits the pathfinder.
- Players build one like any golem: quartz blocks, redstone and an observer on top.

Each golem is about 5 to 10 entities instead of 1, so you'll want a per-server cap. If that's too costly, the fallback is a half-size iron golem using the `scale` attribute (1.20.5+): one entity, and still small enough for doors. You'd design and build the real body.

## The interface

The full interface and what the host server's adapter does for each helper are in **[the interface doc](interface.md)**. In short:

```mermaid
flowchart LR
  P["Players on vanilla clients"] <--> S["the host server server + the host server mod<br/>(the adapter: bodies and rules)"]
  H["Softmax helper runtime<br/>(on our machines or yours)"] -- "connects to the host server's endpoint<br/>(WebSocket or TLS socket)" --> S
```

- **the host server's mod is the adapter.** It owns the helpers' bodies, enforces every rule, and exposes the interface as an endpoint. Softmax's helper runtime connects to it over an authenticated, encrypted connection: either a WebSocket or a plain TLS socket, whichever you prefer. The messages are the same either way: plain JSON with a published schema.
- **You choose where the helper runtime runs.** We can host it, or you can run it on your own machines, next to the servers or anywhere else. It connects to your endpoint the same way in both cases, so the choice doesn't change anything in your mod.
- **Events in, actions out.** The adapter pushes events (clicks, an owner's chat to its helper, what the helper can see); Softmax sends short actions (go, follow, dig, place, take from and store in chests, stop, a reply to the helper's owner). Every action gets exactly one result, and the adapter can refuse any action or rewrite any line.
- **The same action names our own bots use,** so a skill that works on our bots works on your helpers. A small set is required; whole-job actions (clear an area, fill an area, place a standard shape) are optional and can be added later for speed.
- **The helper knows its owner's claim, what's around it and what its owner is pointing at,** so an instruction like "dig here" has a place attached.
- **Only what a player could see,** integer block positions, and tasks of at most 60 seconds.
- **Each player's data class** (`minor` or `adult`) rides on every event, so helpers can follow the rules for each age.
- **Owners choose whether their helper keeps working while they're away,** if you allow it, inside your caps.
- **If our side is slow or disconnected,** helpers wait, players are told, a villager falls back to its scripted line, and an owner's "stop" still works because your mod handles it.
- **Border crossings** keep the helper's entity ID; the old server sends `body.departed`, the new one `body.arrived`, and Softmax sends the next task there.
- **A conformance suite** you run without us checks the adapter, and Softmax's own bots pass the same suite.

## Who commits to what

| | the host server | Softmax | Decided together |
| --- | --- | --- | --- |
| Adapter (in the host server's mod) | All the Java: implements the operations and events, enforces every rule, serves the endpoint | The spec and the conformance suite | The interface |
| Connection | Serves the endpoint and issues credentials for it | Connects to it from the helper runtime and reconnects if it drops | WebSocket or TLS socket, authentication, one endpoint per server or one for the mesh |
| Helper runtime | Nothing if we host it; if you'd rather run it yourselves, the machines it runs on | Builds and updates it, including model access and memory; operates it when we host it | Where it runs |
| Allay | Vanilla behavior and duplication off, flying moves, fair mining, chest access | Build, mine and haul skills | Break speed and carrying limits |
| Mesh handoff | Stable entity IDs, arrive and depart events | Sending each action to the server the helper is on now | What happens to a job that crosses a border |
| Players' data class | Each player's age class | Applying the rules for each class | Class names |
| Rules and moderation | Kill switch, [AI] tags, contact rules for minors, moderation of every line, safety log | A record of every helper action, retrievable by the host server report ID | Moderator tools for helpers |
| Pathfinding (golems) | Pathfinding for walking helpers, in Java | Reference behavior (mineflayer-pathfinder, MIT) and saved test worlds to compare against | Tuning for helper bodies |
| Silicon golem | The whole body: entity type, recipe, model, animations | Requirements only: a hitbox no bigger than a player's, and the capabilities it reports | Its look and the entity budget |
| Economy | Pricing, caps, ownership | Nothing: helpers never touch currency | Caps on helper work |
| Opening to players | A staging server with your mod and test accounts; the switch that turns helpers on for a list of owners, a share of players or everyone; server-side metrics | Load tests; monitoring and on-call for the helper runtime; a status page you can see | The stages, the limits and the numbers that gate each stage |
| Problems and reports | The report, naming the helper and the time | That helper's actions and lines for that time; a fix or a rollback | How you ask and how fast we answer; a shared format for message logs so both sides can debug the same session |

## Build order and plan

**Allay first**

1. **Agree the interface.** Softmax publishes interface v0.1 and the conformance suite, and tests its helper skills on its own bots. Together we pick WebSocket or TLS socket. *Done when* both sides sign off on v0.1.
2. **Allay in the host server's internal build.** the host server's adapter implements the allay operations, serves the endpoint and passes the conformance suite; the helper runtime connects to it, wherever you've chosen to run it. *Done when* we play together, an owner's allay builds a roof and mines a hard-to-reach ore on their plot, and the host server signs off on tags, moderation and the kill switch.

3. **Allay open to players.** Both sides load-test on a staging server, then the host server opens helpers in stages: a list of owners, a share of players, everyone. *Done when* helpers run for thousands of players at once and stay inside the limits we agree for reply time, finished jobs, stuck helpers and server load, and the host server has used the kill switch and the stage control in a drill.

**Then, as improvements**

4. **AI villagers.** Click-to-talk lines moderated by the host server. *Done when* the host server signs off on villager lines for every data class.
5. **Silicon golems.** the host server builds the body and its pathfinding. *Done when* a player-sized golem walks a player-built house (doors, ladders, stairs) on a test server, and 50 golems on one server stay within the host server's entity budget.
6. **18+ zone.** Free-talking villagers. *Done when* villagers talk freely inside the zone and a minor can't reach that conversation.
7. **Later:** golems and allays working as a team and new jobs.

Each later helper opens to players the same way as the allay: staging, load test, stages.

## Who does what at each step

The steps run in this order; timing is to be agreed with the host server.

| Step | Softmax | the host server | Milestone |
| --- | --- | --- | --- |
| 1 | Interface v0.1, conformance suite | Answer the open questions; name an adapter owner; pick the connection type and where the runtime runs | Interface agreed |
| 2 | Allay skills; connecting to your endpoint | Allay operations in the adapter, tags, kill switch, moderation | Adapter passes the conformance suite |
| 3 | Joint play-tests and fixes | Joint play-tests and sign-off | **Allay in the host server's internal build** |
| 4 | Load tests, monitoring, on-call, a status page | Staging server, test accounts, stage control, server metrics | **Allay open to players** |
| 5 | Villager minds | Villager click events and moderation; lore, quests and directions as data | AI villagers signed off |
| 6 | Reference behavior and test worlds for pathfinding | Silicon golem body and pathfinding, handoff of display entities (can start alongside step 5) | Silicon golems on a test server |
| 7 | Free-talking villagers | The 18+ zone | 18+ zone |

## Pathfinding notes

Walking helpers (the silicon golem) need pathfinding on your side, in Java. How you build it is your call; this is our advice.

We recommend porting mineflayer-pathfinder (MIT), which works on Paper or Fabric. Mineflayer itself is a client: it rebuilds the world from network packets, simulates player physics and moves by "pressing keys". On the server none of that is needed, so a port keeps the planning and replaces the client parts.

| Mineflayer piece | In a port |
| --- | --- |
| A* search and goal types (pathfinder) | Ported to Java |
| Movement rules: walk, jump, dig, scaffold, doors, ladders, parkour | Ported, then tuned for helper bodies |
| World model rebuilt from packets | Replaced by direct reads of the server's world |
| Player physics (prismarine-physics) | Dropped: the server runs the mob's physics |
| Key presses (control states) | Replaced by the mob's move and jump controls, and direct break and place calls |
| collectblock and builder plugins | Ported as the logic behind the optional `mc.collect`, `mc.clear_area`, `mc.fill_area` and `mc.blueprint` |

**Testing.** We supply saved worlds and the JavaScript pathfinder's paths and costs on them, so you can compare your Java pathfinding against a hard pass/fail check. If your pathfinding behaves like mineflayer-pathfinder, a `mc.goto` with the same goal means the same thing for your helpers and for our own bots.

**Allays fly,** so they use vanilla flying navigation for travel. Later, a 3D variant of the same search with flying moves would help in tight spots near a build.

**Why not Automatone.** [Automatone](https://github.com/Ladysnake/automatone) is Baritone running server-side and is stronger on long routes and big builds. But it's Fabric/Quilt only, its newest code targets 1.20.1 (Nov 2023), it's LGPL and marked experimental. Using it would mean changing server stacks and maintaining a Baritone fork. For helpers working on and around a plot, mineflayer-pathfinder is enough.

## How this fits your design draft

**Where we follow your draft**

- **Bodies are Minecraft's own mobs,** which your mesh already moves between servers, and every helper wears an [AI] name tag on a vanilla client.
- **Villagers talk only when clicked,** a line or two about the game (quests, directions, crafting, lore). Free-talking villagers stay in 18+ zones.
- **Helpers never hold or spend crowns or jewels,** and money never buys what they gather.
- **Moderation is yours everywhere,** including what helpers say, and your safety log covers them. We keep a record of every helper action that you can pull by report ID.
- **Age is tracked per player,** and under-18 players get only short, game-only lines.
- **AI villagers reuse your NPCs:** the click that gets an NPC's next scripted line asks a model instead. Trading stays your scripted trader.
- **Your next step comes first.** Your draft says to finish the next internal build, let Softmax play it, then decide what small additions it needs, "such as a way for a server to drive an existing NPC or mob". The interface here is that addition, and step 2 of the plan is that joint play-test.

**Where we ask for something different**

| Your draft | Our proposal | Why |
| --- | --- | --- |
| Allays are a guide companion, later | The allay comes first, as a builder and hauler | It flies, so it needs no new body and no pathfinding, which makes it the smallest thing to ship |
| Golems guard, haul and fight | No combat at launch; a golem guards by watching its plot and telling its owner | Keeps the first version simple; it never attacks players, and whether it fights hostile mobs is your call |
| New looks need a resource pack, so later if at all | The silicon golem is built only from vanilla blocks as display entities, so it needs no resource pack | If that still breaks the look-and-feel rule, the fallback is a plain half-size iron golem |
| A bot talks only when a player clicks it, a line or two about the game | Owners chat with their own helper: it answers, explains what it's doing and reports when a job is done or stuck. Only its owner sees it, and every line is moderated. For under-18 owners it stays short and about the game; adult owners can talk freely with their own helper | Talking to your helper is the point of having one: "dig a basement", "why did you stop?", "I need more planks". It never talks to other players |
| A bot counts as an adult for contact with minors | AI villagers answer every age, with lines moderated by your mod and kept short and about the game | Same as your scripted NPC lines; we ask below whether that's allowed |

## Requests to the host server

**For the allay launch**

1. **Your mod as the adapter, served as an endpoint.** Expose the operations and events in [the interface doc](interface.md) over a WebSocket or TLS socket that Softmax's helper runtime connects to, and enforce every rule: [AI] tags, contact rules for minors, the kill switch and moderation of helper speech. You build the Java side; we supply the spec and a conformance suite you can run without us.
2. **Allays first.** A helper allay that flies, mines and builds on its owner's land, hauling one stack at a time, with vanilla item collecting, dancing and duplication off, and break time that scales with block hardness.
3. **Handoff hooks.** Stable entity IDs across servers, and an event when a mob leaves one server and arrives on another.
4. **Owners talk with their own allay** in chat as well as from a click menu, and it talks back to them only: answers, explanations and reports when a job is done or stuck, all moderated by your mod.
5. **Each player's data class** (under 18 or adult) available to the adapter.
6. **What the helper needs to know:** its owner's claim bounds, and with each chat line or click, where the owner stands and the block they're looking at.
7. **A staging server and a staged opening.** A server running your mod with test accounts for load tests, and a control that opens helpers to a list of owners, a share of players or everyone.
8. **A way for players to see what their helper is doing** and how far along it is, in whatever form fits your client rules.

**For later improvements**

9. **AI villagers for every age.** Click-to-talk lines about quests, directions and crafting, moderated by your mod.
10. **Silicon golems.** A little quartz-and-glass golem with an observer eye, made of display entities on a small invisible mob, so vanilla clients see it with no resource pack. Players build one like any golem. You'd build the body; we only ask for a hitbox no bigger than a player's. Fallback: a half-size iron golem using the `scale` attribute. The handoff hooks then also need to move a golem's display entities with it.
11. **Pathfinding for walking helpers,** on whatever stack you run. mineflayer-pathfinder (MIT) is a good model to port (see [Pathfinding notes](#pathfinding-notes)); we can supply saved test worlds and its paths to compare against.
12. **Helper work caps.** We'd suggest a daily cap on helper work, in line with "money never buys resources"; the rules are yours.

## Questions for the host server

- [ ] **Allay controls.** Is it OK to turn off duplication and vanilla item collecting for helper allays? How fast should they break blocks, and how much should they carry? Should their actions respect `mobGriefing`?
- [ ] **Stack.** What server software and Minecraft version does the mesh run? Display entities need 1.19.4 or later, and the `scale` fallback needs 1.20.5 or later.
- [ ] **Where the helper runtime runs.** On our machines, or on yours? If on yours, how would you like to receive it (for example a container image) and its updates? It needs outbound access to a model provider either way.
- [ ] **Connection.** WebSocket or plain TLS socket? How should our service authenticate (a token you issue, or mutual TLS)? One endpoint per mesh server, or one for the whole mesh?
- [ ] **AI villagers and minors.** Your draft counts a bot as an adult for contact with minors. Does a moderated, click-to-talk villager line about the game count as that contact, or is it allowed like your scripted NPC lines?
- [ ] **Guarding.** Should a guarding golem fight hostile mobs on its owner's plot, or only watch and alert, as we propose for launch?
- [ ] **The silicon golem's look.** Does a golem made only of vanilla blocks fit your rule that new looks need a resource pack, or should we plan on the half-size iron golem?
- [ ] **Ownership.** How should helpers be allocated? One allay and one golem per settler plot? Trial players too? More with paid plots, or does that break the resources rule?
- [ ] **Work caps.** What cap on helper gathering feels right, and does selling what helpers gather count toward the 300-crowns-a-day limit?
- [ ] **Owner chat.** Is an owner chatting with their own helper, which replies to that owner only and is moderated, acceptable under the bot chat rules? For under-18 owners we'd keep replies short and about the game. May adult owners talk freely with their own helper outside 18+ zones? Your draft keeps free conversation to 18+ zones, so this is a change we're asking for, not assuming.
- [ ] **Entity budget.** How many entities and how much network traffic per server can silicon golems use?
- [ ] **Scale.** How many players do you expect online at once at opening, how many helpers per server can you afford, and how many servers are in the mesh?
- [ ] **Limits.** How many actions per second can the adapter take per connection and per helper, and how often can it send a helper's state?
- [ ] **Tools.** Stone and ores broken by hand drop nothing. Should a helper allay break as if it held a tool (which tier?), carry a real tool in a second slot, or stick to blocks that drop by hand?
- [ ] **Pointing.** How does a player mark a block or a box for a job? Is there a selection tool, or should we use the block they're looking at and two clicks?
- [ ] **Designs.** Do you have, or want, a format for designs players save? At first we'd offer a few standard shapes (floor, wall, pillar, hut), and a roof is a floor placed up high.
- [ ] **While the owner is away.** May a helper finish its job after its owner logs off, if the owner turns that on? For how long, and will you keep its chunks loaded?
- [ ] **Damage.** Can helpers be hurt or killed? If one dies, what does its owner get back?
- [ ] **Villager knowledge.** What does quest state look like, and how would you hand over lore, quests and directions so villagers say true things?
- [ ] **Reports.** When a player reports a helper, how would you like to ask us for its record, and how fast do you need an answer?
- [ ] **Staging.** Can we have a server with your mod and test accounts to load-test against before each stage?
- [ ] **Timing.** What timing works for you for each step, and who on your side owns the adapter?
