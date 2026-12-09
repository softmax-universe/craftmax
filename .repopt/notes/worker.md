# Worker notes
- HUD: `node --test examples/{aide-command-deck,macos-ptt}/test/*hud*.test.mjs`. Turn IDs fence late updates.

- HUD: `node --test examples/aide-command-deck/test/hud.test.mjs` (no Paper/model); review census after transport edits.
- CB-4: `minds/design/critique.README.md` owns caps/timeouts. Abort `critiqueDesign` on Stop/disconnect/replacement/expiry/kill. Image bytes/order bind recording identity; text-only keys stay unchanged. Never refresh recordings to mask drift.
- Census: `driver/test-support/send-site-census/<directory>.json`. Review identities before `node driver/test-support/review-send-site-census.mjs --write-reviewed-snapshot`; tests never refresh.
- Creative mc_build: only live `capabilities.creative === true` omits source/skips chest acts. Preserve preview mode/digest, bottom-up order, support/reach/receipts; survival source mandatory. Test `driver/test/creative-build-source.test.mjs minds/test/build-creative.test.js`.
- SDK hello: retry bad_args once, plain, same socket; fixtures opt into pose.
- Clear floors: filter before allocation/approach/read; keep box cap/fallback parity. `--suite optional`: recorded structures/full-depth floor comparison.

- Deck: `connector/paper/command-deck.md`. Close setup driver first; recorded Pi replaces inference, not dispatch/receipts/world observations.
- Usage: `minds/model-port/USAGE.md`; preserve metering/replies/replay. Run its tests + `driver/test/quickstart-usage-package.test.mjs`; align Docker allowlist/writable `/usage`.

- Pose: fresh owner-only/OUTLINE, loaded entity index. Pin queued chat socket+Player identity and menu view through callbacks; release view tokens by identity. Presence epoch retains quit/return across coalescing, separate from Stop. Restrictive reply presence+Stop epochs reach native post-moderation display.
- Deck: shared `examples/aide-command-deck/outcome.mjs`; inner adapter status controls success, not RPC admission/follow observations. Keep code/note visible; test streamed/boot-replay chips in `examples/aide-command-deck/test/`.


## Required invariants

- Boundaries `project.md`; acceptance `judge.md`; setup/resume/unknown-write reconciliation and failure triage: `session-gotchas.md`. Never repair recordings/reconstruct tapes/count `notRun` as pass.
- Synthesis: `skills/cogent/README.md`; sink `connector/ticket-sink.mjs`. Default proof needs an act; host checks objectives. Preserve requiredOps; compound prose refuses pre-effect.
- `docs/adr/001-connector-security.md`: redact credentials/no env logs. `spec/v0.1/` schemas/examples/codes together (Node22+/networknt draft2020-12 subset). Product `act/request/sendRaw`: trusted `textSafety`; raw probes fixture-client. Client/import proof: extracted-kit + `driver/test/text-safety.test.mjs`; AST before census refresh, never refresh in tests.
- Text #71 (policy in `project.md`): shared `~/.craftmax-text-safety`, no tool templates; validate before next()/last-hop, session/body ABA fences. Logical≠wire IDs; click≠revocation lease; `too_late` terminal/no retry. Facts only, live recovery producer, non-demo packs/vocabulary fail closed. `product-owner-wall` pre-effect clarification/receipts/nested core; receive faults latch flush.
- Uncertain POST/transfers/text never retry (`connector/README.md`). Trusted delegation envelope + final admission, durable grants/immediate revocation; preserve parked work, never replay uncertainty (`docs/ideas/wayfolk-owner-delegation.md`).
- `scripts/file_size_ratchet.py`: source<=1000/minds500 LOC; shrink-only allowances; `CONTRIBUTING.md#source-size-ratchet`. Fast gate runs checker/tests before npm. Model faults: trace→prompt/schema/grounding+eval, not regex routing; retain safety/auth. Install driver/minds/evals; preserve ratchets; `CRAFTMAX_GATE_BASE`=base SHA. Full needs owned Paper/jobs consent. Prose-only physical skip; bad refs/unknown paths fail closed. actionlint; no runner context in job-env.

## Paper, transport and clients

- Paper setup/cleanup/ports: `demo/run.sh [--hold]`, `AGENTS.md`; retain suite deadlines/watchdogs. Tailnet+WHITELIST≠auth; no Git secrets. Fabric: `demo/fabric-server.md`.
- Conformance: drain initial state; await RCON before marker; compare structurally/read slots individually (SNBT truncates). Paper1.21.8 lowercase `lock`, summons center `+0.5`. Protection fixture separate jar. Resolve live inventories after final snapshot/access/deadline gates.
- Creative digging: `BlockWorld.breakMillis` returns 1ms (next tick) with `creative-helper=true`, shared by `AreaWork`. Preserve survival timing/guards. `CreativeDigTimingTest`: config + 49-cell core cadence, not Paper latency.
- `BlockWork`: tick/post-protection generation/cancel checks; count-only hand edits need `sendEquipmentChange`. TaskRunner `stuck`: monotonic 3s. Give: pure StackSlots.transfer, post-callback inventory rechecks; TransferInteraction skips UI only, not protection; full storage never writes/drops. Collection needs delivery capabilities; close controller before Stop grading (follow renewal).
- Menu: fence window/choices; cancel bottom/shift/number/drop/drag; Stop online/offline. Driver `ws`1s handshake destroys TCP/wakes requests, no retry.
- Opening: persist identity/policy, rotate stop/delegation epochs; clean both latches/reset audit baseline. Retain `CRAFTMAX_CLOSE_EVIDENCE`. Tokens/runtime closure/optional/limit fences: `docs/demo/wire.md`.
- `demo/run.sh [--hold]` owns cleanup/ports; register cleanup before join, JDK before export; watchdog40m catalog/15m others, retain suites/deadlines. Nonloopback needs tailnet+WHITELIST≠auth. State `$CRAFTMAX_STATE/paper/plugins/CraftmaxAdapter`; homedir≠HOME, no secrets in Git. Viewer1.33.0≠Paper1.21.8. Fabric `demo/fabric-server.md`: proxy compression off (login race).
- Conformance: drain initial `mc.state`; await first RCON response before marker, compare structurally, read slots individually (whole-inventory SNBT truncates). Paper1.21.8 lowercase `lock`, integer summons center `+0.5`. Separate protection fixture `./gradlew jar`, never bundle in `craftmax-adapter.jar`. Legacy mode resolves live inventories after final snapshot/access/deadline gates; leased mode retains its original inventory and denies equal replacement (tile trap).

- `core/BlockWork`: recheck each tick/after protection callbacks with generation/cancel fences; count-only hand edits need `sendEquipmentChange` (63→64). `stuck`: TaskRunner 3s monotonic, not ticks. Give: pure StackSlots.transfer, recheck both inventories post-callback; TransferInteraction skips only helper-click UI, not protection; full owner storage never writes/drops. Product collection requires delivery capabilities; close controller before grading Stop (follow renewal).
- Menu: NBT name=`{type:"string",value:...}`, nullable HashedSlot `window_click.cursorItem`; fence window/choices, cancel bottom/shift/number/drop/drag; local Stop online/offline. Driver `ws`1s handshake destroys TCP/wakes requests, no retry.
- Opening restarts Paper: fresh RCON `open all` before cleanup; canonical UUID cohorts. Keep phase/time/status/signal/error/output (`CRAFTMAX_CLOSE_EVIDENCE`). Kill/release clean both latches; fresh audit baseline. Echo villager tokens; transport/kill/policy replacement closes runtime. Optional bounds/deadlines/claim-visible reads: `docs/demo/wire.md#optional-composites`; native commit/skip same tick; required give separate. Limits: idempotency before admission, refusal audit, full UTF-8 caps.
- TLS (`OutboxTest`/`SecureEndpointTest`): ordered drain<2s; encrypted replacement blocked despite pongs. Drain/force-close250ms, independent close, one pending ping. NDJSON one line/write + TCP_NODELAY; preserve drain/close tests. WSS: `demo/close-diagnostic.md`; image socket-only EPIPE: `ops/image/PRODUCT.md`.
- Runtime supervision/leases/poll fences and tests: `connector/runtime/README.md`; never alter pinned SDK/watchdogs.


- Palette: `minds/core/build.README.md`; canonical JSON in Gradle/images/kit, frozen RGB/membership/survival. Tests: `creative-palette.test.js`, `BuildPaletteTest`, `--suite build`, `scripts/test-palette-packaging.py` (jar init allowlist).
- Grounding: `minds/README.md`; session+sequence receipts, trusted typed hints/owner aliases only. Text: `minds/test/{reply-filter,owner-reply-gate,owner-text-gate,limits}.test.js`, `evals/{replies,limits}/`; owner-wide reservations/Stop, pre-effect ACK/unsent retirement.
- Programs: `minds/test/{programs,program-owner}.test.js`; floor-cell goto receipts, parse before kit/claim gates, kill/exhaustion latch, reject FIFOs. Learning/privacy/expiry: `minds/programs/LEARNING.md`.
- Palette: `minds/core/build.README.md`; Gradle/images/kit carry canonical JSON. Frozen RGB/membership, survival policy unchanged. `creative-palette.test.js`, `BuildPaletteTest`, Paper `--suite build`; `scripts/test-palette-packaging.py` proves allowlisted jar initialization.
- `minds/README.md`: host-I/O-free core, wire IDs/stop ack; fixed `pure-1000.jsonl`. Grounding: separate original/clarification rays, reject external `job.start`, recheck claims/capabilities/materials at dispatch/replan; receipts=session+sequence, fixed `corpus-recordings/`. Prompts: typed fields only, raw `result`/`stuck` untrusted; trust only explicit owner-defined place aliases.
- `minds/test/{reply-filter,owner-reply-gate,owner-text-gate,limits}.test.js`, `evals/{replies,limits}/`: shared owner roots across restarts/helpers, floored arrivals, no premature text settlement; one runtime/owner shard, pre-dispatch/replan reservations, cross-helper Stop. Replay: strict reference policy/pre-effect ack/unsent-text retirement.
- `minds/test/{programs,program-owner}.test.js`: `mc.goto` floored-cell receipts/half-open-cell sphere intersection; whisper `Pip`, not `[AI] Pip`; parse before kit/claim gates; latch kill/exhaustion; nonblocking open+fd-type gate rejects FIFOs. Learning `minds/programs/LEARNING.md`: privacy tags/typed durable expiry; confirm export/replay.
- Memory: `minds/memory/README.md#scoped-fact-privacy`, `#files-and-commit-protocol`; `scoped-memory-privacy.test.js`. Model token refresh/no partial recordings: `minds/model-port/README.md`.
- Saved jobs/disposable server/plot custody: `evals/jobs/README.md`. Driver links (`install-links=true`): reinstall after driver edits. Pre-login `bot.quit` may be absent (`joinOwner` closes socket). Bounded RCON chest polling/fresh `forcedMove` each teleport/open, no transfer retry. Legacy give unsupported; product `mc.give`/`ownerDelivery` custody.
- Stories: coverage≠execution; completed-main pushes + `(stories)` owner. Claims mutation fails US-NBR-01; 10m/catalog,35m CI,<=180s/story; retain timeout phase/output. Counterfactual invariants: `evals/counterfactual/README.md`.
- Recovery/discovery/upkeep: `project.md`, `minds/memory/recovery.README.md`, `minds/core/{storage-network,discovery,build-survey}.README.md`, `minds/away/upkeep.README.md`. Preserve custody/hazard/source-vantage fences; JSON≠SIGKILL.
- Craft/furnace slots/intents/conservation/writer fencing: `minds/crafting/{README,furnace.README}.md`; empty fuel may burn. AIDE `mc_recipe`: `connector/data/README.md`, offline version-pinned graph; plans use hypothetical stock/stations, never world authority. Refresh only changed AST census modules. Low-eye visibility≠action LOS: basement nearest-first cuts, bounded ground inspection for walking occlusion, never blind digs.


- Paper craft/smelt: `adapter/recipes.md`; opt-in carried plain-material recipes, 2x2/table/stonecutter gates, detached timed cooking, coal/charcoal capacity, atomic no-partial output. Workstation inventory transaction≠native furnace slots. Test `driver/smoke/recipes-paper.test.mjs` enabled+disabled; `no_workstation` requires schema/generated declarations.

- Stories: `evals/counterfactual/README.md`; stage canonical palette in mutant builds. Require six wrong NBR01 views + unchanged baseline/restored catalogs; watchdog10m/catalog,35m CI,180s/story; retain timeouts.
- Recovery/discovery/upkeep: `project.md`; `minds/core/{storage-network,build-survey}.README.md`, `minds/away/upkeep.README.md`. Memory/privacy/commit: `minds/memory/README.md`; token refresh/no partial recordings: `minds/model-port/README.md`.
- Jobs: `evals/jobs/README.md`; reinstall driver links after edits. `joinOwner` closes pre-login sockets (`bot.quit` may be absent). Bound RCON polls; fresh `forcedMove` per teleport/open; no transfer retry. Product `mc.give` needs `ownerDelivery`; no legacy give.

- Craft/furnace: `minds/crafting/{README,furnace.README}.md`; fence slots/intents/conservation/writers; empty fuel may burn. `mc_recipe`: `connector/data/README.md`, offline pinned graph, hypothetical stock/stations≠authority. Refresh changed AST census modules only. Low-eye visibility≠action LOS: nearest-first basement cuts, bounded ground inspection, no blind digs.
- `adapter/recipes.md`: opt-in plain recipes, 2x2/table/stonecutter, detached cooking, coal/charcoal capacity, atomic output≠native furnace parity. `driver/smoke/recipes-paper.test.mjs` on/off; `no_workstation` needs schema+generated declarations.

## Physical and replay acceptance

- `evals/replay/README.md`, `docs/evidence/replay-aggregate-b6.md`: census≠execution≠world pass; all-ID/both-class journals + exact guarded commands, exclude failed prefixes. Private tapes outside Git/artifacts; offline/late-reply fences. World: Linux/shared lease, pinned scenes/results/plot/pose/health, final NBT clone. Check CI ceil(chars/4) budget + doctor.
- Product replay: `evals/replies/story-map.json`, `evals/stories/product-*.mjs`; private AgentSession/both classes, Stop before inference/quotas, receipt/audit/client/world proof, intact corpus, fail-closed capture/restock. Reviewed ask/decline else redirect; numeric `until`, request→envelope, act→result.
- Physical story contracts: `evals/test/replay-roof.test.mjs`, `small-jobs-product`, `product-owner-replies`. Roof200 needs both classes/Paper/fill_area and shown-receipt rate. Retain pre-effect host/script captures, checkpoints/ACK IDs, real parent fsync before effects, late-receipt fences and source assertions; failed/private prefixes≠world/story passes. Keep DirectMindHost/core Stop/replan captures and product text gates.
- Guard/team/mine: `minds/core/{guard,team,mine}.README.md`; `claim-fixture.mjs` pins live radius8/bounds. CB-3 encrypted hop: transparent `FaultProxy`, TLS verified. Fresh walking reconnect, whole-cell reach; `--only walk-mine` quarry only. Real visitor exit/re-entry; `helper-guard` pre-effect receipts/late-reply fence; `--run-ready`≠readiness.
- Basement/cargo/mesh: `project.md`, `minds/core/basement.README.md`; distinct `--only basement|owner-team|basement-owner|golem` exams. Collective empty audit=0/dismiss extra body. `adapter/fixture-terrain.md`: shadows≠digs/items, no runtime RCON excavation/crash recovery. `minds/core/walk-haul.README.md`: FULL inventory each transfer; `--only walk-haul` nine-slot level cargo, not basement/mesh. Golem: `docs/demo/adapter.md`.
- `connector/README.md`: `--suite wire-log` final-attempt audit equality, uncertainty≠receipt; separate log/endpoint examples. Hour (`#actual-wall-hour-measurement`): `paper:hour`3600s/`verify-hour.mjs`, smoke≠hour; detached durable host/every-exit raw evidence commit/push, not worker lease; no text bypass/retry.

- Ops: `ops/{timeline,inspector,fleet,load,metrics,oncall}/README.md`, `project.md`. Trusted journals/digests; refusals≠failures; withhold prose; roof≠world replay. Fleet roster/route/generation fences, watchdog<=10s/1s;1,000 simulated≠Paper/model, stops≠jobs/halt, short≠24h. On-call staging owner-descoped/proposal unagreed; no incident auto-release/certification. Release defaults to dry-run; Java needs driver+connector deps.

- Preemption: `connector/owner-preemption.README.md`; cancel goal/tasks → producer fence → terminal Stop → replacement.
- Command Deck: `connector/paper/command-deck.md`; close setup driver; recorded Pi replaces inference only. `node --test examples/aide-command-deck/test/*.test.mjs`; actual v4 via `AIDE2_HARNESS_V4` + Node24.12+. No shadow hello/turn lock; intercept deck RPC replies before bridge forwarding, pin thread/body/owner.

## Suggested mechanisms

- Pip requests are outgoing ID-bearing `mc.*`, not notifications. Feedback ignores envelope seq and canonicalizes IDs per scenario, retaining causal links. Local `action-outcome`≠adapter receipt. Count `transport-closed` once/authenticated generation, excluding deliberate stop/drain. Suppress only still-open owned AIDE teardown sockets.
- Pip E2E: `evals/pip-e2e/README.md`; `node --test evals/test/pip-e2e*.test.mjs`. Fixture≠live. Live needs owned host/usage/EULA; writer barrier `helper status` disconnected/idle after bridge stop, RCON property corroboration. Latest-main worktree loop publishes digests only; no raw traces/inference credentials in Actions.

- Gateway: `connector/gateway/README.md`; `node scripts/test-pack-connector.mjs` (Node24+) verifies isolated package. Keep host links/text ledgers; mirror `cogentGuides` in `docs/cogent-guide.md`.
- Coglet village CI: `coglets/`, `driver/`, `connector/`, `minds/`, `spec/`, own workflow; otherwise manual dispatch. Align Rust caches with `check.py`; local-runtime/SDK qualifier share `host/target`.
- CB-3: `connector/creative-build.README.md`. Trusted preview/digest/lease approval, paginated receipts; saturated-cache Stop reserve. Failed IDs retained, bounded fresh recovery. Serialize deliveries; Stop bypasses held work. Test connector/driver and owned Paper build; fixture queries paced.

- `scripts/check.sh fast|full`; `scripts/check.sh secrets IMAGE.tar`; `node --expose-gc --max-old-space-size=128 connector/security/fuzz.mjs` (CVEs #212).
- Minds tests: `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test`. Villager: offline guard, coordinate-backed directions/citations; validate `packs/demo-town`, run `node --test minds/villager/` and `node evals/villager/run.mjs` (minds deps/offline guard). `CRAFTMAX_ISOLATION_PAPER=1` proves foreign isolation.
- MCP: `driver/test/mcp.test.mjs`, `--suite mcp --suite examples`; real SDK stdio/schema constraints/text gate; close fixture connector before mutation, verify Mineflayer/RCON separately. AIDE/FL-3 + scale: `project.md`, `ops/aide-scale/README.md`; ack≠completion, cgroup includes bwrap children, retain failures/stops.
- `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test`; `node minds/villager/validate-pack.mjs packs/demo-town && node --test minds/villager/`; `node evals/villager/run.mjs` (minds deps/offline guard), coordinate-backed directions/citations required.
- `npm --prefix evals ci`; `npm --prefix connector run paper:restart`; `node evals/stories/run.mjs --id US-VIL-01` through `04`; `CRAFTMAX_ISOLATION_PAPER=1` proves foreign isolation.
- MCP: `driver/test/mcp.test.mjs`, `--suite mcp --suite examples`; real SDK stdio, retain `oneOf`/`not`/`ref`, close fixture connector pre-mutation, Mineflayer/RCON separately. Hello hints/flat+nested schemas/digest, wire unchanged. AIDE/FL-3: `project.md`; public-stub start≠terminal/counts≠harness telemetry/offline≠Paper. Scale: `ops/aide-scale/README.md`; ack=start≠completion, cgroup includes bwrap descendants, retain failures/stops.
- `node ops/load/capture.mjs <fresh-repo-directory>` refuses overwrite/retains source+JSON hashes; `ops/load/run.sh --scenario alerts`; `node --test ops/oncall/docs.test.mjs`; owned Paper `CRAFTMAX_ONCALL_PAPER=1 node --test ops/oncall/kill-all.test.mjs`.
- Custody: `adapter/custody/README.md`; grants OFF/sealed. ONE registered native candidate, no caller roots/writers. Atomic publication retains terminal mappings; no ledger→session cleanup; weak IDs never recycle. `beginFirst` refuses unassociated successors. `HelperTaskCustody` retains the submitted transaction/own acknowledgements across ticks/setters, retires before completion callbacks; delayed wire association and defaults/container/registration/writers remain unfinished.
- Custody: `adapter/custody/README.md`; grants OFF/sealed. ONE registered native candidate; no caller roots/writers. Atomic publication retains terminal mappings; no ledger→session cleanup; weak IDs never recycle. `beginFirst` refuses unassociated successors. `HelperTaskCustody`: original transaction at submit, only own acknowledgements, retire before callbacks after preview compensation; Stop acknowledges after unwind. Delayed wire arrivals, normal defaults/container/registration/writers remain unfinished.

- Image: `ops/image/PRODUCT.md`; AIDE2/v4 Node24.12, controller lock, dereference pinned links; Paper≠synthetic, socket-only EPIPE.
- Custody: `minds/memory/custody.README.md`. Status/stock bypass accept/drain; synchronous stock only (query also emits state). Reconnect/resume request fresh state. Controls fence epochs/outbox before stop; recheck after reentrant authorization.
- Owner-offline stops all families; explicit resume required. Confirmed cancel releases context but retains ledger/IDs; test cross-family successors.
- small-jobs-product: pre-effect follow/collect/give captures, receive faults latch flush; close fences late receipts. D1b: six real CLIs, never hash-only refresh.
- Fast-loop daemon: `examples/aide-fast-loop/DAEMON.md`; imported tests read canonical spec. One command owner/body; reserve before discovery and refuse concurrent commands (including Stop), never queue. Idle Stop tolerates stale observations. Reports hash the local daemon, no external checkout.
- Whole-clear: `connector/area-clear.README.md`; authorize reads, validate generic + operation receipts, retry bounded access poses (collision-free≠LOS). Eight-cell strips retain receipts/break time. Paper20x10x20 needs claim radius16; reinstall driver SDK after schema edits.
- Fabric heap2GiB≠server heaps; isolated pass≠full clearance.
- CI build30m/others15m. CB-5 uses CB-3's verified encrypted bridge; no skips.

## Deck voice

- PCM TTS: forward before EOF, cap 2MB, cancel on disconnect/deadline, hide provider errors; MP3 stays buffered. Web stream + bounded Node pipeline. `node --test examples/aide-command-deck/test/voice-pcm.test.mjs`: offline lifecycle≠live/acoustic latency.

- Deck UI: `examples/aide-command-deck/README.md#ui-module-ownership`; self-contained HTML/IDs/ARIA/shared state; `ui-*.mjs`; deck tests.
- macOS PTT: `examples/macos-ptt/{README.md,test/*.test.mjs}`; `launch.sh --check`≠acoustic proof. Speech partials display-only; release-bound final `/api/chat`, ≤400ms wait; fence late callbacks. Foreground hold/focus discard/no retry. Denied/unavailable Speech or `CRAFTMAX_PTT_STT=cloud`: WAV≤1MB, server-only credentials.
- Introspection: `activity.mjs` projects public text/tool names only (eight events); builder counts are window-scoped, byte truncation explicit, slow-loop counts unknown. Pair Controller/relay deliveries without collapsing consecutive identical tool starts. Fast regressions: `node --test examples/aide-command-deck/test/activity.test.mjs examples/aide-command-deck/test/ui.test.mjs`.

- Deck: `connector/paper/command-deck.md`; close setup driver; recorded Pi≠world. Tests: `examples/aide-command-deck/test/`; `AIDE2_HARNESS_V4`, Node24.12+. Pin thread/body/owner; intercept RPC before bridge, no shadow hello/turn lock.
- Voice: deck README; server-only keys/pinned chat/opt-in replies/no replay. Rearm cancel per response ID; no out-of-band truncation. Fence late audio/permission; close tracks/context. Duplex mic mute toggles audio-track `enabled`, independent of TTS/session/jobs; apply state after late permission. Optional Pip filter gates completed turns before POST (ignored IDs stay consumed); it is not acoustic privacy. `outcome.mjs` inner status controls stream/boot code/note chips, not RPC/follow observations.

- CB-5: `adapter/preview.md`; owner-bound revocable approval, scoped cleanup, bare Stop, retained uncertainty; no kit ghosts.
- Owner-offline custody stops every family and requires explicit resume. Confirmed cancel releases family context ownership while retaining the cancelled ledger/consumed IDs; test cross-family successors, not only same-kind jobs.
- small-jobs-product: pre-effect follow/collect/give captures; observer faults latch for flush, close fences late receipts. D1b drift needs six real CLI executions, never hash refresh.
- Fast-loop daemon: `examples/aide-fast-loop/DAEMON.md`; canonical-spec tests. One reserved owner/body command; concurrent commands (including Stop) refused, not queued. Idle Stop tolerates stale state. Reports hash local daemon.
