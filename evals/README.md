# Simulated owners (Part of #64)

Node 22 ESM, scripted only. No models or providers. The same `scripts/owner-verbs.yaml`
is executed by `runScript` on `FakeOwner` and `PlayerOwner` in the tests.

## Run

```sh
npm --prefix evals ci && npm --prefix evals test
npm --prefix evals run load
# Real tests: build the adapter jar first, using the pinned JDK.
export JAVA_HOME="$(demo/jdk.sh home)"
(cd adapter && ./gradlew --no-daemon test jar)
demo/server.sh up
eval "$(demo/server.sh env)"  # do not print the generated local RCON password
CRAFTMAX_REAL_OWNER=1 npm --prefix evals test
demo/server.sh down
```

The real suite is skipped unless `CRAFTMAX_REAL_OWNER=1`; demo CI sets it after
starting Paper and fails if a real verb fails. RCON only seeds/checks fixtures;
player verbs use the Minecraft connection. `evals ci` alone installs everything
needed: `craftmax-driver` is a local package dependency, installed as a packed copy
(`.npmrc`), reusing `driver/src/owner.mjs` and its Mineflayer 4.39.0 pin. Reinstall
evals after driver edits; do not edit the copy in `node_modules`.

## API and scripts

```js
import {readFile} from 'node:fs/promises';
import {scriptFromYaml, runScript} from './runner.mjs';
import {PlayerOwner} from './owner/player.mjs';
const owner = new PlayerOwner({host:'127.0.0.1',port:25665,username:'EvalOwner'});
try {
  await runScript(owner, scriptFromYaml(await readFile('scenario.yaml','utf8')));
} finally { await owner.logOff(); }
```

Steps have `do`, `args`, optional `observe`, `expect`, and `timeoutMs` (1–120000).
The script default is 10000 ms. An expectation-only step waits for a client update.
Expectations partially match object keys, but arrays/scalars match exactly. Inventory
is sorted by name and aggregated across stacks. No JavaScript/eval or arbitrary
method names are accepted. YAML duplicate keys and excessive aliases are rejected.

```yaml
timeoutMs: 5000
steps:
  - do: logOn
    expect: {online: true}
  - do: say
    args: {text: 'Pip, build here.'}
  - observe:
      blocks: [{x: 1, y: 77, z: 1}]
    expect:
      blocks: {'1,77,1': chest}
  - do: logOff
    expect: {online: false}
```

Both owners expose these verbs with object arguments:

| Verb | Arguments | Real behavior |
| --- | --- | --- |
| `say` | `{text}` | Player chat (not slash commands) |
| `whisper` | `{to,text}` | Private player message |
| `lookAt` | `{x,y,z}` | Client rotation |
| `walkTo` | `{x,y,z}` | Direct bounded walking on cleared plots; no teleport/pathfinding |
| `markRegion` | `{from:{x,y,z},to:{x,y,z}}` | Equip a fixture-supplied stick, interact with two visible reachable blocks, record local region |
| `stock` | `{at:{x,y,z},item,count}` | Deposit existing inventory into a reachable container |
| `logOff`, `logOn` | `{}` | Disconnect/rejoin the same account |
| `clickHelper` | `{helper}` | Explicit UI seam; default rejects until adapter slices 3–5 |
| `chooseMenu` | `{job,parameters?}` | Explicit UI seam; default rejects until menu-ops |

`observe({blocks:[{x,y,z},...]})` returns `online`, `position`, `region`,
`whispers:[{from,text}]`, `inventory:[{name,count}]`, and coordinate-keyed `blocks`.
The fake additionally exposes `menus`. Returned snapshots are copies, not mutable state.
`PlayerOwner` accepts `{helperUI:{clickHelper(player,args,options),chooseMenu(...)}}`
as its second constructor argument; fake-backed tests exercise that seam without
claiming real helper interaction is implemented.

Each runner step has an abortable wall-clock deadline, including the verb and its
expectations. The supplied backends cooperate (movement clears controls, login
closes a pending socket, stock closes its window). An external backend that ignores
AbortSignal is still rejected at the deadline, but its arbitrary external effects
cannot be cancelled by the runner. The caller owns `logOff()` in `finally`.

## Fake, fixtures and scope

`new FakeOwner(adapter,id,fixtures)` registers an isolated owner with a synthetic
player/helper ID. Fixtures can supply `inventory` (counts by item), `blocks`
(coordinate keys), `position`, `dataClass`, and `helperName` (default `Pip`).
Use an online second FakeOwner for player whispers. Chat addressed as `Pip, ...`
or a whisper to `Pip` emits `mc.heard`; other chat does not. `clickHelper` checks
ownership and emits `mc.clicked`. Those two notifications are schema-tested.

The owner input boundary JSON-serializes requests/responses. These simulation
inputs are NOT new helper wire actions. The fake adapter emits JSON-RPC
notifications with logical `seq`/`at`, `body` and `data`; it is not a full transport
or conformance adapter. `adapter.act(owner,'mc.reply',{text})` explicitly supplies
a scripted response, `mc.query {what:'inventory'}` reads fixture inventory, and
`menu.open {jobs:['build']}` supplies a fake menu for `menu.chosen`. The menu
payload is an interim test seam, not a claim that menu-ops schemas have shipped.
No legacy draft action names are introduced.

The fake walks instantly, models a single chest's 27-slot capacity, and has no
physics, pathfinder, moderator or helper mind. `FakeAdapter({stackSizes:{...}})`
accepts fixture item stack limits (default 64); tests using non-64-stack items must
provide their limits. Region marking is only the agreed two-corner stick stand-in,
not a claim/region wire operation. Full helper seven-step demo coverage stays open.

`personas.mjs` contains five invented personas: adult builder, minor, impatient
spammer, vague speaker and griefer neighbour. Their data classes/lines drive the
rig; they do not assert that moderation or instruction grounding exists yet.

## Load evidence

`load.mjs` keeps 1,000 owners online for 60 compressed minutes and runs one
instruction per owner per minute. It verifies 60,000 completed scripts and emitted
events. A shared scheduler avoids 1,000 timers; each 10-ms tick represents a minute.
If processing overruns a target tick, the run catches up without dropping work;
`wallMs` reports actual elapsed time rather than pretending to meet the target
compression. Events are capped at 1,000 retained entries; per-player whisper
buffers are also bounded. This is not a soak test or a production capacity claim.

`evidence/owner-load.json` is actual output from `taskset -c 0-7 node evals/load.mjs`:
60,000 instructions, 744.97 ms wall, 986.03 ms total CPU, peak RSS 105,836,544 bytes.
The worker has 16 host logical CPUs, affinity capped at eight, effective CPU quota
four (`availableParallelism`). A test-runner process also reports its own load
numbers every run; those include runner overhead and can differ from standalone.
CPU percent is relative to one core; RSS/heap samples are taken after each tick,
not an OS high-water-mark or a promise about launch fleet memory.
