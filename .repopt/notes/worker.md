# Worker notes
- Clear floors: filter before allocation/approach/read; retain caps/fallback. Optional: structures/full-depth floors.
- Usage: `minds/model-port/USAGE.md`; metering/replies/replay + tests/`quickstart-usage-package.test.mjs`; Docker allowlisted writable `/usage`.

## Required invariants

- Boundaries: `project.md`; acceptance: `judge.md`; setup/resume/unknown writes/triage: `session-gotchas.md`. Never repair recordings/reconstruct tapes/count `notRun` as pass.
- Synthesis: `docs/specs/active/2026-12-06-cogent-skill-synthesis-loop.md`; pack `skills/cogent/`, sink `connector/ticket-sink.mjs`. Default simulation needs an act; host verifiers attest objectives. Preserve requiredOps; compound prose refuses before effects. Offline≠Paper.
- Boundaries `project.md`; acceptance `judge.md`; setup/resume/unknown-write reconciliation and failure triage: `session-gotchas.md`. Never repair recordings/reconstruct tapes/count `notRun` as pass.
- Synthesis: `docs/specs/active/2026-12-06-cogent-skill-synthesis-loop.md`; packs `skills/cogent/`, sink `connector/ticket-sink.mjs`. Docs-only≠import/physical proof.
- `docs/adr/001-connector-security.md`: redact credentials/no env logs. `spec/v0.1/` schemas/examples/codes together (Node22+/networknt draft2020-12 subset). Product `act/request/sendRaw`: trusted `textSafety`; raw probes fixture-client. Client/import proof: extracted-kit + `driver/test/text-safety.test.mjs`; AST before census refresh, never refresh in tests.
- Text #71 (policy in `project.md`): shared `~/.craftmax-text-safety`, no tool templates; validate before next()/last-hop, session/body ABA fences. Logical≠wire IDs; click≠revocation lease; `too_late` terminal/no retry. Facts only, live recovery producer, non-demo packs/vocabulary fail closed. `product-owner-wall` pre-effect clarification/receipts/nested core; receive faults latch flush.
- Uncertain POST/transfers/text never retry (`connector/README.md`). Trusted delegation envelope + final admission, durable grants/immediate revocation; preserve parked work, never replay uncertainty (`docs/ideas/wayfolk-owner-delegation.md`).
- `scripts/file_size_ratchet.py`: source<1000/minds500 LOC/shrink allowances. Model faults: trace→prompt/schema/grounding+eval, not regex routing; retain safety/auth. Install driver/minds/evals, preserve ratchets, `CRAFTMAX_GATE_BASE`=base SHA; full needs fresh owned Paper/jobs consent. Prose-only physical skip; bad refs/unknown paths fail closed. actionlint; no runner context in job-env.

## Paper, transport and clients

- `demo/run.sh [--hold]` owns cleanup/ports; cleanup before join, JDK before export; retain suites/deadlines, watchdog40m catalog/15m others. Nonloopback: tailnet+WHITELIST≠auth. State `$CRAFTMAX_STATE/paper/plugins/CraftmaxAdapter`; homedir≠HOME; no Git secrets. Viewer1.33.0≠Paper1.21.8. Fabric `demo/fabric-server.md`: disable proxy compression (login race).
- Conformance: drain initial state; await RCON before marker; compare structurally/read slots individually (SNBT truncates). Paper1.21.8 lowercase `lock`, summons center `+0.5`. Protection fixture separate jar. Resolve live inventories after final snapshot/access/deadline gates.
- `core/BlockWork`: recheck each tick/after protection callbacks with generation/cancel fences; count-only hand edits need `sendEquipmentChange` (63→64). `stuck`: TaskRunner 3s monotonic, not ticks. Give: pure StackSlots.transfer, recheck both inventories post-callback; TransferInteraction skips only helper-click UI, not protection; full owner storage never writes/drops. Product collection requires delivery capabilities; close controller before grading Stop (follow renewal).
- Menu: NBT name=`{type:"string",value:...}`, nullable HashedSlot `window_click.cursorItem`; fence window/choices, cancel bottom/shift/number/drop/drag; local Stop online/offline. Driver `ws`1s handshake destroys TCP/wakes requests, no retry.
- Opening restarts Paper: identity/policy persist, stop/delegation epochs rotate; fresh RCON `open all` before cleanup; canonical UUID cohorts. Keep phase/time/status/signal/error/output (`CRAFTMAX_CLOSE_EVIDENCE`). Kill/release clean both latches; fresh audit baseline. Echo villager tokens; transport/kill/policy replacement closes runtime. Optional bounds/deadlines/claim-visible reads: `docs/demo/wire.md#optional-composites`; native commit/skip same tick; required give separate. Limits: idempotency before admission, refusal audit, full UTF-8 caps.
- TLS (`OutboxTest`/`SecureEndpointTest`): ordered drain<2s; encrypted replacement blocked despite pongs. Drain/force-close250ms, independent close, one pending ping. NDJSON one line/write + TCP_NODELAY; preserve drain/close tests. WSS: `demo/close-diagnostic.md`; image socket-only EPIPE: `ops/image/PRODUCT.md`.
- Connector/mesh: `connector/{README.md,runtime/README.md}`; `test_host_turn.py` checkpoints, no timer/SDK/watchdog changes. SIGUSR1 stops/reaps; durable kill/cancel. `poll_child` masks only polls, restores/fences detachment; never mask DB/fsync/queues/waits or swallow TimeoutExpired. Test locked poll/send/EOF. String holds; revoke after fresh health, no drain cancel; lease≤grant/post-fsync fence. Expiry: admit early, fsync entered<expiry≤released.
- Faults arm at `mc.state.task`; separate dedup/replay, live proxy/close proof. Restart: force-load plots, jitter1–2s→2–4s (hello resets), recovery10s/no replay; rotate delegation epoch/traces before SDK cap.
- Oversized `area-max-cells`: illegal >96-cell v0.1 receipts cause 1006 retries. Clamp plan/collect before effects; never relax validation/truncate evidence. Owned 10m scripted AIDE+Paper: `connector/paper/area-cap.sh`; audit: `docs/evidence/reconnect-area-cap/`.
- 1006 may be AIDE30s+Connector5s deadline despite pongs; inspect backoff `cause`/`receiveAgeMs`/`pendingAction`. `session-gotchas.md#connector-disconnect-diagnosis` and `docs/evidence/ws-build-investigation/`: `paper:build-liveness` owned-Paper95s scripted relay≠live recurrence; never weaken receipt/watchdog contracts.
- Client native/replay/quarantine/ownership proof: `client-adapter/README.md`; survival `client-adapter/survival-skills.md`. RCON `inventory[0]`≠selected hand.

## Minds, owners and recovery

- Palette: `minds/core/build.README.md`; canonical JSON, frozen RGB/membership/survival. Tests: `creative-palette.test.js`, `BuildPaletteTest`, Paper build, `scripts/test-palette-packaging.py` (allowlisted jar init).
- `minds/README.md`: host-I/O-free core, wire IDs/stop ack; fixed `pure-1000.jsonl`. Grounding: separate original/clarification rays, reject external `job.start`, recheck claims/capabilities/materials at dispatch/replan; receipts=session+sequence, fixed `corpus-recordings/`. Prompts: typed fields only, raw `result`/`stuck` untrusted; trust only explicit owner-defined place aliases.
- `minds/test/{reply-filter,owner-reply-gate,owner-text-gate,limits}.test.js`, `evals/{replies,limits}/`: shared owner roots across restarts/helpers, floored arrivals, no premature text settlement; one runtime/owner shard, pre-dispatch/replan reservations, cross-helper Stop. Replay: strict reference policy/pre-effect ack/unsent-text retirement.
- `minds/test/{programs,program-owner}.test.js`: `mc.goto` floored-cell receipts/half-open-cell sphere intersection; whisper `Pip`, not `[AI] Pip`; parse before kit/claim gates; latch kill/exhaustion; nonblocking open+fd-type gate rejects FIFOs. Learning `minds/programs/LEARNING.md`: privacy tags/typed durable expiry; confirm export/replay.

- Stories: `evals/counterfactual/README.md`; stage canonical palette in mutant builds. Require six wrong NBR01 views + unchanged baseline/restored catalogs; watchdog10m/catalog,35m CI,180s/story; retain timeouts.
- Recovery/discovery/upkeep: `project.md`, `minds/memory/recovery.README.md`, `minds/core/{storage-network,discovery,build-survey}.README.md`, `minds/away/upkeep.README.md`; fixed goals/custody/hazard/invalidation/source-vantage fences, JSON≠SIGKILL.
- Memory: `minds/memory/README.md#scoped-fact-privacy`, `#files-and-commit-protocol`; `scoped-memory-privacy.test.js`. Model token refresh/no partial recordings: `minds/model-port/README.md`.
- Jobs: `evals/jobs/README.md`; reinstall driver links after edits. `joinOwner` closes pre-login socket (`bot.quit` may be absent). Bound RCON polls; fresh `forcedMove` per teleport/open; no transfer retry. Legacy give unsupported; product `mc.give` needs `ownerDelivery`.

- Crafting: `minds/crafting/{README,furnace.README}.md` (slots/intents/conservation/writer fences; empty fuel may burn); `adapter/recipes.md` (opt-in plain-material carried recipes,2x2/table/stonecutter,detached cooking,coal/charcoal,atomic output≠native furnace parity). Test enabled+disabled `driver/smoke/recipes-paper.test.mjs`; `no_workstation` needs schema/declarations. `connector/data/README.md`: offline version-pinned `mc_recipe`; hypothetical plans≠authority. Refresh changed census ASTs only. Walking low-eye visibility≠LOS: nearest-first cuts/ground inspection, never blind digs.

## Physical and replay acceptance

- `evals/replay/README.md`, `docs/evidence/replay-aggregate-b6.md`: census≠execution≠world pass; all-ID/both-class journals + exact guarded commands, exclude failed prefixes. Private tapes outside Git/artifacts; offline/late-reply fences. World: Linux/shared lease, pinned scenes/results/plot/pose/health, final NBT clone. Check CI ceil(chars/4) budget + doctor.
- Product replay: `evals/replies/story-map.json`, `evals/stories/product-*.mjs`; private AgentSession/both classes, Stop before inference/quotas, receipt/audit/client/world proof, intact corpus, fail-closed capture/restock. Reviewed ask/decline else redirect; numeric `until`, request→envelope, act→result.
- Replay contracts/tests: `evals/replay/README.md`, `evals/test/replay-roof.test.mjs`. Roof200 OWN05/both classes: Paper/`CRAFTMAX_FILL_AREA=true`, receipt rate, both hosts pre-effect. `small-jobs-product`: real init, checkpoint/event/ack IDs, parent fsync/ACK before child effects, late-receipt fence. NBR02/03/OWN19: source-pinned private checkpoints, receipts/reconnect/current-source assertions/`mind:null`; no reducer, prefixes≠pass. OWN15: failed routes/Stops/replan pre-effect + product text; NBR04 assertions/text gate intact.
- Basement/cargo/mesh: `project.md`, `minds/core/basement.README.md`; distinct `--only basement|owner-team|basement-owner|golem` exams. Collective empty audit=0/dismiss extra body. `adapter/fixture-terrain.md`: shadows≠digs/items, no runtime RCON excavation/crash recovery. `minds/core/walk-haul.README.md`: FULL inventory each transfer; `--only walk-haul` nine-slot level cargo, not basement/mesh. Golem: `docs/demo/adapter.md`.
- `connector/README.md`: `--suite wire-log` final-attempt audit equality, uncertainty≠receipt; separate log/endpoint examples. Hour (`#actual-wall-hour-measurement`): `paper:hour`3600s/`verify-hour.mjs`, smoke≠hour; detached durable host/every-exit raw evidence commit/push, not worker lease; no text bypass/retry.

- Operators: `ops/{timeline,inspector,fleet,load,metrics,oncall}/README.md`, `project.md`. Trust journals/digests; refusal≠job failure, roof capture≠world replay. Fleet generation/watchdog10s/1s; simulation≠Paper/model, short≠24h, fixed stops≠halt. On-call staging/reference only; no auto-release. Release dry-run; Java needs driver+connector deps.

- Guard/team/mine: `minds/core/{guard,team,mine}.README.md`; `claim-fixture.mjs` pins live radius8/bounds. CB-3 encrypted hop: transparent `FaultProxy`, TLS verified. Fresh walking reconnect, whole-cell reach; `--only walk-mine` quarry only. Real visitor exit/re-entry; `helper-guard` pre-effect receipts/late-reply fence; `--run-ready`≠readiness.

- Ops: no unverified prose/certification; on-call unagreed.



- Preemption: `connector/owner-preemption.README.md`; cancel goal/tasks → producer fence → terminal Stop → replacement.

## Suggested mechanisms

- Gateway: `connector/gateway/README.md`; `node scripts/test-pack-connector.mjs` (Node24+) proves isolated imports/SDK/checksum/bin/refusal. Pack tracked sources/recipe deps; retain host links/text-ledger paths. CogentLink sensors: mc_recipe emits no acts. Guide exports verbatim in `docs/cogent-guide.md`.
- Village CI/Rust cache: workflow + `check.py`.
- CB-3: `connector/creative-build.README.md`; trusted `buildApproval`/digest/lease/paginated receipts, never model-minted approvals. Saturated-cache Stop reserve/body; failed IDs retained, bounded fresh recovery. Serialize deliveries across bodies; Stop bypasses held work. Test connector/driver + owned Paper `--suite build`; fixture queries paced.
- Pip requests are outgoing ID-bearing `mc.*`, not notifications. Feedback ignores envelope seq and canonicalizes IDs per scenario, retaining causal links. Local `action-outcome`≠adapter receipt. Count `transport-closed` once/authenticated generation, excluding deliberate stop/drain. Suppress only still-open owned AIDE teardown sockets.
- Pip E2E: `evals/pip-e2e/README.md`, `node --test evals/test/pip-e2e*.test.mjs`; fixture≠live (owned host/usage/EULA). After bridge stop, disconnected/idle `helper status` + RCON fences writers. Publish digests only, no traces/keys in Actions.

- `scripts/check.sh fast|full`; `scripts/check.sh secrets IMAGE.tar`; `node --expose-gc --max-old-space-size=128 connector/security/fuzz.mjs` (CVEs #212).
- Minds tests: `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test`. Villager: offline guard, coordinate-backed directions/citations; validate `packs/demo-town`, run `node --test minds/villager/` and `node evals/villager/run.mjs` (minds deps/offline guard). `CRAFTMAX_ISOLATION_PAPER=1` proves foreign isolation.
- MCP: `driver/test/mcp.test.mjs`, `--suite mcp --suite examples`; real SDK stdio/schema constraints/text gate; close fixture connector before mutation, verify Mineflayer/RCON separately. AIDE/FL-3 + scale: `project.md`, `ops/aide-scale/README.md`; ack≠completion, cgroup includes bwrap children, retain failures/stops.
- Load/on-call commands and hash/no-overwrite fences: `ops/{load,oncall}/README.md`; kill-all needs owned Paper + `CRAFTMAX_ONCALL_PAPER=1`.

- Image: `ops/image/PRODUCT.md`; AIDE2/v4 Node24.12, controller lock, dereference pinned links; Paper≠synthetic, socket-only EPIPE.
- Custody: `minds/memory/custody.README.md`. Status/stock bypass accept/drain; synchronous stock only (query also emits state). Reconnect/resume request fresh state. Controls fence epochs/outbox before stop; recheck after reentrant authorization.
- Owner-offline stops all families; explicit resume required. Confirmed cancel releases context but retains ledger/IDs; test cross-family successors.
- small-jobs-product captures follow/collect/give before effects; receive observer faults latch for flush, and close fences late receipts. Current-source D1b drift needs six real CLI executions, never hash-only refresh.
- Fast-loop: `examples/aide-fast-loop/DAEMON.md`; one owner/body, reserve before discovery, refuse concurrency/Stop, never queue. Idle Stop accepts stale state; hash local daemon.
- Whole-clear: `connector/area-clear.README.md`; authorize reads, validate generic + operation receipts, retry bounded access poses (collision-free≠LOS). Eight-cell strips retain receipts/break time. Paper20x10x20 needs claim radius16; reinstall driver SDK after schema edits.
- Fabric heap≠server; isolated≠full pass.
- CI ws/build30m, others15m; retain tests/artifacts.
- CB-5: CB-3's verified encrypted bridge; no skips.

## Deck voice

- Deck: `connector/paper/command-deck.md`; close setup driver; recorded Pi≠world. Tests: `examples/aide-command-deck/test/`; `AIDE2_HARNESS_V4`, Node24.12+. Pin thread/body/owner; intercept RPC before bridge, no shadow hello/turn lock.
- Voice: deck README; server-only keys/pinned chat/opt-in replies/no replay. Rearm cancel per response ID; no out-of-band truncation. Fence late audio/permission; close tracks/context. `outcome.mjs` inner status controls stream/boot code/note chips, not RPC/follow observations.

- CB-5: `adapter/preview.md`; owner-bound revocable approval, scoped cleanup, bare Stop, retained uncertainty; no kit ghosts.
