# CraftMax project notes

- Tickets/CM-1: `connector/README.md`.
- Fabric FB-2: `adapter/fabric/README.md`.

- Tickets/CM-1: sinks/digest: `connector/README.md`.
- `docs/knowledge/`
- Learning: `minds/programs/LEARNING.md` (reference only).

- Duplex helper: `coglets/minecraft-helper/README.md`; isolated WASI guest, command-seat/actuator links; `bash coglets/minecraft-helper/check.sh`.

- Survival: `docs/survival-body-ops.md`; kit/CI partitions: `demo/kit-selftest.md` (required gates unchanged).

- Away: `minds/away/README.md`; current OWN17 uses full `product-away` replay, historical `reference-away` keeps durable projection. Stop/summary, no stale outbox. Product custody #296/#71.
- Village: `minds/village-director/README.md`; one-use moderated ledger, no raw player memory/production host.

- Helper UX: permission-aware `/helper help`/Tab; spawn uses configured spelling (empty allowlist rejects). `HelperBodies` retains authorization/staff-only status. Adapter: `./gradlew test --tests '*HelperCommandTest'`.

- Owner collective (#90): `minds/core/owner-team.README.md`; combined real basement/high-wall5/5, same two-scene shared1 vs independent2 recorded calls/instruction. Pure owner/hub reference seam, separate body receipts/custody; no production host/mesh/restart or live model. Crowd handoff: `minds/villager/crowd.README.md`; timed identity-free roster, whole-memory quiet erasure, not ordinary town movement.

- Regression (#70): `evals/gate/README.md`, `bash scripts/check.sh fast`. Required CI: `OPTIMIZE.md`; physical full384 runs on fresh owned Paper for non-prose/unknown diffs; known prose-only reports success. Main protection/demo require it.

- AIDE 2 app: `connector/aide2.mjs`, usage/limits in `connector/README.md`; `aide.2`/frontend first-frame auth, live-capability hello; underscore names; FL-1 discovery pulls/flat acts default30; strict wire. Workspace-exclusive lifecycle; chat pins body+owner, no history/uncertain replay. `AIDE2_HARNESS=../aide-harness node --test connector/test/aide2-upstream.test.mjs` pins unmodified aed968b relay/parser (hosting stub/backend peer, not Paper/inference).
- Legacy AIDE shim (partial #42): `connector/runtime/aide-shim.md`; stateless mapping/bounded session, real backend/Paper two-action block move. Guest/adapter-kill boxes open.
- **Menu jobs (#59):** `minds/menu/README.md`; fixed labels, capability/page/owner gates, typed skill dispatch. Paper US-OWN-08 is click-only; trusted immutable body acts/claim/materials/delivery bindings, not production discovery.

- **Villager (#61):** `minds/villager/README.md`; pure reducer/bounded host, class budgets, body/pack binding, quest projection. Deadline silence preserves server fallback; no production host.

- **Replies/filter (#71):** `minds/replies/`, `minds/reply-filter/README.md`. Strict default/minors; adult heuristic opt-in; adapter moderation mandatory. Mandatory Connector/driver/raw `OwnerTextGate`: atomic menus/current-click villagers, shared fsynced owner drop/uncertainty hashes. AgentSession binds authenticated context; private job hosts retain semantic provenance, claims/reach and recorded/scripted ports. Direct builds own serialized restock polling/exact shortage feedback; close/custody loss fences polls. Physical cancellation binds session/body generation separately from speech; SDK final admission only restricts. AST/import census fences effects and legacy reachability. Wire:237 cases per recorded/obedient,219 lines/0unsafe. Away/recovery/give product lifecycles, remaining IDs and full rates stay open (`evals/replies/STORY-MAP.md`).

- Client (#35): `client-adapter/README.md`, `docs/evidence/client-adapter/acceptance-run9.md`; native callbacks/six suites/dual-adapter fetch. Preserve target/window/cursor/item custody and unmodified upstream. Reference proof≠production acceptance.
- **Wasm:** offline packaging only; see `minds/wasm/README.md` and `docs/evidence/wasm-spike/`.
- **Path references (#40):** `driver/bench/README.md`: ten saved voxel worlds, pinned Mineflayer costs; eight actual golem arrivals, ladder/wall misses. Separate player graph from wide-body execution.
- **Basement executor/owner (Part of #63):** `minds/core/basement.README.md` + `minds/basement-owner/README.md`; bounded underground dirt chamber/access, full-inventory mine/haul reconciliation, actual addressed owner chat with one recorded grounding request, private confirmed progress and bounded completion return-follow. Integrated mesh proof is the separate `--only golem` exam.
- **Basement mesh (#63):** `minds/basement-mesh/README.md`; pure hub pins endpoint epochs and actual crossing/arrival/full cargo. `--only golem` adds actual underground loaded handoffs with opt-in single-use native shadow continuity (`adapter/fixture-terrain.md`), not production replication. Integrated T-JOB-golem reference proof passes; production/production delivery stays separate.
- **Golem (#37):** `/helper spawn Pip golem`; `--suite golem` proves nine-slot storage/restart and dug pit/ramp escape. Paper-first ground route, bounded supported fallback; terrain changes use ordinary fenced acts. Reference only.

- **Program owner seam (#88):** opt-in `minds/programs/owner.js` reuses #54 checks; trusted context adds `acts`. Recorded owner chat compiles move-block/come; come waits for the real place receipt, exact stop bypasses model/gate. Fresh world state alone closes goals. Paper proof holds receipt delivery, not physical mutation. Production/golem and #139 model measurements stay separate.


- Image foundation (partial #46): `ops/image/README.md`, `bash ops/image/check.sh`. Tracked-source tar supports classic/BuildKit without widening ignores. Non-root/read-only/tmpfs preserves UID/PID, ledger/kill fences; fake endpoints≠Paper/resume. `manifest.py create/verify` pins real docker-save before load, not registry/signing; fresh `IMAGE_EVIDENCE_DIR`. Install boundary qualified separately; hosted cutover remains release work.
- Report snapshots: `ops/report/README.md`; `node --test ops/report/report.test.mjs`, owned Paper `CRAFTMAX_REPORT_PAPER=1 node --test ops/report/paper.test.mjs` (driver/Connector/minds deps). Private report credential/audit; join existing owner lines by full scope and received shown digest, never unhash text. Select in-window dispatch/receipt/owner confirmation; validate observable projected result schemas before completeness. HTML escapes text-node metacharacters in bulk; retain the full 36k-action rendering latency gate.
- Replay: limits=full shard checkpoint before effects, recorded time/replies/receipts, no metrics key; OWN11=wall+nested core before effects, not script.
- Recovery replay: OWN18 parent tape spans killed children; real initialization, pre-effect fsync/ACK. Prefix≠delivery/world.
- OWN22 replay: nested direct + alias continuity; private tapes, no world claim.
- Mission: Paper helpers (allays, villagers, golems, 18+ zone). Design: `docs/design.md`; partner: `docs/{integration,interface}.md`.
- **Partner & repository boundary invariants:**
  - **Publication custody:** `softmax-universe/craftmax` is public; verify repo identity/PR target before landing. Never copy private predecessor material, change visibility, or bypass existing human holds.
  - **Partner boundary:** Host owns Minecraft/server adapter, Java pathfinding, economy, moderation, kill switches and minor-contact rules; interface is WebSocket/TLS. Softmax owns helper runtime, connector, schemas, conformance/test worlds. Host chooses Softmax-hosted vs host machines; same connection in both, never co-located Unix socket, server-process runtime or Java SDK.
  - **Launch bar & API rule:** Launch means thousands of real players (`docs/launch.md`). `mc.*` actions are `coworld-minecraft` act kinds with `mc.` prefix (`goto`, `dig`, `place`, `take`, `store`, ...); composite acts (`collect`, `clear_area`, `fill_area`, `blueprint`) are optional capabilities.
  - **Runtime & reuse:** Helpers launch on AIDE; Wasm coglets (`softmax-universe/coglet`) are the next transition (pure fast-loop steps, model replies as events). Reuse `softmax-universe/coworld-minecraft` instead of reinventing client acts/skills; place product-neutral protocol/runtime pieces in `coglet`.
  - **External-share rule:** Keep `docs/integration.md`, `docs/interface.md`, and `docs/demo/wire.md` free of internal runtime names.
  - **Reference adapter (`adapter/`, `docs/demo/`):** Disposable Paper 1.21.8 test fixture only (never shipped to the host server); `adapter/core/` and `wire/` allow MIT/Apache-2.0 only and zero Bukkit/Paper imports (`./gradlew check` enforces).
- Work: `docs/{roadmap,stories,tests}.md`. David decides models, launch gate numbers and host deliverables.
- Demo/Java/server commands: `AGENTS.md`/`docs/demo/`. Conformance: `driver/conformance/`; proxy: `driver/src/faultproxy.mjs`.
- **Away fixture (#30):** `/helper away on|off` persists owner opt-in; `AwayWork` fences disconnect/tick/protection callbacks and offline claim-only movement. Reference caps15min/100admissions; restart without a live protection actor fails closed until owner returns. See wire.md; no job-resume/summary claim (#56/#57).
- **Border fixture (#32):** `demo/server.sh up|down|env|status --mesh`; `--suite border` uses two loopback Paper adapters and Velocity (see `demo/mesh.md`). Shared custody fences source release before destination acceptance; respawn preserves wire ID/serialized hand, not entity UUID. Reference only, not discovery/drain or crash recovery.
- **Encrypted fixture:** `CRAFTMAX_TRANSPORT=ws|wss|tls`, `ADAPTER_AUTH=token|mtls` on server up; `server.sh env` supplies CA/client-file paths. TLS framing is bounded NDJSON with schema-checked liveness/close controls; mTLS gates all application reads. Test identities only; credential issuance/revocation stays separate.
- **Adapter invariants:** Helpers/owners/claims/classes/safety/opening persist under plugin data (`bodies.yml`, `classes.yml`, `safety.yml`, `opening.txt`, `actions.jsonl`, `villagers.yml`, `moderation.yml`). Never bypass moderation, owner-only delivery, or killed latches; disconnect cancels without replay; `menu.open` reserves slot 26 for adapter-owned Stop; `villager.clicked`/`villager.say` require session-bound monotonic click tokens; `/helper open` exclusion cancels in place (`switched_off`).
- Minds/evals: `minds/README.md`, `evals/jobs/README.md`; offline recorded model ports, pure reducers; never regenerate recordings to mask drift.
- **Model-port cache:** canonical schema snapshots alone key validators; caller identity adds no shortcut. Keep mutation/overlap/boolean-schema regressions in `minds/test/model-port.test.js`; never regenerate recordings for cache changes.
- Runtime binding (#41-A): `connector/runtime/README.md`; pinned coglet surface-0.1 SDK, authenticated UID/PID Unix CBOR, durable receipts/grant epochs, local kill. Fixture conformance is not physical/scale proof.
- **Connector & client adapter:** `connector/` (`#41`, multi-server WebSocket, jittered reconnect, no uncertain replay, generation-fenced routes; `npm --prefix connector test`). `client-adapter/` (`#35`, pinned `coworld-minecraft` Mineflayer body bridge + loopback WS transport).
- **Loop & DAG hygiene (`repoptimizer` v2):** `.repopt/repo-loop.yaml` maps subsystems + `craftmax-platform` (`M0`–`M9`); stamp `metadata.subsystem` and `metadata.milestone` on cards. Keep 1 PR per leaf card (`max_runs = 6–10`; rollup/cutover `16–20` only when needed); depend only on frozen contracts/specs or `git_ancestor` on `main`. Park queued PRs on native structural waits (`github_pr_checks`/`merge_queue`, never 30–60m `timer` polls). Run `repopt doctor . --run-probes --quiz` after `.repopt/`/`OPTIMIZE.md`/`docs/ideas/`/`docs/specs/` edits.
- Optional acts (#26): independent disabled-by-default collect/clear/fill/blueprint use protected AreaWork/BlockWork. `--suite optional` restarts owned Paper. Area fallback needs trusted claim/visibility reads; collect uses required query/dig. No auto-navigation; required mc.give now supplies owner delivery (see #180 contract note).
- Minds/evals: Node22 ESM; commands/offline guard: worker notes. Modules: `minds/README.md`, `minds/core/README.md`, `evals/jobs/README.md`.
- **Model-port cache:** canonical schema snapshots alone key validators; caller identity adds no shortcut. Keep mutation/overlap/boolean-schema regressions in `minds/test/model-port.test.js`; never regenerate recordings for cache changes.
- Runtime binding (#41-A): `connector/runtime/README.md`; pinned coglet surface-0.1 SDK, authenticated UID/PID Unix CBOR, durable receipts/grant epochs, local kill. Fixture conformance is not physical/scale proof.
- **Connector & client adapter:** `connector/` (`#41`, multi-server WebSocket, jittered reconnect, no uncertain replay, generation-fenced routes; `npm --prefix connector test`). `client-adapter/` (`#35`, pinned `coworld-minecraft` Mineflayer body bridge + loopback WS transport).
- Loop/DAG: `OPTIMIZE.md` §4 and manifest own subsystem/M0–M9 stamps, leaf/rollup limits, dependency split and native waits. Run `repopt doctor . --run-probes --quiz` after loop/idea/spec edits.
- Optional acts (#26): independent disabled-by-default collect/clear/fill/blueprint use protected AreaWork/BlockWork. `--suite optional` restarts owned Paper. Area fallback needs trusted claim/visibility reads; collect uses required query/dig. No auto-navigation; give stays unsupported/no mutation pending #180.
- **Kit qualification:** `demo/kit.sh --selftest`; fixture separate from archive; see `demo/kit-selftest.md`. Border needs an externally supplied `CRAFTMAX_MESH_MANIFEST`: warm Velocity assets at image build, seed fresh mesh worlds from asset-only caches per variant, and retain mesh logs. Never package launchers or excuse an extra failing suite.
- **Recovery closeout (#56):** reference-adapter fixture host + recorded replies only; retained540/540 includes unsupported/no-effect give#180. Production custody#296 and #71 host engineering remain separate; keep product-unreachable. T-LOAD-recovery is owner-descoped, not a pass/gate. See `docs/ideas/resume-from-state.md`.
- **Haul recovery (partial #56):** `minds/core/haul-resume.README.md`; opt-in fixed baseline/goals, current both-container+hand conservation after fresh-session stop. Requires host-enforced distinct exclusive inventories and immutable custody/claim revisions; no production lease delivery or SIGKILL/fleet claim. Legacy haul stays unchanged.
- **Remaining-family recovery (partial #56):** `minds/core/remaining-resume.README.md`; opt-in mine/move/collect reconcile fixed cells+holdings, movement requires fresh owner state after stop; exclusive-custody host prerequisite, offline evidence only; give remains unsupported#180.
- **Build recovery (partial #56):** `minds/core/build-resume.README.md`; bind trusted admission age/claim, fresh-session stop barrier, discard old queue, re-read hand/every cell. `body.gone` stays terminal; only transport loss is resumable. No durable/fleet completion claim.
- **Bounded discovery:** `minds/core/discovery.README.md`; pure opt-in `discover` controller, fixed claim/origin budgets, walked-only return graph/support protection and fresh inventory deltas. Host traversal enrichment is mandatory; plain wire arrival is not a path witness. No production/native integration claim.
- **Typed build (#51):** `minds/core/build.README.md`; required-act builds, supported frontier/material waits. Roof200 engineering gate <=90000ms/>=130blocks/min, zero rejected/duplicate placements (`driver/conformance/build-budget.mjs`); not David's launch work-rate gate or chat/menu integration.
- **Storage (#49):** `minds/memory/README.md`: atomic IDs, host fencing/dedupe/cancellation. Facts: author-only private reads, authenticated shared scopes; checkpoints host-only. Paper: `evals/jobs/storage-paper.test.mjs`. Not production reconciliation.

- Roof200 product: private `RoofHost` shares the bounded throughput executor, validated optional receipts, and mandatory AgentSession custody/cancellation. `US-OWN-05` pairs required>=120/optional>=150 blocks/min at150ms added RTT; physical evidence pending, separate typed-build130 bar unchanged.

- Cogent E2E: `examples/cogent-e2e/` (sibling policy, deterministic provider).
- SDK: ws/ajv only; `sdk/js/README.md`.
- Quickstart: `EULA=TRUE docker compose up --build`; disposable, loopback, mandatory text gate.
- #71: `story-map.mjs` requires explicit product readiness + both-class passes; `--inventory` is schema-only. Legacy away/basement/team remain deferred; GOL03 uses the private guard.

- Required `mc.give` supersedes #180 unsupported-only deferral: owner implicit, count1..64, done/given evidence.item+given. David authorized public contract; Softmax owns it. Physical qualification remains separate.
- Product image live-only slice: `ops/image/PRODUCT.md`, configVersion2/job schemaVersion1 in `connector/runtime/product/CONTRACT.md`. Actual pinned backend and recorded move-block policy; no resume/reconnect/custody-producer admission. Same image both placements; updates drain-only.
- Voice: `examples/voice-companion/`.
