# Worker notes

- Clear floors: filter before allocation/approach/read; keep box cap/fallback parity. `--suite optional`: recorded structures/full-depth floor comparison.


- Usage: `minds/model-port/USAGE.md`; preserve metering/replies/replay. Run its tests + `driver/test/quickstart-usage-package.test.mjs`; align Docker allowlist/writable `/usage`.



## Required invariants

- Boundaries `project.md`; acceptance `judge.md`; setup/resume/unknown-write reconciliation and failure triage: `session-gotchas.md`. Never repair recordings/reconstruct tapes/count `notRun` as pass.
- `docs/adr/001-connector-security.md`: redact credentials/no env logs. `spec/v0.1/` schemas/examples/codes together (Node22+/networknt draft2020-12 subset). Product `act/request/sendRaw`: trusted `textSafety`; raw probes fixture-client. Client/import proof: extracted-kit + `driver/test/text-safety.test.mjs`; AST before census refresh, never refresh in tests.
- Text #71 (policy in `project.md`): shared `~/.craftmax-text-safety`, no tool templates; validate before next()/last-hop, session/body ABA fences. Logical≠wire IDs; click≠revocation lease; `too_late` terminal/no retry. Facts only, live recovery producer, non-demo packs/vocabulary fail closed. `product-owner-wall` pre-effect clarification/receipts/nested core; receive faults latch flush.
- Uncertain POST/transfers/text never retry (`connector/README.md`). Trusted delegation envelope + final admission, durable grants/immediate revocation; preserve parked work, never replay uncertainty (`docs/ideas/wayfolk-owner-delegation.md`).
- `scripts/file_size_ratchet.py`: source<1000/minds500 LOC/shrink allowances. Model faults: trace→prompt/schema/grounding+eval, not regex routing; retain safety/auth. Install driver/minds/evals, preserve ratchets, `CRAFTMAX_GATE_BASE`=base SHA; full needs fresh owned Paper/jobs consent. Prose-only physical skip; bad refs/unknown paths fail closed. actionlint; no runner context in job-env.

## Paper, transport and clients

- `demo/run.sh [--hold]` owns cleanup/ports; cleanup before join, JDK before export; retain suites/deadlines, watchdog40m catalog/15m others. Nonloopback: tailnet+WHITELIST≠auth. State `$CRAFTMAX_STATE/paper/plugins/CraftmaxAdapter`; homedir≠HOME; no Git secrets. Viewer1.33.0≠Paper1.21.8. Fabric `demo/fabric-server.md`: disable proxy compression (login race).
- Conformance: drain initial `mc.state`; await first RCON response before marker, compare structurally, read slots individually (whole-inventory SNBT truncates). Paper1.21.8 lowercase `lock`, integer summons center `+0.5`. Separate protection fixture `./gradlew jar`, never bundle in `craftmax-adapter.jar`. Resolve live inventories after final snapshot/access/deadline gates (tile replacement trap).
- `core/BlockWork`: recheck each tick/after protection callbacks with generation/cancel fences; count-only hand edits need `sendEquipmentChange` (63→64). `stuck`: TaskRunner 3s monotonic, not ticks. Give: pure StackSlots.transfer, recheck both inventories post-callback; TransferInteraction skips only helper-click UI, not protection; full owner storage never writes/drops. Product collection requires delivery capabilities; close controller before grading Stop (follow renewal).
- Menu: NBT name=`{type:"string",value:...}`, nullable HashedSlot `window_click.cursorItem`; fence window/choices, cancel bottom/shift/number/drop/drag; local Stop online/offline. Driver `ws`1s handshake destroys TCP/wakes requests, no retry.
- Opening restarts Paper: fresh RCON `open all` before cleanup; canonical UUID cohorts. Keep phase/time/status/signal/error/output (`CRAFTMAX_CLOSE_EVIDENCE`). Kill/release clean both latches; fresh audit baseline. Echo villager tokens; transport/kill/policy replacement closes runtime. Optional bounds/deadlines/claim-visible reads: `docs/demo/wire.md#optional-composites`; native commit/skip same tick; required give separate. Limits: idempotency before admission, refusal audit, full UTF-8 caps.
- TLS (`OutboxTest`/`SecureEndpointTest`): ordered drain<2s; encrypted replacement blocked despite pongs. Drain/force-close250ms, independent close, one pending ping. NDJSON one line/write + TCP_NODELAY; preserve drain/close tests. WSS: `demo/close-diagnostic.md`; image socket-only EPIPE: `ops/image/PRODUCT.md`.
- Connector/mesh: `connector/{README.md,runtime/README.md}`. `test_host_turn.py`: checkpoint without SDK/watchdog changes. `poll_child` restores masks in finally; never mask DB/fsync/queues/waits. Preserve SIGUSR1 reap, durable cancellation, string hold IDs and fresh-generation health. Lease expiry≤grant; recheck after fsync.
- Faults arm at `mc.state.task`; separate dedup/replay tests, live proxy controls/close tracking. Restart: force-load plots, jitter1–2s→2–4s (hello reset), recovery10s/no replay; rotate delegation epoch and story traces before SDK cap.
- `area-max-cells`: clamp plans/collect snapshots to96 before effects; >96 receipts cause1006. Never relax validation/truncate evidence. Repro: `connector/paper/area-cap.sh`; audit `docs/evidence/reconnect-area-cap/`.
- 35s1006 may be AIDE30s deadline+Connector5s grace despite pongs. Inspect backoff `cause`/`receiveAgeMs`/`pendingAction` first. `npm --prefix connector run paper:build-liveness`: owned-Paper95s relay baseline≠live fix (`docs/evidence/ws-build-investigation/`).
- 1006/oversized-receipt diagnosis and bounded Paper probes: `session-gotchas.md#connector-disconnect-diagnosis`. Do not weaken receipt/watchdog contracts.
- Client transport/lifecycle/native profiles: `client-adapter/README.md`; enforce replay/permanent-quarantine/ownership/native-evidence fences. Scalar RCON: `inventory[0]`≠selected hand. Survival `client-adapter/survival-skills.md`.
- Connector/mesh: `connector/{README.md,runtime/README.md}`. `test_host_turn.py`: checkpoints, no timer/SDK/watchdog changes. SIGUSR1 stops/reaps; persist durable kill/cancellation. `poll_child` masks polls only, restores in `finally`, checks detachment; never mask DB/fsync/queues/waits or swallow `TimeoutExpired`; test locked `_poll`/`send`, EOF stderr. String hold IDs; revoke after fresh-generation health, no drain cancellation; ready lease≤grant + post-fsync fence. Expiry test: admit early, fsync entered<expiry≤released.
- Faults: arm `mc.state.task`, separate dedup/replay, live proxy/close tracking. Restart: force-load plots, jitter1–2s→2–4s/hello reset, recovery10s/no replay; rotate epoch/traces before SDK cap.
- Disconnect/oversized receipts: `session-gotchas.md#connector-disconnect-diagnosis`; preserve receipt/watchdogs.
- Client fences: `client-adapter/README.md` (replay/permanent-quarantine/ownership/native proof); `inventory[0]`≠selected hand. Survival: `client-adapter/survival-skills.md`.


## Minds, owners and recovery

- Palette `minds/core/build.README.md`: canonical JSON in Gradle/images/kit, frozen RGB/membership, survival unchanged. Tests: `creative-palette.test.js`, `BuildPaletteTest`, Paper build; `scripts/test-palette-packaging.py` proves allowlisted jar initialization.
- `minds/README.md`: host-I/O-free core, wire IDs/stop ack; fixed `pure-1000.jsonl`. Grounding: separate original/clarification rays, reject external `job.start`, recheck claims/capabilities/materials at dispatch/replan; receipts=session+sequence, fixed `corpus-recordings/`. Prompts: typed fields only, raw `result`/`stuck` untrusted; trust only explicit owner-defined place aliases.
- `minds/test/{reply-filter,owner-reply-gate,owner-text-gate,limits}.test.js`, `evals/{replies,limits}/`: shared owner roots across restarts/helpers, floored arrivals, no premature text settlement; one runtime/owner shard, pre-dispatch/replan reservations, cross-helper Stop. Replay: strict reference policy/pre-effect ack/unsent-text retirement.
- `minds/test/{programs,program-owner}.test.js`: `mc.goto` floored-cell receipts/half-open-cell sphere intersection; whisper `Pip`, not `[AI] Pip`; parse before kit/claim gates; latch kill/exhaustion; nonblocking open+fd-type gate rejects FIFOs. Learning `minds/programs/LEARNING.md`: privacy tags/typed durable expiry; confirm export/replay.

- Stories: coverage≠execution; completed-main pushes + `(stories)` owner only. Claims mutation only US-NBR-01 fails; 10m/catalog,35m CI,<=180s/story, retain timeout phase/output. `evals/counterfactual/README.md`: bad trials harmful, trusted errors invalidate/abort; trial/stock/rescue/late-receipt invariants remain binding.
- Recovery: `project.md`, `minds/memory/recovery.README.md`, `minds/core/storage-network.README.md`; fixed goals/custody/hazard/invalidation/source-vantage fences, JSON≠SIGKILL. Discovery/survey: `minds/core/{discovery,build-survey}.README.md`; upkeep: `minds/away/upkeep.README.md`.
- Memory: `minds/memory/README.md#scoped-fact-privacy`, `#files-and-commit-protocol`; `scoped-memory-privacy.test.js`. Model token refresh/no partial recordings: `minds/model-port/README.md`.
- Jobs: `evals/jobs/README.md`; reinstall driver links after edits. `joinOwner` closes pre-login socket (`bot.quit` may be absent). Bound RCON polls; fresh `forcedMove` per teleport/open; no transfer retry. Legacy give unsupported; product `mc.give` needs `ownerDelivery`.

- Craft/furnace slots/intents/conservation/writer fencing: `minds/crafting/{README,furnace.README}.md`; empty fuel may burn. AIDE `mc_recipe`: `connector/data/README.md`, offline version-pinned graph; plans use hypothetical stock/stations, never world authority. Refresh only changed AST census modules. Low-eye visibility≠action LOS: basement nearest-first cuts, bounded ground inspection for walking occlusion, never blind digs.

- Paper craft/smelt: `adapter/recipes.md`; opt-in carried plain-material recipes, 2x2/table/stonecutter gates, detached cooking, coal/charcoal capacity, atomic output. Workstation-assisted inventory transactions≠native furnace-slot parity. Test `driver/smoke/recipes-paper.test.mjs` enabled+disabled; `no_workstation` requires schema/generated declaration refresh.


## Physical and replay acceptance

- `evals/replay/README.md`, `docs/evidence/replay-aggregate-b6.md`: census≠execution≠world pass; all-ID/both-class journals + exact guarded commands, exclude failed prefixes. Private tapes outside Git/artifacts; offline/late-reply fences. World: Linux/shared lease, pinned scenes/results/plot/pose/health, final NBT clone. Check CI ceil(chars/4) budget + doctor.
- Product replay: `evals/replies/story-map.json`, `evals/stories/product-*.mjs`; private AgentSession/both classes, Stop before inference/quotas, receipt/audit/client/world proof, intact corpus, fail-closed capture/restock. Reviewed ask/decline else redirect; numeric `until`, request→envelope, act→result.
- Roof200 OWN05/both classes: Paper/`CRAFTMAX_FILL_AREA=true`; rate includes shown receipt, not grading; `product-roof` captures both hosts pre-effect (`evals/test/replay-roof.test.mjs`). Private prefix≠world/story pass. `small-jobs-product`: checkpoints/event/ack IDs; recovery real init+parent fsync/ACK before child effects, fence late receipts. NBR02/03/OWN19 no reducer: source-pinned private script checkpoints retain receipts/reconnect/current-source assertions/`mind:null`; failed/prefix≠pass. OWN15 DirectMindHost/core captures failed routes/Stops/replan pre-effect, product text mandatory; NBR04 `product-owner-replies` assertions/text gate intact.
- Guard/team/mine: `minds/core/{guard,team,mine}.README.md`; fresh walking reconnect confirmation, whole-cell reach; `--only walk-mine` quarry only. Move real visitor, observe exit before re-entry; `helper-guard` pre-effect state/receipts + late-reply close fence; `--run-ready`≠full readiness.
- Basement/cargo/mesh: `project.md`, `minds/core/basement.README.md`; distinct `--only basement|owner-team|basement-owner|golem` exams. Collective empty audit=0/dismiss extra body. `adapter/fixture-terrain.md`: shadows≠digs/items, no runtime RCON excavation/crash recovery. `minds/core/walk-haul.README.md`: FULL inventory each transfer; `--only walk-haul` nine-slot level cargo, not basement/mesh. Golem: `docs/demo/adapter.md`.
- `connector/README.md`: `--suite wire-log` final-attempt audit equality, uncertainty≠receipt; separate log/endpoint examples. Hour (`#actual-wall-hour-measurement`): `paper:hour`3600s/`verify-hour.mjs`, smoke≠hour; detached durable host/every-exit raw evidence commit/push, not worker lease; no text bypass/retry.


- Operators: `ops/{timeline,inspector,fleet,load,metrics,oncall}/README.md`; reports `project.md`. Trusted journals/digests, refusals≠failures; withhold prose. Fleet generation fences/watchdog<=10s/1s; simulation≠Paper, fixed stops≠jobs, short≠24h. On-call reference only/no auto-release. Release dry-run; Java needs driver+connector deps.

- Preemption: `connector/owner-preemption.README.md`; cancel goal/tasks → producer fence → terminal Stop → replacement.


- CB-1 commands/goldens: `judge.md`.

- CB-5 `adapter/preview.md`: chunks256/frame64KiB/draft4096/shared32/8192; atomic commit/fixed expiry. Consent precedes loaded/owner-visible support reads. Hash world-min origin/extents. Bare Stop revokes; exact lease-bearing internal barrier alone preserves material-wait custody. Scoped cancel proves token absence without touching successors; shared positive release/no uncertain replay. Closed receipt states; ghost exams excluded from kits.

## Suggested mechanisms


- Pip requests are outgoing ID-bearing `mc.*`, not notifications. Feedback ignores envelope seq and canonicalizes IDs per scenario, retaining causal links. Local `action-outcome`≠adapter receipt. Count `transport-closed` once/authenticated generation, excluding deliberate stop/drain. Suppress only still-open owned AIDE teardown sockets.
- Pip E2E: `evals/pip-e2e/README.md`; `node --test evals/test/pip-e2e*.test.mjs`. Fixture≠live. Live needs owned host/usage/EULA; writer barrier `helper status` disconnected/idle after bridge stop, RCON property corroboration. Latest-main worktree loop publishes digests only; no raw traces/inference credentials in Actions.


- `scripts/check.sh fast|full`; `scripts/check.sh secrets IMAGE.tar`; `node --expose-gc --max-old-space-size=128 connector/security/fuzz.mjs` (CVEs #212).
- `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test`; `node minds/villager/validate-pack.mjs packs/demo-town && node --test minds/villager/`; `node evals/villager/run.mjs` (minds deps/offline guard), coordinate-backed directions/citations required.
- `npm --prefix evals ci`; `npm --prefix connector run paper:restart`; `node evals/stories/run.mjs --id US-VIL-01` through `04`; `CRAFTMAX_ISOLATION_PAPER=1` proves foreign isolation.
- MCP: `driver/test/mcp.test.mjs`, `--suite mcp --suite examples`; real SDK stdio/schema constraints/text gate; close fixture connector before mutation, verify Mineflayer/RCON separately. AIDE/FL-3 + scale: `project.md`, `ops/aide-scale/README.md`; ack≠completion, cgroup includes bwrap children, retain failures/stops.
- `node ops/load/capture.mjs <fresh-repo-directory>` refuses overwrite/retains source+JSON hashes; `ops/load/run.sh --scenario alerts`; `node --test ops/oncall/docs.test.mjs`; owned Paper `CRAFTMAX_ONCALL_PAPER=1 node --test ops/oncall/kill-all.test.mjs`.

- Image: `ops/image/PRODUCT.md`: AIDE2/v4 Node24.12; controller lock; dereference pinned links. Paper≠synthetic; socket-only EPIPE.
- Custody: `minds/memory/custody.README.md`. Status/stock bypass accept/drain; synchronous stock only (query also emits state). Reconnect/resume request fresh state. Controls fence epochs/outbox before stop; recheck after reentrant authorization.
- Owner-offline custody stops every family and requires explicit resume. Confirmed cancel releases family context ownership while retaining the cancelled ledger/consumed IDs; test cross-family successors, not only same-kind jobs.
- small-jobs-product: pre-effect follow/collect/give captures; observer faults latch for flush, close fences late receipts. D1b drift needs six real CLI executions, never hash refresh.
- Fast-loop daemon: `examples/aide-fast-loop/DAEMON.md`; canonical-spec tests. One reserved owner/body command; concurrent commands (including Stop) refused, not queued. Idle Stop tolerates stale state. Reports hash local daemon.

## Deck voice

- Deck: `connector/paper/command-deck.md`; close setup driver first; recorded Pi≠world. Tests: `examples/aide-command-deck/test/`; v4: `AIDE2_HARNESS_V4`, Node24.12+. Pin thread/body/owner; intercept RPC before bridge, no shadow hello/turn lock.
- Voice: deck README; server-only keys/pinned chat/opt-in replies/no replay. Rearm cancel per response ID; no out-of-band truncation. Fence late audio/permission; close tracks/context. `outcome.mjs` inner status controls stream/boot code/note chips, not RPC/follow observations.
