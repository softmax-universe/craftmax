# Worker notes
- FSF ingress: `node --test examples/aide-command-deck/test/fsf-events.test.mjs`; bind before start; opaque wire JSON preserves floats.
- HUD: `node --test examples/{aide-command-deck,macos-ptt}/test/*hud*.test.mjs`. Turn IDs fence late updates.

- HUD: `node --test examples/aide-command-deck/test/hud.test.mjs` (no Paper/model); review census after transport edits.
- CB-4 caps/timeouts: `minds/design/critique.README.md`. Abort on custody loss; four ordered PNGs bind recording identity. Recorded-only; never refresh drift.
- Census: `driver/test-support/send-site-census/<directory>.json`. Review identities before `node driver/test-support/review-send-site-census.mjs --write-reviewed-snapshot`; tests never refresh.
- Creative mc_build: only live `capabilities.creative === true` omits source/skips chest acts. Preserve preview mode/digest, bottom-up order, support/reach/receipts; survival source mandatory. Test `driver/test/creative-build-source.test.mjs minds/test/build-creative.test.js`.
- SDK hello: retry bad_args once, plain, same socket; fixtures opt into pose.
- Clear floors: filter before allocation/approach/read; keep box cap/fallback parity. `--suite optional`: recorded structures/full-depth floor comparison.

- Usage: `minds/model-port/USAGE.md`; preserve metering/replies/replay. Run its tests + `driver/test/quickstart-usage-package.test.mjs`; align Docker allowlist/writable `/usage`.

- Pose: fresh owner-only/OUTLINE, loaded entity index. Pin queued chat socket+Player identity and menu view through callbacks; release view tokens by identity. Presence epoch retains quit/return across coalescing, separate from Stop. Restrictive reply presence+Stop epochs reach native post-moderation display.

## Required invariants

- Boundaries: project.md; acceptance: judge.md; setup/resume/unknown writes: session-gotchas.md. Never repair recordings, reconstruct tapes or count notRun as pass.
- Security ADR: redact credentials/no env logs; schemas/examples/codes together (Node22+/networknt draft2020-12 subset). Product act/request/sendRaw needs trusted textSafety; raw probes stay fixture-only. Extracted kit/text-safety.test + AST/import proof precede census refresh.
- Census: `driver/test-support/send-site-census/<directory>.json`; inspect identities before `node driver/test-support/review-send-site-census.mjs --write-reviewed-snapshot`; tests never refresh.
- Text #71: shared `~/.craftmax-text-safety`, no tool templates; validate before next()/last-hop with session/body ABA fences. Logical≠wire IDs; click≠revocation lease; too_late terminal/no retry. Facts-only/live recovery producer; non-demo packs/vocabulary fail closed. Product wall captures clarification/receipts/nested core pre-effect; receive faults latch flush.
- Uncertain POST/transfers/text never retry (`connector/README.md`). Delegation needs trusted envelope/final admission, durable grants/immediate revocation; retain parked work, never replay uncertainty (`docs/ideas/wayfolk-owner-delegation.md`).
- LOC<=1000/minds500, shrink-only: scripts/file_size_ratchet.py, CONTRIBUTING.md. Fast checker/tests before npm; install driver/minds/evals, preserve ratchets and exact CRAFTMAX_GATE_BASE. Model fixes: trace→prompt/schema/grounding+eval, not regex routing; retain safety/auth. Full needs owned Paper/jobs consent; only prose skips physical, bad refs/unknown paths fail closed. actionlint/no runner context in job-env.
- Synthesis: skills/cogent/README.md, connector/ticket-sink.mjs; default act proof/host objectives/requiredOps; compound prose refuses pre-effect.

## Paper and adapter

- Setup/cleanup/ports: `demo/run.sh [--hold]`, AGENTS.md; retain deadlines/watchdogs. Tailnet+WHITELIST≠auth. Fabric: demo/fabric-server.md; heap2GiB≠server heaps, isolated pass≠full clearance.
- Conformance: drain initial state/RCON before marker; compare structure and individual slots (SNBT truncates). Paper1.21.8 lowercase lock/summon +0.5; separate protection fixture jar. Live inventories after final snapshot/access/deadline gates.
- Creative mc_build: only live capabilities.creative===true omits source/chest acts. Preserve preview mode/digest, bottom-up order, support/reach/receipts; survival source mandatory. Tests: driver/test/creative-build-source.test.mjs, minds/test/build-creative.test.js.
- Creative digging: BlockWorld.breakMillis=1ms (next tick) with creative-helper=true, shared by AreaWork. Preserve survival timing/guards. CreativeDigTimingTest is core/config cadence, not Paper latency.
- BlockWork: recheck ticks/post-protection generation/cancel fences; count-only hand changes need sendEquipmentChange. TaskRunner stuck uses monotonic3s, not ticks. Give uses StackSlots.transfer and rechecks both inventories post-callback; TransferInteraction skips helper-click UI only, not protection. Full storage never writes/drops. Collection needs delivery capabilities; close controller before grading Stop.
- Pose: owner-only/OUTLINE/loaded entity index. Chat pins socket+Player; menu pins callback view/identity-released tokens. Coalesced presence epoch retains quit/return, separate Stop; both fence native post-moderation display. SDK bad_args hello retries once plain/same socket; fixtures opt into pose.
- Menu: fence window/choices; cancel bottom/shift/number/drop/drag; Stop online/offline. Opening persists identity/policy, rotates stop/delegation epochs, clears both latches/resets audit; retain CRAFTMAX_CLOSE_EVIDENCE. Other fences: docs/demo/wire.md.
- Floors: filter before allocation/approach/read; box cap/fallback parity. Optional suite compares structures/full-depth floor. Palette: minds/core/build.README.md; canonical JSON in Gradle/images/kit, frozen RGB/membership/survival. Tests creative-palette/BuildPaletteTest/Paper build/test-palette-packaging.py (allowlisted jar init).
- Craft/furnace: minds/crafting/{README,furnace.README}.md; conserve slots/intents/fence writers; empty fuel may burn. mc_recipe: connector/data/README.md, pinned offline hypothetical stock/stations≠authority. Refresh changed AST census modules only. Low-eye visibility≠LOS: nearest-first basement cuts/bounded ground inspection, no blind digs. adapter/recipes.md: opt-in2x2/table/stonecutter/detached cooking/coal+charcoal capacity; atomic output≠native furnace. recipes-paper.test on/off; no_workstation schema+declarations.

## Transport and runtime

- Driver ws1s handshake destroys TCP/wakes requests, no retry. TLS OutboxTest/SecureEndpointTest: ordered drain<2s/replacement blocked despite pongs/force-close250ms/independent close/one pending ping. NDJSON one line/write+TCP_NODELAY; preserve drain/close tests. WSS: demo/close-diagnostic.md; image socket-only EPIPE: ops/image/PRODUCT.md.
- Supervision/leases/poll fences: connector/runtime/README.md; never alter pinned SDK/watchdogs. test_host_turn.py checkpoints: SIGUSR1 stops/reaps/durable kill/cancellation. poll_child masks polls only, restores finally/checks detachment; never mask DB/fsync/queues/waits or swallow TimeoutExpired. Test locked _poll/send + EOF stderr. String hold IDs; revoke after fresh-generation health, no drain cancellation. Ready lease<=grant + post-fsync fence; expiry test admits early, fsync entered<expiry<=released.
- Faults arm at mc.state.task; separate dedup/replay tests, live proxy controls/close tracking. Restart force-loads plots; jitter1–2s→2–4s (hello reset), recovery10s/no replay; rotate delegation epoch/story traces before SDK cap.
- native-tasks.mjs binds wire/logical IDs pre-dispatch. WS/WSS commit=write callback, not send return; snapshot stuck eligibility before trace/retire on terminal. Synchronous one-use method/body/detached-args callbacks; post-send failure=uncertain, not receipt. AgentSession authority/pacing/owner ledger≠migration readiness. Raw TLS uncorrelated; departed revokes source, late state cannot recreate it.
- Client native/lifecycle/quarantine/ownership/evidence: client-adapter/README.md; scalar RCON inventory[0]≠selected hand. Survival: client-adapter/survival-skills.md.
- Image: ops/image/PRODUCT.md; AIDE2/v4 Node24.12, controller lock/dereferenced pinned links, Paper≠synthetic. CI build30m/others15m. Gateway README; scripts/test-pack-connector.mjs (Node24+), host links/text ledgers/cogentGuides parity with docs/cogent-guide.md. Village CI: coglets/driver/connector/minds/spec/own workflow else dispatch; Rust caches match check.py, qualifiers share host/target.

## Minds and custody

- Grounding: minds/README.md; session+sequence receipts, trusted typed hints/owner aliases only. Tests minds/test/{reply-filter,owner-reply-gate,owner-text-gate,limits}.test.js and evals/{replies,limits}; owner-wide reservations/Stop/pre-effect ACK/unsent retirement.
- CB-4: minds/design/critique.README.md owns caps/timeouts. Abort critiqueDesign on Stop/disconnect/replacement/expiry/kill. Image bytes/order bind recording identity; text keys unchanged; never refresh recordings to mask drift.
- Programs: minds/test/{programs,program-owner}.test.js; floor-cell goto receipts/parse before kit+claim gates, kill/exhaustion latch, reject FIFOs. Learning/privacy/expiry: minds/programs/LEARNING.md.
- Recovery/discovery/upkeep: project.md, minds/core/{storage-network,build-survey}.README.md, minds/away/upkeep.README.md. Privacy/commit: minds/memory/README.md; tokens/no partial recordings: minds/model-port/README.md.
- Custody: minds/memory/custody.README.md. Status/stock bypass accept/drain; synchronous stock only (query emits state). Reconnect/resume requests fresh state. Controls fence epochs/outbox before stop; recheck reentrant authorization. Owner-offline stops every family, explicit resume; confirmed cancel releases context but retains ledger/IDs.
- Usage: minds/model-port/USAGE.md; preserve metering/replies/replay. Usage+quickstart-usage-package tests; Docker allowlist/writable /usage. Village zero/unknown/stale presence pauses.
- Preemption: connector/owner-preemption.README.md; cancel goal/tasks→producer fence→terminal Stop→replacement. examples/aide-fast-loop/DAEMON.md canonical spec: one owner/body command, reserve pre-discovery/refuse concurrent Stop too (no queue). Idle Stop allows stale observations; hash local daemon only.

## Physical and replay acceptance

- Replay: evals/replay/README.md; census≠execution≠world, all-ID/both-class journals/exact guarded commands, no failed prefixes. Private tapes outside Git/artifacts/offline+late-reply fences. World: Linux/shared lease/pinned scenes/results/plot/pose/health/final NBT clone. Doctor + ceil(chars/4) note budgets.
- Product: evals/replies/story-map.json, evals/stories/product-*.mjs; private AgentSession/both classes, Stop before inference/quotas, receipt/audit/client/world proof, intact corpus, fail-closed capture/restock facts. Reviewed ask/decline else redirect; numeric until, request→envelope, act→result. Drift requires real CLI requalification, never hash refresh.
- Roof200 OWN05: both classes/Paper/fill_area; rate includes shown receipt, not grading. product-roof captures both hosts pre-effect. small-jobs-product follow/collect/give: full event/checkpoint/ACK IDs, receive-fault flush latch/late-receipt close fence. Recovery: real init+parent fsync/ACK pre-effect. NBR02/03/OWN19 no reducer: private source-pinned script checkpoints/receipts/reconnect/current assertions/mind:null. OWN15 core/DirectMindHost failed-route/Stop/replan pre-effect; NBR04 product-owner-replies assertions/text gate. Prefix≠story/world pass.
- D2: docs/evidence/reply-filter/d2-positive-producers.md; serial real Program/fixed producers, follow dist+seconds/terminal deadline receipt. Old captures/D1b keep actual source pins across integration; six real D1b CLIs to requalify. Push before continuation; PR smoke≠full35/both-class readiness. MIN03 policy126+authority18+grief18 is only162/237, not injection48/replan27. GOL01 single-endpoint basement≠generation-bound mesh handoff proof.
- Guard/team/mine: minds/core/{guard,team,mine}.README.md; claim-fixture pins live radius8/bounds. Fresh walking reconnect/whole-cell reach; walk-mine quarry only. Real visitor exit before re-entry; helper-guard pre-effect state/receipts + late-reply close fence. Run-ready≠full readiness. CB-3 encrypted hop uses transparent FaultProxy/verified TLS; CB-5 reuses it, no skips.
- Counterfactual: evals/counterfactual/README.md; stage canonical palette in mutant builds. Require six wrong NBR01 views + unchanged baseline/restored catalogs; watchdog10m/catalog,35m CI,180s/story.
- Jobs: evals/jobs/README.md; reinstall driver links after edits. joinOwner closes pre-login sockets (bot.quit may be absent). Bound RCON polls; fresh forcedMove per teleport/open; no transfer retry. Product mc.give needs ownerDelivery; no legacy give.

## Exams, operations and commands

- Basement/cargo/mesh: project.md, minds/core/basement.README.md; separate basement|owner-team|basement-owner|golem exams. Mesh reply.unsent needs retained OUTER ID + exact text/endpoint/session; retire both ledgers without receipt/work credit/ban, never arbitrary inner IDs. Collective empty audit=0/dismiss extra body. adapter/fixture-terrain.md: shadows≠digs/items; no runtime RCON excavation/crash recovery. minds/core/walk-haul.README.md: full inventory per transfer; nine-slot level cargo≠basement/mesh. Golem: docs/demo/adapter.md.
- Whole-clear: connector/area-clear.README.md; authorize reads/generic+op receipts/bounded access-pose retries (collision-free≠LOS). Eight-cell strips retain receipts/break time; Paper20x10x20 radius16, reinstall SDK after schema edits.
- Wire-log: connector/README.md; final-attempt audit equality, uncertainty≠receipt; separate log/endpoint examples. paper:hour3600s/verify-hour.mjs; smoke≠hour. Detached durable host/every-exit raw evidence commit/push, not worker lease; no text bypass/retry.
- Ops READMEs/project.md: trusted journals/digests/refusals≠failures/withhold prose/roof≠world. Fleet roster/route/generation fences/watchdog<=10s/1s; 1000 simulated≠Paper/model/stops≠jobs/halt/short≠24h. Oncall staging owner-descoped/proposal unagreed/no auto-release/certification. Release dry-run; Java needs driver+connector deps. Load capture fresh dir/no overwrite/source+JSON hashes; ops/load/ and ops/oncall/ tests; kill-all requires owned Paper/CRAFTMAX_ONCALL_PAPER=1.
- Checks: scripts/check.sh fast|full|secrets; security fuzz `node --expose-gc --max-old-space-size=128 connector/security/fuzz.mjs` (#212).
- Minds: NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test. Villager: validate demo-town + node --test minds/villager/ + evals/villager/run.mjs (deps/offline guard), coordinate-backed directions/citations. CRAFTMAX_ISOLATION_PAPER=1 proves foreign isolation.
- npm --prefix evals ci; npm --prefix connector run paper:restart. MCP tests/--suite mcp/examples: actual SDK stdio/oneOf/not/ref/text gate, close fixture connector pre-mutation, independent Mineflayer/RCON. Hello hints/flat+nested schemas/digest, unchanged wire. AIDE/FL-3: project.md, ops/aide-scale/README.md; ACK≠completion/counts≠telemetry/offline≠Paper, cgroup includes bwrap children, retain failures/stops.
- Pip: ID-bearing outgoing mc.*, not notifications; canonical scenario IDs/causality, ignore envelope seq. Outcome≠receipt; transport-closed once/auth generation excluding stop/drain; suppress only open owned teardown sockets. evals/pip-e2e/README.md: fixture≠live. Live needs owned host/usage/EULA; bridge-stop disconnected/idle status + RCON barrier. Main publishes digests only/no raw traces or credentials.
- CB-3: connector/creative-build.README.md; trusted preview/digest/lease approval, paginated receipts/cache Stop reserve, failed IDs + bounded fresh recovery. Serialize deliveries/Stop bypass; connector+driver tests and owned Paper build, paced queries. CB-5: adapter/preview.md; revocable owner approval/scoped cleanup/bare Stop/uncertainty, no kit ghosts.

## Deck and voice

- connector/paper/command-deck.md; close setup driver, recorded Pi≠world. Tests examples/aide-command-deck/test/; AIDE2_HARNESS_V4/Node24.12+. Pin thread/body/owner; pre-bridge RPC intercept/no shadow hello/turn lock. UI: README ownership/self-contained HTML/IDs/ARIA/shared state/ui-*.mjs.
- HUD: node --test examples/{aide-command-deck,macos-ptt}/test/*hud*.test.mjs; turn IDs fence late updates, transport edits need census review. activity.mjs public text/tool names only/eight events/window-scoped builder counts/explicit byte truncation/unknown slow-loop counts; pair Controller+relay, retain repeated starts. activity/ui tests. outcome.mjs inner status drives stream/boot/note chips, not RPC/follow observations.
- Voice: server keys/pinned chat/opt-in replies/no replay; response-ID cancel/no out-of-band truncation, late audio/permission fences/close tracks+context. Mic mute track.enabled independent of TTS/session/jobs, including late permission. Pip pre-POST completed-turn filter consumes ignored IDs≠acoustic privacy.
- PCM TTS forwards before EOF, <=2MB, cancels pending reads on disconnect/deadline, hides provider errors; default MP3 buffered. Bounded Web stream/Node pipeline; voice-pcm.test.mjs is offline lifecycle, not acoustic latency.
- macos-ptt README/tests: launch.sh --check≠acoustic. On-device partials display-only; final /api/chat release-bound/wait<=400ms/late-callback identity fence. Foreground hold/focus discard/no retry; Speech denied/unavailable or CRAFTMAX_PTT_STT=cloud: WAV<=1MB/server-only credentials.
- Pip requests are outgoing ID-bearing `mc.*`, not notifications. Feedback ignores envelope seq and canonicalizes IDs per scenario, retaining causal links. Local `action-outcome`≠adapter receipt. Count `transport-closed` once/authenticated generation, excluding deliberate stop/drain. Suppress only still-open owned AIDE teardown sockets.
- Pip E2E: `evals/pip-e2e/README.md`; `node --test evals/test/pip-e2e*.test.mjs`. Fixture≠live. Live needs owned host/usage/EULA; after bridge stop, `helper status` must be disconnected/idle (RCON corroborates). Publish digests only, no raw traces/inference keys in Actions.

- Gateway: `connector/gateway/README.md`; `node scripts/test-pack-connector.mjs` (Node24+) verifies isolated package. Keep host links/text ledgers; mirror `cogentGuides` in `docs/cogent-guide.md`.
- Coglet village CI: `coglets/`, `driver/`, `connector/`, `minds/`, `spec/`, own workflow; otherwise manual dispatch. Align Rust caches with `check.py`; local-runtime/SDK qualifier share `host/target`.
- CB-3: `connector/creative-build.README.md`. Trusted preview/digest/lease approval, paginated receipts; saturated-cache Stop reserve. Failed IDs retained, bounded fresh recovery. Serialize deliveries; Stop bypasses held work. Test connector/driver and owned Paper build; fixture queries paced.

- `scripts/check.sh fast|full`; `scripts/check.sh secrets IMAGE.tar`; `node --expose-gc --max-old-space-size=128 connector/security/fuzz.mjs` (CVEs #212).
- Minds tests: `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test`. Villager: offline guard, coordinate-backed directions/citations; validate `packs/demo-town`, run `node --test minds/villager/` and `node evals/villager/run.mjs` (minds deps/offline guard). `CRAFTMAX_ISOLATION_PAPER=1` proves foreign isolation.
- MCP: `driver/test/mcp.test.mjs`, `--suite mcp --suite examples`; real SDK stdio/schema constraints/text gate; close fixture connector before mutation, verify Mineflayer/RCON separately. AIDE/FL-3 + scale: `project.md`, `ops/aide-scale/README.md`; ack≠completion, cgroup includes bwrap children, retain failures/stops.

- Image: `ops/image/PRODUCT.md`; AIDE2/v4 Node24.12, controller lock, dereference pinned links; Paper≠synthetic, socket-only EPIPE.
- Custody: `minds/memory/custody.README.md`. Status/stock bypass accept/drain; synchronous stock only (query also emits state). Reconnect/resume request fresh state. Controls fence epochs/outbox before stop; recheck after reentrant authorization.
- Owner-offline stops all families; explicit resume required. Confirmed cancel releases context but retains ledger/IDs; test cross-family successors.
- small-jobs-product: pre-effect follow/collect/give captures, receive faults latch flush; close fences late receipts. D1b: six real CLIs, never hash-only refresh.
- Fast-loop daemon: `examples/aide-fast-loop/DAEMON.md`; imported tests read canonical spec. One command owner/body; reserve before discovery and refuse concurrent commands (including Stop), never queue. Idle Stop tolerates stale observations. Reports hash the local daemon, no external checkout.
- Whole-clear: `connector/area-clear.README.md`; authorize reads, validate generic + operation receipts, retry bounded access poses (collision-free≠LOS). Eight-cell strips retain receipts/break time. Paper20x10x20 needs claim radius16; reinstall driver SDK after schema edits.
- Fabric heap2GiB≠server heaps; isolated pass≠full clearance.
- CI build30m/others15m. CB-5 uses CB-3's verified encrypted bridge; no skips.

## Deck voice

- PCM TTS: forward before EOF, cap 2 MB, cancel reads on disconnect/deadline; hide provider errors. MP3 buffered. `examples/aide-command-deck/test/voice-pcm.test.mjs` proves offline lifecycle, not acoustics.

- Deck progress: `sidecar.mjs` counts confirmed mutations, not ACKs; regression `test/progress.test.mjs`. UI/drawer separate.
- Deck UI: `examples/aide-command-deck/README.md#ui-module-ownership`; self-contained HTML/IDs/ARIA/shared state; `ui-*.mjs`; deck tests.
- macOS PTT: `examples/macos-ptt/{README.md,test/*.test.mjs}`; `launch.sh --check`≠acoustic proof. Speech partials display-only; release-bound final `/api/chat`, ≤400ms wait; fence late callbacks. Foreground hold/focus discard/no retry. Denied/unavailable Speech or `CRAFTMAX_PTT_STT=cloud`: WAV≤1MB, server-only credentials.
- Introspection: `activity.mjs` projects public text/tool names only (eight events); builder counts are window-scoped, byte truncation explicit, slow-loop counts unknown. Pair Controller/relay deliveries without collapsing consecutive identical tool starts. Fast regressions: `node --test examples/aide-command-deck/test/activity.test.mjs examples/aide-command-deck/test/ui.test.mjs`.

- Deck: `connector/paper/command-deck.md`; close setup driver; recorded Pi≠world. Tests: `examples/aide-command-deck/test/`; `AIDE2_HARNESS_V4`, Node24.12+. Pin thread/body/owner; intercept RPC before bridge, no shadow hello/turn lock.
- Voice: deck README; server-only keys/pinned chat/opt-in replies/no replay. Rearm cancel per response ID; no out-of-band truncation. Fence late audio/permission; close tracks/context. Duplex mic mute toggles audio-track `enabled`, independent of TTS/session/jobs; apply state after late permission. Optional Pip filter gates completed turns before POST (ignored IDs stay consumed); it is not acoustic privacy. `outcome.mjs` inner status controls stream/boot code/note chips, not RPC/follow observations.

- CB-5: `adapter/preview.md`; owner-bound revocable approval, scoped cleanup, bare Stop, retained uncertainty; no kit ghosts.