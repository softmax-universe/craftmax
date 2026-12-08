# Worker notes

- Compose: `docs/getting-started.md`; duplex: `connector/runtime/minecraft-surface.md`.
- Village: `minds/village-director/README.md`, `demo/village.sh up`; tests `driver/test/village-paper.test.mjs` (`CRAFTMAX_VILLAGE_PAPER=1`).
- Survival: `docs/survival-body-ops.md`; kit: `demo/kit-selftest.md`, fresh output. Story status imports latest completed main only.
- Away: `minds/away/README.md`; reference-away replay captures inputs/checkpoints/actions/controls across durable projection. Return admission≠route appearance; reference≠product.
- Golem: `docs/demo/adapter.md`.
- `minds/model-port/README.md`: token refresh; no partial recordings.
- `coglets/minecraft-villager/README.md`.

- Learning: `minds/programs/LEARNING.md`; full privacy tags, durable typed expiry; confirm export/replay.

- Hygiene: `scripts/file_size_ratchet.py`; source<1000/minds500 LOC, shrink allowances. Fix model behavior via trace→prompt/schema/grounding+eval, not regex intent routers. Keep safety/auth guards.
- Fabric: `adapter/fabric/README.md`.


- Tickets: no uncertain POST retry (`connector/README.md`).
- Owner-wall: `product-owner-wall` captures clarification/receipts/nested core before effects; receive faults latch flush.

- Compose: `getting-started.md`, `connector/runtime/minecraft-surface.md`, `minds/village-director/README.md`.
- Survival/kit: `docs/survival-body-ops.md`, `demo/kit-selftest.md`.
- Away: `minds/away/README.md`; `product-away` full pre-effect capture; only `reference-away` projects durable checkpoints. Admission≠route appearance.

- TLS: `OutboxTest`/`SecureEndpointTest`: ordered drain<2s; encrypted replacement blocked despite pongs. Drain/force-close250ms, independent close, one pending ping. WSS: `demo/close-diagnostic.md`.

- Image: `ops/image/PRODUCT.md`: Paper vs synthetic checks, socket-only EPIPE fencing.

- Gate: driver/minds/evals deps; `scripts/check.sh fast|full`, `CRAFTMAX_GATE_BASE`=base SHA; justify ratchets. Full: isolated Paper/explicit jobs consent; `notRun`≠pass. PR physical: fresh fixture (known prose-only cheap pass); bad refs/unknown paths fail closed. Workflows: actionlint, no job-env runner context.

- Security: `docs/adr/001-connector-security.md`; `scripts/check.sh secrets IMAGE.tar`; decoder fuzz `node --expose-gc --max-old-space-size=128 connector/security/fuzz.mjs`. Redact credentials, including historical mesh tokens. CVEs: #212.

- Wire: update schemas/examples/codes together in `spec/v0.1/` (Node22+); `npm --prefix driver ci && npm --prefix driver test`. README: Java/networknt draft2020-12 subset. `act/request/sendRaw` needs trusted `textSafety` (`docs/demo/driver.md`); raw probes: `driver/test-support/fixture-client.mjs`. Client/import edits: extracted-kit boundary + `driver/test/text-safety.test.mjs`.
- **Text hosts (#71):** `AgentSession`: shared durable `~/.craftmax-text-safety`, no tool-granted templates. Validated events before `next()`/last-hop; ABA-safe session/body grants, logical≠wire IDs. Click≠silent-revocation lease; `too_late` terminal/no retry. Persist facts not text; recovery needs live producer. Non-demo packs/unreviewed vocabulary fail closed. Review AST deltas before refresh; tests never refresh.
- **Paper lifecycle:** `demo/run.sh [--hold]` owns isolated `CRAFTMAX_STATE`/ports, tears down on failure/signal. Nonloopback `BIND`=local tailnet IP + valid `WHITELIST` (offline whitelist≠auth). Register cleanup before RCON/join. State: `$CRAFTMAX_STATE/paper/plugins/CraftmaxAdapter`, not root; `os.homedir()` can differ from `$HOME`. Never stage state/credentials. `prismarine-viewer`1.33.0 incompatible with Paper1.21.8 (`driver/spike/viewer-support.mjs`).
- Micro: `evals/micro/README.md`.

- Cogent: `examples/cogent-e2e/README.md` (state fences/cleanup).
- **Paper conformance:**
  - Drain initial `mc.state` before result/replay assertions. RCON: await first response before marker; read slots individually (whole-inventory SNBT truncates); compare structurally.
  - Containers: separate protection fixture `./gradlew jar`, never bundled in `craftmax-adapter.jar`. Paper1.21.8: lowercase `lock`, integer summons center `+0.5`. Resolve live inventory after final snapshot/access/deadline gates for no-callback transfers (tile replacement trap).
  - `core/BlockWork` rechecks each tick and after protection callbacks with generation/cancel fences; count-only hand edits need `sendEquipmentChange` (63→64 regression). `stuck` uses TaskRunner's 3s monotonic gate, never tick budgets.
  - Menu: NBT name=`{type:"string",value:...}`, nullable HashedSlot `window_click.cursorItem`. Fence window/choices; cancel bottom/shift/number/drop/drag; local Stop online/offline. Driver `ws`1s handshake destroys TCP/wakes requests, no retry.
  - `--suite opening` restarts Paper (restore `open all` before cleanup; cohort hashes use canonical UUIDs). Kill/release tests clean both latch layers; read terminal audit rows from pre-action baseline.
  - `villager`: echo click tokens (`node evals/stories/run.mjs --id US-VIL-01`..`04`); close runtime on transport/kill/policy replacement; never regenerate recordings.
  - Optional composites (`docs/demo/wire.md`): disabled by default; claim/visibility-gate reads, check deadlines after receipts, finish native commits/skips same tick, collect <=96 candidates / <=64 breaks. Required give is separate from optional composites; see #180 contract note.
  - Limits (`--suite limits`): idempotency before admission, audit refusals, full UTF-8 byte caps.
- **Connector/mesh/faults:** `connector/README.md`, `connector/runtime/README.md`.
  - Invariant: SIGUSR1 stops/reaps; runtime/durable kill/cancellation survive. Mechanism: `poll_child` masks polls only, restores in `finally`, checks detachment; never mask DB/fsync/queues/waits or swallow `TimeoutExpired`. Tests: locked `_poll`/`send`, EOF stderr.
  - Hold IDs are strings; revoke after new-generation health, no drain cancellation. Ready arms lease≤grant; recheck after fsync.
  - Faults: arm at `mc.state.task`; test dedup/terminal replay separately. Keep proxy controls live; track closes.
  - Restart (`npm --prefix connector run paper:restart`): force-load plots; jitter1–2s then2–4s (hello reset), recovery10s/no replay.
- **Client adapter (`client-adapter/README.md`):**
  - `startEndpoint`: shared `reference-limits.json` budgets/state caps; replay before admission; `afterResult` observes refusals without execution; cleanup failure/>5s fences permanently.
  - LAB≠claims; await release/unwind, never reopen quarantine; stale bridges must not release new ownership. Require server target updates, not predicted air; gate actual windows before clicks; raycast pickup targets; read scalar per-slot RCON paths (`inventory[0]` ≠ selected hand).
- Discovery: `minds/core/discovery.README.md`; test resume budgets, walked edges, fresh inventory/LOS, exhausted returns.
- Survey/roads: core/build-survey.README.md.
- **Minds, grounding, replies, limits, programs & memory:**
  - Core: `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test`; keep core host-I/O-free, correlate wire IDs, await stop ack; never regenerate `pure-1000.jsonl` to mask drift.
  - Grounding (`minds/test/{instructions,instruction-eval}.test.js`): separate original/clarification rays, reject external `job.start`, recheck claim/capabilities/materials at dispatch/replan; receipts=session+sequence; never regenerate `corpus-recordings/`.
  - Observation (`minds/test/observations.test.js`): typed-field prompt projection only; raw `result`/`stuck` untrusted; only explicit owner-defined place aliases trusted.
  - Replies (`minds/test/{reply-filter,owner-reply-gate,owner-text-gate}.test.js`, `evals/replies/`): shared owner roots across helpers/restarts; no uncertainty retry; floored-cell arrivals; premature receipts never settle text.
  - Limits (`minds/test/limits.test.js`, `evals/limits/run.mjs`): one runtime per owner shard; reserve pre-dispatch including replans; keep cross-helper stop fences.
  - Programs (`minds/test/programs.test.js`, `program-owner.test.js`, `evals/programs/`): `mc.goto` receipts are floored cells (validate half-open-cell/sphere intersection); whisper to `Pip`, not `[AI] Pip`; parse before kit/claim gates; latch kill/exhaustion; reject FIFOs via nonblocking open + fd-type gate.
  - Memory & storage (`minds/test/memory.test.js`, `minds/memory/README.md`, `evals/jobs/storage-paper.test.mjs`): atomic IDs, capacity pre-admit, no ban/consumed-ID eviction.
  - Villager packs: `node minds/villager/validate-pack.mjs packs/demo-town`; exact coordinate-backed directions/citations.
  - Memory (`minds/memory/README.md`): atomic IDs/caps; never evict bans/dedupe. Facts need `p_*` author and reader projection; shared membership gates authors too. Authorless legacy unreadable, checkpoints host-only. Test: `scoped-memory-privacy.test.js`.
  - Memory/storage: `minds/test/memory.test.js`, `minds/memory/README.md`, `evals/jobs/storage-paper.test.mjs`; atomic IDs, capacity pre-admit, no ban/consumed-ID eviction.
  - Villager packs & evals: `node minds/villager/validate-pack.mjs packs/demo-town && node --test minds/villager/`; `node evals/villager/run.mjs` (minds deps, offline guard); require exact coordinate-backed directions/citations.
- **Simulated owners, stories & saved jobs (`evals/jobs/README.md`):**
  - `evals` links driver (`install-links=true`); rerun `npm --prefix evals ci` after driver edits. Pre-login `bot.quit` may be absent (`joinOwner` closes socket). Optimistic clicks: bounded RCON chest polling; fresh `forcedMove` before each RCON teleport/container open. Never retry transfers.
  - Stories: coverage≠execution; status accepts completed main pushes and `(stories)` owner only. Claims mutation: only US-NBR-01 fails; 10m/catalog, 35m CI, unchanged <=180s/story; timeout retains phase/output.
  - Counterfactuals: `evals/counterfactual/README.md` owns trial/stock/rescue/late-receipt invariants. Bad trials harmful; trusted errors invalidate/abort; never repair recordings.
  - Saved jobs: explicit disposable loopback only, no endpoint overrides/retries. ONE connector, 1..4 claimed owner/body slots for all families. Force-load first; scoped reset/drop/comparison and body-ID kill/release (never shared name). Follow views use leased plot. Drain before close; serialize JSON. `CRAFTMAX_ISOLATION_PAPER=1` proves foreign isolation; legacy fixtures stay serial. Legacy gives stay unsupported; product owner delivery uses required `mc.give` and explicit `ownerDelivery` custody.
- Operator: README≠delivery; dry-run release default; tags/private assets≠certification. Java tests: driver+connector deps. Setup/landing: `session-gotchas.md`.
- **AIDE & MCP:**
  - Scale: `ops/aide-scale/README.md`; real surface acknowledgments, cgroup CPU, preserved failures/stops.
  - MCP (`driver/test/mcp.test.mjs`, `--suite mcp --suite examples`): test real SDK stdio; flatten args retaining `oneOf`/`not`/`ref`; close fixture connector pre-mutation; verify Mineflayer/RCON separately.
  - Saved jobs: disposable loopback only, no endpoint overrides/retries. ONE connector,1..4 claimed owner/body slots/all families. Force-load; scoped reset/drop/comparison, body-ID kill/release (never name). Follow views: leased plot. Drain before close; serialize JSON. `CRAFTMAX_ISOLATION_PAPER=1`: foreign isolation; legacy fixtures serial. Give deferred#180.
- Operator: README≠delivery; dry-run release default; tags/private assets≠certification. Java tests: driver+connector deps. Setup/landing: `session-gotchas.md`.
- **AIDE & MCP:**
  - FL-1: flatten with `oneOf`/`not` intact; strict wire. Long idle command: `connector/README.md`.
  - Scale: `ops/aide-scale/README.md`; `surface.event` ack=start≠completion. Cgroup CPU includes bwrap descendants; retain failures/stops.
  - Reuse: inspect `coworld-minecraft` (`bot/sdk/schema.js`, `docs/OSS-SKILLS.md`, `docs/CAPABILITIES.md`) before re-porting; MIT/Apache-2.0 only.
  - MCP (`driver/test/mcp.test.mjs`, `--suite mcp --suite examples`): test real SDK stdio; flatten args retaining `oneOf`/`not`/`ref`; close fixture connector pre-mutation; verify Mineflayer/RCON separately.
- Replies replay: strict reference policy, pre-effect ack order, unsent-text retirement. Limits: project notes.
- Replay: `evals/replay/README.md`, `docs/evidence/replay-aggregate-b6.md`. Census before totals. Private tapes outside Git/artifacts; no-network tests. Census≠execution, script≠reducer, prefix≠story/world pass. Preserve failures; fence late replies. World: Linux ownership/shared lease, pinned scenes, exact results/plot/pose/health, TRUE final NBT clone.

- Timeline/inspector: `ops/{timeline,inspector}/README.md`; queue needs trusted journal, refusals≠job failures; plans match decision digests. Prose withheld; roof capture≠operator provenance/world replay.
- Remaining recovery: `minds/core/remaining-resume.README.md` owns fresh-session stop/hazard/invalidation and source-vantage query fences. Fixed baselines; offline JSON restoration≠SIGKILL.



- Reports: `ops/report/README.md`; `node --test ops/report/report.test.mjs`; Paper `CRAFTMAX_REPORT_PAPER=1 node --test ops/report/paper.test.mjs`. Invariants: project notes (private joins, valid in-window results, escaping/full36k latency).
- Haul/storage: `minds/core/{haul-resume,storage-network}.README.md`; fixed goals/custody. JSON rollback≠SIGKILL.

- Durable jobs: `minds/memory/recovery.README.md` (host/capture).
- Wire logs: `connector/README.md`; Paper `--suite wire-log`: final-attempt audit equality, uncertainty≠receipt; separate log/endpoint examples.
- Fleet: `ops/fleet/README.md`; bounded last-known roster, exact route/generation fencing and watchdog<=10s/1s; `node --test ops/fleet/*.test.mjs` (1,000 simulated helpers, no Paper/model).
- Load: `ops/load/README.md`; `node ops/load/capture.mjs <fresh-repo-directory>` retains source/JSON hashes. Stop probes≠jobs/halt proof; short samples≠24h stability.
- Metrics: `ops/metrics/README.md`; `ops/load/run.sh --scenario alerts` (synthetic/virtual, no live model).
- On-call reference fixture: `ops/oncall/README.md`; recorded tests do not prove operator staging/agreement. Never auto-release incidents.
- Fleet: `ops/fleet/README.md`; bounded last-known roster, exact route/generation fences, watchdog<=10s/1s. `node --test ops/fleet/*.test.mjs`:1,000 simulated helpers, no Paper/model.
- Load (#80): `ops/load/README.md`; fixed stop probes≠jobs/halt proof. `node ops/load/capture.mjs <fresh-repo-directory>` refuses overwrite, retains source/JSON hashes; short samples≠24h stability.
- Metrics: `ops/metrics/README.md`; `ops/load/run.sh --scenario alerts` (synthetic/virtual, no live model).
- On-call (#83 reference shipped): `ops/oncall/README.md`; offline `node --test ops/oncall/docs.test.mjs`; owned Paper `CRAFTMAX_ONCALL_PAPER=1 node --test ops/oncall/kill-all.test.mjs`. Two moving helpers≠production acceptance. Operator agreement/staging owner-descoped; proposal unagreed. Never auto-release real incidents.

- Shim: `connector/runtime/aide-shim.md`; `paper.test.mjs`: AIDE or `AIDE_SHIM_BACKEND=coglet-runtime` real WAMR (pinned sibling, build guest-fixture first). `kill.test.mjs`: actual adapter-origin kill through group reap, no local-signal substitute. Safety kill independent of subscriptions.

- Guard/team/mine/recovery: `minds/core/{guard,team,mine,build-resume}.README.md`; walking reconnect needs fresh confirmation. `--only walk-mine` is quarry-only, not basement/mesh; retain whole-cell reach after radius-one arrival.


- Native effects: `docs/evidence/client-adapter/`, serialized `client-conformance.sh` Paper. No upstream patch/synthetic success/waiver. Retain ClientProof, authorize both double halves; GoalFollow binds live authenticated entity. Patch Mineflayer factory/postinstall, not observers; `native-owner.mjs` pins observer hash. Real clicks plus authoritative slot/cursor reconciliation; uncertainty fences reuse. Replacement requires menu release/proven swap. Partial pickup: raw metadata, real re-tracking/count-free refresh; server Item unchanged before/after. Never replace caches/synthesize collect.
- Roof200 units: `node --test driver/test/roof-host.test.mjs evals/stories/product-roof.test.mjs`. CLI `--id US-OWN-05 --data-class minor|adult`: owned Paper/CRAFTMAX_FILL_AREA=true; rate includes shown receipt, not grading.
- Product stories: `evals/stories/product-*.mjs`; private hosts, real receipt/audit/client/world checks. Follow: vanilla walking, client/server travel, multiple deadlines. Reviewed ask/decline prose; other shapes redirect before normalization. Preserve legacy corpus. `until(fn,timeout)` numeric; request→envelope, act→result.
- Follow: `small-jobs-product` records checkpoint/event/ack ID; sync/non-reentrant observers; sealed tapes fence late receipts.
- Product replay: `evals/replies/story-map.json`; private AgentSession/both classes. Stop before inference; restock shortage facts/custody fences. Away≠product. Never forge receipts/delete custody. Capture failure fences dispatch. Source changes require real CLI requalification, not hash refresh.
- Basement/collective: `minds/core/{basement,owner-team}.README.md`, `minds/basement-{owner,mesh}/README.md`; `--only basement|owner-team|basement-owner|golem` are distinct exams. Basement: dirt5x5x3/access/escape/surface haul, FULL inventory, three-cell headroom. Collective: empty audit=0 rows, dismiss extra body before close. Mesh: `adapter/fixture-terrain.md`; shadows≠digs/items, no runtime RCON excavation/crash recovery.
- **Client invariant:** Real player/window/item effects/attribution; no upstream patch, synthetic success or six-suite waiver. Withdrawal uncertainty fences reuse; never replace caches/synthesize collect. Native proof/continuation checks: `judge.md` “Client proof”; evidence: `docs/evidence/client-adapter/`.
- Product stories: `evals/stories/product-*.mjs`; private hosts, real receipts/audit/client/world. Follow: vanilla walking/client+server travel/multiple deadlines. Reviewed ask/decline prose only; other shapes redirect before normalization. Preserve legacy corpus. `until(fn,timeout)` numeric; request→envelope, act→result.
- Follow: `small-jobs-product` records checkpoint/event/ack ID; sync/non-reentrant observers; sealed tapes fence late receipts. Recovery: parent fsync/ACK before child effects; real initialization, not IPC flush.
- Product replay: `evals/replies/story-map.json`; private AgentSession/both classes. Stop precedes inference/quotas; restock owns shortage facts/custody fences. Away≠product. Never forge receipts/delete custody. Capture failure fences dispatch. Full evals pins host hashes: requalify real CLIs, never hashes alone.
- Basement/collective: `minds/core/{basement,owner-team}.README.md`, `minds/basement-{owner,mesh}/README.md`; distinct `--only basement|owner-team|basement-owner|golem` exams. Basement: dirt5x5x3/access/escape/surface haul, FULL inventory, three-cell headroom. Collective: empty audit=0 rows; dismiss extra body before close. Mesh: `adapter/fixture-terrain.md`; shadows≠digs/items, no runtime RCON excavation/crash recovery.
- Walking haul: `minds/core/walk-haul.README.md`; reconcile every transfer with FULL inventory, not selected hand. `--only walk-haul` proves nine-slot level-ground cargo, not basement/mesh.
- Connector hour: `connector/README.md`, `paper:hour`3600s; smoke≠hour. Shared production text gate/approved corpus/private world-wide ledger; no bypass/retry. `verify-hour.mjs`: wire/audit/owner. Detached durable host, every-exit raw evidence commit/push, not worker lease.
- Guard: move real visitor; observe exit before re-entry. `helper-guard` captures pre-effect state/receipts; close fences late replies. `--run-ready`≠full readiness.
- NBR02/03: no reducer. Private script checkpoints retain receipts/reconnect, current-source assertions and mind:null; failed/prefix≠story pass.

- Give: pure StackSlots.transfer; ContainerWorld rechecks both inventories after protection callbacks. TransferInteraction skips only our helper-click UI, not protection. Full owner storage never writes/drops. Admit product collection only with delivery capabilities; close controller before grading Stop to prevent follow renewal.
- OWN15: DirectMindHost/core captures both failed routes, Stops and actual replan reply before effects; product text rendering remains mandatory. No fixture assertion changes.
- NBR02/03/OWN19: no reducer. Source-pinned private script checkpoints retain receipts/reconnect, current-source assertions and mind:null; failed/prefix≠story pass.
- Voice: `examples/voice-companion/`.
- OWN15: DirectMindHost/core captures failed routes, Stops and replan before effects; product text rendering mandatory. Never change fixture assertions.
- Craft: `minds/crafting/{README,furnace.README}.md`: plain slots, intact metadata; durable pre-effect intents + fresh conservation. Empty fuel may burn. Require old-writer quiescence; retain native fencing.
- NBR04: `product-owner-replies`; keep assertions/text gate.
