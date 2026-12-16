# CraftMax project notes

Flightdeck JS orchestration is deleted; historical Deck notes below are not active
commands. Required current commands and capability limits: `examples/flightdeck/README.md`.
Transport smoke is NOT autonomous-model, world, acoustic or train-readiness proof.

Flightdeck active `run.mjs` is daemon-only (`COGLET_DAEMON_URL` required); SSE panels restore bounded process-local snapshots, not durable history; costs remain unknown when unreported. Legacy launcher/router fixtures and their model tests are deleted. Run `node --test examples/flightdeck/test/daemon-flightdeck.test.mjs` for transport/UI coverage.

- Companion daemon is opt-in (`--daemon STATE_ROOT 127.0.0.1:PORT`); Flightdeck JSONL remains compatible. HTTP/SSE/Fabric transport is target embedding, not a new policy or automatic LLM scheduler. See companion README.
- Azalea is an explicit scripted-owner subset via `driver/test-support/scripted-owner.mjs`, not a helper engine or full conformance replacement. Direct wire supports pinned 1.21.8 only, not current 26.4; #125 remains partial. Setup/evidence: `driver/test-clients/azalea-owner/README.md`.

- Model routing/spend: `examples/flightdeck/session-spend.md`; OpenRouter Slow/Factory default to Sol. Priority routing is request-scoped to Fast/Face even on shared ports; token/cost unknowns remain explicit, cached input is part of prompt totals.

## Project context

- Required: [active project notes](../../docs/runbooks/pr86-relocated-project-notes.md).
- Deck steering commits pending adjustments before a settling flight receipt. Stop releases the Fast hold at the dispatch fence. Late Face evidence is advisory for subsequent planner requests.
## Target and UI context

- Deck selection preserves sibling jobs; chat/steering admission is target-local. PTT double Right Option (<300ms taps, gap≤450ms) uses HID event time (zero-only uptime fallback), never CoreAudio-delayed callback time; cycles live roster with name HUD. Native `--check-gestures`/`--check-gesture-events` + `helper-switch.test.mjs`.
- Deck README: Inspector scope. KB/Build Plan panels. Collaborators share owner/turn; body-scoped steering.
- Fabric HUD owner subtitles require a current body and online owner, independent of `visible()` (health/kill/opening policy, not terrain LOS). In-world bubbles retain that gate. Rejections report exact reasons; Deck retries failed projections under custody fencing.
- Deck ActionBar: staff RCON, pinned body/owner; PTT subtitles only, cursor/partials/final 3.5s/blank. No helper status fallback. Live TTL 3s; admission preserves final; cancelled turns never revive.

- Required: [active preamble](../../docs/runbooks/pr86-successor-project-preamble.md).
- Required engine/target boundary, Delete-Before-Patch and shrink-only Flightdeck growth ratchet: [OPTIMIZE.md](../../OPTIMIZE.md#required-invariant-coglet-engine-vs-craftmax-thin-target-boundary). All requirements remain binding.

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

`repopt doctor . --run-probes --quiz`; `bash scripts/check.sh fast` (always offline); full/physical scope: `evals/gate/README.md`. Install dependencies as in `.github/workflows/repopt.yml`. Flying Squid opt-in path smoke (`driver/flying-squid`) is never a gate/fidelity score: `npm --prefix driver/flying-squid ci --ignore-scripts --no-audit --no-fund && npm --prefix driver/flying-squid test`. Do not add session history here; keep summaries small and put subsystem details in linked references.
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
- Required `mc.give` supersedes #180 unsupported-only deferral: implicit owner/count1..64/done+given `evidence.item`+given; David authorized public contract, Softmax owns it, physical qualification separate. Optional #26 `collect/clear/fill/blueprint` protected AreaWork/BlockWork with bounded host flying/walking auto-approach; outbound receipts <=1MiB, inbound/state <=64KiB; trusted claim/visibility reads for fallback, collect required query/dig. Owned Paper `--suite optional` restarts; do not conflate optional composites with required give.
- Replay: `evals/replay/README.md`, `judge.md`; checkpoints precede effects, retain recorded time/replies/receipts; no world-delivery claim. `ops/report/README.md`: private joins/digests/result validation/escaping/latency; never unhash text.

## Creative draft conversion

## Suggested mechanisms

- Loop/idea/spec edits: `repopt doctor . --run-probes --quiz`. Landing, DAG and holds: `OPTIMIZE.md` §§1,3–4, loop manifest, `session-gotchas.md`. Repo-manager never `raise_caps`.

## D2 product readiness

- Flightdeck owner/world shares Concierge, profile/requests, timeline, world registry and native Coworld/Factory/Face. Per-body WALs/FSF leases isolate work. A verified retained body can provision missing owner services and merge legacy advisory history once. Fresh Decks require `CRAFTMAX_INIT=1`; bundled product revisions retain the fresh-root rule.
- NUCR part 2: 506 frozen negatives include 75 shipped instruction/replan projection and 12 offline Java DemoModerator probes. Local javac/java (or JAVA_HOME/bin) required; no Gradle/download/server. Target: `node --test evals/test/nucr-lock.test.mjs`. Authoring appends only and validates the current pin first; retain the original 419-row byte hash.
- Factory is target-configured upstream; CraftMax owns only Minecraft profile/state, metadata registration and adapter binding. Code stays host-side; guest metadata carries digest/schema. Keep native TryPrediction installation promotion and legacy static recipes.
- Resident inspection endpoints project native product commits and current Fabric observations; model/action pumping is Minecraft transport wiring over the pinned guest and coglet-llm gateway. Unknown memory stays null; inspection never resumes retained effects.
