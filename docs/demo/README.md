# Reference demo: design overview

Dec 4, 2026 · In progress (slices 0–5 and 7 built; name alignment #23 verified in the [spec](../specs/active/2026-12-04-reference-demo.md))

## Goal

One command starts a real Minecraft server with a server mod that serves the [helper interface](../interface.md), a player client connected to it, and a test driver that plays Softmax's side of the wire. The driver makes a helper allay fly, break, place and talk, and an independent observer (the player client) confirms each effect in the world.

The adapter skeleton, allay spike, wire schemas, connector, persistent bodies, movement, blocks/sight, talk/safety suites and agent-control tools/examples exist. Slice 6 adds the asserted seven-step story, acceptance lifecycle and terminal drive; vanilla-human acceptance remains pending (see [runbook](../../demo/README.md)). This demo makes the interface concrete enough to run, and its three parts each become something the design already calls for:

| Demo part | Becomes |
| --- | --- |
| The server mod (**reference adapter**) | A working example of what the host server builds, and the thing the conformance suite is developed against. It replaces the Python mock server in [design.md](../design.md#what-softmax-builds) |
| The **test driver** | The conformance suite the host server runs, and the first version of the connector |
| The wire schemas | Interface v0.1 as JSON Schema |

## What you can do once this lands

**Watch and play**

- **Run the whole demo with one command.** `demo/run.sh` builds the mod, starts the server, joins a player, runs every check and plays the allay story, printing each wire message beside what the player saw.
- **Join the world yourself.** Start with `demo/run.sh --hold`, connect a vanilla 1.21.8 client over the tailnet, and type `/helper spawn Pip` to get your own "[AI] Pip" allay on your own plot.
- **Drive your allay by hand.** `craftmax-drive mc.goto …`, `mc.dig`, `mc.place`, `mc.follow`, `mc.reply` from a terminal, and watch it happen in the game.
- **Talk to it and see what a mind would receive.** Click it or say "Pip, …" in chat, and the click and the line show up as `mc.clicked` and `mc.heard` in the driver. Nothing answers on its own yet: replies come from the script or from you.
- **Try the rules.** Ask it to break a block outside your plot and get `not_in_claim`; send a blocked or over-long line and see it dropped or shortened; run `/helper kill Pip` mid-flight and watch it stop and refuse work until released.

**Build and test**

- **Develop a helper skill against a real server** before the host server has built anything: write a script on the connector client, run it against the reference adapter.
- **Have a coding agent control the allay.** It writes a Node script on the connector client, or calls MCP tools (`mc_goto`, `mc_dig`, `mc_place`, …, plus `helpers` and `events`) generated from the action schemas.
- **Check any adapter against the interface.** Point the conformance suite at an endpoint with a config file and get pass or fail per suite. This is what the host server will run against its own mod.
- **Change the interface safely.** Edit a schema in `spec/v0.1/`, and both the adapter and the driver fail their tests until they agree again.
- **Read back what a helper did.** Every action and its result is in `actions.jsonl`.

**Show the host server**

- **Demo the allay live** instead of describing it, including the claim, moderation and kill-switch behaviour they care about.
- **Hand over an exact contract:** wire.md and the JSON Schemas, with worked example messages, in place of the prose in interface.md.

**Not yet:** an allay that decides anything for itself (no model, no coglet), multi-step mining, building and hauling skills, menus, villagers, golems, or crossing between servers.

The docs in this set:

| Doc | What's in it |
| --- | --- |
| [wire.md](wire.md) | The concrete v0.1 messages: JSON-RPC framing, handshake, each operation's arguments, results and reason codes. Written so it can be shared with the host server later |
| [adapter.md](adapter.md) | The reference adapter: a Paper plugin that owns the allay body and enforces the rules |
| [driver.md](driver.md) | The test driver, the owner client, the conformance suite and the demo script |
| [the spec](../specs/active/2026-12-04-reference-demo.md) | The plan: acceptance command, slices, and what each slice proves |

## Topology

```mermaid
flowchart LR
  subgraph PAPER["Paper 1.21.8 (one JVM, loopback)"]
    W["World: flat test plot"]
    A["Reference adapter plugin<br/>allay body, claims, moderation,<br/>kill switch, action log"]
    W <--> A
  end
  O["Owner client<br/>(Mineflayer player 'Owner')"] -- "Minecraft protocol :25665" --> PAPER
  H["Optional: a person on a<br/>vanilla 1.21.8 client"] -. "Minecraft protocol" .-> PAPER
  D["Test driver<br/>(connector client + conformance + demo script)"] -- "WebSocket :25680<br/>interface v0.1" --> A
  D -- "starts, scripts and reads" --> O
  D -. "RCON :25675 (fixtures and world checks only)" .-> PAPER
```

- **The adapter is the only thing that touches the world for a helper.** The driver knows nothing but the wire.
- **The owner client is the observer.** It sees block changes and whispers the way a player would, so a passing run means the effect reached a real client, not just that the adapter said `done`.
- **RCON is test scaffolding** (place fixture blocks, read a block back). It is never part of the interface.

## Repo layout

```
craftmax/
  spec/v0.1/                 contract, the one source of truth
    framing.schema.json
    ops/<op>.schema.json     one per event and action (args, data, evidence)
    codes.json               stable reason codes
    examples/{valid,invalid}/*.json   fixtures both sides test against
  adapter/                   reference adapter (Paper plugin, Java 21, Gradle)
    src/main/java/com/softmax/craftmax/adapter/
      core/                  no Bukkit imports: sessions, tasks, rules, log
      wire/                  WebSocket endpoint, codec, schema validation
      paper/                 allay body, listeners, commands
    src/test/java/...        core tests against a fake world
  driver/                    Node 22+, plain ESM, no build step
    src/                     client.mjs (connector), owner.mjs, rcon.mjs, schema.mjs
    conformance/             node:test suites + config.demo.json
    demo/allay-demo.mjs      the scripted demo
    bin/craftmax-drive.mjs   send one action by hand
    bin/craftmax-mcp.mjs     MCP server: one tool per action, generated from spec/
    examples/                short scripts for agents to copy
  demo/
    jdk.sh  server.sh  run.sh   pinned JDK and Paper, up/down/wipe, the acceptance command
  .github/workflows/demo.yml
```

## Reuse from coworld-minecraft

| From coworld-minecraft | Used for | How |
| --- | --- | --- |
| `server/disposable.sh` | `demo/server.sh` | Copied and trimmed: pinned Paper 1.21.8 build 60 with its checksum, flat stone world, offline mode, loopback, RCON secret, `up/down/wipe/env/status`. Adds installing the adapter jar and its config |
| `server/plugins/cogent-guard/` (`build.gradle.kts`, `plugin.yml`, `OwnershipStore`, `RateLimiter`, audit log) | Adapter build and rule checks | Same Gradle setup (paper-api 1.21.8, Java 21 toolchain). The ownership and audit-log patterns are the model for claims and the action log |
| `server/plugins/cogent-voice-bridge/` (`BridgeServer`, `gradlew`, JUnit setup, `test/local-e2e.sh`) | Adapter endpoint and tests | The pattern for a network endpoint inside a Paper plugin: token check first, a bounded queue and writer thread per connection so a stuck peer can't stall the server. The Gradle wrapper and the boot-a-real-Paper test script are copied |
| `server/plugins/orbit-appearance/` (`BodyNameplate`, `OwnerFeed`) | [AI] name tag, owner-only replies | Model for the tag and for sending a line to one player |
| `server/tools/rcon-client.mjs` | `driver/src/rcon.mjs` | Written fresh instead: coworld's client loads an RCON tool installed on its hosts, and the driver needs a self-contained one. No dependencies |
| `bot/sdk/schema.js` | `spec/v0.1/` | Result shape (`status`, `code`, `note`, `evidence`, idempotent by tag), strict objects, argument names for dig and place |
| `bot/package.json` pins (mineflayer 4.39.0 for 1.21.8) | Owner client | Same pinned version. The owner client is plain Mineflayer, not the full body |
| `.github/workflows/guard-jar.yml` | `demo.yml` | Model for the jar build job |

Not reused here: the body (`bot/body.js`), skills and brain. They belong to the client adapter and the helper minds, which come after this demo. `coworld-minecraft-api`'s local Docker server runs 26.1.2, which doesn't match the 1.21.8 pins above, so the demo doesn't use it.

## What the demo covers

**In (demo v0):** the connection and handshake; `body.appeared`, `body.gone`; `mc.state`, `mc.clicked`, `mc.heard`, `mc.stuck`; `mc.goto`, `mc.follow`, `mc.dig`, `mc.place`, `mc.query`, `mc.stop`, `mc.reply`; claims, reach, break time by hardness, one-stack inventory, visibility limits, moderation by data class, the kill switch, reconnect, the action log.

**M1 extension (#25):** container actions (`mc.take`, `mc.store`, `mc.view_container`, `mc.pickup`) and the `containers` suite are implemented.

**Later, each its own spec:** multi-step job skills, `menu.*`; `villager.*`; walking bodies and the golem (using the same `mc.goto`); the border crossing (two servers behind Velocity, reusing `server/local.sh`); the TLS-socket transport; the client adapter over coworld-minecraft's body; helper minds.

## Defaults applied (silence = these)

| Choice | Default | Alternative |
| --- | --- | --- |
| Server platform | Paper 1.21.8 plugin: matches coworld-minecraft, so the server script, Gradle setup and Mineflayer pin carry over | Fabric mod. the host server's stack is still an open question; `core/` has no Bukkit imports so a second platform layer can be added |
| Transport | WebSocket, plain `ws://` on loopback, JSON-RPC 2.0 framing, token in the first message | TLS socket, `wss://`, mutual TLS: later spec |
| Driver language | Node, plain ESM, `node:test`, Ajv for schema checks | Python. Node matches coworld-minecraft and lets the owner client live in the same process |
| Scope | The allay subset above | The whole interface in one pass |
| Connected client | A scripted Mineflayer owner is the gate. A person can also join with a vanilla 1.21.8 client when the server is started with `BIND=<tailnet-ip>` | Person-only, which can't run in CI |
| Allay movement | Method A, AI off and the adapter steps the body: decided by the slice 0 spike (see [adapter.md](adapter.md#the-allay-body)) | B and C were the fallbacks |
| Where it runs | A pool worker or CI: one 2 GB JVM plus Node. JDK 21 is fetched to a cache dir with a pinned checksum; nothing is installed system-wide | Docker |
| Sharing | The reference adapter and this doc set stay internal. [wire.md](wire.md) is written to be shareable, but sharing it is a separate decision | Offer the adapter to the host server as a starting point |

## Boundary

The repo's rule is that no Softmax code runs in the host server's server and the host server builds the Java. The reference adapter doesn't change that: it runs only in Softmax's own demo and test servers, holds no helper mind, and is not a deliverable to the host server. `adapter/core/` depends only on MIT or Apache-2.0 libraries; the Paper API (GPL) is compile-only and confined to `adapter/paper/`.

## Risks

| Risk | Handling |
| --- | --- |
| The allay's vanilla brain fights the adapter's control (wandering, following, item pickup) | The first slice is a spike with a pass/fail check; three candidate methods are listed in adapter.md |
| The interface doc leaves details open that the wire needs (who speaks first, how `mc.follow` ends, the framing) | wire.md decides each one and lists them as points to fold back into interface.md |
| The reference adapter drifts from what the host server can build on its stack | It stays small, uses only public Paper API where possible, and wire.md, not the adapter, is the contract |
| Mineflayer and Paper version pins move | Both are pinned by version and checksum, as in coworld-minecraft |
