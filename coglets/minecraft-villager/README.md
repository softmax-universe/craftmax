# Independent Minecraft villager guest (ABI 1.0)

**Canonical class:** **Interface** coglet (`App coglet` / `Controller`
specialization) running against the trusted non-coglet CraftMax Paper
**Adapter**, routed by the **Router** coglet in `local-runtime/` (see
[`../README.md`](../README.md)).

Implementation checkpoint for Duplex Village Slice 3. Five independent villagers,
[current-provenance native runtime](local-runtime/README.md), shared Surface and
session-bound Paper observations are implemented. `demo/coglet-village.sh` now
starts six real WASM guests in a fresh owned Paper world. The owner helper now
has independently enrolled physical links and shared-connection Surfaces for
`menu`, `follow`, `stop`, `status`, and `come here`. Work skills and the separate
voice companion are not installed by this launcher. `host/` is TEST ONLY, not
enrollment. Never deploy its fixture provenance or test grants.

## Owned six-guest demonstration (partial)

    demo/coglet-village.sh --recorded --smoke

Omit `--smoke` to keep the local demonstration running; Ctrl-C shuts it down.
`--recorded` explicitly selects a deterministic movement-only model fixture, not
live inference or emergent conversation. Alternatively set `CRAFTMAX_MODEL_MODULE`
to an absolute trusted local module exporting `default async ({route,alias,body,
request,signal}) => ({landmark,line})`. The model receives the guest's bounded
request, never an actuator. No provider/key is chosen or silently substituted.

The launcher installs locked dependencies, builds both real WASM artifacts and
CraftMax-owned native RuntimeService/WorkRouter executables (not stock cogletd),
boots Paper 1.21.8 with Demo Village and cap 3, joins a fixture Owner, and creates
five independent villager processes plus a real owner-helper process. It uses
one shared action connection after provisioning. Run state is a new private
subdirectory under `CRAFTMAX_VILLAGE_ROOT`; occupied ports fail. Logs/state can
contain private world data and local credentials: do not commit them.

The helper performs genuine command-seat assignment/completion and independently
bound physical work through the SAME action connection. The sole authenticated
event consumer tracks current helper owner/body state and routes finite addressed
owner chat (for example `Pip, follow`) or whispers. Native cancellations invalidate
exact old last-hop admission before new work; actual adapter receipts alone close
physical work. Cancelled child tuples remain replay tombstones, not active deadline
or capacity entries. Queued receipts recheck cancellation at serialized IPC send.
See the [private protocol](local-runtime/src/bin/serve_helper/README.md).
Unsupported work skills fail closed; no voice/Face network API is exposed here.
The shared physical connection is fenced before child cleanup; an in-flight body
is aborted rather than inventing an unobserved stop receipt. The smoke also waits
for an actual helper follow task before issuing Stop and requiring its native
physical completion. Movement, dialogue, startup and graceful-idle shutdown remain
separate evidence claims; the movement-only model fixture does not prove dialogue.

## Guest

Five persona manifests retain the requested aliases `coglet:tavi`, `coglet:mira`,
`coglet:ada`, `coglet:cora`, `coglet:oren`. These are display/install aliases;
ABI principals remain `coglet:` plus 64 lowercase hexadecimal characters. Trusted
provisioning combines each persona with an actual enrolled principal, distinct
body actuator executor, Paper roster body ID, target, authenticated Surface and
gateway IDs, and model route into `/code/villager.json` (`Config` in `src/lib.rs`).
The same compiled Wasm bytes are shared; each instance owns a different runtime,
transactional filesystem/WAL, grants, and native WorkLink.

Each guest runs the real `coglet-fast-loop::FastLoop`, which asynchronously stages
`Context::llm` requests. Model replies choose a landmark and optionally one of
11 existing reviewed village dialogue lines. The guest, not a Node director,
constructs scoped `intent.request` envelopes for the digest-pinned Minecraft
catalog. The model cannot choose identities, body IDs, arbitrary coordinates,
wire operations, authority, deadlines or unreviewed prose.

The guest requests movement through `minecraft.villager.move`, faces a freshly
observed nearby villager through `minecraft.villager.look`, and can emit ambient
`minecraft.villager.say_local` or current-click private `minecraft.villager.say`.
The host must repeat a still-current click observation while a model answer is
pending; the guest never retains player identity or click tokens in memory or
model input. A late/missing answer is silence, not a new click grant.
The trusted local supervisor accepts `observationNow` for deterministic authority
fixtures (default `performance.now`). It affects observation/click freshness only,
never native WorkRouter/IPC deadlines. Real-WASM tests freeze that clock for a
current click and advance it after private work selection to prove last-hop expiry
refuses speech without ambient replacement; production TTLs are unchanged.

Each guest reserves at most three speech attempts per fixed 60-second logical
window, separated by at least five seconds. Reservations are not delivery
receipts and are not retried. A newly heard, moderated line gives a bounded
15-second reply opportunity; it does not reset the speech budget. FastLoop
retains only one pending model request, validates gateway sender/request IDs,
expires stale plans, and backs off malformed/failed replies. There is no live
inference in the tests.

`/data/memory-state.json` is an actual `coglet-memory::Index`. Up to 64 unique
speaker/request facts retain finite line IDs and the local owner/scope/source
provenance. No raw player speech enters the index. Memory reads reject foreign
owner, body scope or Surface provenance and export at most eight reviewed facts
into a model prompt. `/data/villager-state.json` holds bounded replay/pacing
state; `/data/villager-loop.json` is the SDK's loop state. No ambient host paths,
wall-clock sampling or randomness are used by the guest.

## Required invariants for the pending live launcher

- Run five independently scoped guests plus the owner helper guest. Friendly
  aliases are not ABI credentials. Never simulate six runtimes by registering
  five objects in one JavaScript decision loop.
- Each guest's native WorkRouter origin and body executor must be separately
  enrolled and configured using `minecraft_native::register`; loading a trusted
  runtime catalog does not install a WorkLink or confer actuator authority.
- Use exactly one shared `MinecraftVillageClient` for a Paper endpoint. Retain
  its product text gate, reviewed provenance, actual moderation receipts and
  final current-body/click checks. Only confirmed ambient Surface events may
  become `Said`; private replies never fan out. Map shown text to an exact
  reviewed line ID; unknown/rewritten-to-unreviewed text is not model memory.
- The authenticated internal `village.observe` source must equal `Config.surface`.
  Project only `Observation`'s fields, with monotonic sequence and current
  nearby/click bindings. The guest's source equality check is not transport
  authentication. Do not expose the coordinator seam as a JSON authorization API.
- Keep original WorkRouter request tuples and at-most-once custody. A consumed
  plan, transport loss or a missing report never authorizes actuator retry.
- Invalidate actuator authority and cancel outstanding native work before process
  teardown; deliver `village.shutdown` to retire pending guest plans. Shutdown or
  removal of configuration is terminal for that installation, including late
  model replies. Do not revive it by restoring identical configuration.
- Emit terminal private-process receipts only after guest/WAMR, locked WAL,
  router/SQLite and Tokio teardown. Both native executables return the receipt
  through `process::finish` before writing it to inherited stdout. The parent's
  original exchange deadline still bounds cleanup; its separate one-second
  clean-OS-exit check remains mandatory (an ACK followed by exit 7 is failure).
- Boot owned disposable Paper 1.21.8 with the Demo Village preset and host cap 3;
  refuse occupied ports/existing worlds and tear down only owned processes.

## Suggested mechanism (not another acceptance gate)

A CraftMax-owned Rust supervisor can use the public native runtime and Store
APIs; keep its private inherited IPC to the shared product Surface outside the
Paper JVM. Stock `cogletd --trusted-extension-catalog` supplies runtime schema
admission only. Stock hub `pin-work` does not call `work_catalog_register`.
Provision links through the supported Store API instead of a fake Node router,
a Minecraft-as-ask/browser tunnel, or patching product code into Coglet.

## Offline qualification

Install Node driver dependencies, Rust's `wasm32-wasip1` target, and public Coglet
source at the exact SDK revision first. Fetch locked dependencies during setup:

    npm --prefix driver ci
    rustup target add wasm32-wasip1
    git clone https://github.com/softmax-universe/coglet ../coglet
    git -C ../coglet checkout abeac8bf5bf3289170d76f4d5ff3d33e44a7046e
    cargo fetch --locked --manifest-path coglets/minecraft-villager/Cargo.toml
    cargo fetch --locked --manifest-path coglets/minecraft-villager/host/Cargo.toml
    cargo fetch --locked --manifest-path coglets/minecraft-villager/local-runtime/Cargo.toml
    cargo fetch --locked --manifest-path ../coglet/Cargo.toml

Then, from the CraftMax root, with a NEW output directory:

    NODE_OPTIONS="--require=$PWD/minds/test-support/no-network.cjs" \
      python3 coglets/minecraft-villager/check.py \
      --coglet ../coglet --out coglets/minecraft-villager/evidence/native-proof

The check builds actual Wasm offline, applies Coglet's public R3 publication
transform to a copy, and runs actual WAMR guests. Five independent native
runtimes stage real correlated LLM requests and receive recorded replies through
the native inbox/ledger. Guest-produced intents traverse five real enrolled
Authority/Store pairs and loopback iroh peering, native assignment, the actual
CraftMax JavaScript Surface, native completion and report return. A foreign-body
negative control is checked before each valid assignment. Moderated nearby
Surface events feed the next guest; no host script chooses an action.

The actuator receipts and world positions are explicit offline fixtures, NOT
physical Paper proof. The test asserts independent multi-landmark movement,
mutual perception, the finite speech cap under continually talkative model
replies, owner/scope-isolated memory, private-click nonbroadcast/privacy,
spoof/duplicate/bad-plan rejection, terminal shutdown and independent native
journal replay. The public historical no-effects fixture is used only as a test
setup template, not as a claim of deployed build provenance or production auth.
