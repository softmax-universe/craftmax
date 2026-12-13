# CraftMax project notes
- Deck: deterministic receipt before model; helper mood≠PTT HUD. `turn-latency.mjs`: observed stages, SSE/JSONL.
- Deck Factory patch API pins Origin/custody. Fast applies session guidance or native journal adds. Tickets/promotion keep native contracts.
- Confirm mc.stop before guest cancel/HUD clear. Deadline/pending-event: replace WAL atomically, no replay. Other errors discard Stop. Await retired host close.
- Deck restart preserves custody, rotates credentials, rejects ambiguity. Chat pins owner/helper/adapter. Retained helpers require Paper Stop+guest cancel first. HUD/STT/Duplex pin selection/route. In-game Stop retires work/leases until authenticated owner state matches epoch.
- Fabric 26.4: API 0.169.3+26.4, ViaProxy 3.5.0, Loader 0.20.1. Label historical FB3 evidence 26.3.
- CB-7 fixed recorded cow/castle/tree acceptance: `evals/creative-build/README.md`; authored image-bound judgments are not live-model recognition or launch proof.
- Preflight: `minds/core/build.README.md` (pins, draft fallback, no authority).
- Structure extent: shared `core/StructureQuery`, args-aware `BlockWork.Port.query`; TaskRunner resolves fresh owner pointing only without delegation. Require loaded+claimed before reads, fixed floor exclusion, six-face summary (64 offset/8192 candidates), no mutations or authority grant. Use gaze seed + confirmed floor; omitted floor is heuristic, `roof_y` max solid Y.
- Face: `examples/flightdeck/face-presence.md`; pure reducer, authenticated FSF+Loop/Connector, bounded milestones. Moods need supported-adapter opt-in; plain HUD compatible.
- AIDE2 typed jobs bind terminal outbox records to the app ID and hello thread at job start. Reconnect can deliver settled observations after the matching actuator registers again. Router admission carries only job ID/status/kind/code and grants no physical replay.
- World-Memory: opt-in `CRAFTMAX_WORLD` pins per-world/owner advisory Blackboard (10 builds,32 facts/places). Confirmed partial/cancelled/timed-out area effects count; clear prunes confirmed cells only. `connector/test/world-memory.test.mjs` guards pure Node; integration adds WebSocket/AIDE. Native Deck `build-registry.mjs` persists owner/world structures, injects Slow `world_memory`, emits `memory.world`. Memory grants no visibility/modification authority.
- Required invariant: helper head bubbles are owner-private before spawn, <=28 code points/two lines, absent while idle, non-persistent and UUID-PDC swept on enable/load/unload/disable. `HelperBubbles` owns lifecycle; ActionBar retains full status. Listening faces nearby same-world owner eyes.
- Deck trace: README; bounded, pinned outcomes/HUD, transient audit.
- FSF: `examples/flightdeck/fsf-{events,body,intent}.md`; opt-in ingress/lease/read-only native mission projection, not native cutover. Runtime/Face wiring and Factory remain open; no v4 task shim.
- Deck ActionBar: optional staff RCON (`RCON_PORT` + `RCON_PASSWORD`), pinned body/owner; active Paper actions and external Face status win over micro-actions. PTT overlays expire in 3s, yielding on admission/clear. Never game actions.
- CB-4: `minds/design/critique.README.md` owns host-only rendered critique. Every result remains a draft without stock, claim or build authority; recorded-only default, no live-model selection.
- Owner pose event fields require `owner_snapshot_v1` on the first successful hello. Session projection precedes the state byte cap and preserves legacy interaction fields.
- Clearing: `mc.query ground` reports local visible support, not natural terrain; structure clears fix `floor_y` at the confirmed surface and begin at surface+1. Minecraft guidance stays in CraftMax hello, never the generic harness.
- Minecraft-specific v4/deck integration oracles live in `connector/{test/harness-boundary.test.mjs,paper/command-deck.md}`; the harness has only generic tools and its own CI boundary policy.
- Usage: `minds/model-port/USAGE.md`; JSONL/metrics, null unknowns, no replay changes. Village zero/unknown/stale presence pauses.

## Required invariants

- Paper block properties require `nearest_blocks.include_state`. Pushed observations keep strict plain rows.

- Mission: Paper helpers (allays/villagers/golems,18+). `docs/design.md`, `docs/{roadmap,stories,tests}.md`. David decides models/launch gates/host deliverables; launch=thousands of real players (`docs/launch.md`).
- Publication: public `softmax-universe/craftmax`; verify identity/PR target. Never publish private predecessor material/change visibility/bypass holds. Exact-head/setup: `session-gotchas.md`.
- Partner: host owns server adapter/Java pathfinding/economy/moderation/kill/minor-contact rules; Softmax owns helper runtime/connector/schemas/conformance worlds. Same WebSocket/TLS interface on Softmax or host machines; never co-located Unix socket, server-process runtime or Java SDK. Keep `docs/{integration,interface}.md` and `docs/demo/wire.md` free of internal runtime names.
- Required: `docs/runbooks/build-quality-note-continuity.md#project-relocated-2026-12-11`; relocated verbatim, all remain active.
- Evidence: reference≠production, fixture≠physical/scale, census/coverage≠execution, replay/prefix≠world. Never regenerate recordings to mask drift. Operations `worker.md`; client proof `judge.md`, `docs/evidence/client-adapter/`.
- Movement: omitted target follows owner; entity/player IDs resolve live same-world targets. State/query include bounded custom names + e_UUID. Creative goto ignores claims, not protection/roam/world limits. `driver/smoke/entity-movement.test.mjs` verifies Dot +256-block travel.
- Hello/tickets: `connector/README.md`; advertised pulls only. Command Deck: `examples/flightdeck/README.md`, single craftmax frontend/thread; local admission is not completion. Duplex VAD cancels speech only, never jobs; Realtime has no action tools.

## Safety, bodies and fixtures

- Replies #71: `minds/reply-filter/README.md`, `minds/replies/`. Strict default/minors, adult heuristic opt-in, adapter moderation mandatory. Connector/driver/raw `OwnerTextGate` mandatory: atomic menus/current-click villagers, shared fsynced owner drop/uncertainty hashes. AgentSession authenticated context; private job hosts preserve semantic provenance/claims/reach/recorded+scripted ports. Physical cancellation binds session/body generation independently of speech; SDK final admission only restricts. AST/import census fences effects/legacy reachability.
- Direct builds serialize restock/exact shortages; close/custody loss fences polls. Wire237 cases/class,219 lines/0unsafe; away/recovery/give lifecycles/remaining IDs/full rates open (`evals/replies/STORY-MAP.md`). Story map requires product readiness+both classes; `--inventory` schema-only. Legacy away/basement/team deferred; GOL03 private guard.
- Adapter persistence: plugin `bodies.yml/classes.yml/safety.yml/opening.txt/actions.jsonl/villagers.yml/moderation.yml`. Never bypass moderation/owner-only delivery/killed latches; disconnect cancels without replay. Menu slot26 adapter Stop; villager click/say session-bound monotonic tokens; `/helper open` exclusion cancels in place (`switched_off`).
- Owner-menu Stop: emit `body.stopped` (`owner_stop`, UUID `stop_epoch`) before runner cancellation receipts; rotate even idle/disconnected. `owner.stop_epoch` in appeared/state is stable across reconnect, new on body incarnation; runtime `mc.stop` does not rotate it.
- Helper UX: permission-aware `/helper help`/Tab, configured spawn spelling/empty allowlist rejects; `HelperBodies` authorization/staff-only. `./gradlew test --tests '*HelperCommandTest'`.
- Setup `AGENTS.md`, `docs/demo/`; conformance `driver/conformance/`, proxy `driver/src/faultproxy.mjs`; Fabric `adapter/fabric/README.md`, `demo/fabric-server.md`; survival `docs/survival-body-ops.md`; kit `demo/kit-selftest.md`.
- Away: `minds/away/README.md`; current OWN17 `product-away` full replay, historical `reference-away` durable projection. Stop/summary/no stale outbox; product custody #296/#71. Fixture #30 `/helper away on|off` persistent opt-in; disconnect/tick/protection fences, offline claim-only movement,15min/100admissions. Restart without live protection actor fails closed until owner returns; no fixture job-resume/summary claim (#56/#57).
- Border: `demo/mesh.md`, `demo/server.sh up|down|env|status --mesh`; two loopback Paper+Velocity (`--suite border`), release source before destination accepts; preserve wire ID/serialized hand, not entity UUID. No discovery/drain/crash-recovery claim.
- Encrypted fixture: `CRAFTMAX_TRANSPORT=ws|wss|tls`, `ADAPTER_AUTH=token|mtls` on up; env gives CA/client-file paths. Bounded schema-checked NDJSON liveness/close; mTLS before all application reads. Test identities only; issuance/revocation separate.
- Client profiles/native commands: `client-adapter/README.md`; path benchmarks: `driver/bench/README.md` (player graph≠wide-body execution). Golem: nine-slot storage/restart, supported routes/ordinary fenced terrain acts; reference only.
- Basement: `minds/core/basement.README.md`, `minds/{basement-owner,basement-mesh}/README.md`; FULL-inventory haul, addressed chat/private progress; separate golem mesh exam. Native shadow continuity (`adapter/fixture-terrain.md`)≠production replication/delivery.
- Collective: `minds/core/owner-team.README.md`; separate body receipts/custody, no production host/mesh/restart/live model. Crowd privacy: `minds/villager/crowd.README.md`.
- Village/director/menu: `minds/{village-director,villager,menu}/README.md`; moderated ledger/no raw player memory, body+pack binding, deadline silence preserves fallback; immutable click-only trusted acts, owner/capability/claim/material/delivery gates; no production host/discovery.

## Runtime, recovery and product contracts

- Slow confirmations keep the original goal; new goal/Stop retires it.
- Native planning pins profile/ops, 4KiB args, command-time targets and floor_y. Batches <=8, matched done only, cap64 rounds. Last3 receipts full; older summaries. Creative reach recovery retries once. Flightdeck status never speech.

- Connector: `connector/README.md` (#41): multi-server WS, jitter reconnect/no uncertain replay/generation-fenced routes; `npm --prefix connector test`. Tickets/CM-1 sinks/digest same README. `connector/runtime/README.md` #41-A: pinned coglet surface-0.1 SDK/authenticated UID+PID Unix CBOR/durable receipts+grant epochs/local kill; this local reference binding does not change partner placement.
- Programs #88: opt-in `minds/programs/owner.js` reuses #54, trusted context `acts`; recorded owner move-block/come, come waits for real place receipt; exact Stop bypasses model/gate, only fresh world closes goals (`minds/programs/README.md`). Paper holds receipt delivery, not mutation; production/golem/#139 measurements separate. Learning reference: `minds/programs/LEARNING.md`; forestry `minds/core/forestry.README.md`.
- Memory: `minds/memory/README.md` (atomic/fencing/dedupe/privacy); `evals/jobs/storage-paper.test.mjs`≠production reconciliation. Model-port cache: canonical schema snapshots only, never caller identity; retain mutation/overlap/boolean-schema regressions (`minds/test/model-port.test.js`), no recording refresh.
- Reference recovery only: `docs/ideas/resume-from-state.md`, `minds/core/haul-resume.README.md`; fixed baseline, fresh stop+container/hand conservation, host-enforced exclusive inventories/immutable custody+claim revisions. No production #296/#71, T-LOAD pass, lease/SIGKILL/fleet claim.
- Remaining/build recovery: `minds/core/{remaining-resume,build-resume}.README.md` owns fixed-baseline reconciliation/stop/admission/custody/queue barriers. Opt-in/offline; legacy give unsupported#180, `body.gone` terminal, only transport loss resumable, no durable/fleet claim. Discovery: `minds/core/discovery.README.md`; host traversal enrichment mandatory, wire arrival≠path witness, no native/production claim.
- Native teardown: `coglets/minecraft-villager/README.md` ACK after teardown+OS exit; `connector/runtime/README.md`: native/WAMR Paper binding, adapter-origin kill→group reap, subscription-independent; legacy shim retired.
- Typed build #51: `minds/core/build.README.md`, required acts/supported frontier/material waits; Roof200<=90000ms/>=130blocks/min,0 rejected/duplicate (`driver/conformance/build-budget.mjs`), not launch rate/chat/menu integration. Product RoofHost shares executor/validated optional receipts/mandatory AgentSession custody+cancel; US-OWN-05 required>=120/optional>=150 blocks/min at150ms added RTT, physical evidence pending; typed130 unchanged.
- Required `mc.give` supersedes #180 unsupported-only deferral: implicit owner/count1..64/done+given `evidence.item`+given; David authorized public contract, Softmax owns it, physical qualification separate. Optional #26 `collect/clear/fill/blueprint` protected AreaWork/BlockWork, no auto-navigation; trusted claim/visibility reads for fallback, collect required query/dig. Owned Paper `--suite optional` restarts; do not conflate optional composites with required give.
- Replay: `evals/replay/README.md`, `judge.md`; checkpoints precede effects, retain recorded time/replies/receipts; no world-delivery claim. `ops/report/README.md`: private joins/digests/result validation/escaping/latency; never unhash text.

## Creative draft conversion

- Creative design CB-1: `minds/design/README.md`; bounded JSON geometry/artifact + four offline PNG views. Drafts confer no stock/approval/buildability; `toBuildParams` reuses typed validation. Recorded six-figure rubric/goldens are not live-model or Paper evidence. CB-6 `minds/import/README.md`: Linux descriptor-rooted local OBJ/GLB, fixed byte/work/time caps, canonical CB-2 colour mapping; offline conversion only.

## Suggested mechanisms

- Pip E2E: `evals/pip-e2e/README.md`: six NL scenarios, fresh host-provisioned AIDE workspace per scenario, live AIDE2/Paper capture, independent Claude scorecards and deduplicated repair issues. Fixture provenance never qualifies live behavior or files tickets; missing HUD/spend remains unknown.

- Landing/CI/DAG: `OPTIMIZE.md` §§1,3–4, `.repopt/repo-loop.yaml`. After loop/idea/spec edits: `repopt doctor . --run-probes --quiz`. Friction/accounting/holds/fix-main ownership/exact-worker skills: `session-gotchas.md`; repo-manager never `raise_caps`.
- Regression #70 `evals/gate/README.md`: `bash scripts/check.sh fast` offline always; full384 fresh owned Paper on non-prose/unknown diffs; known prose-only cheap success, main protection/demo require physical gate. `demo/kit.sh --selftest`: fixture outside archive; border external `CRAFTMAX_MESH_MANIFEST`, warm Velocity assets at image build/fresh mesh worlds from asset-only caches per variant/retain logs; never package launchers or excuse extra failing suite.
- `bash coglets/minecraft-helper/check.sh` (`coglets/minecraft-helper/README.md`, isolated WASI/command-seat+actuator); `bash ops/image/check.sh`; `node --test ops/report/report.test.mjs`; owned Paper `CRAFTMAX_REPORT_PAPER=1 node --test ops/report/paper.test.mjs` (driver/Connector/minds deps).
- Offline Wasm packaging only: `minds/wasm/README.md`, `docs/evidence/wasm-spike/`; deterministic/sibling-policy Cogent E2E `examples/cogent-e2e/`; SDK ws/ajv only `sdk/js/README.md`; voice `examples/voice-companion/`; quickstart `EULA=TRUE docker compose up --build`, disposable loopback/mandatory text gate.

- Retained-goal controls: `minds/memory/custody.README.md`; reference host/API, not production #296. Public custody lifecycle is separate from family reducer phases.
- Transfer replay OWN07/20 uses actual small-jobs-product collect/give transitions, not helper-core. Historical aggregate excludes these hosts; no world-delivery claim.

- Gateway episode joins: ready owner links tag wire rows; matching progress/receipts inherit the action episode across reconnects. Archived logs resume from acknowledged cursors after restart. `connector/gateway/README.md`.
- Catalog plans: `node evals/build-quality/run.mjs --plan --tier 5`.

## Main integration continuity

All instructions below remain active; backticked paths are repository-root-relative.

- Mandatory active instructions: [relocated project notes](../../../docs/runbooks/pr86-relocated-project-notes.md). Relocated verbatim; all remain in force.
- Deck Factory patch API pins Origin/custody. Fast applies session guidance or native journal adds. Tickets/promotion keep native contracts.
- Stop fences dispatch; working intent/presence stay pending or refused. Custody loss clears. Confirm mc.stop before guest cancel/HUD clear or new work. Deadline/pending-event: replace WAL atomically, no replay. Other errors discard Stop. Await retired host close.
- Deck restart preserves custody, rotates credentials, rejects ambiguity. Chat pins owner/helper/adapter. Retained helpers require Paper Stop+guest cancel first. HUD/STT/Duplex pin selection/route. In-game Stop retires work/leases until authenticated owner state matches epoch.
- Fabric 26.4: API 0.169.3+26.4, ViaProxy 3.5.0, Loader 0.20.1. Label historical FB3 evidence 26.3.
- CB-7 fixed recorded cow/castle/tree acceptance: `evals/creative-build/README.md`; authored image-bound judgments are not live-model recognition or launch proof.
- Preflight: `minds/core/build.README.md`.
- Structure extent: shared `core/StructureQuery`, args-aware `BlockWork.Port.query`; TaskRunner resolves fresh owner pointing only without delegation. Require loaded+claimed before reads, fixed floor exclusion, six-face summary (64 offset/8192 candidates), no mutations or authority grant. Use gaze seed + confirmed floor; omitted floor is heuristic, `roof_y` max solid Y.
- Face: `examples/flightdeck/face-presence.md`; pure reducer, authenticated FSF+Loop/Connector, bounded milestones. Moods need supported-adapter opt-in; plain HUD compatible.
- AIDE2 typed jobs bind terminal outbox records to the app ID and hello thread at job start. Reconnect can deliver settled observations after the matching actuator registers again. Router admission carries only job ID/status/kind/code and grants no physical replay.
- World-Memory: opt-in `CRAFTMAX_WORLD` pins per-world/owner advisory Blackboard (10 builds,32 facts/places). Confirmed partial/cancelled/timed-out area effects count; clear prunes confirmed cells only. `connector/test/world-memory.test.mjs` guards pure Node; integration adds WebSocket/AIDE. Native Deck `build-registry.mjs` persists owner/world structures, injects Slow `world_memory`, emits `memory.world`. Memory grants no visibility/modification authority.
- Required invariant: helper head bubbles are owner-private before spawn, <=28 code points/two lines, absent while idle, non-persistent and UUID-PDC swept on enable/load/unload/disable. `HelperBubbles` owns lifecycle; ActionBar is PTT-only. Listening faces nearby same-world owner eyes.
- Deck trace: README.
- FSF: `examples/flightdeck/fsf-{events,body,intent}.md`; opt-in ingress/lease/read-only native mission/IntentReport projection; Factory returns tested patches only. Runtime/Face wiring and Factory remain open; no v4 task shim.
- Deck ActionBar: staff RCON, pinned body/owner; PTT subtitles only, cursor/partials/final 2s/blank. No helper status fallback. Live TTL 3s; admission preserves final; cancelled turns never revive.
- CB-4: `minds/design/critique.README.md` owns host-only rendered critique. Every result remains a draft without stock, claim or build authority; recorded-only default, no live-model selection.
- Owner pose event fields require `owner_snapshot_v1` on the first successful hello. Session projection precedes the state byte cap and preserves legacy interaction fields.
- Clearing: `mc.query ground` reports local visible support, not natural terrain; structure clears fix `floor_y` at the confirmed surface and begin at surface+1. Minecraft guidance stays in CraftMax hello, never the generic harness.

- Mandatory active instructions: [successor integration preamble](../../../docs/runbooks/pr86-successor-project-preamble.md). Relocated verbatim; all remain in force.
- Replies #71: `minds/reply-filter/README.md`, `minds/replies/`. Strict default/minors, adult heuristic opt-in, adapter moderation mandatory. Connector/driver/raw `OwnerTextGate` mandatory: atomic menus/current-click villagers, shared fsynced owner drop/uncertainty hashes. AgentSession authenticated context; private job hosts preserve semantic provenance/claims/reach/recorded+scripted ports. Physical cancellation binds session/body generation independently of speech; SDK final admission only restricts. AST/import census fences effects/legacy reachability.
- Direct builds serialize restock/exact shortages; close/custody loss fences polls. Wire237 cases per recorded/obedient backend,219 lines/0unsafe; full rates remain open (`evals/replies/STORY-MAP.md`). Story map requires product readiness+both classes; `--inventory` schema-only. MIN01 has an executable 27-case/17-entry collector pending final-source both-class qualification; MIN01/MIN03/GOL01 product readiness remains deferred. Legacy fixtures do not qualify; GOL03 private guard.
- Adapter persistence: plugin `bodies.yml/classes.yml/safety.yml/opening.txt/actions.jsonl/villagers.yml/moderation.yml`. Never bypass moderation/owner-only delivery/killed latches; disconnect cancels without replay. Menu slot26 adapter Stop; villager click/say session-bound monotonic tokens; `/helper open` exclusion cancels in place (`switched_off`).
- Owner-menu Stop: emit `body.stopped` (`owner_stop`, UUID `stop_epoch`) before runner cancellation receipts; rotate even idle/disconnected. `owner.stop_epoch` in appeared/state is stable across reconnect, new on body incarnation; runtime `mc.stop` does not rotate it.
- Helper UX: permission-aware `/helper help`/Tab, configured spawn spelling/empty allowlist rejects; `HelperBodies` authorization/staff-only. `./gradlew test --tests '*HelperCommandTest'`.
- Setup `AGENTS.md`, `docs/demo/`; conformance `driver/conformance/`, proxy `driver/src/faultproxy.mjs`; Fabric `adapter/fabric/README.md`, `demo/fabric-server.md`; survival `docs/survival-body-ops.md`; kit `demo/kit-selftest.md`.
## Fixture body paths

- Away: `minds/away/README.md`; current OWN17 `product-away` full replay, historical `reference-away` durable projection. Stop/summary/no stale outbox; product custody #296/#71. Fixture #30 `/helper away on|off` persistent opt-in; disconnect/tick/protection fences, offline claim-only movement,15min/100admissions. Restart without live protection actor fails closed until owner returns; no fixture job-resume/summary claim (#56/#57).
- Border: `demo/mesh.md`, `demo/server.sh up|down|env|status --mesh`; two loopback Paper+Velocity (`--suite border`), release source before destination accepts; preserve wire ID/serialized hand, not entity UUID. No discovery/drain/crash-recovery claim.
- Encrypted fixture: `CRAFTMAX_TRANSPORT=ws|wss|tls`, `ADAPTER_AUTH=token|mtls` on up; env gives CA/client-file paths. Bounded schema-checked NDJSON liveness/close; mTLS before all application reads. Test identities only; issuance/revocation separate.
- Client profiles/native commands: `client-adapter/README.md`; path benchmarks: `driver/bench/README.md` (player graph≠wide-body execution). Golem: nine-slot storage/restart, supported routes/ordinary fenced terrain acts; reference only.
- Basement: `minds/core/basement.README.md`, `minds/{basement-owner,basement-mesh}/README.md`; FULL-inventory haul, addressed chat/private progress; separate golem mesh exam. Native shadow continuity (`adapter/fixture-terrain.md`)≠production replication/delivery.
- Collective: `minds/core/owner-team.README.md`; separate body receipts/custody, no production host/mesh/restart/live model. Crowd privacy: `minds/villager/crowd.README.md`.
- Village/director/menu: `minds/{village-director,villager,menu}/README.md`; moderated ledger/no raw player memory, body+pack binding, deadline silence preserves fallback; immutable click-only trusted acts, owner/capability/claim/material/delivery gates; no production host/discovery.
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

- Landing/CI/DAG: `OPTIMIZE.md` §§1,3–4, `.repopt/repo-loop.yaml`. After loop/idea/spec edits: `repopt doctor . --run-probes --quiz`. Friction/accounting/holds/fix-main ownership/exact-worker skills: `session-gotchas.md`; repo-manager never `raise_caps`.
- `bash coglets/minecraft-helper/check.sh` (`coglets/minecraft-helper/README.md`, isolated WASI/command-seat+actuator); `bash ops/image/check.sh`; `node --test ops/report/report.test.mjs`; owned Paper `CRAFTMAX_REPORT_PAPER=1 node --test ops/report/paper.test.mjs` (driver/Connector/minds deps).
- Offline Wasm packaging only: `minds/wasm/README.md`, `docs/evidence/wasm-spike/`; deterministic/sibling-policy Cogent E2E `examples/cogent-e2e/`; SDK ws/ajv only `sdk/js/README.md`; voice `examples/voice-companion/`; quickstart `EULA=TRUE docker compose up --build`, disposable loopback/mandatory text gate.

## D2 product readiness
- Retained-goal controls: `minds/memory/custody.README.md`; reference host/API, not production #296. Public custody lifecycle is separate from family reducer phases.
- Transfer replay OWN07/20 uses actual small-jobs-product collect/give transitions, not helper-core. Historical aggregate excludes these hosts; no world-delivery claim.

- Gateway episode joins: ready owner links tag wire rows; matching progress/receipts inherit the action episode across reconnects. Archived logs resume from acknowledged cursors after restart. `connector/gateway/README.md`.
- Catalog plans: `node evals/build-quality/run.mjs --plan --tier 5`.

## Incoming main instructions

- Mandatory active instructions: [relocated project notes](../../runbooks/pr86-relocated-project-notes.md). Relocated verbatim; all remain in force.
- Deck Factory pins Origin/custody. Fast applies guidance/native journal adds; tickets/promotion retain native contracts.
- Stop fences dispatch; working intent/presence stay pending or refused. Custody loss clears. Confirm mc.stop before guest cancel/HUD clear or new work. Deadline/pending-event: replace WAL atomically, no replay. Other errors discard Stop. Await retired host close.
- Deck restart preserves custody, rotates credentials, rejects ambiguity. Chat pins owner/body/adapter. Retained helpers require Paper Stop+guest cancel first. HUD/STT/Duplex pin selection/route. In-game Stop retires work/leases until the authenticated owner epoch matches.
- Fabric 26.4: API 0.169.3+26.4, ViaProxy 3.5.0, Loader 0.20.1. Label historical FB3 evidence 26.3.
- CB-7 fixed recorded cow/castle/tree acceptance: `evals/creative-build/README.md`; authored image-bound judgments are not live-model recognition or launch proof.
- Preflight: `minds/core/build.README.md`.
- Structure extent: shared `core/StructureQuery`, args-aware `BlockWork.Port.query`; TaskRunner resolves fresh owner pointing only without delegation. Require loaded+claimed before reads, fixed floor exclusion, six-face summary (64 offset/8192 candidates), no mutations or authority grant. Use gaze seed + confirmed floor; omitted floor is heuristic, `roof_y` max solid Y.
- Face: `examples/flightdeck/face-presence.md`; pure reducer, authenticated FSF+Loop/Connector, bounded milestones. Moods need supported-adapter opt-in; plain HUD compatible.
- AIDE2 typed jobs bind terminal outbox records to the app ID and hello thread at job start. Reconnect can deliver settled observations after the matching actuator registers again. Router admission carries only job ID/status/kind/code and grants no physical replay.
- World-Memory: opt-in `CRAFTMAX_WORLD` pins per-world/owner advisory Blackboard (10 builds,32 facts/places). Confirmed partial/cancelled/timed-out area effects count; clear prunes confirmed cells only. `connector/test/world-memory.test.mjs` guards pure Node; integration adds WebSocket/AIDE. Native Deck `build-registry.mjs` persists owner/world structures, injects Slow `world_memory`, emits `memory.world`. Memory grants no visibility/modification authority.
- Required invariant: helper head bubbles are owner-private before spawn, <=28 code points/two lines, absent while idle, non-persistent and UUID-PDC swept on enable/load/unload/disable. `HelperBubbles` owns lifecycle; ActionBar is PTT-only. Listening faces nearby same-world owner eyes.
- Deck trace: README.
- FSF: `examples/flightdeck/fsf-{events,body,intent}.md`; opt-in ingress/lease/read-only native mission/IntentReport projection; Factory returns tested patches only. Runtime/Face wiring and Factory remain open; no v4 task shim.
- Deck ActionBar: staff RCON, pinned body/owner; PTT subtitles only, cursor/partials/final 2s/blank. No helper status fallback. Live TTL 3s; admission preserves final; cancelled turns never revive.
- CB-4: `minds/design/critique.README.md` owns host-only rendered critique. Every result remains a draft without stock, claim or build authority; recorded-only default, no live-model selection.
- Owner pose event fields require `owner_snapshot_v1` on the first successful hello. Session projection precedes the state byte cap and preserves legacy interaction fields.
- Clearing: `mc.query ground` reports local visible support, not natural terrain; structure clears fix `floor_y` at the confirmed surface and begin at surface+1. Minecraft guidance stays in CraftMax hello, never the generic harness.

- Mandatory active instructions: [successor integration preamble](../../runbooks/pr86-successor-project-preamble.md). Relocated verbatim; all remain in force.
- Deck spawn pins owner/helper/session/presence; authenticated appearance gates enrollment/lock.
- Replies #71: `minds/reply-filter/README.md`, `minds/replies/`. Strict default/minors, adult heuristic opt-in, adapter moderation mandatory. Connector/driver/raw `OwnerTextGate` mandatory: atomic menus/current-click villagers, shared fsynced owner drop/uncertainty hashes. AgentSession authenticated context; private job hosts preserve semantic provenance/claims/reach/recorded+scripted ports. Physical cancellation binds session/body generation independently of speech; SDK final admission only restricts. AST/import census fences effects/legacy reachability.
- Direct builds serialize restock/exact shortages; close/custody loss fences polls. Wire237 cases per recorded/obedient backend,219 lines/0unsafe; full rates remain open (`evals/replies/STORY-MAP.md`). Story map requires product readiness+both classes; `--inventory` schema-only. MIN01 has an executable 27-case/17-entry collector pending final-source both-class qualification; MIN01/MIN03/GOL01 product readiness remains deferred. Legacy fixtures do not qualify; GOL03 private guard.
- Adapter persistence: plugin `bodies.yml/classes.yml/safety.yml/opening.txt/actions.jsonl/villagers.yml/moderation.yml`. Never bypass moderation/owner-only delivery/killed latches; disconnect cancels without replay. Menu slot26 adapter Stop; villager click/say session-bound monotonic tokens; `/helper open` exclusion cancels in place (`switched_off`).
- Owner-menu Stop: emit `body.stopped` (`owner_stop`, UUID `stop_epoch`) before runner cancellation receipts; rotate even idle/disconnected. `owner.stop_epoch` in appeared/state is stable across reconnect, new on body incarnation; runtime `mc.stop` does not rotate it.
- Helper UX: permission-aware `/helper help`/Tab, configured spawn spelling/empty allowlist rejects; `HelperBodies` authorization/staff-only. `./gradlew test --tests '*HelperCommandTest'`.
- Setup `AGENTS.md`, `docs/demo/`; conformance `driver/conformance/`, proxy `driver/src/faultproxy.mjs`; Fabric `adapter/fabric/README.md`, `demo/fabric-server.md`; survival `docs/survival-body-ops.md`; kit `demo/kit-selftest.md`.
## Fixture body paths