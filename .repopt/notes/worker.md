# Worker notes

- Villager/native shutdown: `coglets/minecraft-villager/README.md`; ACK after teardown, retain OS-exit proof. Model: `minds/model-port/README.md`; refresh tokens, no partial recordings.
- Learning: `minds/programs/LEARNING.md`; scoped hints, confirm demos before export/replay.
- Golem: `docs/demo/adapter.md`.
- Hygiene: `scripts/file_size_ratchet.py`; source<1000/minds500 LOC, shrink allowances. Fix model behavior via trace→prompt/schema/grounding+eval, not regex routers. Keep safety/auth guards.
- Fabric: `adapter/fabric/README.md`; fixture/bridge `demo/fabric-server.md` (never log env).
- Stories: completed main only. Away reference replay captures inputs/checkpoints/actions/controls across durable projection; return admission≠route appearance.
- Survival: `docs/survival-body-ops.md`; kit: `demo/kit-selftest.md`, fresh output. Stories: completed main only.
- Away: `minds/away/README.md`; reference-away replay captures inputs/checkpoints/actions/controls across durable projection. Return admission≠route appearance; reference≠product.
- `minds/model-port/README.md`: token refresh; no partial recordings.

- Native shutdown: `coglets/minecraft-villager/README.md` (ACK after teardown; retain OS-exit proof).

- Hygiene: `scripts/file_size_ratchet.py`; source<1000/minds500 LOC, shrink allowances. Fix model behavior via trace→prompt/schema/grounding+eval, not regex intent routers. Keep safety/auth guards.
- Fabric fixture/bridge: `demo/fabric-server.md` (never log env).

- Delegation: `docs/ideas/wayfolk-owner-delegation.md`; trusted envelope attribution + final admit, durable grants/immediate revocation. Preserve parked work; never replay uncertainty.






- Tickets: no uncertain POST retry (`connector/README.md`).
- Owner-wall: `product-owner-wall` captures clarification/receipts/nested core before effects; receive faults latch flush.

- Compose: `getting-started.md`, `connector/runtime/minecraft-surface.md`, `minds/village-director/README.md`.
- Survival/kit: `docs/survival-body-ops.md`, `demo/kit-selftest.md`; fresh output.
- Away: `minds/away/README.md`; `product-away` full pre-effect capture; only `reference-away` projects durable checkpoints. Admission≠route appearance.

- TLS: `OutboxTest`/`SecureEndpointTest`: drain<2s, encrypted replacement blocked despite pongs; drain/force-close250ms, independent close, one ping. `demo/close-diagnostic.md`.


- Image: `ops/image/PRODUCT.md`: Paper vs synthetic checks, socket-only EPIPE fencing.



- Image: `ops/image/PRODUCT.md`; synthetic≠Paper; socket-only EPIPE.

- Gate: install driver/minds/evals; `scripts/check.sh fast|full`, `CRAFTMAX_GATE_BASE`=base SHA. Preserve ratchets. Full: fresh owned Paper/jobs consent; `notRun`≠pass. Prose-only physical skip; bad refs/unknown paths fail closed. actionlint; no runner context in job-env.

- Security: `docs/adr/001-connector-security.md`; `scripts/check.sh secrets IMAGE.tar`; fuzz: `node --expose-gc --max-old-space-size=128 connector/security/fuzz.mjs`. Redact all credentials. CVEs: #212.

- Wire: `spec/v0.1/` schemas/examples/codes together; Node22+, networknt draft2020-12 subset. Product `act/request/sendRaw` requires trusted `textSafety`; raw probes use fixture-client. Client/import edits require extracted-kit and `driver/test/text-safety.test.mjs` proof.
- Text hosts (#71): mandatory shared `~/.craftmax-text-safety`/no tool templates. AgentSession validates before next()/last-hop, fences session/body ABA; logical≠wire IDs. Click≠revocation lease; too_late terminal, no retry. Persist facts only; recovery needs live producer. Non-demo packs/vocabulary fail closed. Review AST delta before refresh; tests never refresh.

## Paper lifecycle and conformance

- Paper: `demo/run.sh [--hold]` owns cleanup/ports; register cleanup before join. Nonloopback requires tailnet+WHITELIST≠auth. Data: `$CRAFTMAX_STATE/paper/plugins/CraftmaxAdapter`; no secrets in Git; homedir≠HOME possible. Viewer1.33.0 incompatible with Paper1.21.8.

- Paper conformance:
  - Drain initial `mc.state` before result/replay assertions. RCON: await first response before marker; read slots individually (whole-inventory SNBT truncates); compare structurally.
  - Containers: separate protection fixture `./gradlew jar`, never bundled in `craftmax-adapter.jar`. Paper1.21.8: lowercase `lock`, integer summons center `+0.5`. Resolve live inventory after final snapshot/access/deadline gates for no-callback transfers (tile replacement trap).
  - `core/BlockWork` rechecks each tick and after protection callbacks with generation/cancel fences; count-only hand edits need `sendEquipmentChange` (63→64 regression). `stuck` uses TaskRunner's 3s monotonic gate, never tick budgets.
  - Menu: NBT name=`{type:"string",value:...}`, nullable HashedSlot `window_click.cursorItem`. Fence window/choices; cancel bottom/shift/number/drop/drag; local Stop online/offline. Driver `ws`1s handshake destroys TCP/wakes requests, no retry.
  - `--suite opening` restarts Paper (restore `open all` before cleanup; cohort hashes use canonical UUIDs). Kill/release tests clean both latch layers; read terminal audit rows from pre-action baseline.
  - `villager`: echo click tokens (`node evals/stories/run.mjs --id US-VIL-01`..`04`); close runtime on transport/kill/policy replacement; never regenerate recordings.
  - Optional composites (`docs/demo/wire.md`): disabled by default; claim/visibility-gate reads, check deadlines after receipts, finish native commits/skips same tick, collect <=96 candidates / <=64 breaks. Required give is separate from optional composites; see #180 contract note.
  - Limits (`--suite limits`): idempotency before admission, audit refusals, full UTF-8 byte caps.
- **Connector/mesh/faults:** `connector/README.md`, `connector/runtime/README.md`.
  - Lease: `test_host_turn.py`; checkpoints, no timer/SDK/watchdog change.
  - SIGUSR1 stops/reaps; durable kill/cancellation persist. `poll_child` masks polls only, restores in `finally`, checks detachment; never mask DB/fsync/queues/waits or swallow `TimeoutExpired`. Test locked `_poll`/`send`, EOF stderr.
  - String hold IDs; revoke after fresh-generation health; no drain cancellation. Ready lease≤grant; post-fsync fence. Expiry test: admit early; fsync entered<expiry≤released.
  - Faults: arm at `mc.state.task`; separate dedup/replay tests; live proxy controls/close tracking.
  - Restart (`npm --prefix connector run paper:restart`): force-load plots; jitter1–2s→2–4s (hello reset), recovery10s/no replay.

## Clients and minds

- Native merchant/gate/portal: `client-adapter/README.md`; closed unions, Vec3 snapshots, raw states, gravity and pending-look retirement.
- **Client adapter (`client-adapter/README.md`):**
  - `startEndpoint`: shared `reference-limits.json` budgets/state caps; replay before admission; `afterResult` observes refusals without execution; cleanup failure/>5s fences permanently.
  - LAB≠claims; await release/unwind, never reopen quarantine; stale bridges must not release new ownership. Require server target updates, not predicted air; gate actual windows before clicks; raycast pickup targets; read scalar per-slot RCON paths (`inventory[0]` ≠ selected hand).
- Survival: `client-adapter/survival-skills.md`.
- Discovery: `minds/core/discovery.README.md`; test resume budgets, walked edges, fresh inventory/LOS, exhausted returns.
- Upkeep: `minds/away/upkeep.README.md` (reference).
- Survey/roads: core/build-survey.README.md.
- **Minds, grounding, replies, limits, programs & memory:**
  - Core: `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test`; keep core host-I/O-free, correlate wire IDs, await stop ack; never regenerate `pure-1000.jsonl` to mask drift.
  - Grounding (`minds/test/{instructions,instruction-eval}.test.js`): separate original/clarification rays, reject external `job.start`, recheck claim/capabilities/materials at dispatch/replan; receipts=session+sequence; never regenerate `corpus-recordings/`.
  - Observation (`minds/test/observations.test.js`): typed-field prompt projection only; raw `result`/`stuck` untrusted; only explicit owner-defined place aliases trusted.
  - Replies (`minds/test/{reply-filter,owner-reply-gate,owner-text-gate}.test.js`, `evals/replies/`): shared owner roots across helpers/restarts; no uncertainty retry; floored-cell arrivals; premature receipts never settle text.
  - Limits (`minds/test/limits.test.js`, `evals/limits/run.mjs`): one runtime per owner shard; reserve pre-dispatch including replans; keep cross-helper stop fences.
  - Programs (`minds/test/programs.test.js`, `program-owner.test.js`, `evals/programs/`): `mc.goto` receipts are floored cells (validate half-open-cell/sphere intersection); whisper to `Pip`, not `[AI] Pip`; parse before kit/claim gates; latch kill/exhaustion; reject FIFOs via nonblocking open + fd-type gate.
  - Memory (`minds/memory/README.md`): atomic IDs/caps; never evict bans/dedupe. Facts need `p_*` author and reader projection; shared membership gates authors too. Authorless legacy unreadable, checkpoints host-only. Test: `scoped-memory-privacy.test.js`.
  - Villager packs & evals: `node minds/villager/validate-pack.mjs packs/demo-town && node --test minds/villager/`; `node evals/villager/run.mjs` (minds deps, offline guard); require exact coordinate-backed directions/citations.
- **Simulated owners, stories & saved jobs (`evals/jobs/README.md`):**
  - `evals` links driver (`install-links=true`); rerun `npm --prefix evals ci` after driver edits. Pre-login `bot.quit` may be absent (`joinOwner` closes socket). Optimistic clicks: bounded RCON chest polling; fresh `forcedMove` before each RCON teleport/container open. Never retry transfers.
  - Stories: coverage≠execution; status accepts completed main pushes and `(stories)` owner only. Claims mutation: only US-NBR-01 fails; 10m/catalog, 35m CI, unchanged <=180s/story; timeout retains phase/output.
  - Counterfactuals: `evals/counterfactual/README.md` owns trial/stock/rescue/late-receipt invariants. Bad trials harmful; trusted errors invalidate/abort; never repair recordings.
  - Saved jobs: disposable loopback only, no endpoint overrides/retries. One connector,1..4 owner/body slots; force-load, scoped reset/drops, body-ID cleanup, follow leased plot. Drain/serialize. `CRAFTMAX_ISOLATION_PAPER=1` proves foreign isolation. Legacy give unsupported; product uses required `mc.give`/`ownerDelivery` custody.

## Operators and replay

- Operator: README/tags/private assets≠delivery/certification; dry-run default. Java needs driver+connector deps; `session-gotchas.md`.
- Operator: `session-gotchas.md`; README/tags/assets≠delivery/certification. Dry-run release default; Java tests need driver+connector deps.
- **AIDE & MCP:**
  - FL-3: `examples/aide-fast-loop/README.md`; public stub/AIDE endpoint only. Follow start≠terminal; stub counts≠harness telemetry; offline≠Paper/5min.
  - AIDE0.6/FL-1: method-first UUID notices/sense; catalog hello retains subscriptions, presence resets. Strict flat schemas. V4/idle: `connector/README.md`.
  - Scale: `ops/aide-scale/README.md`; `surface.event` ack=start≠completion. Cgroup CPU includes bwrap descendants; retain failures/stops.
  - Reuse: inspect `coworld-minecraft` (`bot/sdk/schema.js`, `docs/OSS-SKILLS.md`, `docs/CAPABILITIES.md`) before re-porting; MIT/Apache-2.0 only.
  - MCP (`driver/test/mcp.test.mjs`, `--suite mcp --suite examples`): test real SDK stdio; flatten args retaining `oneOf`/`not`/`ref`; close fixture connector pre-mutation; verify Mineflayer/RCON separately.
- Replay: strict reference policy, pre-effect ACK/unsent-text retirement; retain all-ID/both-class journals/exact commands, exclude failed prefixes, never reconstruct tapes. Check CI ceil(chars/4) note cap.
- Replay: `evals/replay/README.md`, `docs/evidence/replay-aggregate-b6.md`. Census≠execution≠world pass. Private tapes outside Git/artifacts; offline/late-reply fences. World: Linux/shared lease, pinned scenes/results/plot/pose/health, final NBT clone.

- Timeline/inspector: `ops/{timeline,inspector}/README.md`; trusted journal/digests, refusals≠job failures. Prose withheld; roof capture≠operator/world replay.
- Remaining recovery: `minds/core/remaining-resume.README.md`; fresh-session stop/hazard/source-vantage fences, fixed baselines; JSON restore≠SIGKILL.




- Haul/storage: `minds/core/{haul-resume,storage-network}.README.md`; fixed goals/custody. JSON rollback≠SIGKILL.

- Durable jobs: `minds/memory/recovery.README.md` (host/capture).
- Custody: `minds/memory/custody.README.md`. Status/stock bypass accept/drain; synchronous stock only (query also emits state). Reconnect/resume request fresh state. Controls fence epochs/outbox before stop; recheck after reentrant authorization.
- Wire log: `connector/README.md`; `--suite wire-log`: final-attempt audit equality, uncertainty≠receipt.
- Fleet: `ops/fleet/README.md`; roster/route/generation fences, watchdog<=10s/1s; 1,000 simulated helpers≠Paper/model.
- Load: `ops/load/README.md`; stop probes≠jobs/halt. capture.mjs requires fresh repo dir, retains source/JSON hashes; short samples≠24h.
- Metrics: `ops/metrics/README.md`.
- Reports: `ops/report/README.md`; private joins/escaping/full36k gate.
- Haul/storage: `minds/core/{haul-resume,storage-network}.README.md`; fixed goals/custody. JSON rollback≠SIGKILL.

- Durable jobs: `minds/memory/recovery.README.md` (host/capture).
- Wire logs: `connector/README.md`; Paper `--suite wire-log`: final-attempt audit equality, uncertainty≠receipt; separate log/endpoint examples.
- Fleet: `ops/fleet/README.md`; bounded roster/route/generation fences, watchdog<=10s/1s; tests:1,000 simulated helpers, no Paper/model.
- Load: `ops/load/README.md`; fixed stops≠jobs/halt, short samples≠24h. `node ops/load/capture.mjs <fresh-repo-directory>` retains hashes, refuses overwrite.
- Metrics: `ops/metrics/README.md`; synthetic `ops/load/run.sh --scenario alerts`.

## Physical stories and recovery

- On-call: `ops/oncall/README.md`; `node --test ops/oncall/docs.test.mjs`; owned Paper `CRAFTMAX_ONCALL_PAPER=1 node --test ops/oncall/kill-all.test.mjs`. Reference only; staging owner-descoped/proposal unagreed. Never auto-release incidents.

- Shim: `connector/runtime/aide-shim.md`; `paper.test.mjs`: AIDE or `AIDE_SHIM_BACKEND=coglet-runtime` real WAMR (pinned sibling, build guest-fixture first). `kill.test.mjs`: actual adapter-origin kill through group reap, no local-signal substitute. Safety kill independent of subscriptions.

- Guard/team/mine/recovery: `minds/core/{guard,team,mine,build-resume}.README.md`; fresh walking reconnect confirmation, whole-cell reach. `--only walk-mine` proves quarry only.

- Roof200: OWN05/both classes needs Paper/CRAFTMAX_FILL_AREA=true; rate includes shown receipt, not grading. `product-roof` captures both hosts before effects (`evals/test/replay-roof.test.mjs`). Private prefix≠world/story pass.

- Stories: `evals/stories/product-*.mjs`; private receipt/audit/client/world proof, intact corpus. Reviewed ask/decline else redirect. `until` timeout numeric; request→envelope, act→result.
- Follow: `small-jobs-product` records checkpoints/event/ack IDs. Recovery: real init+parent fsync/ACK before child effects; fence late receipts.

- Client continuation: `judge.md`, `docs/evidence/client-adapter/`; real effects/attribution, permanent uncertainty retirement; no synthetic collect/cache.
- Product replay: `evals/replies/story-map.json`; private AgentSession/both classes; Stop before inference/quotas. Preserve receipts/custody, fail-closed capture, restock facts. Source drift requires real CLI requalification, never hash-only refresh.
- Basement/collective: `minds/core/{basement,owner-team}.README.md`, `minds/basement-{owner,mesh}/README.md`; separate `--only basement|owner-team|basement-owner|golem` exams. Basement: dirt5x5x3/access/escape/haul, FULL inventory, headroom3. Collective: empty audit=0, dismiss extra body. Mesh: `adapter/fixture-terrain.md`; shadows≠digs/items, no runtime RCON excavation/crash recovery.
- Client proof/continuation fences: `judge.md`, `docs/evidence/client-adapter/`; require real effects, attribution and permanent retirement on uncertainty; no synthetic collect/cache replacement.
- Product replay: `evals/replies/story-map.json`; both classes/private AgentSession; Stop before inference/quotas. Preserve custody/receipts/restock; fail closed. Drift needs CLI requalification, not hashes.
- Basement/collective: `minds/core/{basement,owner-team}.README.md`, `minds/basement-{owner,mesh}/README.md`; separate exams. FULL inventory/headroom3; empty audit=0, dismiss extra body. Mesh: `adapter/fixture-terrain.md`; shadows≠digs/items; no runtime RCON excavation/crash recovery.
- Walking haul: `minds/core/walk-haul.README.md`; reconcile every transfer with FULL inventory, not selected hand. `--only walk-haul` proves nine-slot level-ground cargo, not basement/mesh.

## Custody and product qualification

- Connector hour: `connector/README.md`, `paper:hour`3600s, smoke≠hour; mandatory text gate/corpus/private ledger, no retry. `verify-hour.mjs`: wire/audit/owner. Durable host/every-exit evidence, not worker lease.
- Guard: move real visitor; observe exit before re-entry. `helper-guard` captures pre-effect state/receipts; close fences late replies. `--run-ready`≠full readiness.

- Give: pure StackSlots.transfer; ContainerWorld rechecks both inventories after protection callbacks. TransferInteraction skips only our helper-click UI, not protection. Full owner storage never writes/drops. Admit product collection only with delivery capabilities; close controller before grading Stop to prevent follow renewal.
- NBR02/03/OWN19: no reducer. Source-pinned private script checkpoints retain receipts/reconnect, current-source assertions and mind:null; failed/prefix≠story pass.

- OWN15: DirectMindHost/core captures failed routes, Stops/replan before effects; product text mandatory. NBR04: `product-owner-replies`; preserve assertions/text gate.
- Craft: `minds/crafting/{README,furnace.README}.md`: plain slots, intact metadata; durable pre-effect intents + fresh conservation. Empty fuel may burn. Require old-writer quiescence; retain native fencing.
- Low-eye: surface visibility≠action LOS. Basement cuts nearest-first; walking occlusion uses bounded ground inspection, never blind digs. TLS NDJSON: one line/write + TCP_NODELAY; preserve close/drain tests. Restart rotates delegation epoch; story traces rotate before SDK cap.