# Minecraft helper Coglet (Duplex Village Slice 2)

**Canonical class:** **Interface** coglet (`App coglet` / `Controller`
specialization) running against the trusted non-coglet CraftMax Paper
**Adapter** (see [`../README.md`](../README.md)).

ABI 1.0 WASI guest; all product code stays in CraftMax. Dependencies are exact
public Coglet revisions, with a committed Cargo.lock. `FastLoop<Dispatch>` stages
one bounded immediate child request without an inference call or waiting for an
ongoing work receipt. Skills are deterministic reviewed programs, not model
prose interpreted as commands. No live model or API key is required.

## Required invariants

- One guest/config/data volume per owner; host-authenticated event source and
  current independent operation grants at every boundary. Config labels and
  memory provenance are not credentials. Mount `/code` read-only, `/data` private
  and transactional. File writes and staged effects commit atomically.
- Preserve the parent request/owner/executor/turn/call/epoch/deadline tuple in
  `intent.complete`. Each child has a fresh ID/call and a separately enrolled
  actuator link; only a matching authenticated terminal `intent.report` advances
  a step. Replays, foreign sources, scopes, pins and receipts do nothing.
- An elapsed parent never emits a late completion or another child. Generic
  WorkRouter deadline/unknown handling remains authoritative; no actuator retry.
  The host must cancel children and invalidate actuator sessions on authority
  loss, config removal, parent expiry or lost custody. Removing config permanently
  fences this guest's retained state; restoration cannot resume old work.
- Speech barge-in is not physical cancellation. Explicit Stop cancels pending
  children and fails their parent jobs only on the selected body, then immediately
  stages `mc.stop`. Ordinary conversation never waits for a build.
- Successful jobs write metadata-only owner-tagged `coglet-memory::Index` records
  to `/data/memory-state.json`. Decode/owner/scope checks happen before query or
  mutation. An accidentally shared foreign snapshot is rejected in full. No raw
  voice transcripts, other-owner memory, or model exports are involved.

## Suggested provisioning mechanism

Use `connector/runtime/minecraft-native::helper_runtime_catalog()` for the guest,
origin and actuator runtimes, plus separately granted intent operations. Register
`register_helper(..., commands=true)` on BOTH Stores of the Face -> helper link.
That link's body/target is the helper's logical command seat, e.g.
`h_helper` / `owner-seat`, NOT a physical Paper body. This is one immutable
owner/executor scope, not several ambiguous links for the same identity pair.

Register `register_helper(..., commands=false)` on both Stores of EACH helper ->
body-actuator link, independently scoped to its actual body/target. Every body
has a distinct actuator identity. Only the trusted host maps these links to the
owner's current Paper bodies. Construct the existing `MinecraftSurface` with
`helperCommands: true` for those actuator links and the one shared endpoint
Connector; never select this profile from received JSON. The original Slice 1
catalog/pin/default Surface remain unchanged. Do not upgrade installed v1 links.

Example `/code/helper.json` (identities are illustrative; enrollment is host work):

    {
      "command_body": "h_helper", "command_target": "owner-seat",
      "owner": "coglet:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "executor": "coglet:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      "router": "surface:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      "player": "p_owner",
      "bodies": [
        {"body":"h_allay","target":"paper","class":"allay",
         "actuator":"coglet:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd"},
        {"body":"h_golem","target":"paper","class":"golem",
         "actuator":"coglet:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"}
      ]
    }

Submit a native request of kind `minecraft.helper.command`, catalog equal to the
reviewed `helper.catalog.v1.sha256`, body/target equal to the logical command seat,
and payload `{command, body, ...}`. Payload body must be in the immutable owner
roster. Actual child body/target/executor come only from that trusted roster.
Each request selects Allay OR Golem; concurrent independent requests can use both.
Changing active roster requires a freshly provisioned guest/data generation and
fencing the old sessions, not editing retained config in place.

Commands and exact finite scope:

- `follow`, `stop`, `status`, `menu`: no extra payload fields. Follow uses the
  provisioned player, distance 3, bounded 60 seconds. Status queries inventory;
  menu completes locally with the finite skill names.
- `come here`: `at:{x,y,z}` is the Face's selected destination; ordinary host
  claim/reach/path checks apply. It stages `mc.goto` in this wake.
- `build-shelter`: `at:{x,y,z}`, `block:"minecraft:oak_planks"` or
  `"minecraft:cobblestone"`. At is the lower corner of a pre-inspected, supported
  empty 3x3 site with a clear supported exterior work apron (two blocks on each
  side). Bring 23 blocks. Build from external stances compatible with the Golem's
  width; Allays fly two blocks above the apron to avoid lower-wall occlusion.
  Place two perimeter layers
  with a two-block doorway, then a 3x3 roof. It does not terraform a floor, obtain
  materials or promise protection from mobs. Every placement must confirm.
- `gather-wood`: `at:{x,y,z}` is a pre-inspected three-log tree base. Approach two
  blocks beside it (Allays fly at base y+2), dig its three vertical logs, query
  inventory. No autonomous tree discovery,
  arbitrary forest clearing, container transfer or retry of uncertain digging.
- `scout-stash`: `at:{x,y,z}` is a selected stash scouting waypoint. Walk there,
  query nearest blocks then inventory. This is reconnaissance, not a claim that a
  chest exists or permission to open/take from a container.

Bounds: three body routes, 16 normal concurrent parent requests plus one reserved
Stop slot per body, one work skill per body, 128 lifetime normal parent IDs (no
eviction). Once full, new normal commands fail without motion; authenticated
Stop remains available without growing replay storage or memory. Repeated
emergency Stops are safe in this latched generation because new motion is never
admitted again. Reprovision a fresh generation to restore normal admission.
300-second maximum parent lifetime, at
most one outstanding child per parent. Fast operations on another body keep
running during a work loop. A completion summary is JSON text containing command,
body, confirmed step count, last bounded actuator/query receipt and menu if asked.
Success means the listed finite operation receipts confirmed; it does not claim
precise positioning: `mc.goto` preserves integer coordinates and may finish
anywhere within radius one. A subsequent reach/visibility refusal fails the
parent without retry, even on a supported site. Offline geometry demonstrates
completion at exact requested stances, not success for every arrival pose.
The final serialized parent summary is bounded to 4096 bytes; oversized escaped
receipts are omitted with `receipt_truncated:true` rather than breaking schema.
It does not claim
a live Paper environment or an unobserved higher-level world result.

## Offline verification

Fetch build dependencies once (not during execution):

    npm --prefix driver ci
    npm --prefix connector ci
    npm --prefix minds ci --ignore-scripts
    rustup target add wasm32-wasip1
    cargo fetch --locked --manifest-path coglets/minecraft-helper/Cargo.toml
    bash coglets/minecraft-helper/check.sh
    cargo test --offline --locked --manifest-path connector/runtime/minecraft-native/Cargo.toml

`check.sh` builds the actual WASI artifact with a 16 MiB maximum, runs all tests
including the explicitly enabled ABI replay test, and tests the Slice 1 Surface
profile. ABI replay executes `abi_alloc` / `handle` through Node WASI with private
preopened code/data dirs and compares actual emitted CBOR actions plus state and
Index bytes to native execution. Native router tests use real signed Authority,
Stores, loopback peering and Connector -> synthetic adapter receipts. Guest
integration also routes a genuine child through that Surface/Connector path.
These are offline reference proofs, not a deployment or physical Paper claim.
The Slice 3 launcher owns installation, supervision and lifecycle enrollment.
