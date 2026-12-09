# Worker notes

- Survival: `docs/survival-body-ops.md`; kit: `demo/kit-selftest.md`, fresh output. Story status: latest completed main only.

- `minds/model-port/README.md`: token refresh; no partial recordings.

- Survival: `docs/survival-body-ops.md`; kit: `demo/kit-selftest.md`, fresh output. Stories: completed main only.
- Away: `minds/away/README.md`; reference-away replay captures inputs/checkpoints/actions/controls across durable projection. Return admission≠route appearance; reference≠product.
- `minds/model-port/README.md`: token refresh; no partial recordings.
- Native shutdown: `coglets/minecraft-villager/README.md` (ACK after teardown; retain OS-exit proof).

- Hygiene: `scripts/file_size_ratchet.py`; source<1000/minds500 LOC, shrink allowances. Fix model behavior via trace→prompt/schema/grounding+eval, not regex intent routers. Keep safety/auth guards.
- Fabric fixture/bridge: `demo/fabric-server.md` (never log env).

- Delegation: `docs/ideas/wayfolk-owner-delegation.md`; trusted envelope attribution + final admit, durable grants/immediate revocation. Preserve parked work; never replay uncertainty.


- Forestry: `minds/core/forestry.README.md`.


- Villager: `coglets/minecraft-villager/README.md`; model: `minds/model-port/`.
- Learning: `minds/programs/LEARNING.md`; full privacy tags, durable typed expiry; confirm export/replay.

- Golem: `docs/demo/adapter.md`.

- Tickets: no uncertain POST retry (`connector/README.md`).
- Owner-wall: `product-owner-wall` captures clarification/receipts/nested core before effects; receive faults latch flush.


- Compose: `getting-started.md`, `connector/runtime/minecraft-surface.md`, `minds/village-director/README.md`.
- Away: `minds/away/README.md`; product-away full pre-effect capture; reference-away inputs/checkpoints/actions/controls span durable projection. Admission≠route appearance; reference≠product.

- TLS: `OutboxTest`/`SecureEndpointTest`: ordered drain<2s; encrypted replacement blocked despite pongs. Drain/force-close250ms, independent close, one pending ping. WSS: `demo/close-diagnostic.md`.

- Image: `ops/image/PRODUCT.md`; synthetic≠Paper; socket-only EPIPE.

- Gate: `scripts/check.sh fast|full`, driver/minds/evals deps, `CRAFTMAX_GATE_BASE`=base SHA. Preserve ratchets. Full: owned Paper/explicit jobs consent; `notRun`≠pass. Prose-only cheap pass; bad refs/unknown paths fail closed. actionlint; no runner context in job-env.

- Gate: install driver/minds/evals; `scripts/check.sh fast|full`, `CRAFTMAX_GATE_BASE`=base SHA. Preserve ratchets. Full: fresh owned Paper/jobs consent; `notRun`≠pass. Prose-only physical skip; bad refs/unknown paths fail closed. actionlint; no runner context in job-env.

- Security: `docs/adr/001-connector-security.md`; `scripts/check.sh secrets IMAGE.tar`; fuzz: `node --expose-gc --max-old-space-size=128 connector/security/fuzz.mjs`. Redact all credentials. CVEs: #212.

- Wire: `spec/v0.1/` schemas/examples/codes together; Node22+, networknt draft2020-12 subset. Product `act/request/sendRaw` requires trusted `textSafety`; raw probes use fixture-client. Client/import edits require extracted-kit and `driver/test/text-safety.test.mjs` proof.
- Text hosts (#71): shared `~/.craftmax-text-safety`, no tool templates. AgentSession validates before next()/last-hop; session/body ABA fences, logical≠wire IDs. Click≠lease; too_late terminal/no retry. Facts only; recovery needs live producer. Unsupported packs/vocabulary deny. Review AST refresh; tests never refresh.

## Paper lifecycle and conformance

- Paper: `demo/run.sh [--hold]` owns cleanup/ports; register cleanup before join. Nonloopback requires tailnet+WHITELIST≠auth. Data: `$CRAFTMAX_STATE/paper/plugins/CraftmaxAdapter`; no secrets in Git. Viewer1.33.0 incompatible with Paper1.21.8.

- Paper conformance:
  - Drain initial `mc.state` before result/replay assertions. RCON: await first response before marker; read slots individually (whole-inventory SNBT truncates); compare structurally.
  - Containers: separate protection fixture `./gradlew jar`, never bundled in adapter. Paper1.21.8: lowercase `lock`, integer summons center `+0.5`. Legacy mode re-resolves after final gates/preparation; leased mode retains original inventory and refuses equal replacement through custody.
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

- Merchant: closed MCP unions; clone Vec3 snapshots.
- Gate/portal: `client-adapter/README.md`; preserve gravity, raw states and pending-look retirement.
- **Client adapter (`client-adapter/README.md`):**
  - `startEndpoint`: shared `reference-limits.json` budgets/state caps; replay before admission; `afterResult` observes refusals without execution; cleanup failure/>5s fences permanently.
  - LAB≠claims; await release/unwind, never reopen quarantine; stale bridges must not release new ownership. Require server target updates, not predicted air; gate actual windows before clicks; raycast pickup targets; read scalar per-slot RCON paths (`inventory[0]` ≠ selected hand).
- Discovery: `minds/core/discovery.README.md`; test resume budgets, walked edges, fresh inventory/LOS, exhausted returns.
- Upkeep: `minds/away/upkeep.README.md` (reference).
- Survey/roads: core/build-survey.README.md.
- **Minds, grounding, replies, limits, programs & memory:**
  - Core: `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test`; keep core host-I/O-free, correlate wire IDs, await stop ack; never regenerate `pure-1000.jsonl` to mask drift.
  - Grounding (`minds/test/{instructions,instruction-eval}.test.js`): separate original/clarification rays, reject external `job.start`, recheck claim/capabilities/materials at dispatch/replan; receipts=session+sequence; never regenerate `corpus-recordings/`.
  - Observation (`minds/test/observations.test.js`): typed-field prompt projection only; raw `result`/`stuck` untrusted; only explicit owner-defined place aliases trusted.
  - Replies (`minds/test/{reply-filter,owner-reply-gate,owner-text-gate}.test.js`, `evals/replies/`): shared owner roots across helpers/restarts; no uncertainty retry; floored-cell arrivals; premature receipts never settle text.
  - Limits (`minds/test/limits.test.js`, `evals/limits/run.mjs`): one runtime per owner shard; reserve pre-dispatch including replans; keep cross-helper stop fences.
  - Programs: `minds/test/{programs,program-owner}.test.js`, `evals/programs/`; goto=floored cells (half-open-cell/sphere intersection). Whisper `Pip`, not `[AI] Pip`; parse before kit/claim; latch kill/exhaustion. Reject FIFOs with nonblocking open/fd-type gate.
  - Memory: `minds/memory/README.md`, `scoped-memory-privacy.test.js`; atomic IDs/caps, no ban/dedupe eviction. Facts need p_* author/reader projection; shared membership gates authors. Authorless legacy unreadable; checkpoints host-only.
  - Storage tests: `minds/test/memory.test.js`, `evals/jobs/storage-paper.test.mjs`; capacity pre-admit.
  - Villager packs & evals: `node minds/villager/validate-pack.mjs packs/demo-town && node --test minds/villager/`; `node evals/villager/run.mjs` (minds deps, offline guard); require exact coordinate-backed directions/citations.
- **Simulated owners, stories & saved jobs (`evals/jobs/README.md`):**
  - `evals` links driver (`install-links=true`); rerun `npm --prefix evals ci` after driver edits. Pre-login `bot.quit` may be absent (`joinOwner` closes socket). Optimistic clicks: bounded RCON chest polling; fresh `forcedMove` before each RCON teleport/container open. Never retry transfers.
  - Stories: coverage≠execution; status accepts completed main pushes and `(stories)` owner only. Claims mutation: only US-NBR-01 fails; 10m/catalog, 35m CI, unchanged <=180s/story; timeout retains phase/output.
  - Counterfactuals: `evals/counterfactual/README.md` owns trial/stock/rescue/late-receipt invariants. Bad trials harmful; trusted errors invalidate/abort; never repair recordings.
  - Saved jobs: disposable loopback; no endpoint overrides/retries. One connector,1..4 slots; scoped reset/cleanup, leased follow plot. Drain/serialize; `CRAFTMAX_ISOLATION_PAPER=1`. Product give=`mc.give`/`ownerDelivery`.

## Operators and replay

- Operator: README/tags/assets≠delivery/certification; dry-run release default. Java tests need driver+connector deps. Setup: `session-gotchas.md`.
- **AIDE & MCP:**
  - AIDE0.6/FL-1: method-first UUID notices/sense; catalog hello retains subscriptions, presence resets. Strict flat schemas. V4/idle: `connector/README.md`.
  - Scale: `ops/aide-scale/README.md`; `surface.event` ack=start≠completion. Cgroup CPU includes bwrap descendants; retain failures/stops.
  - Reuse: inspect `coworld-minecraft` (`bot/sdk/schema.js`, `docs/OSS-SKILLS.md`, `docs/CAPABILITIES.md`) before re-porting; MIT/Apache-2.0 only.
  - MCP (`driver/test/mcp.test.mjs`, `--suite mcp --suite examples`): test real SDK stdio; flatten args retaining `oneOf`/`not`/`ref`; close fixture connector pre-mutation; verify Mineflayer/RCON separately.
- Replies replay: strict policy, pre-effect ACK order, unsent-text retirement.
- Aggregate replay: retain all-ID/both-class journals/exact guarded commands; exclude failed prefixes; never reconstruct tapes. Check CI ceil(chars/4) note budget plus doctor.
- Replay: `evals/replay/README.md`, `docs/evidence/replay-aggregate-b6.md`. Census≠execution≠world pass. Private tapes outside Git/artifacts; offline/late-reply fences. World: Linux/shared lease, pinned scenes/results/plot/pose/health, final NBT clone.

- Timeline/inspector: `ops/{timeline,inspector}/README.md`; trusted journals/digests, refusals≠job failures; prose withheld, roof capture≠world replay.
- Remaining recovery: `minds/core/remaining-resume.README.md` owns fresh-session stop/hazard/invalidation and source-vantage query fences. Fixed baselines; offline JSON restoration≠SIGKILL.



- Reports: `ops/report/README.md`; private in-window joins/escaping/full36k gate.

- Haul/storage: `minds/core/{haul-resume,storage-network}.README.md`; fixed goals/custody. JSON rollback≠SIGKILL.

- Durable jobs: `minds/memory/recovery.README.md` (host/capture).
- Wire logs: `connector/README.md`; Paper `--suite wire-log`: final-attempt audit equality, uncertainty≠receipt; separate log/endpoint examples.
- Fleet: `ops/fleet/README.md`; bounded roster/route/generation fences, watchdog<=10s/1s; tests:1,000 simulated helpers, no Paper/model.
- Load (#80): `ops/load/README.md`; fixed stop probes≠jobs/halt proof. `node ops/load/capture.mjs <fresh-repo-directory>` refuses overwrite, retains source/JSON hashes; short samples≠24h stability.
- Metrics: `ops/metrics/README.md`; synthetic `ops/load/run.sh --scenario alerts`.

## Physical stories and recovery

- On-call: `ops/oncall/README.md`; `node --test ops/oncall/docs.test.mjs`; owned Paper `CRAFTMAX_ONCALL_PAPER=1 node --test ops/oncall/kill-all.test.mjs`. Reference only; staging owner-descoped/proposal unagreed. Never auto-release incidents.

- Shim: `connector/runtime/aide-shim.md`; Paper test: AIDE or `AIDE_SHIM_BACKEND=coglet-runtime` real WAMR (pinned sibling/guest-fixture). Kill test requires actual adapter-origin group reap, not local signals; independent of subscriptions.

- Guard/team/mine/recovery: `minds/core/{guard,team,mine,build-resume}.README.md`; fresh walking reconnect confirmation, whole-cell reach. `--only walk-mine` proves quarry only.

- Roof200: `driver/test/roof-host.test.mjs`, `evals/stories/product-roof.test.mjs`; OWN05/both classes needs Paper/CRAFTMAX_FILL_AREA=true; rate includes shown receipt, not grading.
- Roof200: OWN05/both classes needs Paper/CRAFTMAX_FILL_AREA=true; rate includes shown receipt, not grading. `product-roof` captures both hosts before effects (`evals/test/replay-roof.test.mjs`). Private prefix≠world/story pass.

- Stories: `evals/stories/product-*.mjs`; private receipt/audit/client/world proof, intact corpus. Reviewed ask/decline else redirect. `until` timeout numeric; request→envelope, act→result.
- Follow: `small-jobs-product` records checkpoints/event/ack IDs. Recovery: real init+parent fsync/ACK before child effects; fence late receipts.

- Client proof/continuation fences: `judge.md`, `docs/evidence/client-adapter/`; require real effects, attribution and permanent retirement on uncertainty; no synthetic collect/cache replacement.
- Product replay: `evals/replies/story-map.json`; private AgentSession/both classes; Stop before inference/quotas. Preserve receipts/custody, fail-closed capture, restock facts. Source drift requires real CLI requalification, never hash-only refresh.
- Basement/collective: core/basement and owner-team READMEs; `minds/basement-{owner,mesh}/README.md`. Separate physical exams, FULL inventory/headroom3, empty audit=0. Mesh: `adapter/fixture-terrain.md`; shadows≠digs/items, no RCON excavation/crash claim.
- Walking haul: `minds/core/walk-haul.README.md`; reconcile every transfer with FULL inventory, not selected hand. `--only walk-haul` proves nine-slot level-ground cargo, not basement/mesh.

## Custody and product qualification

- Connector hour: `connector/README.md`, `paper:hour`3600s; smoke≠hour. Shared production text/corpus/private ledger; no bypass/retry. `verify-hour.mjs`: wire/audit/owner. Durable host, every-exit evidence commit/push, not worker lease.
- Guard: move real visitor; observe exit before re-entry. `helper-guard` captures pre-effect state/receipts; close fences late replies. `--run-ready`≠full readiness.

- Give: pure StackSlots.transfer; ContainerWorld rechecks both inventories after protection callbacks. TransferInteraction skips only our helper-click UI, not protection. Full owner storage never writes/drops. Admit product collection only with delivery capabilities; close controller before grading Stop to prevent follow renewal.
- NBR02/03/OWN19: no reducer. Source-pinned private script checkpoints retain receipts/reconnect, current-source assertions and mind:null; failed/prefix≠story pass.

- OWN15: DirectMindHost/core captures failed routes, Stops/replan before effects; product text mandatory. NBR04: `product-owner-replies`; preserve assertions/text gate.
- Craft: `minds/crafting/{README,furnace.README}.md`: plain slots, intact metadata; durable pre-effect intents + fresh conservation. Empty fuel may burn. Require old-writer quiescence; retain native fencing.
- Custody: `adapter/custody/README.md`; grants OFF pending native binder/qualification. Group final world/container+inventory setters under one original receipt; preview/restore advance separately. Capture before till/terrain callbacks; never refresh between subacts. Stage API addresses with terminal graphs atomically; refused stages publish neither. Semantic receivers discover ancestry; actual fixed stores revoke. Modeled≠native proof. Bootstrap-only/weak identity; owned TMPDIR.
- Low-eye: surface visibility≠action LOS. Basement cuts nearest-first; walking occlusion uses bounded ground inspection, never blind digs. TLS NDJSON: one line/write + TCP_NODELAY; preserve close/drain tests. Restart rotates delegation epoch; story traces rotate before SDK cap.