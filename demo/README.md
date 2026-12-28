# Reference demo runbook

The primary local Face demo uses Fabric 26.3 / Java 25:
`bash scripts/demo-coglet.sh --recorded --smoke`.
Use `CRAFTMAX_SERVER_ADAPTER=paper bash scripts/demo-coglet.sh --recorded --smoke`
for Paper 26.4 / Java 25. Each run owns a fresh state
folder and tears down only its selected server. Fabric exposes the native 26.3
port at `FABRIC_MC_PORT` (default 25666); `MC_PORT` (25665) is the 1.21.8 test-owner ViaProxy bridge (Paper itself listens on MC_PORT+1)
proxy for Paper, and likewise for Fabric. See [Fabric fixture details](fabric-server.md). Fabric voice enrollment
uses Pip (one helper per owner); Paper voice enrollment uses Pip and Dot with
the demo's three-helper capacity. Other conformance scripts remain explicitly
Paper fixtures.

Face status is staff-only on both adapters:
`helper hud <bodyId> [--mood idle|listening|thinking|revising|working|snag|done] <text|clear>`.
Legacy text-only calls infer a mood. Animation never controls walking or active
tasks; labels and celebration packets are owner-private and ephemeral. Done
settles after 30 ticks; repeating the same status does not replay its celebration.


This is a disposable Softmax test fixture, not the host server's server or a deliverable to the host server. Paper 26.4 build 53, ViaProxy 3.5.0 and Node 22+ are pinned. The host is Linux with coreutils `timeout` and util-linux `setsid`. No model/provider is used: the story is fixed. Do not point the conformance config at a production world. It resets terrain, inventories, classes and kill latches and restarts Paper.

## One command

From the repository root:

```sh
demo/run.sh
```

Installs the driver, connector and minds dependencies, tests the driver, fetches the pinned JDK if needed, builds/tests the adapter, starts Paper, runs the complete conformance catalog, then plays the asserted seven-step story. Success exits 0 and stops the owned server; any error exits nonzero and stops it too. SIGINT/SIGTERM also clean up. Dependency installs and driver/adapter tests have separate 15-minute bounds; the expanded physical conformance catalog has a 60-minute bound, and the story has a 15-minute bound (each followed by ten seconds to force termination). Each step runs in an isolated subprocess group. Shell-only SIGINT/SIGTERM interrupts the wait, terminates that group and reaps its leader before Paper teardown, so leaked fixture sockets cannot leave the server held indefinitely. Each story step reports wire messages and independent owner/server observations; an adapter success alone is not a pass. No hello token is printed. Initial downloads require network; caches live under ~/.cache/craftmax and ~/.gradle.

An existing server/occupied port is refused, never adopted/stopped. To isolate a run on a shared pool worker:

```sh
export CRAFTMAX_STATE="$PWD/adapter/build/my-demo-state"
export MC_PORT=28665 RCON_PORT=28675 ADAPTER_PORT=28680
demo/run.sh
```

Use these same exports for every later server/driver command. A run.lock protects overlapping run.sh invocations for that state; remove a stale lock only after checking that no owning acceptance process remains. Do not wipe a sibling's state. `demo/server.sh status` shows process/ports; `down` stops this state; `wipe` destroys its world. Never paste `server.sh env` output into logs: it contains the RCON secret.

## Keep it up locally

For a scenic, populated disposable world instead of acceptance terrain:

```sh
demo/village.sh
# Join vanilla Java 26.4 at 127.0.0.1:25766
demo/village.sh --down
```

This owns separate `~/.cache/craftmax/village` state and ports 25765/25775/25780
(override all with `CRAFTMAX_STATE`, `MC_PORT`, `RCON_PORT`, `ADAPTER_PORT`). It
fetches the pinned JDK, builds the adapter and constructs the village; success
leaves Paper running, failures stop only the server it started. Existing servers
and occupied ports are refused. It is loopback-only and destructive within
x/z -30..30, y 77..86: never use a valuable world. Stop before running it again.
Rebuilding clears fixture villagers and recreates exactly five named townsfolk
with profession skins and physical homes. Their fresh opaque wire IDs and homes
are printed. Forge, Bakery, Library, Apothecary/Garden, fountain, lampposts,
fences and a stocked supply chest at (5,78,6) are deterministic. The existing
reviewed knowledge pack is separate and unchanged; no model or autonomous
wandering/chat loop is started. The mobile adapter ops are available for an
authorized controller. A patrolling Iron Golem is not enabled by this preset.

Against an already owned loopback fixture, load its server environment and run
`node packs/demo-town/build-village.mjs --disposable` to reconstruct the preset.
Do not log that environment (it contains the RCON secret). The builder verifies
actual landmark blocks after command execution and fails on refused spawns.

```sh
demo/run.sh --hold
eval "$(demo/server.sh env)"
driver/bin/craftmax-drive.mjs helpers
```

Only a completely passing run is held; --hold does not mask failures. The script exits with Paper left running and no driver connected. Stop it explicitly with `demo/server.sh down`. The scripted Owner disconnects and its helper is dismissed, leaving fixture terrain for inspection. A person's helper is separate.

## Join over the tailnet

Use only an operator-controlled host and trusted tailnet peers. `BIND` accepts loopback or this host's `tailscale ip -4`, never a wildcard, public/LAN address, arbitrary hostname or another peer's tailnet address. Whitelist names must be valid Minecraft names; an empty whitelist is refused. No public tunnel, port forwarding or firewall change is needed or permitted here.

```sh
export BIND="$(tailscale ip -4)"
export WHITELIST='YourExactMinecraftName'
demo/run.sh --hold
```

The acceptance adds only the catalog fixture accounts Owner, Stranger, AwayWitness, OpeningPeer and Neighbor to the whitelist for its bot clients. The generated disposable `bukkit.yml` disables the default four-second connection throttle: the suite reconnects rapidly from one tailnet address, whereas Bukkit exempts loopback only. This is fixture configuration, not a production recommendation. In your vanilla Java 26.4 client, use Multiplayer -> Direct Connection -> `<BIND>:25666` (or the exported PAPER_MC_PORT). Then type:

```text
/helper claim
/helper spawn Pip
```

Use F3 for coordinates. See the visible [AI] tag. Click Pip or address `Pip, hello` in chat. Nothing answers automatically: this is a driver, not a mind.

Security limitations: this disposable server uses offline-mode identities, so the whitelist is NOT authentication. Anyone with access to the listener can impersonate a whitelisted name. Restrict tailnet access to trusted peers before running; never use real-player secrets, inventories or private chat here. Paper binds Minecraft and RCON to BIND; the adapter binds its token-protected WebSocket there too. All three ports are reachable by allowed peers. RCON is operator-only scaffolding, not the helper interface. Keep its secret and the adapter token on the host (owner-readable files); the token grants control of all announced helpers, not just yours. Run the CLI via SSH on the host rather than copying secrets to another machine. There is only one active driver; a new authenticated connection replaces the old one and cancels its tasks. Coordinate with other operators.

## Drive your own allay

On the server host, in the same configured shell, optionally `export PATH="$PWD/driver/bin:$PATH"` to call the executable as `craftmax-drive` (the examples use its explicit path):

```sh
eval "$(demo/server.sh env)"
driver/bin/craftmax-drive.mjs helpers
# Copy your helper's exact h_... body ID from the snapshot (do not use Owner's).
export BODY='h_REPLACE_WITH_EXACT_ID'
driver/bin/craftmax-drive.mjs mc.goto "$BODY" '{"x":2,"y":80,"z":0}' 15
driver/bin/craftmax-drive.mjs mc.query "$BODY" '{"what":"inventory"}'
driver/bin/craftmax-drive.mjs mc.dig "$BODY" '{"x":2,"y":78,"z":0,"expectedBlock":"minecraft:dirt"}' 15
driver/bin/craftmax-drive.mjs mc.place "$BODY" '{"x":5,"y":79,"z":0,"block":"minecraft:dirt","face":"top"}'
driver/bin/craftmax-drive.mjs mc.reply "$BODY" '{"text":"Done."}'
```

Coordinates are examples, not a promise those blocks exist in your plot. Move within reach first; place needs a carried block and support. Use the actual `mc.query`/state observations and vanilla client. Each invocation validates arguments before connecting and sends one action with a bounded deadline (1–60 s). Exit 0 means done; a normal rule refusal exits 1 with the adapter result; local/connection failures exit 2. BODY is mandatory: never silently select someone else's helper. `helpers` prints an initial announcement snapshot after one second, not a persistent discovery service; repeat if a helper just spawned. The CLI neither grants operator powers nor bypasses claim/reach/moderation rules. To follow, use the owner's pseudonymous p_... from the helper metadata, not their Minecraft name.

Staff kill/release runs through the operator console or RCON, not a new wire action. Ordinary players cannot use `/helper kill`. Stop using `demo/server.sh down` in the configured shell; verify all three ports closed with `status`. Keep only scrubbed test transcripts. Do not share the repo or the host server material publicly.

## Optional automated tailnet probe

With a disposable server held on the tailnet and `DemoViewer` explicitly whitelisted, load `demo/server.sh env` and run `node driver/demo/tailnet-smoke.mjs`. `run.sh` also explicitly admits the catalog's `Owner`, `Stranger`, `AwayWitness`, `OpeningPeer` and `Neighbor` fixture accounts; it does not allow arbitrary names. The probe checks a denied login, an allowed separate owner, a terminal-driven move and independent client/RCON positions. This is a bot probe, not the vanilla-human acceptance below; CI's loopback acceptance does not pretend to test tailnet routing.

## Automated evidence, 2026-12-10

The literal CI `demo/run.sh` job completed successfully at `8d4eac26`:
[reference-acceptance job](https://github.com/softmax-universe/craftmax/actions/runs/48524383055/job/149075156369),
artifact `reference-demo-acceptance`. Its log ends with
`PASS: demo acceptance complete; stopping owned server` and the story reports
8 passing checks, zero failures/skips. The overall historical workflow failed
in a separate eval job; that failure is not waived or described as green.

The [pool attempt and targeted follow-up](../docs/evidence/faults/reference-demo-2026-12-10-worker-a4-attempt3.json)
retain a failed tailnet full-wrapper attempt, not a pass. The driver suite
passed (1,896 pass, zero failures, one existing skip), but a conformance fixture
incorrectly passed remote cleartext WS to the production Connector. The fixture
now uses the existing local transparent bridge while preserving the production
remote-WSS requirement and the selected upstream/CA. The three affected real
Paper checks and the independent denied-login/terminal-movement probe passed
on the tailnet after that fix; all owned ports closed after teardown. These
focused checks do not substitute for a fresh complete-wrapper exit 0, which
remains pending.

The [current-main worker attempt](../docs/evidence/faults/reference-demo-2026-12-10-worker-a2-attempt4.json)
at `382774f1` exited 1 before Paper startup: the complete driver suite caught
an unreviewed census entry for the new fixture-only connector bridge (1,896
passes, one failure, one existing skip). The bridge's exact AST/import identity
is now inventoried without refreshing any other module or changing product
reachability. All three fixture ports were closed; this attempt is not acceptance.

The [native worker-a3 current-main attempt](../docs/evidence/faults/reference-demo-2026-12-10-worker-a3-attempt6.json)
at `2638f56f` (integrating main `07758255`) exited 1 before Paper startup:
1,896 driver checks passed, one failed, and one existing skip remained. The
failure at `driver/test/send-site-census.test.mjs:82` names inherited BQ-1 AST
changes in `minds/design/render.js` and six `evals/build-quality` modules; the
same failure is present in [main CI](https://github.com/softmax-universe/craftmax/actions/runs/48611545956/job/149392221936).
No snapshot was refreshed to conceal that failure. The held-tailnet probe was
not run because acceptance never reached server startup; all three owned ports
were verified closed. Full worker acceptance and landing remain pending.

### Repaired-main worker run, 2026-12-11

The [worker-a3 interrupted run](../docs/evidence/faults/reference-demo-2026-12-11-worker-a3-interrupted.json)
integrated main `9466eef8` at `c31308fb`. The census preflight passed all 48
checks, the complete driver suite passed 1,907 checks with zero failures and
one existing skip, and the adapter build/tests passed. The full Paper catalog
was interrupted with SIGTERM (wrapper exit 143) before the worker lease ended;
no observed assertion failed, but this is not complete acceptance. Paper was
stopped and all three owned ports were verified closed.

The [native replacement run](../docs/evidence/faults/reference-demo-2026-12-11-worker-a3-run7.json)
exited 1 before Paper startup: 1,906 driver checks passed, one failed, and one
existing skip remained. `client-limits.test.mjs:95` expected a 100 ms receive
window without a coalesced state, but received a state instead. This failed
attempt is not acceptance; its tailnet probe did not run. Teardown and status
both exited 0 and all three owned ports were closed. Its raw `baseCommit`
records the observed advancing main `dc497dc7`, not the integrated base:
`testedCommit` `c31308fb` actually integrates main `9466eef8`.

The [complete native worker run](../docs/evidence/faults/reference-demo-2026-12-11-worker-a3-run8.json)
passed on worker-a3 from 05:35:46 to 06:28:40 UTC on 2026-12-11. Its tested
commit `6eec8f28a5ba0ed636f8510910787ec5a72604ca` integrates then-current main
`04d07d79313faf227ffb81354170294966196641`. Run 8 qualifies only
`6eec8f28`, not the later reviewed tree: subsequent main integration changes
Paper owner snapshots and pointing/sight conformance, and this PR raises the
wrapper watchdog. These changes require fresh exact-head CI acceptance. Bounded native `craftmax-slice6-run8.service` ran
`demo/run.sh --hold` with tailnet binding and retained source/logs outside the
disposable session. The full wrapper exited 0: driver 1,907 passed, zero failed,
one existing skip (1,908 total); Paper conformance 203/203; demo smoke 8/8.
The adapter Gradle build and tests also succeeded. No model calls were used.

After the held success marker, the independent real-listener probe passed
1/1: `NotAllowedProbe` was refused by the whitelist, while the allowed owner
observed `[AI] Pip` arrive. The wire reported `done/arrived` at (43,80,40),
and the owner's entity observation and independent server position agreed
within normal movement precision (raw coordinates are retained in the record).
The hold was then released; wrapper, probe, teardown and final status each
exited 0, and owned ports 28665, 28675 and 28680 were all verified closed.
This completes bounded worker and held-tailnet acceptance only for
`6eec8f28`, not the reviewed tree, production readiness, or a new vanilla-client
observation. Exact-head PR checks and review
remain the landing gate. Full-wrapper CI for this tree is a separate explicit
`workflow_dispatch` run: select `demo.yml`, this PR's branch, and
`full_wrapper=true`. Its `full-wrapper` job invokes the unchanged complete
`demo/run.sh`, retains the source SHA, stdout and JUnit reports, and verifies
closed fixture ports after cleanup; normal PR smoke keeps its existing budget.

The [first hosted full-wrapper attempt](../docs/evidence/faults/reference-demo-2026-12-11-ci-wrapper.json)
on `f7703898` failed with exit 124: the 40-minute catalog watchdog expired
at 158 completed passing Paper checks. Driver tests and the adapter build
passed; the catalog and demo smoke did not complete. Cleanup/closed-port
verification and evidence upload succeeded. This is failed CI acceptance,
not a pass. The catalog's outer watchdog is now 60 minutes for hosted-runner
variance; all suites, individual action deadlines and other 15-minute step
bounds remain unchanged. The workflow's 85-minute outer command and 90-minute
job bounds remain in force. A fresh exact-head full-wrapper pass is required.

The expanded complete catalog does not meet the spec's historical warm-cache
under-five-minute target: this run took about 53 minutes, including about 39
minutes of Paper conformance. No suite or deadline was removed to claim that
target. The bounded evidence closeout does not declare the entire parent spec
complete or waive this recorded performance miss.

## Manual acceptance record

Automated Mineflayer observation is not a vanilla human check. Record the tested commit, host, whitelist name (privately), vanilla version, join result, own helper/body ID, terminal action/result and visible movement/block/reply outcomes, plus whether tick-by-tick movement is smooth. Confirm a non-whitelisted name is refused. Do not mark slice 6 fully accepted until a person has actually joined and driven their own helper. The partner-facing fold-back of wire.md's open points is a separate PR/decision; this implementation does not edit interface.md or integration.md.

### Human session, 2026-12-09

The operator-provided session report confirms that David joined his MBP's
disposable Paper 1.21.8 flat world (the `demo/server.sh` layout under
`~/.cache/craftmax/server/paper`, loopback/tailnet host) using a vanilla Java
1.21.8 client. The observed window title was
`Minecraft 1.21.8 - Multiplayer (3rd-party Server)`, without a modded `*`.
The player claimed a plot, spawned their own `[AI] Pip`, and drove follow/goto,
clear_area and chat replies. The session recorded independent RCON read-backs
of the owner and Pip positions. The private session retains the player name;
it is not necessary to publish the whitelist or credentials here.

This is the supplied human-play acceptance record, not a new automated
observation. The report does not identify the exact tested commit, opaque body
ID, every terminal receipt, or a passing smoothness measurement; those details
remain unknown rather than reconstructed. Bugs found during the session remain
separate follow-ups, not passing checks. The reconnect/oversized-area-receipt
fix subsequently merged in [PR #166](https://github.com/softmax-universe/craftmax/pull/166).
Fresh full-wrapper and held-tailnet whitelist evidence must be recorded
separately; this human report alone does not establish those checks or
production readiness.
