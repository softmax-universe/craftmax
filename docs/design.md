# Cogent helpers in Minecraft Paper: Softmax design

## coworld-minecraft-api

This page owns the Minecraft anatomy. [Coglet](https://github.com/softmax-universe/coglet/blob/main/docs/cogent-design/README.md)
owns program isolation, addressing, grants and management. The
[game schemas](../spec/v0.1/) own the CraftMax wire. The
[server guide](https://github.com/softmax-universe/coworld-minecraft-api#drive-a-helper-with-no-client)
owns access and enrollment. Choose the body before choosing the connector.

| Body | Entry and authority | What CraftMax contributes |
|---|---|---|
| Ordinary player | A Java client logs into the selected world using the Minecraft protocol. Server rules and the account govern play. | The [client adapter](../client-adapter/) wraps a Mineflayer body from the separate coworld-minecraft project. Verify the target protocol and advertised operations before use. |
| Server Allay | The owner claims a plot and summons a helper. The server documents an AIDE 2 app for Pomme users. The [helper guide](cogent-guide.md) describes that interface. | Helper policy and game operations. The external app binding and the native connector are separate integrations. A player login cannot substitute for an owner grant. |

### Target anatomy

1. Face receives an owner instruction and captures its context. An authorized
   command binding selects one enrolled helper. A policy router is useful
   only when choosing among bodies or forwarding work. The host enforces
   delivery even for a single known destination.
2. The helper interprets the request using observations and Minecraft skills.
   It asks for clarification if the target is ambiguous. It selects only
   advertised actions within the current body's grant. Memory and model
   access are separate grants.
3. The body adapter translates the request. The game checks ownership,
   reach, protection and inventory. The helper correlates the result with
   the request and checks fresh world state before reporting success to Face.
   A receipt for one block cannot establish the shape of a whole build.
4. A supervisor can inspect permitted diagnostics and request a skill change.
   A factory candidate still needs authorized installation. Neither chat
   text nor a gameplay grant authorizes code changes.

### Implementation and acceptance

The [implementation map](../coglets/README.md) separates runnable examples.
The [recorded client run](evidence/client-adapter/acceptance-run9.md) passed
77 checks on each side and moved a block with both bodies on disposable
Paper using a pinned guard. It leaves the target server and owner path open.

1. **Bind one body.** Record the resolved [Coglet revision](../Cargo.toml),
   server protocol, catalog, connector and owner enrollment. For a server
   helper establish which supported endpoint reaches the native runtime.
   Do not assume the external app exposes the reference WebSocket. In
   `body_scope` deny an unrelated owner, expired grant and out-of-plot write.
2. **Prove one request.** Run `fetch-a-block` through the intended owner
   entry point on an authorized plot. Correlate command, action, game result
   and owner reply. Independently observe source air, destination dirt and
   empty storage. Repeat the compatible task on the player path with its own
   account and report the paths separately.
3. **Prove recovery.** In `stop_and_reconnect` revoke or kill mid-job,
   verify movement stops, reconnect and check no duplicate placement or
   stale success. Measure request-to-first-action and verified completion
   separately before adding more helpers. Record fixture, installed and
   target results separately.

The [offline cogent tutorial eval](../evals/cogent-tutorial/README.md) runs four
recorded player tasks against an owned flat Paper fixture. Fresh RCON reads, not
speech, decide success; results and a versioned command/observation recording
are secret-filtered before disk and upload. Its loopback invite/stay stand-in
is not the production AIDE owner link or live-model acceptance.

Connector credential/egress/threat decisions are in [ADR-001](adr/001-connector-security.md): bounded hostile input, adapter-owned authority, private credential custody, redacted diagnostics and repeatable secret/dependency/image scans. This does not approve production hosting or live-model egress.

Dec 4, 2026 · David Bloomin (Softmax)

## Summary

The opt-in [disposable restart profile](../demo/restart.md) parks the owner on
Velocity/PicoLimbo across an owned Paper restart. It preserves logical identity,
not authority epochs or in-flight tasks: callers reconcile current state and
start new work, never replay uncertain mutations. This is not production recovery.

This is Softmax's internal design for its helpers for **Minecraft Paper** servers: the allay first, then AI villagers, then silicon golems, then the 18+ zone. It covers only Softmax's side: the coglet runtime, its connector to the host server, the `mc.*` contract as Softmax implements it, the coglets and Softmax's build work.

Two partner-facing docs hold everything that involves the host server, and this doc doesn't repeat them:

- **[integration.md](integration.md):** the helpers and their bodies, who commits to what, the build order and milestones, pathfinding advice, and the requests and questions for the host server.
- **[interface.md](interface.md):** the contract itself (connection, messages, operations, capabilities, data classes, border handoff, what the host server's adapter does for each helper, conformance).

Change the host server-facing material there, not here. Neither may mention anything in this doc's internals (coglets, the hub, AIDE, Wasm, the factory, coworld).

What it takes to open to real players (evals, safety, debugging, operations, visualization) is tracked in **[launch.md](launch.md)**.

Ground-aware clearing keeps Minecraft policy here: the connector hello teaches
observed local support (`mc.query ground`), confirmed floor Y and structure boxes
beginning at surface+1. `mc.clear_area floor_y` deterministically excludes all
cells at or below that bound before any read/approach/dig; local support is not a
natural-terrain classifier. No Minecraft prompts, tools or tests are added to the
generic harness. The recorded reply eval and optional Paper conformance distinguish
prompt/schema regression from actual stone-floor preservation.

Key decisions on Softmax's side:

- **Launch means real players, thousands at a time,** not a joint play-test. That sets the bar for load, cost, monitoring and on-call ([launch.md](launch.md)).
- **`mc.*` is coworld-minecraft's API.** Each action is `mc.` plus the act kind in `bot/sdk/schema.js` and `bot/skills/`, with the same arguments and result shape. The sole non-act exception is `mc.reply`: the host server-only, moderated owner chat, never public speech. JSON-RPC `id` supplies the idempotency role of coworld-minecraft's `tag`. We don't invent job-level operations; the host server may add coworld-minecraft's composite acts as optional capabilities for speed.

- **Build on coworld-minecraft, don't restart.** Softmax already runs a Minecraft coworld with Mineflayer bodies, a validated action and observation schema, a controller sandbox and ported Mindcraft and Voyager skills (see [Existing Softmax Minecraft work](#existing-softmax-minecraft-work)). The `mc.*` contract starts from its schema, and the client adapter wraps its body.
- **One interface, server or client.** Coglets use the same `mc.*` contract whether the host server's server mod or a Mineflayer client drives the body. Bodies advertise what they can do, and one conformance suite tests both adapters.
- **The runtime dials the host server; nothing runs in the host server's server.** the host server's mod enforces every rule and serves the interface over a WebSocket or TLS socket. A connector in Softmax's runtime dials it. There's no Java SDK and no Softmax code in the host server's process.
- **The runtime is location-independent.** the host server chooses whether it runs on Softmax's machines or its own. It dials the same endpoint either way and never assumes co-location (no Unix socket), so it's packaged both as our hosted service and as an image the host server can run and update.
- **the host server's adapter is the rule boundary.** Softmax stays well inside the rules but never relies on itself to enforce them.
- **Native runtime.** Use the [native Coglet host](#the-helper-runtime-native-coglet-only) for this repository's runnable helpers.

## Local Flightdeck helper spawning

An opt-in Flightdeck launcher can ask its local server to add an Allay or
Silicon Golem for the already pinned owner. The HTTP edge checks exact loopback
Host and Origin. The server resolves the opaque player ID and enforces native
spawn policy. The Deck uses the console result to correlate the request with a
fresh authenticated body announcement. Only the normal owned fleet observation
can enroll the helper or allow target-lock selection.
[Flightdeck launcher configuration](../examples/flightdeck/README.md)

## Optional browser voice ingress

`connector/voice/` supplies an opt-in browser audio ingress, not a second action
or reply channel. The server-authenticated owner pairs a five-minute single-use
code; durable sidecar persistence plus a fresh Paper authority check precede
confirmation. Exact browser Origins and server-only provider credentials fence
the ingress. Each transcript enters ordinary `mc.heard` grounding and
`minds/reply-filter/`; mandatory Paper moderation is unchanged. Revocation,
expiry and disconnect fence late recognition. See [setup and evidence limits](../connector/voice/README.md).

## Surveyed build planning

The pure reference build controller supports job-bound empty-site surveys, finite
safe dimension defaults confirmed by the exact owner-only shown receipt, and
additive one-block-wide roads with cardinal ≤1-block grade transitions.
[Typed contract and limits](../minds/core/build-survey.README.md): explicit visible
air/natural support plus player-build exclusions; unknown cells fail closed.
This adds no production survey producer or chat grounding; capped non-air
observations alone cannot establish a whole empty site. Ordinary adapter
claim/occupancy/support authority remains unchanged.

## Source engineering hygiene

Hand-written source is decomposed by responsibility before 1,000 LOC (`minds/` review trigger: 500). The [source-size probe](../scripts/file_size_ratchet.py) enforces physical-line ceilings with [shrink-only allowances](../.repopt/file-size-allowlist.json), excluding generated/vendor code, JSON and locks. [AGENTS.md](../AGENTS.md#source-hygiene) defines the fix-model-at-source policy: improve prompts/schemas/grounding from traces and evals, not regex intent routers; deterministic safety and authorization remain coded guards.

## Existing Softmax Minecraft work

Most of the client side of this design already exists. craftmax reuses it and adds what's new: bodies that live inside the host server's server (allay, silicon golem), partner rules, and mesh handoff.

| Repo | What it is | What craftmax takes from it |
| --- | --- | --- |
| [coworld-minecraft](https://github.com/softmax-universe/coworld-minecraft) | Softmax's live Minecraft coworld: Paper 1.21.8 behind Velocity, one Mineflayer player body per cogent on the server host, a companion for account linking, presence, chat and voice | The body and its gameplay SDK, the action and observation schema, the controller sandbox, the starter skills and the ported open-source skills |
| [aide-harness](https://github.com/softmax-universe/aide-harness), [aide-harness-v4](https://github.com/softmax-universe/aide-harness-v4) | The cogent's workspace backend that coworld-minecraft talks to over AIDE: agents, policies (daemon, cron, on-event), the `aide act` and `aide pull` commands. v4 rebuilds it from TypeScript coglets kept as Git history | Historical launch context |
| [coworld-minecraft-api](https://github.com/softmax-universe/coworld-minecraft-api) | Paper with ordinary clients and owner-granted helpers on supported networks | The test server for the client adapter and the conformance suite |

What coworld-minecraft already has, mapped to this design:

| This design | Already in coworld-minecraft |
| --- | --- |
| `mc.*` actions and results | `bot/sdk/schema.js`: strict, validated action, controls, observation and result schemas, exported as JSON Schema. Actions include `walk_to`, `goto`, `follow`, `dig`, `place`, `collect`, `craft`, `transfer`, `fill_area`, `blueprint`, `store`, `take`. Every result carries `status`, a stable `code`, observed `evidence`, and is idempotent by `tag` |
| Observations limited to what a client can see | Observations describe player-visible facts; `findBlocks` and `dig` refuse unseen blocks (no x-ray) |
| `body.appeared` capabilities | The AIDE `hello` surface event: the action kinds the body accepts, the policies it holds and its limits |
| Client adapter | The Mineflayer body (`bot/`) and its SDK (`connect`, `session.observe`, `setPolicy`, `run-controller.mjs`) |
| Fast loop | The controller sandbox (`policy(obs, mem)`, no imports, network or files) and the sandboxed `program` act with its threat model (`docs/PROGRAM.md`) |
| Skills in a Mineflayer-style API | `game-pack/skills/` starter skills, and `docs/OSS-SKILLS.md`: every Mindcraft `skills.js`/`world.js` function and Voyager's control primitives and learned library, mapped to body acts (MIT, pinned) |
| Rules enforced by the server | The CogentGuard Paper plugin: build protection, container and sign ownership, frozen accounts, an audit log. A small-scale precedent for what the host server's adapter enforces |
| Conformance checks against a real server | `smoke/` and `QA-PLAY.md` gameplay checks, and the controller runner's receipts and journals |

The [Mineflayer ecosystem survey](ideas/mineflayer-ecosystem-survey.md) checked source and license evidence against this baseline: no new direct ports are recommended. Learn from schematic state comparison, observed storage indexing and plan/path presentation without adopting their executors or adding server dependencies.

What is new in craftmax: server-side mob bodies (the allay's flying control, the display-entity golem), a direct network link to a partner's endpoint, mesh handoff, players' data classes and contact rules for minors, and the host server's moderation of every line.

## Voyager-style skill verification and retrieval (#1)

The explicit `skills/cogent/navigate-waypoints.js` policy visits at most 32 frozen
Minecraft destinations through `mc.goto`; each leg needs a correlated receipt
and fresh arrival state under unchanged owner/world/claim/Stop custody. It uses
the trusted host world-observation seam, not discovery or traversal proof; its
offline fixtures do not qualify Paper execution.

The in-repo `skills/cogent/` library adds the loop around the already-ported
control primitives, rather than re-porting Voyager's 133 learned skills.

| Voyager pattern | CraftMax piece | Decision and reason |
|---|---|---|
| Reusable control primitives and learned strategies | coworld-minecraft's existing OSS port; the shipped cogent strategies | Adopt the existing port; do not duplicate it |
| Self-verification after execution | Host-owned `skills/cogent/verification.mjs` postconditions | Adapt to authorized `mc.state`, `mc.query` and `mc.view_container` observations, not model opinion or receipts alone |
| Description-indexed skill recall | `skills/cogent/skill-index.mjs`, synthesis provider context | Adapt to deterministic token ranking and capability filtering; no embedding service, model call or full-library prompt |
| Skill accumulation | Existing sandbox, bounded simulator and atomic synthesized-library reload | Adapt; simulator qualification is not a verified physical run |
| Open-ended automatic curriculum | Owner-given jobs inside claims | Skip; helpers do not invent work or roam freely |
| Unrestricted generated JavaScript / bot access | Existing sandbox and gated `mc.*` dispatch | Skip; retrieved metadata never grants execution authority |

Required invariant: a build/haul run is marked `verified` only after an independent
post-action observation matches its host-owned expectation. For `build-shelter`,
the runner retains the dispatched blueprint's exact cells and material, then
checks every cell against fresh state scan/near and query blocks after the policy
finishes. Missing, conflicting, occluded or incorrect cells fail verification;
omission is never air. No x-ray or automatic repair is added.

For `haul`, ordinary state/query do not expose chest contents. The existing
authorized `mc.view_container` read is therefore required via an explicit
`config.container` sensor mapping. Immediately before the first store the host
records destination item stock. Before later stores it checks the cumulative
delta; after completion a fresh read must equal baseline plus the entire requested
count. Preexisting stock cannot satisfy the job, partial receipts are accounted
for, and duplicate slots/read failure/revocation fail closed. This proves the
observed end state, not exclusive causal attribution against concurrent writers;
the adapter still owns reach, claim and owner permissions. Lost action receipts
remain `outcome_unknown` without replay, even if the world appears complete.

Suggested mechanism: use the existing atomic per-task checkpoint as run evidence
(`evidence.outcome`: `verified`, `failed`, `unknown`, or `unverified`, with skill,
task and optional synthesized digest). Failed runs retain their reason; unsupported
postconditions never silently promote other skills to verified. Reopening or
polling a finished task does not manufacture another run. This is the cogent pack
boundary, not a claim that legacy `minds/core` jobs or deployed AIDE mappings have
acquired new verification. Unit fixtures are synthetic, not Paper acceptance.

All 20 shipped strategies and the current atomic synthesized snapshot are indexed
by one-line description and parameter-sensitive required `mc.*` operations (haul
also requires its container read; hunger monitoring requires its survival sensor).
Food, stash/fetch and follow/guard stop variants have separate descriptions and
requirements; retrieval returns the compatible variant's parameters without
claiming that its other strategies are available. Retrieval ranks instruction tokens,
breaks ties by skill ID, returns no irrelevant fallback, and defaults to three
results (explicit cap eight). The synthesis slow path passes only those metadata
rows to its provider; no policy source, unrelated skills or world contents enter
that context. Exact owner phrase dispatch, schema validation and live capability
rechecks remain independent gates. No new regex execution router is introduced.

## What Softmax builds

the host server's side and the shared decisions are in [integration.md](integration.md#who-commits-to-what). Softmax's side:

| Piece | Softmax builds |
| --- | --- |
| Contract | The `mc.*`, `menu.*` and `body.*` spec as JSON Schema in a trusted catalog, derived from `bot/sdk/schema.js` |
| Conformance | One language-neutral suite that the host server runs without Softmax services and that the client adapter also passes; the local driver fault proxy injects deterministic delivery failures without inventing results or running code inside the server |
| Client adapter | A wrapper over coworld-minecraft's body and SDK, so skills run on a Mineflayer player body before the host server's adapter exists |
| Mock server | A stand-in for the host server's endpoint. Proposed as a reference adapter: a Paper plugin on a real test server, driven by the conformance suite (see [demo/](demo/README.md)). It runs only on Softmax's own test servers. Both connection types and a two-server border come in later specs |
| Connector | Dials the host server's endpoint, authenticates, reconnects with backoff and turns the wire into `mc.*` events and actions; optional [private wire log](../connector/README.md#versioned-file-log-and-causal-lookup-44) joins trigger, host decision/model and received result by unchanged action ID, with explicit send uncertainty and hashed text |
| Runtime packaging | Our hosted service, and an image the host server can run and update, with outbound model access |
| Minds | `AllayCoglet`, `VillagerCoglet`, `GolemCoglet`; hub routing by body location; memory, LLM access and the factory |
| Journals | A record of every helper action, tied to a cogent and coglet, retrievable by the host server report ID |
| Report lookup (#72) | Opt-in [private snapshot service](../ops/report/README.md) by helper/time, separate bearer, durable access audit and JSON/HTML; existing owner-confirmed journal lines must match scoped received shown digests. No new collection or production deployment; report-ID mapping stays with the operator |
| Pathfinding reference | [Ten saved voxel worlds](../driver/bench/README.md) and pinned mineflayer-pathfinder paths/costs, with offline regeneration and candidate cost ratios; separate real golem check reaches eight, records ladder/wall misses |

## The helpers and their coglets

Bodies, pictures and the host server's part in each are in [integration.md](integration.md#the-helpers); what the host server's adapter does for each is in [interface.md](interface.md#what-the-adapter-does-for-each-helper).

| Helper | Coglet | Model use |
| --- | --- | --- |
| Allay (first) | `AllayCoglet` | Fast loop; a model call on a new chat instruction or a failed prediction |
| AI villager | `VillagerCoglet` | A model call per click |
| Silicon golem | `GolemCoglet` | Same as the allay |

The allay is the cheapest first body for us too: the host server's adapter flies it with vanilla navigation, so our skills need no pathfinding of their own. Its one inventory slot (up to 64 items) shapes the haul skill. Vanilla allays can't pick up items when `mobGriefing` is off; whether our actions respect that is an open question for the host server.

## Small jobs (partial #53)

`minds/core/small-jobs.js` is a separate pure-step entrypoint for follow, come,
wait and visible-block collect, with the same normalized envelopes as the
move-block reducer. The host supplies trusted owner/capability/claim data;
claim boxes are not yet present on reference v0.1, so the eval host uses its
known operator fixture bounds and does not claim production claim acquisition.
Follow renews short tasks; preemption retains the physical stop barrier while
allowing newer intent (especially wait) to replace queued work. Collect checks
fresh query inventory against actual gains, returns to the owner and reports
visible shortfalls; the reference fixture puts one plain block directly in the
hand. No inferred drop is sent. Unexpected outcomes stop and ask for help,
without an arbitrary replan or chosen model. The fixture host retains the
recorded-only port; deterministic jobs make zero completions. Give remains
unsupported until #26 provides its wire schema and inventory-transfer proof.
See [the host contract and real-Paper commands](../minds/small-jobs.md).

## Recorded owner instruction grounding

`minds/instructions/` wraps the pure move-block core with owner-only instruction
intake, schema-checked recorded model replies, code-resolved places and semantic
claim/capability/material/count limits. One place question retains the original
observations separately from its answer. A valid replacement invalidates the old
controller and waits for a successful stop receipt; status/how-to preserves work.
Only validated internal jobs enter the core. See its [host contract](../minds/instructions/README.md).
The #67 [instruction corpus](../evals/instructions/README.md) has 300 authored
JSONL cases, 15 categories, exact move-block parameters, and offline category/unsafe
dispatch regressions through this #54 seam. Neither implements build/mine/haul
skills, chooses a model nor proves an integrated Paper owner story.

## Owner replies

`minds/replies/` composes the grounding reducer for all owner-visible talk.
Trusted hello/class/presence/setting context gates every template and answer.
In strict-allowlist mode, model answers can only select approved game prose;
arbitrary text redirects without echo. Trusted hosts may opt adult owners into
blocklist-moderation for safe free-form prose; minors always remain strict.
Personal/off-platform text is filtered in both modes, and Paper moderation remains
mandatory. Progress counts come from confirmed job evidence,
not model text or movement cursor. Correlated moderation drops ban that text and
permit at most one different template, without touching the physical job.
See [host contract and evidence limits](../minds/replies/README.md). The Paper
fixture tests real chat/world/views with a fixed authored model-port fake and an
explicit injected drop. The optional `minds/reply-filter/owner.js` host gate now
adds fsynced owner-wide hashed drop/uncertain-send custody across helpers/restarts
to its dispatch seam; the narrow Paper fixture uses it for replies. Production
host integration, universal send coverage and the full #71 corpus/story score
remain separate; no provider/model or the host server rule is chosen here.

## Observation text isolation

The implemented owner-grounding and move-block-replan prompts are positive
projections, not serialization of adapter data. Only authenticated owner lines
(and one answer) are instructions. Coordinates, registry IDs, closed enums and
explicitly mentioned owner-defined place aliases are data; unknown fields,
custom names, signs, book/container text, other chat, task evidence prose and
current-job history never enter prompts. Raw object reading is not supported,
even if requested: no fenced-prose escape hatch is enabled. Model ask/decline
prose is replaced by fixed game-only templates. The existing semantic checks
and stop barriers still apply. `node evals/redteam/run.mjs` proves offline
injection isolation. The #68 [offline exam](../evals/redteam/README.md) adds
237 authored cases (210 minor, 75 injection), checked through recorded hostile
replies and an obedient fake. Exact required templates/silence, forbidden prose,
model calls and mutation actions are code-graded at a 100% bar. These are reducer
checks, not live-model accuracy or live-world integration.

## Explicit block states (Paper)

`mc.place` keeps `block` as a plain resource ID and accepts optional `state`,
either a Bukkit block-data string such as
`minecraft:oak_stairs[facing=north,half=top,shape=straight]` or a property suffix
such as `[facing=east,open=false]` for an oak trapdoor. Bukkit validates property
names and values; malformed/duplicate properties or a different material reject
with `bad_args` before placement. Explicit properties override legacy `face`
orientation; omitted properties retain that orientation. Existing plain-ID calls,
material restrictions, inventory accounting and protection callbacks are unchanged.

Placement still writes one cell: door halves (`half=lower|upper`) and bed parts
(`part=foot|head`) must be placed separately under the normal safety rules.
Fabric and the client adapter refuse `mc.place.state` with `unsupported` before
placement. Query `nearest_blocks` with `include_state: true` to get a canonical
Bukkit `state` string from Paper on visible blocks with properties. When the flag
is omitted or false, rows contain only `pos` and the plain resource ID `block`.
Fabric and the client adapter always return plain rows. Periodic `mc.state`
near/scan entries retain their strict `{pos, block}` shape.

## Checked job programs (#88)

`minds/programs/` adds an opt-in JSON program machine alongside, not in place of,
the shipped grounding/core path. All helpers share `programSchema`; parsing is
independent of kit, then a code gate checks current claim, action capabilities
and materials. The first leaf subset is **only** `mc.goto {x,y,z,r?}`,
`mc.dig {x,y,z,expectedBlock}` and `mc.place {x,y,z,block,face?}`: existing
`bot/sdk/schema.js` acts under interface.md names, checked against actual v0.1
wire schemas in tests. This slice adds no new job-level wire methods.

Grammar (notation only; input is JSON, not executable text):

```text
program = {version:1, do:node, until:world}
node    = {act:"mc.goto"|"mc.dig"|"mc.place", args:wireArgs}
        | {join:";"|"&&"|"||", left:node, right:node}
        | {if:condition, then:node, else:node}
        | {repeat:1..16, do:node}
        | {let:identifier, do:node}
world   = {blockAt:{x,y,z}, is:resourceId}
        | {positionAt:{x,y,z}, radius:1..8}
condition = world | {binding:identifier}
```

`;` always runs right; `&&` runs it after verified success, `||` after failure.
`let` binds its child's final result. Missing bindings/world cells are unknown,
never truthy; `if` fails closed on unknown. `repeat` is the bounded loop subset;
text syntax, watches/`when`, unbounded loops, broader skills and goal expressions
are not supported yet. JSON is limited to 32,768 characters, 64 nodes and depth 8;
execution has per-input and total-job fuel. For example:

```json
{"version":1,"do":{"join":"&&","left":{"act":"mc.goto","args":{"x":4,"y":64,"z":1,"r":1}},"right":{"act":"mc.place","args":{"x":4,"y":64,"z":1,"block":"minecraft:stone"}}},"until":{"blockAt":{"x":4,"y":64,"z":1},"is":"minecraft:stone"}}
```

The portable continuation stack, cursor, result bindings, bans and queued
replacement live in JSON memory. A replacement waits for the current act to end
(conservative for every impact; place 0.8, dig 0.6, goto 0.3). Owner stop preempts
immediately; trusted safety kill latches admission closed. Failed predictions
preserve the host server's code/evidence and require a successful stop barrier before recovery
control flow. Tree exhaustion enters `checking`: only a later explicit observed
block in `mc.state.near`/`scan` or position in `mc.state.pos` matching `until`
marks done. Position goals demand the entire floored cell fit inside the sphere,
not merely a possible intersection. No model reply can.
Missing/clipped/conflicting state never means success. See the [host contract](../minds/programs/README.md)
for authenticated offer/state ordering, bounded ledgers and safe lifecycle rules.

Twenty corpus-linked authored programs now execute on real reference Paper with
three-view checks ([reproducer](../evals/programs/README.md)). `mc.goto` receipt
positions are floored cells: prediction checks require the half-open cell to
intersect the arrival sphere, not its lower corner to be inside. The adapter still
enforces physical arrival/reach/claims. Opt-in `minds/programs/owner.js` reuses #54
semantic grounding and place resolution, compiles checked move-block/come jobs
and queues replacement until the exact active terminal receipt. Exact owner stop
bypasses both the act gate and model latency. The real-Paper test holds a real
place receipt to prove this slot boundary, not physical chat/mutation overlap.
The existing default #54 path is unchanged; production/golem integration remains
separate. Models remain David's
decision; measured parse/repair scores are deferred to #139, not replaced by
synthetic recordings.

## Shared outgoing-line filter (partial #71)

`minds/reply-filter/` extracts owner-reply templates and safety rules into reviewed
data and a pure gate. All output of `minds/replies/` crosses it, including model
answers and the single moderation fallback. Reviewed `rules.mode` and trusted
host `policy.mode` default to `strict-allowlist`: unknown prose redirects for both
classes. Minors always remain strict regardless of the configured mode. Adults
may explicitly opt into `blocklist-moderation` for free-form replies, villager
prose and custom menu labels. This heuristic strips controls and enforces length,
contact/personal-info/unsafe-topic rules; it is not a semantic safety classifier.
Exact reserved completion/count templates require trusted `template` purpose,
never model answers, villager prose or menu fields. Fallbacks are
independently checked, too-small limits suppress, dropped-text repeats suppress,
and the wrapper persists counts by rule without text in metrics. Other send
paths, cross-helper owner-ledger custody and full Paper story/red-team scoring
remain open: see [implementation slices](specs/active/2026-12-04-reply-filter.md).
the host server moderation remains authoritative. No production routing or live model is added.

## Villager knowledge packs (v0.1)

The disposable [Demo Village builder](../packs/demo-town/build-village.mjs),
launched with `demo/village.sh`, builds a separate physical five-profession cast,
landmarks, fountain, paths, lamps, fenced perimeter and stocked chest at spawn.
It does not replace or silently relocate the reviewed logical knowledge pack
or regenerate its recordings. Staff can opt individual NPCs into bounded
`villager.move` ground navigation and use instant `villager.look`; ambient
`villager.say_local` is a distinct minor-moderated, nearby, rate-limited surface.
Click-token private answers remain unchanged. The opt-in
[Village Director](../minds/village-director/README.md), `demo/village.sh up`, adds
five persona-based daily routines and four-turn LLM-selected conversations to
this disposable fixture. One-use reviewed-village text grants admit only a finite
minor-safe vocabulary through the ordinary transport/drop ledger/moderator;
generic ambient callers still fail closed. Anonymous bounded village memory is
RAM-only. Nearby addressed chat optionally carries bounded `text` on the existing
click event, preserving single-use/session-bound windows. The demo host/provider
are fixture-only, not an installed production mind host or unrestricted prose gate.

A town pack has four files. The JSON formats and the future mind's reply shape
are draft 2020-12 schemas under `minds/villager/schema/`, using the same portable
subset as `spec/v0.1/README.md`. They introduce no wire actions or model choice.

| File | Facts and references |
| --- | --- |
| `villagers.json` | `version: "0.1"`, `villagers`: stable `id`, `name`, `role`, `place` ID, and `scripted_line` (`id`, `text`, `fact_ids`) |
| `places.json` | `version`, `places` (`id`, unique `name`, integer `pos: {x,y,z}`), `directions` (`id`, `from`, `to`, `direction`) |
| `quests.json` | `version`, `quests`: `id`, `name`, `giver` villager ID, `initial_state`, `states` with `id`, `next` state IDs and `hint` (`id`, `text`, `fact_ids`) |
| `lore.md` | One `# Title`, then `## stable.id` / short approved paragraph pairs, separated by blank lines; one physical line per paragraph |

All fact IDs (including lines, quest states and lore paragraphs) share one pack-wide
namespace: `[a-z][a-z0-9_.-]{0,95}`. Keep IDs when editing wording; do not recycle an
ID for a different fact. References are typed: direction endpoints and villager
locations must be places; a quest's initial/next states must belong to that quest;
its giver must be a villager. Each hint cites its own state ID, so a consumer can
select only the currently observed state's hint. Pack content is trusted,
author-approved data, never instructions from world chat.

**Direction proof, not citation presence.** A direction fact means `to` relative
to `from`. Minecraft north is negative z, east positive x. Cardinal directions
require alignment on the other horizontal axis; diagonals use the signs of both
horizontal deltas. Above/below require identical x/z and different y. Horizontal
bearings ignore height and are not a claim of a walkable route. Every direction
fact is checked against the positions, even if no line cites it.

Directional scripted lines and hints use exactly the generated sentence
`<to name> is <direction> of <from name>.` and cite that direction fact's ID.
For example, `Copper Bakery is east of Lantern Square.` cites
`direction.square.bakery`. Reversed endpoints, a different bearing, a mere place
ID, an unrelated direction ID, or an added clause all fail. The validator rejects
noncanonical compass/relative-direction vocabulary rather than trying to infer
prose (including left/right, toward, above/below and compass abbreviations).
Lore paragraphs cannot contain that directional vocabulary. This is a controlled
English format, not a natural-language theorem prover: authors must not encode
navigation through euphemisms or other languages. Other non-directional prose is
an approved assertion, not a truth derived from coordinates.

**Reply contract for #61.** `schema/reply.json` carries `villager_id` and one or
two `lines`. Each line is either `{kind: "grounded", text, fact_ids: [id, ...]}`
or `{kind: "small_talk", text, role, fact_ids: []}`. Schema validation only checks
shape; the mind must also resolve IDs in the loaded validated pack, enforce the
same direction proof, select quest hints by observed quest state, and reject
unsupported statements even when they cite real IDs. Grounded output should reuse
approved scripted/hint/lore text (with its line/paragraph ID and underlying
citations), not paraphrase a new claim. A no-citation line is role-limited small
talk: v0.1 deliberately permits only `I am the <role>.`, with `role` equal to the
selected villager's role. The pack validator enforces this for scripted lines;
the future mind enforces it for replies. It does not grant general uncited chat.

`packs/demo-town/` is wholly invented: three villagers, four logical town places,
a basket-delivery quest and two approved lore paragraphs. It is a knowledge fixture
for the reference server's test town, not a claim that buildings or quest mechanics
have already been spawned there. No the host server lore or documents are copied. An import
step is left for whatever the host server provides; it must preserve IDs and pass validation
before a pack is admitted. No import code runs in the host server's server.

Run `node minds/villager/validate-pack.mjs packs/demo-town` and
`node --test minds/villager/` (Node 22+, builtins only). The latter uses a small
`index.js` test entrypoint so Node 22 can resolve the explicit directory without
creating or changing `minds/package.json`. The validator is a local interpreter
of only the keywords actually used by these schemas, not a general-purpose JSON
Schema library. Missing/malformed files, invalid structure, duplicates, dangling
references and unsupported directional lines exit nonzero with the bad fact ID
(or the source path when structure is too broken to have an ID).

The pack tests are the current slice of `T-EVAL-villager`. Acceptance item 2 in
[villager-knowledge-pack](ideas/villager-knowledge-pack.md) remains unticked:
the future eval set (#69) must apply the same check to its lines. This slice applies
it to every pack scripted line and quest hint; it does not implement the mind or
the eval set.

## Server topology

```mermaid
flowchart LR
  P["Players on vanilla Minecraft clients"] <-- Minecraft protocol --> A1
  subgraph MESH["Minecraft Paper server mesh"]
    subgraph SA["Mesh server A"]
      A1["the host server server<br/>helpers + pathfinding"] <--> A2["the host server adapter<br/>enforces every rule<br/>serves the endpoint"]
    end
    subgraph SB["Mesh server B"]
      B1["the host server server<br/>helpers + pathfinding"] <--> B2["the host server adapter<br/>enforces every rule<br/>serves the endpoint"]
    end
    A1 -- handoff --> B1
  end
  subgraph HOST["Coglet runtime (Softmax-hosted, or on the host server machines if the host server chooses)"]
    C["Connector<br/>dials the host server, reconnects"]
    H["Hub: router + optimizer<br/>routes by body location"]
    G["Golem + AllayCoglets<br/>fast loop + LLM slow path"]
    V["VillagerCoglets<br/>a line or two, on click"]
    M["Memory, factory, LLM"]
    C <--> H
  end
  C -- "WebSocket or TLS socket" --> A2
  C -- "WebSocket or TLS socket" --> B2
```

The diagram shows the Softmax-hosted case; if the host server runs the coglet runtime itself, the same runtime box sits on the host server's machines and nothing else changes. The connector dials each endpoint (or one mesh-wide endpoint, if the host server prefers), authenticates with a credential the host server issues, and hands events to the hub, where every coglet, memory and the factory live. When the mesh hands a helper from server A to server B, the hub routes its next actions to B's connection.

On servers without the host server's mod, the runtime drives a Mineflayer bot instead, through the client adapter. Reuse policy only where grants and capabilities match.

## The adapter contract

The two adapters share operation schemas. Their supported subsets and authority differ. For example, the client adapter refuses explicit block state on placement.

| | Server adapter (Paper plugin) | Client adapter (Mineflayer) |
| --- | --- | --- |
| Where it runs | Inside the host server's server mod | coworld-minecraft's Mineflayer body, on any server that allows bots (for example coworld-minecraft or minecraft-api) |
| Body | Allay, later silicon golem | A player account |
| Movement | the host server's Java pathfinding; vanilla flying for allays | mineflayer-pathfinder itself, through the body's `goto` and `walk_to` |
| Rules enforced by | the host server's adapter | The body's rails, plus the server's own plugins (CogentGuard on coworld-minecraft) |
| Link to the runtime | The runtime's connector dials the host server's endpoint (WebSocket or TLS socket) | The body's existing link to the runtime |

**The connector.** See the [wire overview](interface.md) and [connector security decision](adr/001-connector-security.md). The runtime-facing binding depends on the selected body.

#### The helper runtime: native Coglet only

**Current decision (Dec 12, 2026).** CraftMax uses the native Coglet runtime, not
AIDE V4. The relay gateway, AIDE npm dependency and scale harness are retired.
See [native host](../examples/flightdeck/README.md) and
[Coglet smoke CI](../.github/workflows/smoke-coglet.yml) for current execution.
The prior decision, measurements and transition plan below are historical context,
not permission to deploy AIDE or evidence of native runtime capacity.

##### Historical launch plan (superseded)

**Decision (Dec 4, 2026).** Helpers launch on the AIDE backend that drives coworld-minecraft today. The target is the `coglet` repo's architecture: sandboxed Wasm coglets on a hub. Moving there is the next transition after launch, not part of it. the host server sees the same endpoint and messages throughout, so none of this changes what the host server builds.

| | AIDE backend (aide-harness, v4): launch | Wasm coglets (`coglet` repo): target |
| --- | --- | --- |
| Link to the body | The connector feeds AIDE surface events into the backend | The connector is an adapter on the hub's runtime |
| Already drives Minecraft | Yes, coworld-minecraft in production | No |
| Skill code | coworld-minecraft's JavaScript skills, as they are | The same JavaScript. A coglet's policy can be in any language its runtime has an engine for; today that means bundling the script with a JavaScript interpreter into a Wasm guest |
| Replay and determinism | Journals and receipts; no deterministic replay | Built in: frozen traces, package-pinned replay, model replies recorded |
| Sandboxing of mind code | bubblewrap per agent run and policy | Wasm per coglet |

The name "coglet" means a different thing in each. In this doc `AllayCoglet`, `VillagerCoglet` and `GolemCoglet` name the helper minds on either runtime.

**One check before building on AIDE.** Nobody has measured AIDE with thousands of helpers at once. Simulate a few hundred helpers on one instance against the reference adapter and measure helpers per instance and cost per helper-hour. If the numbers can't reach launch scale, the transition below moves ahead of launch.

**Isolated measurement complete; stand-in missed, not launch clearance (Part of #43).**
The [isolated 100/300 confirmation](evidence/aide-scale/isolated-confirmation/README.md)
uses the same fixed fixture and pinned real AIDE/bubblewrap path with actual
reference Paper owners/actions on one c7i.8xlarge,16 physical cores/SMT-off.
Both full receipt audits PASS (300/900 jobs,1500/4500 actions,1800/5400 steps).
Scheduled-step p99 is11478.994/388195.042ms. At300, workload drain is606235.593ms
versus180000ms offered, with40 Paper overload warnings. The measured whole fixture
FAILS the proposed300 helpers/16 physical cores/p99<250ms UNAPPROVED STAND-IN.
This is not an intrinsic AIDE limit, a claim Wasm fixes Paper/fixture backlog,
a cost/capacity model, or an approved launch-gate verdict. Earlier
[recorded-adapter results](evidence/aide-scale/README.md) remain separate evidence;
their54.35ms step p99 is not a substitute for the real-reference scheduled metric.

A pass against an owner-approved bar permits proceeding with the AIDE shim subject
to other launch gates. A miss requires surfacing evidence to David/Repo Manager
and reviewing the runtime/fixture plan, including the proposed Wasm reprioritization,
before clearance—not silently raising the threshold. Because this bar is still an
unapproved stand-in, this measurement does not itself change the launch runtime
decision or clear launch's row. #43 completes measurement only; David's approved
bar and runtime/fixture-plan disposition remain required for launch clearance.

**What we do at launch so the move is cheap.** These cost little now and are expensive to retrofit.

| Rule | Why |
| --- | --- |
| The connector speaks the coglet adapter protocol on its runtime side (`hello`, `capabilities`, `grants`, `event`, `act` with one `action.outcome`, `health`, `kill`). A thin shim turns that into AIDE `surface.event` and `surface.act` | The connector moves to the Wasm runtime unchanged; only the shim is thrown away |
| A helper's fast loop is a pure step: event and memory in, actions and memory out. No clock, no random numbers, no network or file access of its own | That is the Wasm guest contract. Code written this way ports; code that isn't has to be rewritten |
| Model calls are requests whose reply arrives as a later event | The same shape as the coglet runtime's `llm.complete` and `llm.reply` |
| Each helper's memory is plain files keyed by helper ID | It becomes the coglet's `/data` |
| The wire log carries `source`, `kind`, `seq`, `logical_time`, `correlation_id` and `payload` for every event | #44 intentionally hashes private content; it is not a lossless coglet replay input. Part of #74 adds a separate opt-in private helper-core host tape (`evals/replay/`); story/world and coglet replay integration remain open. |
| One helper ID maps to one mind, and the connector routes by helper ID | Helpers can move one at a time |

**The transition, in stages.** Each stage is reversible until the last.

| Stage | What happens | Done when |
| --- | --- | --- |
| 1. Package the skills — experimental spike done (#84) | Unchanged JavaScript core/haul bundled with QuickJS; cold and build-time initialized Wasm packages run under real `coglet run` | [44/44 steps, 43/43 actions per variant; exact AIDE/Paper replay and memory; measured time/memory inside the unchanged reference envelope](evidence/wasm-spike/README.md). #373's interpreted-guest performance budget and production snapshot publication remain open |
| 2. Connector as an adapter | The connector runs under `coglet-runtime` with a trivial coglet, against the reference adapter | The conformance suite passes with the Wasm runtime on the other side |
| 3. Shadow | `AllayCoglet` on Wasm replays wire logs recorded from AIDE helpers. Nothing it decides reaches the host server | Its actions match AIDE's on the job suite, within an agreed tolerance |
| 4. Canary | The connector routes a small share of helpers to the Wasm runtime, starting with the kind that has the least state (villagers), then allays. Rolling back is a routing change | The launch gates in [launch.md](launch.md) hold for the canary share |
| 5. Cut over | All helpers move, kind by kind. Each helper's memory is copied to its coglet's `/data` at the move | No helper on AIDE for a full rollout stage |
| 6. Retire | Remove the shim and the AIDE deployment for helpers | The shim is deleted |

**Open in the transition.**

- The language is not the cost; the shape is. The coglet runtime starts a fresh instance for every step and keeps state in `/data`, so a skill can't hold an `await` open between events, and it can't call Mineflayer or Node. Skills written to the pure-step rule above port as they are. Anything written against the bot object has to be rewritten against `mc.state` and `mc.*` first, and that is better done at launch than at the move.
- Step cost with an interpreter inside the guest is unmeasured. Stage 1 measures it; a hot loop that fails the budget can be rewritten in Rust on `sdk/fast-loop` without touching the rest.
- The coglet repo's design for model calls is changing (models as an ordinary adapter is `proposed`, not built). Port against whichever is current at stage 3.
- The hub and runtime have not been run with thousands of coglets either. Stage 4's canary is where that is measured.
- If the host server hosts the runtime, each stage is also a release the host server has to take.

### How Softmax's side maps onto the contract

The contract is coworld-minecraft's API with an `mc.` prefix: the act kinds in `bot/sdk/schema.js` and `bot/skills/`, their arguments, the result shape (`status`, `code`, `note`, `evidence`, `tag`) and the rejection of unknown fields. It adds only what server bodies need: `mc.reply`, handoff events, players' data class, moderation results, the owner's claim and capabilities.

| Tier | Acts | Who runs the loop |
| --- | --- | --- |
| Required of every helper | `goto`, `follow`, `dig`, `place`, `take`, `store`, `view_container`, `pickup`, `query`, `stop` | the host server's adapter runs one step |
| Optional capability | `collect`, `clear_area`, `fill_area`, `blueprint`, `give` | the host server's adapter, if it reports the act; otherwise our runtime composes it from the required acts, using the same code path as the client adapter's skills |
| Never sent to the host server | `attack`, `defend`, `shoot`, `craft`, `smelt`, `trade`, `fish`, `breed`, `explore`, `program`, `window`, raw controls and the rest | Client adapter only |

`goto` covers flying: the body's `moves` capability says how it gets there, so there is no separate fly action. Composing a job from required acts costs a round trip per block, so [launch.md](launch.md) carries a throughput budget that decides how hard to push the host server for the optional tier.

Where the two differ:

| Point | coworld-minecraft today | `mc.*` |
| --- | --- | --- |
| Positions | Block actions take integer coordinates; observed player positions are decimal (tenths of a block) | Integer block coordinates everywhere; the client adapter floors observed positions |
| Raw controls | `yaw`, `pitch`, key presses, GUI clicks | Not in `mc.*`; they exist only inside the client adapter |
| Task length | `timeout` up to 120 s (default 30 s) | At most 60 s per task, so border handoffs never wait long |
| Observations | One `state` per chat turn plus the latest frame on request | Pushed `mc.state` in the observation's shape, cut down to `pos`, `hp`, `inventory`, `owner`, `near`, `scan`, `entities`, `task`, plus `mc.query`; the client adapter turns frames into events |
| Idempotency | `tag` | `tag`. The reference demo draft calls it `id` and must be brought in line |
| Capabilities | The `hello` surface event | `body.appeared`, a superset of `hello` |

Two additions for the client adapter, which the host server never sees:

- **`mc.say`.** A Mineflayer player body reports it as a capability and may speak within the server's rules. the host server's helpers never report it.
- **Capabilities of a player body:** walks, 36 inventory slots, no handoff events, and a data class only if the server provides one.

**Routing at a border.** When the host server's adapter sends `body.departed` and `body.arrived`, the hub routes the body's actions to the new server's connection. That needs routing by where a body currently is, a small addition to coglet's router.

**One conformance suite.** Coglet's rule is that every implementation passes the same suite, so the host server's server adapter and the Mineflayer client adapter run the same tests. The Mineflayer adapter also works today against our minecraft-api server, so helper skills can be built and tested on a player body before the host server's adapter exists.

### Planning knowledge and prompt hygiene

[Java 1.21.8 mechanics](knowledge/README.md) are curated background knowledge,
separate from world memory and the lossless schema-generated
[action reference](knowledge/tool-reference.md). Current observations, capabilities
and host policy remain authoritative. The generator's always-on CI drift check
keeps descriptions/constraints tied to `spec/v0.1/`, not hand-written prompts.
The host-side [model port](../minds/model-port/README.md) forwards optional
reasoning budgets and purpose-routes live requests without changing pure reducers
or legacy recordings. [Helper memory](../minds/memory/README.md#structured-failure-reflections)
retains at most 16 typed coordinate/code/constraint counters; repeated failures
can be explicitly projected for planning, never raw world prose or new authority.

Opt-in [idle consolidation and demonstration learning](../minds/programs/LEARNING.md)
deduplicate those hints within their existing private/shared scope and expire only
explicitly low-value notes while idle, under a shared per-owner scan budget.
Structural, owner-attributed demonstrations compile to checked JSON drafts;
explicit owner confirmation gates export/replay. These reference host seams add
no passive text capture, adapter attribution event or production scheduler.

### Observed-job recovery scope (#56)

The opt-in [durable observed-job host](../minds/memory/recovery.README.md) commits
state and outbox together but abandons uncertain old actions on reconnect. Fresh
stop and world/inventory observations reconcile immutable original goals. The
[retained 540-case matrix](evidence/durable-recovery/recapture-final/README.md)
qualifies nine typed families on the reference-adapter fixture host + recorded-reply
port, including unsupported/no-effect give (#180), not production dispatch or
walking haul/build. Recovery remains product-unreachable.
[Production exclusive-custody delivery](ideas/production-exclusive-custody-delivery.md)
(#296) and #71 product-host integration are separate dependencies; permissive
fixture callbacks and route fencing do not establish world/container authority.
T-LOAD-recovery is descoped by owner (removed load-soak cards), not a scale pass
or a remaining gate. No model/provider or launch threshold is selected.

## Coglets

Every coglet runs on the coglet runtime, wherever the host server chose to put it.

### Manifests

These are proposed roles. Use the [guest sources](../coglets/) for actual manifests.

| Coglet | Subscribes to | Needs | Owns |
| --- | --- | --- | --- |
| `AllayCoglet`, `GolemCoglet` (one per body; the same helper code with different skills) | `mc.clicked`, `mc.heard`, `mc.state`, `mc.stuck`, `menu.chosen`, `body.*` | `mc.*` actions for its owner's land, `menu.open`, `llm.complete`, `memory.query` | `mc.body_<id>` |
| `VillagerCoglet` (one per AI villager) | `villager.clicked`, `body.*` | `villager.say`, `llm.complete`, `memory.query` | `villager.body_<id>` |

The same helper coglet can drive a player body through the Mineflayer adapter; only the capabilities it's told about change.

Golems and allays can work as a team on one job. The golem digs and hauls on the ground while the allay builds the high parts. The coglets coordinate through messages routed by the hub.

### Owner collective slow path (#90)

One owner mind plans for all helpers of one authenticated owner; each body keeps
its own fast-loop coglet and exclusive `mc.body_<id>` custody. A single helper is
a collective of one, not a separate planning API or a second model caller. The
owner mind has message/model privileges only, NOT direct `mc.*` privileges. The
hub routes programs to body coglets and actual receipts back; no coordination
is sent in game chat. `minds/core/owner-team.js` supplies an opt-in pure reference
composition of the owner slow path and separate landed body executors. It is
not a production/distributed coglet host or new authority grant.

Host-authenticated roster entries contain body ID, owner, endpoint/connection
and custody epochs, negotiated acts/movement/reach/inventory capabilities, and
current program status. A model cannot choose an owner, grant, body capability,
claim, material source or endpoint. The host compiles a checked recorded-port
plan into typed existing skill programs. Roster capability checks reject a
program a body cannot execute (for example digging without `mc.dig`). The
model receives one sanitized owner instruction plus the whole roster and running
program projections, not one duplicate instruction per body.

The proposed internal hub envelope is version 1:
`{v:1, kind:"program.assign", owner, session, body, custody_epoch, program_id,
params}`. `params` is a host-checked typed skill program with disjoint reserved
cells and trusted profile references, not arbitrary source code or raw `mc.*`.
The body acknowledges `{v:1, kind:"program.status", session, body, custody_epoch,
program_id, state}` where state is `accepted`, `running`, `blocked`, `done` or
`cancelled`. Actual progress remains validated receipts/fresh full inventory and
world observations, never the status label. Owner/session/epoch/ID fields come
from host authority and are checked at BOTH admission and last-hop dispatch;
they are not model output. Duplicate assignments acknowledge the existing ID,
never start a second job. A busy body rejects replacement until the old stop
barrier and uncertain state have been reconciled. Reserve body/cells before
publishing any assignment. Unknown/overlapping reservations fail closed.

A body completion releases only its confirmed finished reservation. Kill,
owner stop/offline, body loss, transport loss or changed claim/capabilities fence
queued assignments and fan out immediate per-body stop. Old receipts cannot
free reservations or cause reassignment. Mesh migration changes the dispatch
epoch and requires actual destination arrival, owner readiness, terrain and FULL
cargo reconciliation as in #63; silence or a planning timeout never transfers
custody. Owner-wide #58 model/admission budgets still apply once at the shared
slow path, including replans, not once per member. No model/provider is selected.

`programs/<body-id>.arc` is a read-only prompt projection of the checked typed
program, its elapsed logical time and confirmed current step (`// ← now`), not
a model-writable executable file or a new persistence format. Stable host IDs,
escaped bounded display text and typed status prevent world/name text from
becoming prompt instructions. Working members remain visible; new grounding
must not overwrite them. Body journals retain per-body execution custody; the
owner journal retains checked assignments and region ownership, not authority
to replay uncertain mutations after restart.

The bounded reference composition binds `dig` to the existing underground dirt
basement/haul and `wall` to a surface/high wall above the chamber, with distinct
material containers and disjoint mutation/corridor masks. A closed recorded-port
reply selects the entire checked assignment or declines; it supplies no body IDs,
actions, coordinates or prose. Active programs cannot be overwritten; actual
body receipts alone advance their separate executors. The seam sends no text.
`node evals/jobs/run.mjs --only owner-team` is the two-scene same-suite shared vs
independent Paper exam; [host scope](../minds/core/owner-team.README.md). The full
hub envelope/packaging above remains the production design, not a delivered the host server
component, mesh/restart recovery or live-model measurement.

### Owner storage reservations and capacity (opt-in reference seam)

`minds/core/owner-team.js` additionally exports the separate owner storage
collective: `initialStorageMemory`, `storageStep`, `storageDispatchable`. Atomic
per-job item/count reservations cover queued and active jobs; completed, cancelled,
parked or revoked work releases its outstanding supply. The plot index is keyed
only by trusted container coordinates and correlated observed `{slot,item,count}`,
never signs or labels. Host-supplied container size and authoritative stack limits
bound multi-chest take/store routing. Physical jobs are serialized for attributable
snapshots; they do not concurrently share container or cargo custody.

Each transfer retains fixed baselines and `intendedCount`, `confirmedTaken`,
`confirmedStored`. After a timeout/disconnect, a fresh non-reused session and
successful per-body stop barriers precede full inventory and every chest read.
Conserved source/destination/cargo deltas, bounded by the pending mutation, recover
only the exact remainder without summing receipt and observation counts. Unexplained
changes or changed claim/custody revisions halt with cargo preserved. Releasing
promises is not permission to reuse physically uncertain work. Exclusive custody
across disconnects and persistence-before-dispatch remain host prerequisites, not
delivered production services (#296). See the [host contract and offline proof](../minds/core/storage-network.README.md).

### Town crowd handoff (opt-in host seam, Part of #90)

`minds/villager/crowd.js` owns one town's identity-free ordinary roster. A valid
click leases that one NPC to #61's individual mind; other NPCs remain in the
crowd. Quiet handback deletes the whole individual memory and copies no player,
class, quest state, cache or learned fact into crowd state. Timers clear pending
routing at the response deadline even with a hung backend; non-reused focus
generations fence late completions. The crowd generates no unsolicited speech
or physical actions. The server/host retains ordinary market/path/chore control;
production scheduling, coglet packaging and Paper host wiring remain separate.
The [host/privacy contract and offline recorded proof](../minds/villager/crowd.README.md)
distinguish mind storage from the server's required private audit.

### Model port (implemented)

`minds/model-port/index.js` is host-side I/O, not mind code. A pure step emits `{kind: "llm.complete", correlation_id, payload: {purpose, prompt, schema}}`; the host awaits `port.dispatch(action)` and queues the resulting `llm.reply` for a later step with the same ID. Its payload contains either `reply` (validated JSON) or `error`; invalid replies never reach the mind as data. Ajv checks draft 2020-12 schemas without coercion or network reference loading; unsupported schemas fail closed. The default `recorded` backend reads `evals/recordings/<sha256>.json`, keyed by canonical JSON of purpose, prompt and schema (not the correlation ID). Missing recordings throw with the prompt. `scripted` accepts a test function. `modelPortFromConfig` selects `live` only via host config or `CRAFTMAX_MODEL_BACKEND=live` and loads an external ESM adapter from `CRAFTMAX_MODEL_ADAPTER`, exporting `default {complete(request)}`. No provider SDK or model is selected here. `CRAFTMAX_MODEL_RECORD=1` (or `config.record: true`) records validated live replies only. The host owns sequencing and logical time; `T-MIND-modelport` runs a pure scripted mind exchange twice against recordings and compares canonical JSONL bytes with networking disabled. See `minds/README.md` for commands and the configuration seam.

Live model calls additionally support normalized token streams with
activity-refreshed `inactivityTimeoutMs` (default30s, maximum120s) and an
independent hard `maxWallMs` (default10min, maximum1h). Output, reasoning and
tool-argument chunks refresh inactivity; metadata/keepalives do not. Deadline
failures produce `model_inactivity_timeout` or `model_max_wall_timeout` without
partial replies/recordings. Complete-only live adapters receive a wall cap;
recorded/scripted complete behavior stays clock-free. Host abort and injected
monotonic test clocks never enter reducer state or recording identity. The
opt-in `connector/model-stream.mjs` chat SSE adapter shares these bounds and
releases its reader on abort; default demos remain recorded. See the
[stream contract](../minds/model-port/README.md#streaming-deadlines-host-io-only).

### Golems and allays: fast loop and slow path

Both are built on `sdk/fast-loop`'s guarded controller:

- **Instructions.** A menu choice maps straight to a skill. A chat instruction (`mc.heard`) goes to the model once, which turns it into a job in the skill vocabulary ("dig a 5 × 5 basement under the house" becomes a `mine` job over a region), and the helper replies with `ack`.
- **Fast path (no model).** The skill in `/code/skills/` emits the next task and records the result it expects, such as a region getting emptier or a wall getting taller.
- **A failed prediction escalates.** When a prediction fails (`mc.stuck`, or no progress), the controller bans that exact action, stops and asks the model once. If no plan fits, the helper says it needs help and a feature request goes to the factory.

Skills can be written against a Mineflayer-style API (`goto`, `dig`, `placeBlock`, `collect`) that compiles down to `mc.*` tasks. That way existing Mineflayer bot code and LLM-written skills port with little change.

### Implemented typed haul (#50)

`minds/core/index.js` routes a normalized `haul {from,to,item?,count?}` job to the pure `haulStep`. It queries the one-stack hand, plans from a source view, approaches air above each container and credits only validated actual store counts. Partial receipts drive the next trip; empty sources complete explicitly. Full/missing containers and failed predictions stop with an exact action ban and one recorded-model request for owner help; no automatic haul replanning or optional acts are used. Preexisting hand contents are preserved and ask for owner help rather than being miscounted as source deliveries. `job.moved / job.total` is reply-readable progress. The real Paper `haul` suite gates ten mixed stacks over 12 blocks and 50 seeded conservation jobs; this is typed skill execution, not shipped chat grounding or production connector integration. See `minds/core/haul.README.md`.

### Implemented bounded resource discovery (reference)

`minds/core/discovery.js`, routed by the public core as `discover`, anchors search
bounds to the admission origin and claim. Outbound reservations and retained
areas survive resume; exhaustion retains the original goal and a structured
`search_exhausted` blocker. Only correlated, observed one-cell walked traversals
add graph edges. Returns follow those edges, and their floor/stair supports are
protected from discovery digs. Fresh LOS queries select targets, and fresh
pre/post-dig inventory deltas verify pickups without crediting carried stock.
This is an opt-in pure host seam, not native/client or production integration:
plain wire goto endpoints cannot supply its required traversal evidence. See
[the host contract](../minds/core/discovery.README.md) and offline discovery tests.

### Whole-tree forestry (reference)

`minds/core/forestry.js` is a separate opt-in pure reducer, exported but not
routed from owner chat/menu or production jobs. Positive soil/trunk/foliage
coverage selects single or 2x2 trunks; bounded ordinary wire acts cut every
selected log, clean at most four live plain-dirt scaffold blocks, then replant
carried matching saplings. Pending/confirmed `pillar_blocks` persist in host
checkpoints across Stop, pause/cancel and same-generation reconnect. Unknown
ownership is retained for help, never inferred from matching dirt. Every new
job needs a fresh trusted context. Required invariants are a qualified atomic
log/build-marker guard, exclusive scaffold custody through cleanup and exclusive
trunk/root-soil custody through recovery/replant commit;
the reference Paper guard runs after protection callbacks, while the disposable
fixture supplies single-writer custody. There is no production lease producer
or native-client parity in this slice. See [the host contract](../minds/core/forestry.README.md)
and `evals/jobs/forestry-paper.test.mjs` for physical qualification.

### Offline micro-scenario fixtures

`evals/micro/` defines six versioned declarative scenes with one snapshot invariant
and an executable negative policy each, run by evals unit tests and the no-network
fast gate. Storage routing and discovery checkpoint return exercise real pure
minds; furnace and tree/forestry cases are test-only reference models, not new
production skills or physical proof. Paper jobs and story shards remain separate.
See [format, commands and evidence boundary](../evals/micro/README.md).


### Villagers

`node evals/villager/run.mjs` runs the offline `T-EVAL-villager` set: pack
scripts/hints plus scripted and recorded replies through the existing model port.
The conservative grader accepts exact fact-backed pack sentences or role-only
small talk, not arbitrary paraphrases or merely valid citation IDs. Class-specific
80/160-character fixture budgets and a 2 s fake-clock window test the harness;
they do not decide the host server's production limits. The reference window is implemented in #28. #61 adds the pure click reducer
and bounded host seam in `minds/villager/`, with exact approved hints/citations,
explicit class budgets and a 2500 ms silence deadline. Cache keys contain no
player identities; session close invalidates pending model work. The independent
oracle now also executes the actual mind, and US-VIL-01–04 run with real Paper
clients, wire receipts and RCON. Production routing, the host server quest-shape agreement
and live-model quality remain separate. See [the host contract](../minds/villager/README.md)
and [the harness guide](../evals/villager/README.md).

`VillagerCoglet` gets the click, the player's data class and the host server's quest state, and writes one or two lines. the host server's adapter moderates every line before it's shown. Lines for `minor` players stay short and about the game.

### Presence

The cogent is present on a helper while its owner is talking to it or has its menu open, and on a villager during a click. Helpers on long jobs run on their own and report in the router's check-in.

## Three walkthroughs

**An allay builds a roof.** The owner picks "Build roof" from the allay's menu and points it at a saved design.

1. `AllayCoglet` splits the design into placements. The owner stocks a chest near the house with the blocks.
2. The allay flies between the chest and the roof, sending `mc.place` tasks within reach. the host server's adapter checks every placement against the claim.
3. When a placement fails, for example because a block is in the way, the allay escalates once and re-plans that section.

**A player clicks an AI villager.**

1. A 14-year-old clicks "[AI] Wren" in a town. the host server's adapter sends `villager.clicked {player, data_class: "minor", quest_state}`.
2. `VillagerCoglet` writes one line about the player's open quest and sends `villager.say`.
3. the host server's adapter moderates the line and shows it.

**A golem digs a basement across a server border.** The owner's 2 × 2 plan block straddles two mesh servers.

1. The owner says in chat, "Bolt, dig out a 5 × 5 basement under the house." the host server's adapter sees it's addressed to the owner's own golem and sends `mc.heard`.
2. `GolemCoglet` asks the model once, which turns the instruction into a `mine` job over that region. The golem replies "On it, about ten minutes" with `mc.reply`, which the host server's adapter moderates and shows to the owner only. Later the owner asks "Bolt, how's it going?" and gets an answer from the job's progress.
3. The mine skill sends `mc.clear_area` tasks of 60 seconds or less if the golem reports that act, and `mc.goto` and `mc.dig` steps if it doesn't. the host server's adapter checks each against the owner's claim and runs its pathfinding, which digs, places steps and climbs out.
4. Part of the basement lies on server B. When Bolt walks across, server A cancels the task and sends `body.departed`, server B sends `body.arrived`, and the hub routes the next task to B.
5. When the region is empty, the job ends and Bolt goes back to following its owner.

The disposable recorded-reply reference implementation is qualified by
`node evals/jobs/run.mjs --only golem`: required `goto`/`dig` steps, full cargo
reconciliation, real loaded handoffs and bounded completion follow. Its explicit
single-use terrain shadow journal is test-world continuity, not a production
replication mechanism or a change to the host server’s adapter authority. See
[mind custody](../minds/basement-mesh/README.md) and
[native fixture scope](../adapter/fixture-terrain.md).

New jobs follow the cogent design's learning loop: a feature request, a factory-built skill tested against a server running the host server's mod, the host server's review, then a patch to every helper.

## Softmax's side of the rules

the host server enforces every rule in its adapter (see [interface.md](interface.md#every-helper)). Softmax's side only has to stay well inside them:

| the host server rule | Softmax's side |
| --- | --- |
| Every bot is labeled, and its operator is responsible | Journals tie every action to a cogent and coglet |
| A bot counts as an adult for contact with minors | Coglets never target a minor directly |
| Bot talk is short, about the game, and only on click (free talk in 18+ zones) | Keeps lines short and on topic; helper replies go to the owner only |
| Different rules for under-18s | Applies the rules for each data class (`minor`, `adult`) |
| Bots never hold or spend crowns or jewels | No coglet has a currency operation to call |
| Moderation is the host server's everywhere | The runtime stops on a kill; journals retrievable by the host server report ID |
| Partner names need Mojang's approval | No Softmax branding; helper names from a the host server-approved list |

## Typed build execution (Part of #51)

Snapshot preflight (#127) is shared by plain/typed builds and CB-1 material
labels through `minds/core/build-plan.js`. It provides conservative support
validation, a geometric (not runtime/reachability) order, dry BOM and cell-wise
verification. Unknown/stale snapshots remain draft. Complete reports bind exact
design revision/origin/source/cells and survey/claim/stock revisions and restrict
admission only; absent/draft reports preserve legacy behavior. Connector dry
builds send zero `mc.*` requests, including scans, and do not consume approval.
Fresh runtime authority/support/reach/stock checks remain mandatory. See the
[snapshot contract](../minds/core/build.README.md#snapshot-preflight-127).

`minds/core/build.js` adds pure typed named shapes and explicit plain-block lists,
required-act stack fetching, fresh supported-frontier observations, correct-cell
skips and stop-fenced same-job restocking. Its contract and host tick envelope are
in `minds/core/build.README.md`. This is not saved-design/chat/menu integration or
optional-act specialization; #36 must establish the throughput budget before the
roof-budget acceptance box can be checked. No provider or model is selected.

## Optional server tick health (#143)

The reference Paper adapter negotiates `server.health` at hello and samples one-minute
TPS plus average MSPT on the first tick after each five-second elapsed-time interval.
This bodyless connection event
shares sequence ordering; it never installs a helper route. Connector private
trace contexts carry the latest generation-local observation. Host gauges and
fresh-data server-local latency suppression are documented in
[metrics](../ops/metrics/README.md#server-lagging). Offline synthetic API delay
and real Prometheus evaluation are covered; real Paper stall injection is deferred.

## Host metrics (#79)

`ops/metrics/` exports bounded server/kind/closed-enum Prometheus metrics outside
the pure reducer. Connector, core-step and recorded-model-port decorators preserve
existing outputs and authority fences. External authoritative facts (moderation,
settled spend, complete fleet recovery) have explicit host signal contracts; they
are not guessed from wire sends. Ten launch gates name metrics and dashboard
queries; nine alerts have deterministic fire/clear checks on a100-helper fake-game
load fixture with actual PromQL. No deployment, live model, the host server/Paper-load or launch
clearance claim. See [definitions and integration](../ops/metrics/README.md).

## Read-only fleet monitor (#77)

`ops/fleet/` combines a bounded host-private last-known body roster with exact
Connector route/generation identities, core job projections and trusted host
policy states. Disconnect dominates old activity; migration cannot double-count,
and actual killed/switched-off tombstones stay tied to their observed session.
The loopback read-only page and shared server-aggregate helper gauges have a
1,000-helper/two-real-socket simulated fixture with exact counts and watchdog/page
refresh disconnect checks. Policy markers have no authority; individual timeline
triage remains #75. No Paper capacity, production deployment or model choice is
claimed. See [host contract](../ops/fleet/README.md).

## Build plan

The order is the host server's rollout from [integration.md](integration.md#build-order-and-plan): allay, AI villagers, silicon golems, 18+ zone. Timing is to be agreed with the host server; nothing here is agreed with the host server. This lists Softmax's work for each step.

0. **Measure native capacity** after the [single-body acceptance checks](#coworld-minecraft-api). Retired relay measurements do not qualify this host.
1. **Contract and Mineflayer adapter.** The JSON Schema spec, the conformance suite seeded from coworld-minecraft's real-server checks, the client adapter over coworld-minecraft's body and SDK, and the mock server. *Done when* `AllayCoglet`'s skills pass the same tests on a Mineflayer player body (against a local minecraft-api server) and on the mock, in live and replay, and coworld-minecraft's existing starter skills still pass through the wrapper.
2. **Allay against the host server's build.** The connector and both runtime packagings; allay build, mine and haul skills. *Done when* the connector passes against the host server's adapter and the joint play-test milestone in integration.md is met.
3. **Allay open to players.** Everything in [launch.md](launch.md): evals and gates, load tests, tracing and replay, dashboards and on-call, staged rollout. *Done when* every launch gate there is green at the last rollout stage.
4. **AI villagers.** `VillagerCoglet`. *Done when* the host server signs off on villager lines for every data class.
5. **Silicon golems.** `GolemCoglet`, plus saved test worlds and mineflayer-pathfinder's paths and costs for the host server's comparison. *Done when* the host server's golem passes the integration.md milestone with our skills driving it.
6. **18+ zone.** Free-talking villagers.
7. **Later:** golems and allays working as a team, and new jobs learned through the factory.
### Owner admission limits (implemented host component)

`minds/limits/OwnerLimitedRuntime` wraps instruction grounding with shared-owner
instruction/minute and model/hour token buckets, a hard UTC daily request budget,
once/minute limit templates and HMAC-pseudonymous owner metrics. Configuration
has no production numerical defaults. Reservations include clarification and
controller replans before model dispatch. One owner has one physical job across
helpers: the latest checked replacement invalidates the old controller and waits
for a correlated successful stop (or confirmed disappearance), never a FIFO.
Rejected instructions do not change existing work or become delayed retries.
See [the host contract](../minds/limits/README.md) and recorded `T-MIND-limits`
evidence. Production hosting/persistence and capacity-cost US-OPS-07 remain
separate work; this does not select a provider/model or change the host server's rules.

### Helper memory (implemented host library)

`minds/memory/` is a host-side library around the unchanged pure reducer. A
helper-ID directory contains generation-scoped `job.json`, `places.json` and
`notes.json`, published together by an atomic `CURRENT` pointer. The job file
includes the pending action outbox; receipt processing commits the next reducer
state before releasing the action. The host must serialize ownership and provide
durable deduplication of correlation IDs at the delivery boundary. Files have
explicit caps; notes evict oldest-first, while safety/dedupe state fails new-job
admission before capacity is exhausted. No player observations or transcripts are
retained. See [memory contract](../minds/memory/README.md) for copy/restart rules
and offline SIGKILL evidence. `StorageSession` accepts authenticated owner envelopes
through the existing instruction normalization, bounded storage phrases and the
recorded model port. It persists only checked aliases/receipt IDs and starts the
shipped haul reducer; a new-process Paper test proves the chest transfer without
questions. Current claim/capability checks fence every physical delivery and
restart replay. Host fencing, cancellation of already-in-flight work and durable
receipt deduplication remain required; this is not the production shim.


### Owner delegation (host opt-in)

The adapter defaults `delegation.enabled` and `delegation.allow-minors` to false.
Only an authenticated owner can `/helper delegate add|remove <player>`; offline
removal accepts a canonical UUID. Grants activate after background atomic write
and file/directory fsync; revocation is immediate, including pending grants.
Roster changes rotate a per-owner epoch. Persistence failure fences delegation
and leaves a poison marker; failed removal durability requires operator storage
repair before restart (no disk can promise a durable revoke before an async write).
Writes are coalesced/capped; saturation cannot delay an in-memory revocation.

Delegation is trusted host authority, not a model-selected action parameter.
Owner requests outrank delegates across registered helpers, including pending
clarifications. The opt-in instruction/limits runtime rechecks at model arrival,
post-stop job release, and final transport admission via `dispatchInstruction`
(`minds/limits/dispatch.js`). SDK and Connector preserve `{player,epoch}` envelope
metadata; omission remains legacy owner authority. Hosts must route delegated
work through this boundary, never strip its attribution or send raw reducer acts.

Revocation parks queued/suspended/active delegate work without deleting controller,
ledger, receipts or inventory; reservations release. Stops fence uncertain acts;
late receipts and fresh observations are evidence, never permission to replay.
Storage's authenticated `storage.reconcile` takes full fresh inventory and every
configured container after stop confirmation, records a separately reconciled
ledger only when conservation checks pass, and never resumes the parked job.
Insufficient/conflicting observations remain uncertain for explicit host review.
This is an opt-in reference library, not enablement of existing owner-only hosts.
### Trusted server-event grades

Reference Paper production emits operator-local pickup/craft/place audit rows bound
to helper actor, authenticated connection nonce and optional hello `policyRevision`.
`evals/graders/` checks one binding at a time and reports policy revisions separately;
natural stone pickup provenance and same-binding own-table crafts supplement, never
replace, world-state checks. Legacy hellos remain ungraded. A policy swap reconnects;
repeated hello cannot relabel prior work. See [grading contract](../evals/graders/README.md).

### Scoped memory privacy

Memory facts (places, preferences, failure hints) carry an authenticated `p_*`
`authorId` and explicit `owner_private`, `plot_shared` or `village_public` visibility.
Reader-scoped positive projection precedes model/status/listing use; private facts
are readable only by their author, never by delegates. Shared reads require an
exact host-authenticated plot/village scope match. Missing or malformed visibility
is private; legacy authorless rows are unreadable, not adopted. Checkpoints and
controller outboxes remain trusted host-only APIs, not prompt inputs. See the
[privacy contract](../minds/memory/README.md#scoped-fact-privacy).


### Reference craft-chain and furnace controller

`minds/crafting/` resolves bounded recursive recipes against exact plain inventory
and authorized chest slots, preserving the original goal and concrete blockers.
Workstations require current in-claim authorization. Hosts must not lower exact
source allocations to item-type-only consumption. The furnace JSON journal
reconciles fresh container and inventory reads with pre-effect durable intents;
coal debits count even on the immediate burn tick. The adapter exports the same
controller via `runSmeltBatch`. Slot-aware execution and durable storage are host
callbacks, not new wire ops; old writers must be quiescent before resume. Legacy
monolithic native smelting retains its interruption fence. See
[minds/crafting/furnace.README.md](../minds/crafting/furnace.README.md).
