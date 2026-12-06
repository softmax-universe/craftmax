# Getting Started: Disposable CraftMax Reference Fixture

This guide walks through building `craftmax-adapter.jar` for an **owned disposable Paper test server** and connecting the CLI or MCP driver with **zero client mods**. The reference adapter is a test fixture, never a host-server deliverable. The host server owns its production adapter and rules; Softmax owns the external runtime and connector. The connector and runtime binding do not host helper minds or install a production sidecar (see [roadmap](roadmap.md)).

---

## Prerequisites

| Requirement | Version | Notes |
| --- | --- | --- |
| **Minecraft Server** | Paper `1.21.8` | Standard Paper (or compatible Paper fork). Players join with vanilla Java `1.21.8`. |
| **Java** | Java `21` | Needed to run Paper. A JDK is only needed for source builds; on Linux, `demo/jdk.sh home` fetches a pinned Temurin 21 automatically. |
| **Node.js** | `22+` | Needed to run connector tests, the MCP/CLI driver, or conformance kit. |

> **For the managed disposable fixture:** Skip straight to [Quickest Try: One-Command Disposable Demo](#quickest-try-one-command-disposable-demo).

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
Village Director. Join vanilla Java 1.21.8 at `127.0.0.1:25765`. Tavi (Blacksmith),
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

## Step 1 — Download or Build the Reference Paper Test Plugin

Use a fresh disposable Paper `1.21.8` server directory, not an existing production server (replace `/path/to/disposable-paper` throughout this guide).

### Download a prebuilt release (no local build)

Download [craftmax-adapter.jar](https://github.com/softmax-universe/craftmax/releases/latest/download/craftmax-adapter.jar)
and `SHA256SUMS.txt` from the **same tagged [GitHub Release](https://github.com/softmax-universe/craftmax/releases)**.
The stable link selects the latest non-prerelease; use the release page for a
pinned version or prerelease. Repository access/sign-in is required while this
repository is private; authenticated CLI users can download with:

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
or Gradle; the server still needs Java 21. These are reference-fixture artifacts,
not a production adapter, bundled mind host, or conformance certification.

### Build from source

From the repository root:

```sh
export JAVA_HOME="$(demo/jdk.sh home)"   # or point to your installed JDK 21
npm --prefix driver ci && npm --prefix connector ci
(cd adapter && ./gradlew --no-daemon test shadowJar)

cp adapter/build/libs/craftmax-adapter.jar /path/to/disposable-paper/plugins/
```

The plugin registers as **`CraftmaxAdapter`** (`api-version: 1.21`) and requires **no third-party plugins** (no WorldGuard, Citizens, or GriefPrevention dependencies).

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

Start your disposable Paper `1.21.8` server and confirm `CraftmaxAdapter` enabled cleanly in the server console:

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
There is no generic “start sidecar” command or production recommendation here.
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

Join your disposable Paper server using a normal **vanilla Minecraft Java `1.21.8`** client and run:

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

```text
# Roll out gradually to a deterministic percentage of players (or an explicit allowlist)
/helper open share 10
/helper open list Alice Bob
/helper open all
/helper open none

# Set player speech/data safety tier (unlisted players default to strict "minor" rules)
/helper class Alice adult
/helper class Bob minor

# Instant emergency kill switch (persisted across restarts)
/helper kill all
/helper release all
```

All helper actions and refusals are recorded in `plugins/CraftmaxAdapter/actions.jsonl` for operator auditing.

---

## Quickest Try: One-Command Disposable Demo

Want to run the scripted reference acceptance story without manually setting up a disposable Paper server? On any Linux host with Node 22+:

```sh
export BIND="$(tailscale ip -4)"        # or 127.0.0.1
export WHITELIST="YourExactMinecraftName"
demo/run.sh --hold
```

This fetches Temurin 21 + Paper `1.21.8`, builds `craftmax-adapter.jar`, starts a disposable world on port `25665` (adapter WebSocket on `25680`), runs the automated Allay story, and leaves the server running until you call `demo/server.sh down`. See [`demo/README.md`](../demo/README.md) for full details.
