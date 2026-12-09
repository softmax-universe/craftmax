# Worker notes
- Usage: `minds/model-port/USAGE.md`; onUsage, actual model/rates, per-process metrics; model-usage/llm-usage tests.

## Required invariants

- Boundaries `project.md`; acceptance `judge.md`; setup/resume/unknown-write reconciliation and failure triage: `session-gotchas.md`. Never repair recordings/reconstruct tapes/count `notRun` as pass.
- `docs/adr/001-connector-security.md`: redact credentials/no env logs. `spec/v0.1/` schemas/examples/codes together (Node22+/networknt draft2020-12 subset). Product `act/request/sendRaw`: trusted `textSafety`; raw probes fixture-client. Client/import proof: extracted-kit + `driver/test/text-safety.test.mjs`; AST before census refresh, never refresh in tests.
- Text #71 (policy in `project.md`): shared `~/.craftmax-text-safety`, no tool templates; validate before next()/last-hop, session/body ABA fences. Logical≠wire IDs; click≠revocation lease; `too_late` terminal/no retry. Facts only, live recovery producer, non-demo packs/vocabulary fail closed. `product-owner-wall` pre-effect clarification/receipts/nested core; receive faults latch flush.
- Uncertain POST/transfers/text never retry (`connector/README.md`). Trusted delegation envelope + final admission, durable grants/immediate revocation; preserve parked work, never replay uncertainty (`docs/ideas/wayfolk-owner-delegation.md`).
- `scripts/file_size_ratchet.py`: source<1000/minds500 LOC/shrink allowances. Model faults: trace→prompt/schema/grounding+eval, not regex routing; retain safety/auth. Install driver/minds/evals, preserve ratchets, `CRAFTMAX_GATE_BASE`=base SHA; full needs fresh owned Paper/jobs consent. Prose-only physical skip; bad refs/unknown paths fail closed. actionlint; no runner context in job-env.

## Paper, transport and clients

- `demo/run.sh [--hold]` owns cleanup/ports; register cleanup before join, JDK before export; watchdog40m catalog/15m others, retain suites/deadlines. Nonloopback needs tailnet+WHITELIST≠auth. State `$CRAFTMAX_STATE/paper/plugins/CraftmaxAdapter`; homedir≠HOME, no secrets in Git. Viewer1.33.0≠Paper1.21.8. Fabric `demo/fabric-server.md`: proxy compression off (login race).
- Conformance: drain initial `mc.state`; await first RCON response before marker, compare structurally, read slots individually (whole-inventory SNBT truncates). Paper1.21.8 lowercase `lock`, integer summons center `+0.5`. Separate protection fixture `./gradlew jar`, never bundle in `craftmax-adapter.jar`. Resolve live inventories after final snapshot/access/deadline gates (tile replacement trap).
- `core/BlockWork`: recheck each tick/after protection callbacks with generation/cancel fences; count-only hand edits need `sendEquipmentChange` (63→64). `stuck`: TaskRunner 3s monotonic, not ticks. Give: pure StackSlots.transfer, recheck both inventories post-callback; TransferInteraction skips only helper-click UI, not protection; full owner storage never writes/drops. Product collection requires delivery capabilities; close controller before grading Stop (follow renewal).
- Menu: NBT name=`{type:"string",value:...}`, nullable HashedSlot `window_click.cursorItem`; fence window/choices, cancel bottom/shift/number/drop/drag; local Stop online/offline. Driver `ws`1s handshake destroys TCP/wakes requests, no retry.
- Opening restarts Paper: restore `open all` via fresh RCON before cleanup; canonical UUID cohorts. Retain phase/time/status/signal/error/output; `CRAFTMAX_CLOSE_EVIDENCE` logs. Kill/release clean both latches; pre-action audit baseline. Villager tokens echo; close runtime on transport/kill/policy replacement. Optional composites: `docs/demo/wire.md#optional-composites` owns bounds/deadlines/claim-visible reads; native commits/skips same tick, required give separate. Limits: idempotency before admission, audit refusals, full UTF-8 caps.
- TLS (`OutboxTest`/`SecureEndpointTest`): ordered drain<2s; encrypted replacement blocked despite pongs. Drain/force-close250ms, independent close, one pending ping. NDJSON one line/write + TCP_NODELAY; preserve drain/close tests. WSS: `demo/close-diagnostic.md`; image socket-only EPIPE: `ops/image/PRODUCT.md`.
- Connector/mesh: `connector/{README.md,runtime/README.md}`. `test_host_turn.py`: checkpoints, no timer/SDK/watchdog changes. SIGUSR1 stops/reaps; persist durable kill/cancellation. `poll_child` masks polls only, restores in `finally`, checks detachment; never mask DB/fsync/queues/waits or swallow `TimeoutExpired`; test locked `_poll`/`send`, EOF stderr. String hold IDs; revoke after fresh-generation health, no drain cancellation; ready lease≤grant + post-fsync fence. Expiry test: admit early, fsync entered<expiry≤released.
- Faults arm at `mc.state.task`; separate dedup/replay tests, live proxy controls/close tracking. Restart: force-load plots, jitter1–2s→2–4s (hello reset), recovery10s/no replay; rotate delegation epoch and story traces before SDK cap.
- Client transport/lifecycle/native profiles: `client-adapter/README.md`; enforce replay/permanent-quarantine/ownership/native-evidence fences. Scalar RCON: `inventory[0]`≠selected hand. Survival `client-adapter/survival-skills.md`.

## Minds, owners and recovery

- `minds/README.md`: host-I/O-free core, wire IDs/stop ack; fixed `pure-1000.jsonl`. Grounding: separate original/clarification rays, reject external `job.start`, recheck claims/capabilities/materials at dispatch/replan; receipts=session+sequence, fixed `corpus-recordings/`. Prompts: typed fields only, raw `result`/`stuck` untrusted; trust only explicit owner-defined place aliases.
- `minds/test/{reply-filter,owner-reply-gate,owner-text-gate,limits}.test.js`, `evals/{replies,limits}/`: shared owner roots across restarts/helpers, floored arrivals, no premature text settlement; one runtime/owner shard, pre-dispatch/replan reservations, cross-helper Stop. Replay: strict reference policy/pre-effect ack/unsent-text retirement.
- `minds/test/{programs,program-owner}.test.js`: `mc.goto` floored-cell receipts/half-open-cell sphere intersection; whisper `Pip`, not `[AI] Pip`; parse before kit/claim gates; latch kill/exhaustion; nonblocking open+fd-type gate rejects FIFOs. Learning `minds/programs/LEARNING.md`: privacy tags/typed durable expiry; confirm export/replay.
- Memory: `minds/memory/README.md#scoped-fact-privacy`, `#files-and-commit-protocol`; `scoped-memory-privacy.test.js`. Model token refresh/no partial recordings: `minds/model-port/README.md`.
- Saved jobs/disposable server/plot custody: `evals/jobs/README.md`. Driver links (`install-links=true`): reinstall after driver edits. Pre-login `bot.quit` may be absent (`joinOwner` closes socket). Bounded RCON chest polling/fresh `forcedMove` each teleport/open, no transfer retry. Legacy give unsupported; product `mc.give`/`ownerDelivery` custody.
- Stories: coverage≠execution; completed-main pushes + `(stories)` owner only. Claims mutation only US-NBR-01 fails; 10m/catalog,35m CI,<=180s/story, retain timeout phase/output. `evals/counterfactual/README.md`: bad trials harmful, trusted errors invalidate/abort; trial/stock/rescue/late-receipt invariants remain binding.
- Recovery: `project.md`, `minds/memory/recovery.README.md`, `minds/core/storage-network.README.md`; fixed goals/custody/hazard/invalidation/source-vantage fences, JSON≠SIGKILL. Discovery/survey: `minds/core/{discovery,build-survey}.README.md`; upkeep: `minds/away/upkeep.README.md`.
- Craft/furnace slots/intents/conservation/writer fencing: `minds/crafting/{README,furnace.README}.md`; empty fuel may burn. Low-eye visibility≠action LOS: basement nearest-first cuts, bounded ground inspection for walking occlusion, never blind digs.

## Physical and replay acceptance

- `evals/replay/README.md`, `docs/evidence/replay-aggregate-b6.md`: census≠execution≠world pass; all-ID/both-class journals + exact guarded commands, exclude failed prefixes. Private tapes outside Git/artifacts; offline/late-reply fences. World: Linux/shared lease, pinned scenes/results/plot/pose/health, final NBT clone. Check CI ceil(chars/4) budget + doctor.
- Product replay: `evals/replies/story-map.json`; private AgentSession/both classes, Stop before inference/quotas; preserve receipts/custody, fail-closed capture/restock facts. Drift requires real CLI requalification, never hash-only refresh. `evals/stories/product-*.mjs`: private receipt/audit/client/world proof, intact corpus; reviewed ask/decline else redirect; numeric `until`, request→envelope, act→result.
- Roof200 OWN05/both classes: Paper/`CRAFTMAX_FILL_AREA=true`; rate includes shown receipt, not grading; `product-roof` captures both hosts pre-effect (`evals/test/replay-roof.test.mjs`). Private prefix≠world/story pass. `small-jobs-product`: checkpoints/event/ack IDs; recovery real init+parent fsync/ACK before child effects, fence late receipts. NBR02/03/OWN19 no reducer: source-pinned private script checkpoints retain receipts/reconnect/current-source assertions/`mind:null`; failed/prefix≠pass. OWN15 DirectMindHost/core captures failed routes/Stops/replan pre-effect, product text mandatory; NBR04 `product-owner-replies` assertions/text gate intact.
- Guard/team/mine: `minds/core/{guard,team,mine}.README.md`; fresh walking reconnect confirmation, whole-cell reach; `--only walk-mine` quarry only. Move real visitor, observe exit before re-entry; `helper-guard` pre-effect state/receipts + late-reply close fence; `--run-ready`≠full readiness.
- Basement/cargo/mesh: `project.md`, `minds/core/basement.README.md`; distinct `--only basement|owner-team|basement-owner|golem` exams. Collective empty audit=0/dismiss extra body. `adapter/fixture-terrain.md`: shadows≠digs/items, no runtime RCON excavation/crash recovery. `minds/core/walk-haul.README.md`: FULL inventory each transfer; `--only walk-haul` nine-slot level cargo, not basement/mesh. Golem: `docs/demo/adapter.md`.
- `connector/README.md`: `--suite wire-log` final-attempt audit equality, uncertainty≠receipt; separate log/endpoint examples. Hour (`#actual-wall-hour-measurement`): `paper:hour`3600s/`verify-hour.mjs`, smoke≠hour; detached durable host/every-exit raw evidence commit/push, not worker lease; no text bypass/retry.

- TLS: `OutboxTest`/`SecureEndpointTest`: ordered drain<2s; encrypted replacement blocked despite pongs. Drain/force-close250ms, independent close, one pending ping. WSS: `demo/close-diagnostic.md`.
- TLS: `OutboxTest`/`SecureEndpointTest`: ordered drain<2s, replacement blocked despite pongs; force-close250ms, independent close/one ping. WSS: `demo/close-diagnostic.md`.
- Operators: `ops/{timeline,inspector,fleet,load,metrics,oncall}/README.md`; reports in `project.md`. Trusted journals/digests, refusals≠job failures; withhold prose, roof capture≠operator/world replay. Fleet roster/route/generation fences, watchdog<=10s/1s;1,000 simulated≠Paper/model. Fixed load stops≠jobs/halt, short≠24h. On-call reference/staging owner-descoped/proposal unagreed; never auto-release incidents. README/tags/assets≠certification; release dry-run default; Java tests need driver+connector deps.

## Suggested mechanisms

- Gate: driver/minds/evals deps; `scripts/check.sh fast|full`, `CRAFTMAX_GATE_BASE`=base SHA. Keep ratchets; full needs owned Paper/jobs consent, `notRun`≠pass. Only prose skips physical; unknown fails closed. actionlint; no runner context in job-env.

- Security commands: `docs/adr/001-connector-security.md`; redact credentials. CVEs:#212.

- Wire: schemas/examples/codes together; Node22+/networknt2020-12 subset. Product sends need trusted `textSafety`; raw probes use fixture-client. Client/import edits need extracted-kit/text-safety proof.
- Text hosts (#71): shared `~/.craftmax-text-safety`, no tool templates. AgentSession validates next()/last-hop; session/body ABA fences, logical≠wire IDs. Click≠lease; too_late terminal/no retry. Facts only; recovery needs live producer. Non-demo packs/vocabulary fail closed; review AST delta, no test refresh.

## Paper lifecycle and conformance

- Paper: `demo/run.sh [--hold]` owns cleanup/ports. JDK before export; watchdog40m catalog/15m others. Retain suites/deadlines. Data: `$CRAFTMAX_STATE/paper/plugins/CraftmaxAdapter`; never commit secrets.

- Paper conformance:
  - Drain initial `mc.state` before result/replay assertions. RCON: await first response before marker; read slots individually (whole-inventory SNBT truncates); compare structurally.
  - Containers: separate protection fixture `./gradlew jar`, never in adapter jar. Paper1.21.8: lowercase `lock`, summon center `+0.5`. No-callback transfers resolve live inventory after final snapshot/access/deadline gates (tile replacement).
  - `core/BlockWork` rechecks each tick and after protection callbacks with generation/cancel fences; count-only hand edits need `sendEquipmentChange` (63→64 regression). `stuck` uses TaskRunner's 3s monotonic gate, never tick budgets.
  - Menu: NBT name=`{type:"string",value:...}`, nullable HashedSlot `window_click.cursorItem`. Fence window/choices; cancel bottom/shift/number/drop/drag; local Stop online/offline. Driver `ws`1s handshake destroys TCP/wakes requests, no retry.
  - Opening: fresh RCON `open all` after restart. Keep phase/time/status/signal/error/output and `CRAFTMAX_CLOSE_EVIDENCE` logs. Canonical UUIDs, both kill latches clean, pre-action audit baseline.
  - `villager`: echo click tokens (`node evals/stories/run.mjs --id US-VIL-01`..`04`); close runtime on transport/kill/policy replacement; never regenerate recordings.
  - Optional composites (`docs/demo/wire.md`): default off; claim/visibility reads, post-receipt deadlines, same-tick native commits/skips; collect<=96 candidates/64 breaks. Required give is separate (#180).
  - Limits (`--suite limits`): idempotency before admission, audit refusals, full UTF-8 byte caps.
- Mesh/faults: `connector/{README,runtime/README}.md`.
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
  - Grounding (`minds/test/instruction-eval.test.js`): original/clarification rays separate; reject external `job.start`; dispatch/replan rechecks claim/capabilities/materials. Receipts=session+sequence; never regenerate corpus.
  - Observation: typed-field prompt projection only; raw `result`/`stuck` untrusted; only explicit owner-defined place aliases trusted.
  - Replies (`evals/replies/`): shared owner roots across helpers/restarts; no uncertainty retry; floored-cell arrivals; premature receipts never settle text.
  - Limits (`evals/limits/`): one runtime/owner shard, pre-dispatch/replan reservation, cross-helper stop fences.
  - Programs (`minds/test/programs.test.js`, `program-owner.test.js`, `evals/programs/`): goto=floored cells; test half-open-cell/sphere intersection. Whisper `Pip`, not `[AI] Pip`; parse before kit/claim gates; latch kill/exhaustion; reject FIFOs via nonblocking open/fd-type gate.
  - Memory (`minds/memory/README.md`): atomic IDs/caps; never evict bans/dedupe. Facts need `p_*` author and reader projection; shared membership gates authors too. Authorless legacy unreadable, checkpoints host-only. Test: `scoped-memory-privacy.test.js`.
  - Villager packs/evals: `minds/villager/README.md`; minds deps/offline guard; require exact coordinate-backed directions/citations.
- **Owners/stories/jobs (`evals/jobs/README.md`):**
  - `evals` links driver (`install-links=true`); rerun `npm --prefix evals ci` after driver edits. Pre-login `bot.quit` may be absent (`joinOwner` closes socket). Optimistic clicks: bounded RCON chest polling; fresh `forcedMove` before each RCON teleport/container open. Never retry transfers.
  - Stories: coverage≠execution; completed main/`(stories)` owner only. Claims mutation: only US-NBR-01 fails; 10m/catalog,35m CI,<=180s/story; retain timeout phase/output.
  - Counterfactuals: `evals/counterfactual/README.md` owns trial/stock/rescue/late-receipt invariants. Bad trials harmful; trusted errors invalidate/abort; never repair recordings.
  - Saved jobs: disposable loopback only, no endpoint overrides/retries. One connector,1..4 owner/body slots; force-load, scoped reset/drops, body-ID cleanup, follow leased plot. Drain/serialize. `CRAFTMAX_ISOLATION_PAPER=1` proves foreign isolation. Legacy give unsupported; product uses required `mc.give`/`ownerDelivery` custody.

## Operators and replay

- Operator: `session-gotchas.md`; README/tags/assets≠delivery/certification. Dry-run release default; Java tests need driver+connector deps.
- **AIDE & MCP:**
  - FL-3: `examples/aide-fast-loop/README.md`; public stub/AIDE endpoint only. Follow start≠terminal; stub counts≠harness telemetry; offline≠Paper/5min.
  - AIDE0.6/FL-1: method-first UUID notices/sense; catalog hello retains subscriptions, presence resets. Strict flat schemas. V4/idle: `connector/README.md`.
  - Scale: `ops/aide-scale/README.md`; `surface.event` ack=start≠completion. Cgroup CPU includes bwrap descendants; retain failures/stops.
  - Reuse: inspect `coworld-minecraft` (`bot/sdk/schema.js`, `docs/OSS-SKILLS.md`, `docs/CAPABILITIES.md`) before re-porting; MIT/Apache-2.0 only.
  - MCP (`driver/test/mcp.test.mjs`): real SDK stdio; retain `oneOf`/`not`/`ref`; close fixture connector before mutation; separate Mineflayer/RCON proof.
- Replies replay: strict reference policy, pre-effect ack order, unsent-text retirement. Limits: project notes.
- Resume: reconcile unknown creation/save outcomes and read back WIP/PR/effects before resend; cleared holds/new IDs prove nothing. Never infer lock/disk causes, kill unrelated writers or bypass guards (`session-gotchas.md`).

- Aggregate replay: retain all-ID/both-class journals/exact guarded commands; exclude failed prefixes; never reconstruct tapes. Check CI ceil(chars/4) note budget plus doctor.
- Replay: `evals/replay/README.md`, `docs/evidence/replay-aggregate-b6.md`. Census≠execution≠world pass. Private tapes outside Git/artifacts; offline/late-reply fences. World: Linux/shared lease, pinned scenes/results/plot/pose/health, final NBT clone.

- Timeline/inspector: `ops/{timeline,inspector}/README.md`; trusted journal/digests, refusals≠job failures. Prose withheld; roof capture≠operator/world replay.
- Remaining recovery: `minds/core/remaining-resume.README.md` owns fresh-session stop/hazard/invalidation and source-vantage query fences. Fixed baselines; offline JSON restoration≠SIGKILL.

- Reports: `ops/report/README.md`; private joins/escaping/full36k gate.
- Haul/storage: `minds/core/{haul-resume,storage-network}.README.md`; fixed goals/custody. JSON rollback≠SIGKILL.

- Durable jobs: `minds/memory/recovery.README.md`.
- Wire logs: `connector/README.md`; `--suite wire-log`: final-attempt audit equality, uncertainty≠receipt; separate log/endpoint examples.
- Fleet: `ops/fleet/README.md`; bounded roster/route/generation fences, watchdog<=10s/1s; tests:1,000 simulated helpers, no Paper/model.
- Load: `ops/load/README.md`; fixed stops≠jobs/halt, short samples≠24h. `node ops/load/capture.mjs <fresh-repo-directory>` retains hashes, refuses overwrite.
- Metrics: `ops/metrics/README.md`; synthetic `ops/load/run.sh --scenario alerts`.

## Physical stories and recovery

- On-call: `ops/oncall/README.md` owns docs/Paper commands. Reference only; staging owner-descoped/proposal unagreed. Never auto-release incidents.

- Shim: `connector/runtime/aide-shim.md`; real pinned AIDE/WAMR Paper, guest-fixture built first; actual adapter-origin kill through group reap, not local signal. Safety kill independent of subscriptions.

- Guard/team/mine/recovery: `minds/core/{guard,team,mine,build-resume}.README.md`; fresh walking reconnect confirmation, whole-cell reach. `--only walk-mine` proves quarry only.

- Roof200: OWN05/both classes needs Paper/CRAFTMAX_FILL_AREA=true; rate includes shown receipt, not grading. `product-roof` captures both hosts before effects (`evals/test/replay-roof.test.mjs`). Private prefix≠world/story pass.

- Stories: `evals/stories/product-*.mjs`; private receipt/audit/client/world proof, intact corpus. Reviewed ask/decline else redirect. `until` timeout numeric; request→envelope, act→result.
- Follow: `small-jobs-product` records checkpoints/event/ack IDs. Recovery: real init+parent fsync/ACK before child effects; fence late receipts.

- Client proof: `judge.md`, `docs/evidence/client-adapter/`; real effects/attribution, retire uncertainty; no synthetic collect/cache replacement.
- Product replay: `evals/replies/story-map.json`; both classes/private AgentSession; Stop before inference/quotas. Preserve custody/receipts/restock; fail closed. Drift needs CLI requalification, not hashes.
- Basement/collective: `minds/core/{basement,owner-team}.README.md`, `minds/basement-{owner,mesh}/README.md`; separate exams. FULL inventory/headroom3, empty audit=0, dismiss extra body. Mesh shadows≠digs/items; no runtime RCON excavation/crash recovery.
- Walking haul: `minds/core/walk-haul.README.md`; every transfer needs FULL inventory. `--only walk-haul`=nine-slot level cargo, not basement/mesh.

## Custody and product qualification

- Connector hour: `connector/README.md`, `paper:hour`3600s, smoke≠hour; mandatory text gate/corpus/private ledger, no retry. `verify-hour.mjs`: wire/audit/owner. Durable host/every-exit evidence, not worker lease.
- Guard: move real visitor; observe exit before re-entry. `helper-guard` captures pre-effect state/receipts; close fences late replies. `--run-ready`≠full readiness.

- Give: pure StackSlots.transfer; both inventories rechecked after protection callbacks. TransferInteraction skips only helper UI, not protection. Full storage never writes/drops. Collection needs delivery capabilities; close controller before Stop grading (follow renewal).
- NBR02/03/OWN19: no reducer. Source-pinned private script checkpoints retain receipts/reconnect, current-source assertions and mind:null; failed/prefix≠story pass.

- OWN15: DirectMindHost/core captures failed routes, Stops/replan before effects; product text mandatory. NBR04: `product-owner-replies`; preserve assertions/text gate.
- Craft: `minds/crafting/{README,furnace.README}.md`: plain slots, intact metadata; durable pre-effect intents + fresh conservation. Empty fuel may burn. Require old-writer quiescence; retain native fencing.
- Low-eye: visibility≠action LOS. Basement nearest-first; bounded ground inspection, never blind digs. TLS NDJSON one line/write+TCP_NODELAY; keep close/drain tests. Restart rotates delegation epoch; traces rotate before SDK cap.
- `scripts/check.sh fast|full`; `scripts/check.sh secrets IMAGE.tar`; `node --expose-gc --max-old-space-size=128 connector/security/fuzz.mjs` (CVEs #212).
- `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test`; `node minds/villager/validate-pack.mjs packs/demo-town && node --test minds/villager/`; `node evals/villager/run.mjs` (minds deps/offline guard), coordinate-backed directions/citations required.
- `npm --prefix evals ci`; `npm --prefix connector run paper:restart`; `node evals/stories/run.mjs --id US-VIL-01` through `04`; `CRAFTMAX_ISOLATION_PAPER=1` proves foreign isolation.
- MCP: `driver/test/mcp.test.mjs`, `--suite mcp --suite examples`; real SDK stdio, retain `oneOf`/`not`/`ref`, close fixture connector pre-mutation, Mineflayer/RCON separately. Hello hints/flat+nested schemas/digest, wire unchanged. AIDE/FL-3: `project.md`; public-stub start≠terminal/counts≠harness telemetry/offline≠Paper. Scale: `ops/aide-scale/README.md`; ack=start≠completion, cgroup includes bwrap descendants, retain failures/stops.
- `node ops/load/capture.mjs <fresh-repo-directory>` refuses overwrite/retains source+JSON hashes; `ops/load/run.sh --scenario alerts`; `node --test ops/oncall/docs.test.mjs`; owned Paper `CRAFTMAX_ONCALL_PAPER=1 node --test ops/oncall/kill-all.test.mjs`.
