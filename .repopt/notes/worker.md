# Worker notes
- ExpectedDelta: `connector/README.md`; tests `connector/test/expected-delta*.test.mjs`.
- Trace: `examples/aide-command-deck/test/trace.test.mjs`; local≠adapter outcomes.
- HUD: `node --test examples/{aide-command-deck,macos-ptt}/test/*hud*.test.mjs`; fence late turns.

- Deck models: reserve shared-relay sends until Speaker call.start; hold Controller Speaker calls through reload/rollback readiness. Track busy before thread filtering. Tests: Deck `test/{settings,relay}.test.mjs`.

- CB-4 caps/timeouts/custody: `minds/design/critique.README.md`. Abort on custody loss; ordered images bind identity. Never refresh drift.
- Census: `driver/test-support/send-site-census/<directory>.json`. Review identities before `node driver/test-support/review-send-site-census.mjs --write-reviewed-snapshot`; tests never refresh.
- Creative mc_build: only live `capabilities.creative === true` omits source/skips chest acts. Preserve preview mode/digest, bottom-up order, support/reach/receipts; survival source mandatory. Test `driver/test/creative-build-source.test.mjs minds/test/build-creative.test.js`.
- SDK hello: retry bad_args once, plain, same socket; fixtures opt into pose.
- Clear floors: filter before allocation/approach/read; keep box cap/fallback parity. `--suite optional`: recorded structures/full-depth floor comparison.
- CB-4: `minds/design/critique.README.md`; custody abort, four ordered identity-bound PNGs, recorded-only/no drift refresh.
- Census: `driver/test-support/send-site-census/`; review identities, then `node driver/test-support/review-send-site-census.mjs --write-reviewed-snapshot`. Tests never refresh.
- Creative build: live `capabilities.creative === true` alone skips source/chests. Keep preview/digest, bottom-up support/reach/receipts; survival needs source. Tests: `driver/test/creative-build-source.test.mjs minds/test/build-creative.test.js`.
- SDK hello: plain bad_args retry once/same socket; pose opt-in.
- Clear: `connector/area-clear.README.md`, `--suite optional`; floor before reads/flight, cap/fallback parity. `clearAir`: authorized loaded no-op, not dig authority; recheck during flight. Sparse absence≠air; ≤32 exact receipts.
- Head bubbles: `HelperBubblesTest`; private before spawn. Mocks≠rendering.
- FSF: `node --test examples/aide-command-deck/test/fsf-*.test.mjs`; bind before start; opaque wire JSON preserves floats; leases: `fsf-body.md`.
- HUD tests: `examples/aide-command-deck/test/{hud-mirror,hud,voice-hud,ui}.test.mjs`, `examples/macos-ptt/test/*hud*.test.mjs`. Cap48; successful-write events; reconnect/turn fences; Node≠Paper.

- Usage: `minds/model-port/USAGE.md`; preserve metering/replies/replay. Run its tests + `driver/test/quickstart-usage-package.test.mjs`; align Docker allowlist/writable `/usage`.

- Pose: fresh owner-only/OUTLINE, loaded entity index. Pin queued chat socket+Player identity and menu view through callbacks; release view tokens by identity. Presence epoch retains quit/return across coalescing, separate from Stop. Restrictive reply presence+Stop epochs reach native post-moderation display.

## Required invariants

- Boundaries `project.md`; acceptance `judge.md`; setup/resume/unknown-write reconciliation and failure triage: `session-gotchas.md`. Never repair recordings/reconstruct tapes/count `notRun` as pass.
- Synthesis: `skills/cogent/README.md`; sink `connector/ticket-sink.mjs`. Default proof needs an act; host checks objectives. Preserve requiredOps; compound prose refuses pre-effect.
- Security/schema: `docs/adr/001-connector-security.md`; redact credentials, no env logs. Update `spec/v0.1/` schemas/examples/codes together (Node22+/networknt draft2020-12). Product sends require trusted `textSafety`; raw probes use fixture-client. Guard: extracted-kit + `driver/test/text-safety.test.mjs`; review AST before census refresh.
- Text #71 (policy in `project.md`): shared `~/.craftmax-text-safety`, no tool templates; validate before next()/last-hop, session/body ABA fences. Logical≠wire IDs; click≠revocation lease; `too_late` terminal/no retry. Facts only, live recovery producer, non-demo packs/vocabulary fail closed. `product-owner-wall` pre-effect clarification/receipts/nested core; receive faults latch flush.
- Uncertain POST/transfers/text never retry (`connector/README.md`). Trusted delegation envelope + final admission, durable grants/immediate revocation; preserve parked work, never replay uncertainty (`docs/ideas/wayfolk-owner-delegation.md`).
- `scripts/file_size_ratchet.py`: source<=1000/minds500 LOC, shrink-only; see `CONTRIBUTING.md#source-size-ratchet`. Trace→prompt/schema/grounding+eval, not regex routing; retain safety/auth. Fast gate: driver/minds/evals deps, `CRAFTMAX_GATE_BASE`=base SHA; preserve ratchets. Full: owned Paper/jobs consent. Only known prose skips physical; unknown diff fails closed. actionlint; no runner context in job-env.

## Paper, transport and clients

- Paper setup/cleanup/ports: `demo/run.sh [--hold]`, `AGENTS.md`; retain suite deadlines/watchdogs. Tailnet+WHITELIST≠auth; no Git secrets. Fabric: `demo/fabric-server.md`.
- Conformance: drain initial state; await RCON before marker; compare structurally/read slots individually (SNBT truncates). Paper1.21.8 lowercase `lock`, summons center `+0.5`. Protection fixture separate jar. Resolve live inventories after final snapshot/access/deadline gates.
- Creative digging: `BlockWorld.breakMillis`=1ms/next tick under `creative-helper=true`; survival guards/timing unchanged. `CreativeDigTimingTest`: config/core cadence≠Paper latency.
- `BlockWork`: tick/post-protection generation/cancel checks; count-only hand edits need `sendEquipmentChange`. TaskRunner `stuck`: monotonic 3s. Give: pure StackSlots.transfer, post-callback inventory rechecks; TransferInteraction skips UI only, not protection; full storage never writes/drops. Collection needs delivery capabilities; close controller before Stop grading (follow renewal).
- Menu: fence window/choices; cancel bottom/shift/number/drop/drag; Stop online/offline. Driver `ws`1s handshake destroys TCP/wakes requests, no retry.
- Opening: persist identity/policy, rotate stop/delegation epochs; clean both latches/reset audit baseline. Retain `CRAFTMAX_CLOSE_EVIDENCE`. Tokens/runtime closure/optional/limit fences: `docs/demo/wire.md`.
- TLS (`OutboxTest`/`SecureEndpointTest`): ordered drain<2s; encrypted replacement blocked despite pongs. Drain/force-close250ms, independent close, one pending ping. NDJSON one line/write + TCP_NODELAY; preserve drain/close tests. WSS: `demo/close-diagnostic.md`; image socket-only EPIPE: `ops/image/PRODUCT.md`.
- Runtime supervision/leases/poll fences and tests: `connector/runtime/README.md`; never alter pinned SDK/watchdogs.


- Palette: `minds/core/build.README.md`; canonical JSON in Gradle/images/kit, frozen RGB/membership/survival. Tests: `creative-palette.test.js`, `BuildPaletteTest`, `--suite build`, `scripts/test-palette-packaging.py` (jar init allowlist).
- Grounding: `minds/README.md`; session+sequence receipts, trusted typed hints/owner aliases only. Text: `minds/test/{reply-filter,owner-reply-gate,owner-text-gate,limits}.test.js`, `evals/{replies,limits}/`; owner-wide reservations/Stop, pre-effect ACK/unsent retirement.
- Programs: `minds/test/{programs,program-owner}.test.js`; floor-cell goto receipts, parse before kit/claim gates, kill/exhaustion latch, reject FIFOs. Learning/privacy/expiry: `minds/programs/LEARNING.md`.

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

## Suggested mechanisms

- Pip requests are outgoing ID-bearing `mc.*`, not notifications. Feedback ignores envelope seq and canonicalizes IDs per scenario, retaining causal links. Local `action-outcome`≠adapter receipt. Count `transport-closed` once/authenticated generation, excluding deliberate stop/drain. Suppress only still-open owned AIDE teardown sockets.
- Pip E2E: `evals/pip-e2e/README.md`; `node --test evals/test/pip-e2e*.test.mjs`. Fixture≠live. Live needs owned host/usage/EULA; after bridge stop, `helper status` must be disconnected/idle (RCON corroborates). Publish digests only, no raw traces/inference keys in Actions.

- Gateway: `connector/gateway/README.md`; isolated package: `node scripts/test-pack-connector.mjs` (Node24+). Keep host links/text ledgers; mirror `cogentGuides` in `docs/cogent-guide.md`.
- Coglet village CI: `coglets/`, `driver/`, `connector/`, `minds/`, `spec/`, own workflow; otherwise manual dispatch. Align Rust caches with `check.py`; local-runtime/SDK qualifier share `host/target`.
- CB-3: `connector/creative-build.README.md`. Trusted preview/digest/lease approval, paginated receipts; saturated-cache Stop reserve. Failed IDs retained, bounded fresh recovery. Serialize deliveries; Stop bypasses held work. Test connector/driver and owned Paper build; fixture queries paced.

- `scripts/check.sh fast|full`; `scripts/check.sh secrets IMAGE.tar`; `node --expose-gc --max-old-space-size=128 connector/security/fuzz.mjs` (CVEs #212).
- Minds tests: `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test`. Villager: offline guard, coordinate-backed directions/citations; validate `packs/demo-town`, run `node --test minds/villager/` and `node evals/villager/run.mjs` (minds deps/offline guard). `CRAFTMAX_ISOLATION_PAPER=1` proves foreign isolation.
- MCP: `driver/test/mcp.test.mjs`, `--suite mcp --suite examples`; real SDK stdio/schema constraints/text gate; close fixture connector before mutation, verify Mineflayer/RCON separately. AIDE/FL-3 + scale: `project.md`, `ops/aide-scale/README.md`; ack≠completion, cgroup includes bwrap children, retain failures/stops.

- Image: `ops/image/PRODUCT.md`; AIDE2/v4 Node24.12, controller lock, dereference pinned links; Paper≠synthetic, socket-only EPIPE.
- Custody: `minds/memory/custody.README.md`. Status/stock bypass accept/drain; synchronous stock only (query also emits state). Reconnect/resume request fresh state. Controls fence epochs/outbox before stop; recheck after reentrant authorization.
- Owner-offline stops all families; explicit resume required. Confirmed cancel releases context but retains ledger/IDs; test cross-family successors.
- small-jobs-product: pre-effect follow/collect/give captures, receive faults latch flush; close fences late receipts. D1b: six real CLIs, never hash-only refresh.
- Fast-loop: `examples/aide-fast-loop/DAEMON.md`; canonical-spec tests. Reserve owner/body before discovery; concurrent commands (Stop too) refuse/no queue. Idle Stop accepts stale observations. Hash local daemon.
- Clear: `connector/area-clear.README.md`; authorize reads/check generic+op receipts. Allay preflight: hypothetical feet/eye reach+first-hit LOS, not collision alone; rank remaining coverage/elevation/distance, recheck arrival. Creative clear_area only: ≤8 protected cells/tick, steady hover; keep survival timing/per-cell guards/cap96. Paper20x10x20: radius16; reinstall SDK after schema edits.
- Fabric heap2GiB≠server heaps; isolated pass≠full clearance.
- CI build30m/others15m. CB-5 uses CB-3's verified encrypted bridge; no skips.

## Deck voice

- Required: PCM TTS forwards pre-EOF, ≤2MB, cancels reads on disconnect/deadline, hides provider errors; MP3 buffered. Suggested: Web stream/bounded Node pipeline. `node --test examples/aide-command-deck/test/voice-pcm.test.mjs`: offline≠acoustic latency.


- Deck progress: `sidecar.mjs` counts confirmed mutations, not ACKs; regression `test/progress.test.mjs`. UI/drawer separate.
- Deck UI: `examples/aide-command-deck/README.md#ui-module-ownership`; self-contained HTML/IDs/ARIA/shared state; `ui-*.mjs`; deck tests.
- macOS PTT: `examples/macos-ptt/{README.md,test/*.test.mjs}`; `launch.sh --check`≠acoustic proof. Speech partials display-only; release-bound final `/api/chat`, ≤400ms wait; fence late callbacks. Foreground hold/focus discard/no retry. Denied/unavailable Speech or `CRAFTMAX_PTT_STT=cloud`: WAV≤1MB, server-only credentials.
- Introspection: `activity.mjs` exposes eight public text/tool events; counts are window-scoped and unknown stays unknown. Pair Controller/relay deliveries without collapsing repeated tool starts. Tests: Deck `test/{activity,ui}.test.mjs`.
- PTT: `examples/macos-ptt/README.md`, `test/*.test.mjs`; `launch.sh --check`≠acoustics. Speech partials display-only; release-bound `/api/chat`, ≤400ms final wait, identity-fenced callbacks. Foreground hold/focus discard/no retry. Denied Speech or `CRAFTMAX_PTT_STT=cloud`: WAV≤1MB; server-only credentials.
- `activity.mjs`: public text/tool names only (8 events); window-scoped builder counts, explicit byte truncation, unknown slow-loop counts. Pair Controller/relay; retain identical consecutive tool starts. Test: `node --test examples/aide-command-deck/test/{activity,ui}.test.mjs`.


- Deck: `connector/paper/command-deck.md`; tests `examples/aide-command-deck/test/`; `AIDE2_HARNESS_V4`, Node24.12+. Pin thread/body/owner; intercept RPC before bridge, no shadow hello/turn lock. Recorded Pi≠world.
- Voice: deck README; server-only keys, pinned chat, opt-in replies, no replay. Fence response-ID cancel/late audio/permission; close tracks/context. Mic mute sets audio-track `enabled` even after late permission; independent of TTS/jobs. Pip filter gates completed turns (ignored IDs stay consumed), not acoustic privacy. `outcome.mjs` inner status owns stream/boot code/note chips; RPC/follow observations≠completion.

- CB-5: `adapter/preview.md`; owner-bound revocable approval, scoped cleanup, bare Stop, retained uncertainty; no kit ghosts.