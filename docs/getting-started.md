# Getting Started: Disposable CraftMax Reference Fixture

This guide walks through building `craftmax-adapter.jar` for an **owned disposable Paper test server** and connecting the CLI or MCP driver with **zero client mods**. The reference adapter is a test fixture, never a host-server deliverable. The host server owns its production adapter and rules; Softmax owns the external runtime and connector. The connector and runtime binding do not host helper minds or install a production sidecar (see [roadmap](roadmap.md)).

---

## Prerequisites

| Requirement | Version | Notes |
| --- | --- | --- |
| **Minecraft Server** | Paper `26.4` | Standard Paper (or compatible Paper fork); the managed fixture pins the alpha build 53. Players join with vanilla Java `26.4`. |
| **Java** | Java `25` | Needed to run Paper. A JDK is only needed for source builds; `demo/jdk.sh home` uses a local JDK 25 or fetches a pinned Temurin 25. |
| **Node.js** | `22+` | Needed to run connector tests, the MCP/CLI driver, or conformance kit. |

These versions are for builds from this checkout, including the Docker Compose quickstart below.

> **Only want to play?** Skip straight to [Just Play: Disposable Local Server](#just-play-disposable-local-server).

## Docker Compose Playable Quickstart

For a disposable local world with a runnable example sidecar, install Docker
Engine **28+** (older engines can expose loopback publications to L2 peers),
Compose v2+, the Buildx plugin (BuildKit), and a vanilla Minecraft Java **26.4**
client. The quickstart runs Paper `26.4` build 53 (an alpha build) on Java 25. Current Docker Desktop includes both plugins; on Linux install Docker's
`docker-compose-plugin` and `docker-buildx-plugin` packages. Verify `docker compose
version` and `docker buildx version` first: the legacy builder does not support
the quickstart's Dockerfile-specific input allowlist. Allow about 4 GB RAM for
Docker. From the checkout:

```sh
EULA=TRUE docker compose up --build
```

`EULA=TRUE` explicitly accepts <https://aka.ms/MinecraftEULA>. The setup takes one
command; cold image/Paper downloads and Java compilation depend on your network
and can exceed two minutes. Wait for `Quickstart ready`, then join
`localhost:25565`. No local Node, Java, Gradle or custom WebSocket client is needed.
The reference server is creative, peaceful, flat, daylight/clear-weather locked,
and open to local joins without a whitelist. Offline names are **not authentication**:
keep the loopback publication; do not add public port forwarding. Adapter and
RCON ports are never published. Paper and the sidecar read a generated token
from a shared volume, not from arguments or committed configuration.

In Minecraft:

```text
/helper claim
/helper spawn Pip
Pip, follow
Pip, menu
Pip, stop
```

Right-clicking Pip also opens the jobs menu. `menu` first confirms Stop and
cancels any ongoing job; choosing a job closes the menu before starting it.
Runtime `mc.stop` closes any old helper menu so a stale Stop button cannot cancel
only one step of a new multi-step build. The adapter-owned slot-26 Stop works
without the sidecar. `follow` lasts at most 30 seconds. `Pip, status` checks inventory,
acknowledges in game, and prints the detailed inventory/working state in
`docker compose logs quickstart-sidecar`; staff can use `/helper status` for server status.
Owner departure, body replacement or disconnect revokes local continuations.
Nothing is automatically resumed or retried after a refusal or restart.
When a command or build fails, the helper says so in game: it needs 54 oak planks
and no other items, it has no usable source chest, or it could not finish. It
stays quiet after Stop, a command that replaces the job, departure or disconnect.
Asking for `status` does not replace a build, so you still hear if it fails.

### Build a cozy house

Use an **Allay** and an empty flat area inside your claim. The tiny house has a
4-by-4 floor, two-high hollow walls with an open doorway, and a flat roof:
**54 oak planks**. The floor starts three blocks east (+X) of your feet and extends
four blocks in +X/+Z. Stand at ground level and leave that entire volume clear.
Place a stocked chest/barrel nearby, look at it, then say `Pip, build` (or select
Build while looking at the chest). If only one chest is visible it can be chosen
automatically; with multiple chests or a capped 256-block scan, point at the intended one. No other
chest is tried if withdrawal fails. The build binds the source position and block
type and rechecks visibility/type after
navigation; a changed or hidden source requires a fresh command. This is not an
immutable container-identity lease: the wire transfer snapshots the container at
its position on server admission and applies the adapter's transfer checks.
If no source container is visible, plain `build` refuses without pickup.
Deliberately drop 54 oak planks nearby and say
`Pip, build drops` to opt in: `mc.pickup` is unfiltered and may pick up unrelated
drops, so remove them first. No pickup occurs during a chest-backed build.
Wrong/insufficient carried materials halt the job without discarding items.
Every move/place is awaited and the server enforces claim, support and reach.
An interrupted shell stays in the world; clear it yourself before starting again.

### Optional OpenAI-compatible chat

Without a key, replies are deterministic and no provider is called. To opt in:

```sh
cp .env.example .env
# Edit .env locally: OPENAI_API_KEY, OPENAI_BASE_URL, LLM_MODEL
EULA=TRUE docker compose up --build
```

Never commit `.env`, use a production key in shared fixtures, or print Compose's
resolved configuration with a live key. Docker administrators can inspect
container environment variables. Provider examples:

| Provider | OPENAI_BASE_URL | LLM_MODEL example |
| --- | --- | --- |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` |
| OpenRouter | `https://openrouter.ai/api/v1` | Your provider/model ID |
| Gemini | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-2.5-flash` |
| Ollama | `http://host.docker.internal:11434/v1` | An already pulled model, e.g. `llama3.2` |

For Ollama set a nonempty placeholder `OPENAI_API_KEY=ollama`; its listener must
be reachable from the Docker bridge (firewall it; do not publish it publicly).
Remote model endpoints require HTTPS. HTTP is accepted only on loopback, or on
`host.docker.internal` with the literal placeholder key `ollama`.
The provider receives up to 512 characters of the addressed chat, not world
history, owner IDs or credentials. Do not send personal information. Requests
time out after five seconds, reject redirects, and fall back offline on failure.
The model never chooses actions. The unchanged mandatory text gate restricts
both age classes to reviewed vocabulary; arbitrary prose is replaced/suppressed.
Villager clicks use an immediate reviewed welcome, not model inference, with a
1.8-second local admission bound inside Paper's three-second click window.
Villagers must first be configured in the fixture; they are not spawned by this
minimal quickstart.

Stop/clean up with `docker compose down`; `docker compose down -v` also erases
this project's world, adapter token and text ledger. After an adapter fault,
inspect the audit and explicitly restart the sidecar (`docker compose restart
quickstart-sidecar`); it deliberately never reconnects or replays work. Do not
run MCP, another example or another sidecar against the same adapter concurrently.
For a non-Docker disposable fixture, install `npm --prefix driver ci`, configure
`MC_HOST`, `ADAPTER_PORT`, `ADAPTER_TOKEN_FILE` as below, and run
`node examples/quickstart-sidecar.mjs`.

Verification needs host Node 22+ and driver dependencies (unlike Docker-only
play). No live model is called:

```sh
npm --prefix driver ci
node --test driver/test/quickstart-sidecar.test.mjs
# Docker access required. Builds, joins, verifies the house and cleans fresh volumes.
# Downloads the pinned ViaProxy (and a JDK if needed) for its 1.21.8 test owner:
CRAFTMAX_QUICKSTART_SMOKE=1 EULA=TRUE node driver/test/quickstart-compose-smoke.mjs
```

---

## Living Village LLM Director

For the isolated Demo Village, explicitly opt into an external OpenAI-compatible
model. Supply `OPENAI_API_KEY` through your secret manager/environment, then:

```sh
export LLM_MODEL='your-model'   # replace with your provider's model ID
export OPENAI_BASE_URL=https://api.openai.com/v1
demo/village.sh up
```

This installs locked Node dependencies, builds the fixture and starts a foreground
Village Director. Join vanilla Java 26.4 at `127.0.0.1:25766` (`25765` is the
1.21.8 test-owner bridge). Tavi (Blacksmith),
Mira (Baker), Ada (Librarian), Cora (Herbalist) and Oren (Farmer) rotate between
landmarks every minute and hold four alternating, rate-limited model-directed turns.
Right-click within six blocks or address a townsfolk (`Tavi, hello`) to interrupt
and receive a private welcome. Ctrl-C shuts down the owned server; `demo/village.sh
down` also stops it. The no-argument command still creates scenery only.

The model chooses finite reviewed lines rather than unrestricted prose. Only
anonymous visits, closed topic classifications and recent village gossip enter
its bounded RAM memory; raw player chat/identities/quest data never enter prompts.
The normal product text gate, durable drop ledger and adapter minor moderation
still apply. The live host is a disposable demo, not a production mind host.
See [the director contract](../minds/village-director/README.md) for credentials,
ports, safety boundaries, recorded offline tests and the optional real-Paper test.


## Full-duplex laptop voice + independent Coglet village

Requirements: Node 22+, Rust with `wasm32-wasip1`, a C/C++ toolchain, vanilla
Minecraft Java 26.4, and a server-side OpenAI API key supplied by your secret
manager. Java 25 is fetched by the demo launcher when needed. OpenAI Realtime is
implemented; Gemini Live is not required or silently substituted.

On your laptop, launch the owned disposable world, all six native WASM Coglets,
and the loopback browser companion with one command:

```sh
CRAFTMAX_VOICE_ADULT_PLAYER=YourExactMinecraftName demo/coglet-village.sh --recorded --voice
```

`CRAFTMAX_VOICE_ADULT_PLAYER` is an explicit operator declaration that this player
is adult and consents to the owned voice fixture. The launcher classifies only
that exact named player as adult; never use it for a minor or an unknown player.
Supply `OPENAI_API_KEY` through your environment/secret manager, not command-line
arguments or Git. `--recorded` selects deterministic villager movement, NOT an
offline speech provider. Live microphone/STT/Realtime/TTS uses OpenAI and incurs
provider charges. For model-selected village dialogue, replace `--recorded` with
a trusted `CRAFTMAX_MODEL_MODULE` as described in the
[villager README](../coglets/minecraft-villager/README.md). Villagers still select
finite reviewed lines; arbitrary conversational prose is not implemented.

Join `127.0.0.1:25666` as the declared player. This is the native 26.4 port;
`25665`, which the launcher may print, is the 1.21.8 test-owner bridge. The
fixture grants that player operator access locally; use
`/tp YourExactMinecraftName 5 78 10` to visit the village, `/helper claim`, `/helper spawn Pip`, and `/helper spawn Dot golem`.
The companion waits for both helpers owned by that player before enrolling its
native roster. Later helper additions/replacements require restarting the run;
they are never silently granted authority. Open the printed private Voice
Companion URL on this same laptop, then click “Consent and start microphone”.
The fragment is a local bootstrap capability, removed from browser history by
the page; do not share the URL. No browser extension or Minecraft mod is needed.

The microphone stays live with WebRTC echo cancellation, noise suppression, AGC,
server VAD and far-field noise reduction. Say “Pip, follow”, “Dot, status”, or look
at Tavi/Mira/Ada/Cora/Oren and speak. Explicit names override gaze, but neither can
override the 12-block same-world radius, current adult owner, or enrolled body
checks. Server-observed gaze includes block occlusion; browser/model positions
are never trusted. Transcripts and voice tool calls share one input-item dedupe
key. Explicit “Pip, stop” is a native helper command; interrupting spoken audio
only clears/truncates speech and never cancels active helper work.

`build-shelter` uses the helper guest's small fixed oak-plank plan three blocks
east of the player's floored position. Stock the helper first; a clear supported
claimed site is required. `gather-wood` and `scout-stash` use the physically looked-at
block as their anchor. Claims, reach, inventory, deadlines and protection remain
ordinary adapter refusals; there is no optimistic success or effect retry.

Only confirmed moderated ambient `villager.said` Surface events reach proximity
TTS, with five distinct voices, a bounded serial queue and squared distance
attenuation through Web Audio. Private click replies do not broadcast. Events
expire after eight seconds; old/out-of-range audio and synthesis failures are
silence. User VAD speech suspends ambient playback until the user stops speaking.
Use headphones to avoid acoustic feedback.

Disconnect closes the peer and microphone but intentionally leaves helper jobs
running. The tab stops after ten minutes; restart the owned run to pair again.
Ctrl-C stops the companion, guests and owned Paper server. Offline names and a
loopback capability are NOT production identity: do not expose these listeners,
forward ports, or use this fixture against a production world. The companion
stores no audio recordings; the provider receives microphone audio and villager
TTS text. Addressed transcripts enter native model requests/journals, not the
villager memory Index, and provider retention policies apply.

Offline checks (no keys, no model calls):

```sh
node --test driver/test/voice-companion.test.mjs
node --test coglets/minecraft-villager/runtime/paper-observations.test.mjs
```

These checks use synthetic provider replies and loopback endpoints. They are not
proof of real microphone quality, live OpenAI negotiation, or physical Paper
voice acceptance. See `examples/voice-companion/README.md` for the boundaries.

## Step 1 — Download or Build the Reference Paper Test Plugin

Use a fresh disposable Paper `26.4` server directory, not an existing production server (replace `/path/to/disposable-paper` throughout this guide).

### Download a prebuilt release (no local build)

**Published releases can be older than this guide.** The latest release, `v0.2.1`,
was built for Paper `1.21.8` and Java `21` (plugin `api-version: 1.21`). For a
Paper `26.4` server, [build from source](#build-from-source).

Download [craftmax-adapter.jar](https://github.com/softmax-universe/craftmax/releases/latest/download/craftmax-adapter.jar)
and `SHA256SUMS.txt` from the **same tagged [GitHub Release](https://github.com/softmax-universe/craftmax/releases)**.
The stable link selects the latest non-prerelease; use the release page for a
pinned version or prerelease. GitHub CLI users can download with:

```sh
gh release download v1.0.0 --repo softmax-universe/craftmax \
  --pattern craftmax-adapter.jar --pattern SHA256SUMS.txt
# Replace v1.0.0 with the tag you chose. Verify only the downloaded JAR:
grep '  craftmax-adapter.jar$' SHA256SUMS.txt | sha256sum --check --strict -
mkdir -p /path/to/disposable-paper/plugins
cp craftmax-adapter.jar /path/to/disposable-paper/plugins/
```

Stop if checksum verification fails. On macOS use `shasum -a 256 --check`
instead of `sha256sum --check --strict -`. The manifest also covers the identical
`craftmax-adapter-<tag>.jar` and the source-only
`craftmax-conformance-kit-<tag>.tar.gz`. Downloading avoids installing a local JDK
or Gradle; the server still needs the Java version the release was built for
(Java `21` for `v0.2.1`). These are reference-fixture artifacts,
not a production adapter, bundled mind host, or conformance certification.

### Build from source

From the repository root:

```sh
export JAVA_HOME="$(demo/jdk.sh home)"   # or point to your installed JDK 25
npm --prefix driver ci && npm --prefix connector ci
(cd adapter && ./gradlew --no-daemon test shadowJar)

cp adapter/build/libs/craftmax-adapter.jar /path/to/disposable-paper/plugins/
```

The plugin registers as **`CraftmaxAdapter`** (`api-version: 26.4`) and requires **no third-party plugins** (no WorldGuard, Citizens, or GriefPrevention dependencies).

---

## Step 2 — Configure the Plugin & Auth Token

Create the test plugin data directory and generate a private bearer token that the driver will present during the `hello` handshake:

```sh
PLUGIN_DIR="/path/to/disposable-paper/plugins/CraftmaxAdapter"
mkdir -p "$PLUGIN_DIR"
openssl rand -hex 32 > "$PLUGIN_DIR/adapter.token"
chmod 600 "$PLUGIN_DIR/adapter.token"
```

Create `$PLUGIN_DIR/config.yml` (adjust `bind`, `port`, and limits for your environment):

```yaml
# Address and port for the authenticated wire endpoint (WebSocket).
# Keep 127.0.0.1 if the test driver runs on the same host,
# or bind to a private Tailscale/VPN IP (or terminate TLS/mTLS in front).
bind: 127.0.0.1
port: 25680
token-file: adapter.token
server-name: survival-1

# Default helper names offered to players
names: [Pip, Dot, Zip]

# Bounded work allowed per helper while its owner is offline
away-work:
  minutes: 15
  actions: 100

# Spatial & reach guardrails
roam-margin: 16
reach: 4
break-time-multiplier: 1.0

# Optional composite acts (keep false unless you want whole-area ops enabled)
optional-acts:
  clear_area: false
  fill_area: false
  blueprint: false
  collect: false

# Rolling admission & state-size budgets enforced by the plugin
limits:
  actions-per-s-connection: 200
  actions-per-s-body: 20
  state-bytes-max: 65536
  state-per-s-max: 20
```

> **Security note:** Never bind `0.0.0.0` with plaintext `ws://` on a public interface. Keep `bind: 127.0.0.1` for a co-located test driver, bind to a private Tailscale/WireGuard IP, or place a TLS/mTLS terminator (`wss://`) in front of port `25680`. Never commit `adapter.token` to git.

---

## Step 3 — Start Paper & Confirm the Plugin Loaded

Start your disposable Paper `26.4` server with Java `25` and confirm `CraftmaxAdapter` enabled cleanly in the server console:

- Plugin loads with zero errors (`[CraftmaxAdapter] Enabling CraftmaxAdapter`).
- Port `25680` (or your configured `port`) is open and listening on your configured `bind` address.
- State files (`bodies.yml`, `classes.yml`, `safety.yml`, `opening.txt`, `actions.jsonl`) are created automatically inside `plugins/CraftmaxAdapter/`.

---

## Step 4 — Connect a Test Driver or Inspect the Connector Libraries

The CLI and MCP driver below connect directly to the reference adapter. Run only
one at a time: a new adapter connection replaces the old one. Neither command
starts an autonomous helper mind.

### Option A — Inspect the Connector Foundation (Not a Production Sidecar)

`connector/` is an endpoint-facing library with mesh discovery and a separate
authenticated Coglet runtime binding. Neither component runs helper minds.
The optional [quickstart example](#docker-compose-playable-quickstart) is a
disposable demo, not a generic production sidecar or deployment recommendation.
To install dependencies and run its transport tests from the repository root:

```sh
npm --prefix driver ci
npm --prefix connector ci
npm --prefix connector test
npm --prefix connector run it
```

See [`connector/README.md`](../connector/README.md) for the library API,
operator-published `mesh.json` format and separate secret root, and
[`connector/runtime/README.md`](../connector/runtime/README.md) for runtime
binding tests and constraints. These are engineering seams, not production
installation instructions; the host server retains adapter and credential ownership.

### Option B — Connect an MCP Client Directly

CraftMax ships a built-in stdio MCP server (`driver/bin/craftmax-mcp.mjs`) that exposes `helpers`, `events`, and validated `mc.*` actions over the exact same wire contract:

```sh
npm --prefix driver ci
export MC_HOST="127.0.0.1"
export ADAPTER_PORT="25680"
export ADAPTER_TOKEN_FILE="/path/to/disposable-paper/plugins/CraftmaxAdapter/adapter.token"

node driver/bin/craftmax-mcp.mjs
```

Configure an MCP-compatible client to launch that command with this checkout as its working directory and the three environment variables above. The stdio server waits for client requests; launching it alone does not drive a helper. No model or provider is needed for fixture verification. Text actions (`mc.reply`, `menu.open`, `villager.say`) require trusted host safety context; the standalone CLI/MCP entrypoints do not supply it and fail closed. See [the driver text boundary](demo/driver.md#mandatory-product-text-boundary-part-of-71-not-universal-acceptance).

For a fixture managed by `demo/server.sh`, use `eval "$(demo/server.sh env)"` instead of the manual exports. These host/port/token-file settings are shared by CLI and MCP; connector mesh URLs belong in its separate library configuration.

### Option C — Test with the CLI Driver

Verify the wire connection and list active helpers from your shell:

```sh
export MC_HOST="127.0.0.1"
export ADAPTER_PORT="25680"
export ADAPTER_TOKEN_FILE="/path/to/disposable-paper/plugins/CraftmaxAdapter/adapter.token"

driver/bin/craftmax-drive.mjs helpers
```

---

## Step 5 — Spawn & Talk to Your First Helper In-Game

Join your disposable Paper server using a normal **vanilla Minecraft Java `26.4`** client and run the commands below. For a `demo/server.sh` fixture, join its native port (`PAPER_MC_PORT`, default `25666`).

```text
/helper claim
/helper spawn Pip
```

- **Claiming a plot (`/helper claim`):** Marks the region where your helper is allowed to dig, place, and access containers. The plugin refuses any block or container action outside your claim.
- **Talking to Pip:** Type `Pip, hello` or `Pip, follow` in chat — the plugin delivers addressed owner chat as an `mc.heard` event to the connected driver. A driver or mind host must handle it and explicitly send a reply; no automatic conversation is started here. When a host supplies the required safety context, replies from Pip (`mc.reply`) are still moderated and delivered only to you.
- **Job Menu:** Right-click Pip (or have the driver call `menu.open`) to open an owner-only chest job menu. Slot `26` is permanently reserved for the plugin-owned **Stop** button so players can always halt a helper even if the driver disconnects.
- **AI Villagers:** Customize `plugins/CraftmaxAdapter/villagers.yml` and validate custom town lore packs with:
  ```sh
  node minds/villager/validate-pack.mjs packs/demo-town
  ```

---

## Step 6 — Build the Standalone Conformance Kit

Build the standalone spec/driver conformance archive (this command does not run conformance checks):

```sh
demo/kit.sh
```

See [`driver/kit/README.md`](../driver/kit/README.md) to run the extracted kit against a disposable test instance, select suites and capabilities, and inspect JSON/Markdown reports. A kit build is not certification or production clearance.

---

## Step 7 — Reference Operator Controls

Exercise the fixture’s admission and safety controls with the built-in operator commands (`craftmax.staff` permission / server console):

When a player's first helper is created, the Paper adapter records the configured
`default-class` if that player has no recorded class. The shipped default is
`adult`; set `default-class: minor` in `config.yml` before helper creation to use
strict minor rules for new players. Changing this default does not overwrite
existing recorded classes; use `/helper class` to change those explicitly.

```text
# Roll out gradually to a deterministic percentage of players (or an explicit allowlist)
/helper open share 10
/helper open list Alice Bob
/helper open all
/helper open none

# Set player speech/data safety tier (overrides the recorded class)
/helper class Alice adult
/helper class Bob minor

# Instant emergency kill switch (persisted across restarts)
/helper kill all
/helper release all
```

All helper actions and refusals are recorded in `plugins/CraftmaxAdapter/actions.jsonl` for operator auditing.

---

## Just Play: Disposable Local Server

To only join and spawn a helper, without the tests, run this on a Linux host from the repository root. It needs curl, Python 3 and network access for the first downloads (JDK 25 if none is found, Gradle dependencies, Paper `26.4`, ViaProxy); Node is not needed. `demo/server.sh` writes `eula=true`, so running it accepts the [Minecraft EULA](https://aka.ms/MinecraftEULA).

```sh
export JAVA_HOME="$(demo/jdk.sh home)"
(cd adapter && ./gradlew --no-daemon jar)
demo/server.sh up
```

Join with vanilla Java `26.4` at `127.0.0.1:25666`, then:

```text
/helper claim
/helper spawn Pip
```

Stop the server with `demo/server.sh down`. The world is kept for the next start; `demo/server.sh wipe` stops the server and deletes it.

**Joining from another computer.** Only loopback or this host's Tailscale IPv4 address is accepted as `BIND`; LAN, public and wildcard addresses are refused. Any non-loopback `BIND` needs `WHITELIST`: one or more exact Minecraft names separated by spaces. Set both before starting, then join `<BIND>:25666` from a computer on the same tailnet:

```sh
export BIND="$(tailscale ip -4)"
export WHITELIST="YourExactMinecraftName"
demo/server.sh up
```

The server runs in offline mode, so the whitelist is not authentication: allow only trusted tailnet peers.

**What differs from Step 2.** `demo/server.sh` writes its own `config.yml` on every start, replacing your edits:

- `claim-radius: 8`: `/helper claim` gives a 16×16 plot around where you stand, and the helper cannot dig or place outside it. The adapter's own default is the whole world. Override with `CRAFTMAX_CLAIM_RADIUS`.
- `default-class: minor`: new players get strict speech rules. The adapter's own default is `adult`. To change it, set `CRAFTMAX_DEFAULT_CLASS=adult` for an adult before their first helper is created; a recorded class changes only with the operator command `/helper class` (this managed server takes it over RCON).

No driver or mind is connected, so the helper does not answer chat. To drive it, install the driver (`npm --prefix driver ci`) and follow [Step 4](#step-4--connect-a-test-driver-or-inspect-the-connector-libraries) with `eval "$(demo/server.sh env)"`.

---

## Full Acceptance Run

`demo/run.sh` is the reference acceptance run, not a way to just play. It installs the driver, minds and connector packages, runs the driver tests, builds and tests the adapter, starts a disposable server, runs the complete physical conformance catalog and then the scripted Allay story.

**Duration:** one recorded passing run took about 53 minutes, about 39 of them in the conformance catalog. The catalog alone is bounded at 60 minutes.

**Prerequisites:** a Linux host with Node 22+ and npm, util-linux `setsid`, coreutils `timeout`, GNU tar, `flock`, `/proc`, git, curl, Python 3, OpenSSL, network access for the first downloads, ports `25665`, `25666`, `25675` and `25680` free, and no server already running from the same state folder.

```sh
demo/run.sh          # run everything, then stop the server
demo/run.sh --hold   # keep the server running, only if everything passes
```

A failed check stops the server, also with `--hold`. After a passing `--hold` run, join on port `25666` and stop with `demo/server.sh down`. `BIND` and `WHITELIST` work as [above](#just-play-disposable-local-server); with a non-loopback `BIND`, the script also whitelists its test accounts `Owner`, `Stranger`, `AwayWitness`, `OpeningPeer` and `Neighbor`, which stay allowed on a held server. See [`demo/README.md`](../demo/README.md) for full details.
