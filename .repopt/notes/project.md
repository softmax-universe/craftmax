# CraftMax project notes

- Model routing/spend: `examples/flightdeck/session-spend.md`; OpenRouter Slow/Factory default to Sol. Priority routing is request-scoped to Fast/Face even on shared ports; token/cost unknowns remain explicit, cached input is part of prompt totals.

## Project context

- Required: [active project notes](../../docs/runbooks/pr86-relocated-project-notes.md).
- Deck Factory pins Origin/custody. Fast applies guidance/native journal adds; tickets/promotion retain native contracts.
- Stop fences dispatch; working intent/presence stay pending or refused. Custody loss clears. Confirm mc.stop before guest cancel/HUD clear or new work. Deadline/pending-event: replace WAL atomically, no replay. Other errors discard Stop. Await retired host close.
- Deck steering commits pending adjustments before a settling flight receipt. Stop releases the Fast hold at the dispatch fence. Late Face evidence is advisory for subsequent planner requests.
- Deck restart preserves custody, rotates credentials, rejects ambiguity. Chat pins owner/body/adapter. Retained helpers require Paper Stop+guest cancel first. HUD/STT/Duplex pin selection/route. In-game Stop retires work/leases until the authenticated owner epoch matches.
## Target and UI context

- Fabric 26.4: API 0.169.3+26.4, ViaProxy 3.5.0, Loader 0.20.1. Label historical FB3 evidence 26.3.
- CB-7 fixed recorded cow/castle/tree acceptance: `evals/creative-build/README.md`; authored image-bound judgments are not live-model recognition or launch proof.
- Structure extent: shared `core/StructureQuery`, args-aware `BlockWork.Port.query`; TaskRunner resolves fresh owner pointing only without delegation. Require loaded+claimed before reads, fixed floor exclusion, six-face summary (64 offset/8192 candidates), no mutations or authority grant. Use gaze seed + confirmed floor; omitted floor is heuristic, `roof_y` max solid Y.
- Face: `examples/flightdeck/face-presence.md`; pure reducer, authenticated FSF+Loop/Connector, bounded milestones. Moods need supported-adapter opt-in; plain HUD compatible.
- AIDE2 typed jobs bind terminal outbox records to the app ID and hello thread at job start. Reconnect can deliver settled observations after the matching actuator registers again. Router admission carries only job ID/status/kind/code and grants no physical replay.
- World-Memory: opt-in `CRAFTMAX_WORLD` pins per-world/owner advisory Blackboard (10 builds,32 facts/places). Confirmed partial/cancelled/timed-out area effects count; clear prunes confirmed cells only. `connector/test/world-memory.test.mjs` guards pure Node; integration adds WebSocket/AIDE. Native Deck `build-registry.mjs` persists owner/world structures, injects Slow `world_memory`, emits `memory.world`. Memory grants no visibility/modification authority.
- Required invariant: helper head bubbles are owner-private before spawn, <=28 code points/two lines, absent while idle, non-persistent and UUID-PDC swept on enable/load/unload/disable. `HelperBubbles` owns lifecycle; ActionBar is PTT-only. Listening faces nearby same-world owner eyes.
- Deck selection preserves sibling jobs; chat/steering admission is target-local. PTT double Right Option (<300ms taps, gap≤450ms) uses HID event time (zero-only uptime fallback), never CoreAudio-delayed callback time; cycles live roster with name HUD. Native `--check-gestures`/`--check-gesture-events` + `helper-switch.test.mjs`.
- Deck README: Inspector scope. KB/Build Plan panels. Collaborators share owner/turn; body-scoped steering.
- FSF: `examples/flightdeck/fsf-{events,body,intent}.md`; opt-in ingress/lease/read-only native mission/IntentReport projection; Factory returns tested patches only. Runtime/Face wiring and Factory remain open; no v4 task shim.
- Fabric HUD owner subtitles require a current body and online owner, independent of `visible()` (health/kill/opening policy, not terrain LOS). In-world bubbles retain that gate. Rejections report exact reasons; Deck retries failed projections under custody fencing.
- Deck ActionBar: staff RCON, pinned body/owner; PTT subtitles only, cursor/partials/final 3.5s/blank. No helper status fallback. Live TTL 3s; admission preserves final; cancelled turns never revive.
- CB-4: `minds/design/critique.README.md` owns host-only rendered critique. Every result remains a draft without stock, claim or build authority; recorded-only default, no live-model selection.
- Owner pose event fields require `owner_snapshot_v1` on the first successful hello. Session projection precedes the state byte cap and preserves legacy interaction fields.
- Clearing: `mc.query ground` reports local visible support, not natural terrain; structure clears fix `floor_y` at the confirmed surface and begin at surface+1. Minecraft guidance stays in CraftMax hello, never the generic harness.

- Required: [active preamble](../../docs/runbooks/pr86-successor-project-preamble.md).
## Required Invariant: `coglet` Engine vs. `craftmax` Thin Target Boundary

- `examples/flightdeck/` is strictly a **thin Minecraft UI + Fabric adapter host**, not a parallel agent engine.
- Generic agent capabilities MUST live in `Softmax-Universe/coglet`: Memory/Temporal Compression/Sleep; Factory synthesis & sandbox runtime; Gate/Rehearsal/`TryPrediction`; Optimizer/Stall/Scanner/Orchestrator/Metacognition; Fast-Loop `PolicyState`/`ExpectedResult`/`Surprise`/`SetAside`.
- Before adding or modifying non-Minecraft-specific behavior in `craftmax`, workers and scouts MUST check `Softmax-Universe/coglet` first, implement generic capabilities there, bump `.source/coglet` to the implementing revision, and wire only thin Minecraft target profiles/docs/UI here.
- **Delete-Before-Patch:** whenever a `coglet` crate replaces a legacy JS stub in `examples/flightdeck/`, delete the JS stub in the same PR or immediate follow-up. Do not maintain parallel implementations.
- The top-level `examples/flightdeck/*.mjs` file count MUST NOT grow relative to the PR base. Deletions ratchet the ceiling down; a count-neutral change still must obey the engine/target boundary above.

Suggested mechanism: run `python3 scripts/flightdeck_growth_ratchet.py --base-ref origin/main` (CI uses the exact PR base via `CRAFTMAX_GATE_BASE`) and `repopt doctor . --run-probes`. This structural guard is not semantic proof; reviewers must still check capability ownership and stub deletion.

## Required invariants

- CraftMax owns the Paper/Fabric adapter, wire contract, connector and Minecraft minds; generic runtime belongs in coglet. Architecture: `docs/design.md`; acceptance: `docs/{stories,tests,launch}.md`. David decides models, launch gates and host deliverables.
- Host owns Java/pathfinding, economy, moderation, kill and minor-contact policy. Runtime placement uses the same WebSocket/TLS interface on either machine, never an in-server runtime/Java SDK. Partner docs (`docs/integration.md`, `docs/interface.md`, `docs/demo/wire.md`) exclude internal runtime names.
- Reference/fixture/offline/replay proof never implies production, physical delivery, live inference, acoustics or scale. Preserve failed evidence and unknowns; never refresh recordings to conceal drift.
- Enforce owner/claim/material/text-safety authority at final admission and after callbacks. Memory, drafts, scans, previews and receipts alone grant no world authority. Stop/custody/presence loss fences pending work; uncertain effects are never replayed.
- Public repo identity, visibility and holds remain binding. Exact-head review/CI and landing policy: `OPTIMIZE.md`; setup/reconciliation: `session-gotchas.md`.

## Task-local reference index

Read applicable sections before changing a subsystem. All detailed invariants remain active, relocated without edits to [project reference](../../docs/runbooks/role-note-reference/project.md). Its links are repository-root-relative. Existing required continuity: `docs/runbooks/build-quality-note-continuity.md#project-relocated-2026-12-11`.

- Connector/tickets/runtime: `connector/README.md`, `connector/runtime/README.md`; Deck/voice/FSF: `examples/flightdeck/README.md`.
- Build/preflight/recovery/remaining: `minds/core/build.README.md`, `minds/core/{build-resume,remaining-resume}.README.md`; creative drafts: `minds/design/README.md`.
- Text/product readiness: `minds/reply-filter/README.md`, `evals/replies/STORY-MAP.md`; memory/custody: `minds/memory/README.md`, `minds/memory/custody.README.md`.
- Native clients: `client-adapter/README.md`, `docs/evidence/client-adapter/`; Fabric: `demo/fabric-server.md`; evidence/replay: `evals/replay/README.md`.

## Suggested commands

`repopt doctor . --run-probes --quiz`; `bash scripts/check.sh fast` (always offline); full/physical scope: `evals/gate/README.md`. Install dependencies as in `.github/workflows/repopt.yml`. Do not add session history here; keep summaries small and put subsystem details in linked references.
## Runtime, recovery and product contracts

- Slow confirmations keep the original goal; new goal/Stop retires it.
- Native planning pins profile/ops, 4KiB args, command-time targets and floor_y. Batches <=8, matched done only, cap64 rounds. Last3 receipts full; older summaries. Creative reach recovery retries once. Flightdeck status never speech.

- Connector: `connector/README.md` (#41): multi-server WS, jitter reconnect/no uncertain replay/generation-fenced routes; `npm --prefix connector test`. Tickets/CM-1 sinks/digest same README. `connector/runtime/README.md` #41-A: pinned coglet surface-0.1 SDK/authenticated UID+PID Unix CBOR/durable receipts+grant epochs/local kill; this local reference binding does not change partner placement.
- Programs #88: opt-in `minds/programs/owner.js` reuses #54, trusted context `acts`; recorded owner move-block/come, come waits for real place receipt; exact Stop bypasses model/gate, only fresh world closes goals (`minds/programs/README.md`). Paper holds receipt delivery, not mutation; production/golem/#139 measurements separate. Learning reference: `minds/programs/LEARNING.md`; forestry `minds/core/forestry.README.md`.
- Memory: `minds/memory/README.md` (atomic/fencing/dedupe/privacy); `evals/jobs/storage-paper.test.mjs`≠production reconciliation. Model-port cache: canonical schema snapshots only, never caller identity; retain mutation/overlap/boolean-schema regressions (`minds/test/model-port.test.js`), no recording refresh.
## Recovery and replay contracts

- Recovery #56 (`docs/ideas/resume-from-state.md`): reference+recorded only;540/540 includes unsupported/no-effect give#180, product-unreachable; production#296/#71 separate. T-LOAD-recovery owner-descoped/not pass/gate. `minds/core/haul-resume.README.md`: opt-in fixed goals/baseline, fresh stop then both-container+hand conservation; host-enforced distinct exclusive inventories/immutable custody+claim revisions; legacy unchanged, no production lease/SIGKILL/fleet claim.
- Remaining/build recovery: `minds/core/{remaining-resume,build-resume}.README.md` owns fixed-baseline reconciliation/stop/admission/custody/queue barriers. Opt-in/offline; legacy give unsupported#180, `body.gone` terminal, only transport loss resumable, no durable/fleet claim. Discovery: `minds/core/discovery.README.md`; host traversal enrichment mandatory, wire arrival≠path witness, no native/production claim.
- Native teardown: `coglets/minecraft-villager/README.md` ACK after teardown+OS exit; `connector/runtime/README.md`: native/WAMR Paper binding, adapter-origin kill→group reap, subscription-independent; legacy shim retired.
- Typed build #51: `minds/core/build.README.md`, required acts/supported frontier/material waits; Roof200<=90000ms/>=130blocks/min,0 rejected/duplicate (`driver/conformance/build-budget.mjs`), not launch rate/chat/menu integration. Product RoofHost shares executor/validated optional receipts/mandatory AgentSession custody+cancel; US-OWN-05 required>=120/optional>=150 blocks/min at150ms added RTT, physical evidence pending; typed130 unchanged.
- Required `mc.give` supersedes #180 unsupported-only deferral: implicit owner/count1..64/done+given `evidence.item`+given; David authorized public contract, Softmax owns it, physical qualification separate. Optional #26 `collect/clear/fill/blueprint` protected AreaWork/BlockWork, no auto-navigation; trusted claim/visibility reads for fallback, collect required query/dig. Owned Paper `--suite optional` restarts; do not conflate optional composites with required give.
- Replay: `evals/replay/README.md`, `judge.md`; checkpoints precede effects, retain recorded time/replies/receipts; no world-delivery claim. `ops/report/README.md`: private joins/digests/result validation/escaping/latency; never unhash text.

## Creative draft conversion

- Creative design CB-1: `minds/design/README.md`; bounded JSON geometry/artifact + four offline PNG views. Drafts confer no stock/approval/buildability; `toBuildParams` reuses typed validation. Recorded six-figure rubric/goldens are not live-model or Paper evidence. CB-6 `minds/import/README.md`: Linux descriptor-rooted local OBJ/GLB, fixed byte/work/time caps, canonical CB-2 colour mapping; offline conversion only.

## Suggested mechanisms

- Pip E2E: `evals/pip-e2e/README.md`: six NL scenarios, fresh host-provisioned AIDE workspace per scenario, live AIDE2/Paper capture, independent Claude scorecards and deduplicated repair issues. Fixture provenance never qualifies live behavior or files tickets; missing HUD/spend remains unknown.

- Loop/idea/spec edits: `repopt doctor . --run-probes --quiz`. Landing, DAG and holds: `OPTIMIZE.md` §§1,3–4, loop manifest, `session-gotchas.md`. Repo-manager never `raise_caps`.
- `bash coglets/minecraft-helper/check.sh` (`coglets/minecraft-helper/README.md`, isolated WASI/command-seat+actuator); `bash ops/image/check.sh`; `node --test ops/report/report.test.mjs`; owned Paper `CRAFTMAX_REPORT_PAPER=1 node --test ops/report/paper.test.mjs` (driver/Connector/minds deps).
- Offline Wasm packaging only: `minds/wasm/README.md`, `docs/evidence/wasm-spike/`; deterministic/sibling-policy Cogent E2E `examples/cogent-e2e/`; SDK ws/ajv only `sdk/js/README.md`; voice `examples/voice-companion/`; quickstart `EULA=TRUE docker compose up --build`, disposable loopback/mandatory text gate.

- Deck: deterministic receipt before model; helper mood≠PTT HUD. `turn-latency.mjs`: observed stages, SSE/JSONL.

## D2 product readiness
- Retained-goal controls: `minds/memory/custody.README.md`; reference host/API, not production #296. Public custody lifecycle is separate from family reducer phases.
- Transfer replay OWN07/20 uses actual small-jobs-product collect/give transitions, not helper-core. Historical aggregate excludes these hosts; no world-delivery claim.

- Gateway episode joins: ready owner links tag wire rows; matching progress/receipts inherit the action episode across reconnects. Archived logs resume from acknowledged cursors after restart. `connector/gateway/README.md`.
- Flightdeck owner/world shares Concierge, profile/requests, timeline, world registry and native Coworld/Factory/Face. Per-body WALs/FSF leases isolate work. A verified retained body can provision missing owner services and merge legacy advisory history once. Fresh Decks require `CRAFTMAX_INIT=1`; bundled product revisions retain the fresh-root rule.
`repopt doctor . --run-probes --quiz`; `bash scripts/check.sh fast` (always offline); full/physical scope: `evals/gate/README.md`. Install dependencies as in `.github/workflows/repopt.yml`. Do not add session history here; keep summaries small and put subsystem details in linked references.
- Program capsules use the existing program machine. Private owner confirmation and whole-plan claim/kit checks cover dormant continuations and the warm path. See `minds/programs/CAPSULES.md`.
- NUCR part 2: 506 frozen negatives include 75 shipped instruction/replan projection and 12 offline Java DemoModerator probes. Local javac/java (or JAVA_HOME/bin) required; no Gradle/download/server. Target: `node --test evals/test/nucr-lock.test.mjs`. Authoring appends only and validates the current pin first; retain the original 419-row byte hash.
- NUCR part 2: 506 frozen negatives include 75 shipped instruction/replan projection and 12 offline Java DemoModerator probes. Local javac/java (or JAVA_HOME/bin) required; no Gradle/download/server. Target: `node --test evals/test/nucr-lock.test.mjs`. Authoring appends only and validates the current pin first; retain the original 419-row byte hash.