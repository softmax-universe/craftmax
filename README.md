<div align="center">

# CraftMax

**AI Helpers, Walking Golems & Autonomous Villagers for Minecraft Paper Servers**

*Explore helper actions on a disposable Paper reference fixture. No client mods required.*

[![Minecraft Paper 26.4](https://img.shields.io/badge/Paper-26.4-blue.svg)](#quick-start)
[![Java 25](https://img.shields.io/badge/Java-25-orange.svg)](#quick-start)
[![Node 22+](https://img.shields.io/badge/Node-22%2B-brightgreen.svg)](#quick-start)
[![Client Mods](https://img.shields.io/badge/Client%20Mods-None%20Required-success.svg)](#what-you-get)

<img src="docs/images/helpers-lineup.png" alt="CraftMax AI Helpers: Allay, Silicon Golem, and AI Villager" width="760" />

</div>

---

**CraftMax** develops helpers and NPCs for **Minecraft Paper**, with a disposable reference adapter, connector libraries, pure-step minds, and conformance tests. In the reference fixture, vanilla Java players can claim a plot, summon helpers, and generate chat or chest-menu events; drivers exercise actions within server-enforced rules. An optional quickstart example connects an external LLM for the disposable demo. This is not a production installation or hosted intelligence service.

> **New here?** Start with the **[Reference Fixture Getting Started Guide](docs/getting-started.md)**. The host server owns its production adapter and rules; `adapter/` is a test fixture, never a host-server deliverable. The connector has no helper-mind host.

---

## How It Works

```mermaid
flowchart LR
  P["Vanilla Minecraft Players<br/>(Java 26.4 — no client mods)"]
  S["Disposable Reference Paper Server<br/>craftmax-adapter.jar test fixture<br/>(Claims · Moderation · Limits · Kill Switch)"]
  C["Test Driver / Connector Libraries<br/>(No Bundled Mind Host)"]

  P <-->|"Standard Minecraft Protocol"| S
  S <-->|"Authenticated WebSocket / WSS<br/>JSON-RPC v0.1 Wire Contract"| C
```

- **Server authority stays server-side:** The reference adapter demonstrates plot claims, container protection, moderation, speech tiers, rate limits, and kill switches. The host server owns its own production implementation; Softmax code does not run inside that server process.
- **Transport is not intelligence hosting:** `connector/` supplies authenticated endpoint transport and a separate runtime binding, not a runnable helper-mind service. Runtime placement is the host server’s choice; production integration remains separate (see [roadmap](docs/roadmap.md)).

---

## What You Get

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>Flying Allay Helpers</h3>
      <img src="docs/images/allay-building.png" alt="Allay helper building" width="100%" />
      <p>Personal flying helpers that haul items between chests, mine boxes, build named shapes, follow you, and answer questions via moderated owner-only replies or an in-game chest job menu.</p>
    </td>
    <td width="50%" valign="top">
      <h3>Walking Silicon Golems &amp; AI Villagers</h3>
      <img src="docs/images/silicon-golem.png" alt="Walking Silicon Golem" width="100%" />
      <p>Nine-slot walking golems that team up with Allays on larger builds and hauls, plus click-triggered AI town villagers backed by validated JSON knowledge packs (<code>packs/demo-town/</code>) with safe scripted fallback.</p>
    </td>
  </tr>
</table>

- **Zero client mods:** Players connect using standard vanilla Minecraft Java `26.4`.
- **Built-in safety & operator controls:** Staged rollout (`/helper open share 10`), per-player age classes (`minor` / `adult`), hard action/state budgets, audit logs (`actions.jsonl`), and a global instant kill switch (`/helper kill all`).
- **Open contract & self-certification:** Full JSON Schema spec in [`spec/v0.1/`](spec/v0.1/) plus a standalone conformance kit (`demo/kit.sh`) that verifies any adapter implementation.
- **MCP & CLI ready:** Control helpers directly from any MCP-compatible AI agent (`driver/bin/craftmax-mcp.mjs`) or shell (`driver/bin/craftmax-drive.mjs`).

---

## Quick Start

### Native Coglet Command Deck (local)

Install Node 22+, Rust 1.100.0 with `wasm32-wasip1`, CMake and a C compiler.
Java is provisioned by `demo/jdk.sh` (Java 25 for both the Paper 26.4 and Fabric fixtures;
`--major 21` only for the isolated core library).

```sh
npm --prefix driver ci
npm --prefix connector ci
npm --prefix minds ci --ignore-scripts
bash examples/coglet-companion/build.sh --release
# Export OPENAI_API_KEY, LLM_MODEL and CRAFTMAX_PLAYER (offline login name).
scripts/demo-coglet.sh
# Before handing a demo to a human: fresh Fabric + Deck, boot and UI gates, non-zero exit on any failure.
scripts/demo-coglet.sh --smoke
# Deterministic suite (CI): node scripts/smoke-coglet-demo.mjs --scenario all  (docs/skills/craftmax-dogfood/SKILL.md)
```

`OPENAI_API_KEY` configures both inference and voice. `CRAFTMAX_PLAYER` must
match the name used to join this offline-mode local fixture. The launcher derives
the adapter pseudonymous owner ID from the fixture's existing player key; it does
not pass a display name or account UUID to the native runtime.
The launcher fails before downloads/builds/world creation when credentials,
model/owner, installed SDK schema parity or native executable are missing.
`--preflight` performs only these offline checks; it does not validate provider
billing, network access or native guest execution. No key is printed or passed
in argv. Set `CRAFTMAX_SERVER_ADAPTER=paper` for Paper compatibility.

Flags compose: `scripts/demo-coglet.sh --isolated --smoke` runs the headless
gates with free loopback ports. `--isolated` (and `--smoke`) allocates all unpinned
Deck, daemon, test-owner proxy, native Minecraft, RCON and adapter ports before
preflight; explicit pins must be distinct, free and in 1024..65535. Port probes
are not OS leases: another process can still claim a port between selection and
startup. Join the printed native Minecraft endpoint, not the test-owner proxy.

Interactive `--with-softmax` requires a 64-lowercase-hex `SOFTMAX_DEVICE_ID` and
an executable file at `SOFTMAX_BRIDGE_BIN`; setting both also enables pairing.
Validation runs before building or starting the server. The launcher owns one
Deck/bridge process group and tears it down with the daemon and server, including
when pairing is still pending. An unexpected daemon or paired presentation exit
fails the run. `--smoke` ignores Softmax pairing. `--preflight` validates only;
`--help` prints usage without starting processes.

Each run creates a new private local world under
`~/.cache/craftmax/coglet-demo/` (override `CRAFTMAX_DEMO_ROOT`), starts the native
Command Deck at `http://127.0.0.1:25800`, and retains world/state after Ctrl-C
stops its owned processes. Join the printed Minecraft endpoint and claim/spawn
your helper. If an earlier launcher was killed and left its servers on the same
ports, the next launch stops them gracefully and keeps that world. It refuses, and
says why, when someone is still playing there, when that launcher is still running,
or when another program holds a port. This is a local demo, not a production installation. The separate
six-guest village demo remains available as `demo/coglet-village.sh --recorded`.


### Two-minute setup — Docker Compose + optional LLM

With Docker Engine 28+ (or current Docker Desktop), Compose v2+, Buildx/BuildKit,
and vanilla Java Minecraft 26.4:

```sh
EULA=TRUE docker compose up --build
```

This accepts the [Minecraft EULA](https://aka.ms/MinecraftEULA). Join
`localhost:25565`, run `/helper claim` and `/helper spawn Pip`, then say
`Pip, follow`, `Pip, menu`, or `Pip, stop`. First-time image/JDK/Paper downloads
and compilation can take longer than two minutes. Creative mode, daytime and
clear weather are configured automatically. Only the game port is published,
on loopback; this offline-identity fixture must not be exposed to a network.

No API key is required for jobs or deterministic replies. To opt into real
OpenAI-compatible chat, copy `.env.example` to `.env` and set `OPENAI_API_KEY`,
`OPENAI_BASE_URL` and `LLM_MODEL` before starting. OpenAI, OpenRouter, Gemini's
OpenAI endpoint and local Ollama are supported. Replies still pass the existing
closed-vocabulary gate (both ages); this is not unrestricted role-play or a
production intelligence service. See [setup, house materials and provider examples](docs/getting-started.md#docker-compose-playable-quickstart).

Stop with Ctrl-C and `docker compose down`; add `-v` to erase the owned demo world
and its token/text-safety volumes. Never erase these volumes on a shared server.

### Option A — Build and Drive a Disposable Reference Fixture

Use only an owned disposable Paper world, never a production server:

The latest published release, `v0.2.1`, was built for Paper `1.21.8` and Java `21`.
For a Paper `26.4` server, build from source (below).

For a disposable server that matches a release's versions, download the prebuilt
[craftmax-adapter.jar](https://github.com/softmax-universe/craftmax/releases/latest/download/craftmax-adapter.jar)
from [GitHub Releases](https://github.com/softmax-universe/craftmax/releases).
Verify it against that release's `SHA256SUMS.txt` and copy it into `plugins/`;
see the [download instructions](docs/getting-started.md#step-1--download-or-build-the-reference-paper-test-plugin).
No local JDK or Gradle build is needed for the download; Paper still needs the
Java version the release was built for. Releases do not turn this reference
fixture into a production adapter or install a helper-mind host.

Or build from source and use the managed fixture:

```sh
npm --prefix driver ci
npm --prefix connector ci
export JAVA_HOME="$(demo/jdk.sh home)"
(cd adapter && ./gradlew --no-daemon test jar)
demo/server.sh up
eval "$(demo/server.sh env)"
driver/bin/craftmax-drive.mjs helpers
demo/server.sh down
```

The CLI lists announced helpers (an empty list is normal before spawning one).
For in-game setup, MCP, reference configuration, and test-only operator controls,
see the **[Getting Started Guide](docs/getting-started.md)**. No production
sidecar or helper-mind host is installed by these commands.

### Option B — Play on a Disposable Local Server (Linux)

To only join and spawn a helper, build the adapter jar and start the managed fixture. No Node is needed; you need curl, Python 3 and network access for the first downloads (JDK 25 if none is found, Gradle dependencies, Paper `26.4`, ViaProxy). Starting the server writes `eula=true`, so running it accepts the [Minecraft EULA](https://aka.ms/MinecraftEULA).

```sh
export JAVA_HOME="$(demo/jdk.sh home)"
(cd adapter && ./gradlew --no-daemon jar)
demo/server.sh up
```

Connect in Minecraft Java `26.4` (**Multiplayer → Direct Connection → `127.0.0.1:25666`**), then run `/helper claim` and `/helper spawn Pip`. Stop with `demo/server.sh down`.

To join from another computer on your [Tailscale](https://tailscale.com) network, set both variables before `demo/server.sh up` and connect to `<BIND>:25666`. `BIND` must be this host's Tailscale IPv4 address (LAN and public addresses are refused), and `WHITELIST` lists the allowed Minecraft names, separated by spaces. Names are not authenticated, so allow only trusted peers.

```sh
export BIND="$(tailscale ip -4)"
export WHITELIST="YourMinecraftName"
demo/server.sh up
```

`demo/server.sh` writes its own plugin config on every start: a claim is a 16×16 plot around where you stand (claim radius 8), and new players get the `minor` class. No driver or mind is connected, so helpers do not answer chat.

**Full acceptance run.** `demo/run.sh` is a test run, not a way to just play: it installs three packages, runs the driver tests, builds and tests the adapter, runs the complete conformance catalog and then the story. One recorded passing run took about 53 minutes, about 39 of them in the catalog. With `--hold` it keeps the server only if everything passes. See [prerequisites and details](docs/getting-started.md#full-acceptance-run).

---

### Option C — Living Village (Explicit LLM Opt-In)

With Node 22+ and `OPENAI_API_KEY` supplied securely in the environment:

```sh
export LLM_MODEL='your-model'   # replace with your provider's model ID
export OPENAI_BASE_URL=https://api.openai.com/v1   # or another compatible endpoint
demo/village.sh up
```

Join `127.0.0.1:25766` with vanilla Java 26.4. Five townsfolk walk daily rounds,
meet for four alternating model-directed turns, and welcome right-clicks or nearby
addressed chat (`Tavi, hello`). Model choices use persona cards and anonymous
short-term village memory, but speech stays within a reviewed minor-safe vocabulary,
not unrestricted role-play. Ctrl-C stops the director and its owned disposable server.
No live model is used in CI. See the [setup guide](docs/getting-started.md#living-village-llm-director)
and [director contract/tests](minds/village-director/README.md).

## In-Game Commands

| Command | Who | What It Does |
| --- | --- | --- |
| `/helper claim` | Player | Claims a plot so your helpers know where they are allowed to build/mine |
| `/helper spawn [name]` | Player | Summons your AI helper (e.g. `Pip`, `Dot`, `Zip`) with a visible `[AI]` tag |
| `/helper dismiss` | Player | Dismisses your active helper, which drops what it carries |
| `/helper away <on\|off>` | Player | Allows or pauses bounded helper work while you are offline |
| `/helper status` | Operator | Shows server-wide connection status and counts of helpers, running tasks, and chunk tickets |
| `/helper open <all\|none\|share N\|list ...>` | Operator | Staged rollout control (percentage cohort or explicit allowlist) |
| `/helper class <player> <minor\|adult>` | Operator | Sets owner data/speech safety tier; first helper creation records `default-class` (`adult` by default; set it to `minor` for strict rules). Existing recorded classes are preserved until an operator changes them |
| `/helper kill <name\|all>` / `release` | Operator | Immediate persisted kill switch (cancels tasks & closes menus) |

---

## Repository Layout & Documentation

| Path | Description |
| --- | --- |
| **[docs/getting-started.md](docs/getting-started.md)** | Disposable reference-fixture setup, MCP/CLI connection, and test controls |
| **[docs/interface.md](docs/interface.md)** | Wire protocol contract (`mc.*`, `villager.*`, `menu.*`), capabilities, and safety rules |
| **[spec/v0.1/](spec/v0.1/)** | Language-neutral JSON Schemas and valid/invalid wire examples |
| **[adapter/](adapter/)** | Disposable Paper `26.4` test fixture, never a host-server deliverable (`adapter/core/` is platform-free, MIT/Apache-2.0) |
| **[connector/](connector/)** | Authenticated transport, mesh discovery & runtime binding libraries; no helper-mind host |
| **[minds/](minds/)** | Pure-step helper minds (`haul`, `build`, `mine`, `small-jobs`), instruction grounding, replies, limits, memory, villager mind & Wasm coglet spike |
| **[packs/demo-town/](packs/demo-town/)** | Example AI villager knowledge pack and validator |
| **[driver/](driver/) & [driver/kit/](driver/kit/README.md)** | Test driver, CLI (`craftmax-drive`), MCP server (`craftmax-mcp`), and standalone conformance kit (`demo/kit.sh`) |
| **[demo/](demo/README.md)** | One-command disposable Paper server runbook and tailnet guide |
| **[docs/design.md](docs/design.md)** | Softmax internal architecture, coglet transition, and scaling design |
| **[docs/roadmap.md](docs/roadmap.md)** | Engineering milestones (`M0`–`M9`), user stories ([docs/stories.md](docs/stories.md)), and test matrix ([docs/tests.md](docs/tests.md)) |

---

## Development & Verification

```sh
# Unit tests (no Minecraft server required)
npm --prefix driver ci && npm --prefix driver test
npm --prefix minds ci && npm --prefix minds test
npm --prefix connector ci && npm --prefix connector test
export JAVA_HOME="$(demo/jdk.sh home)" && (cd adapter && ./gradlew --no-daemon test)

# Standalone conformance kit against any running adapter
demo/kit.sh
```
