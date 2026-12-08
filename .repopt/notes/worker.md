# Worker notes

- Golem visuals: ten tagged nonpersistent parts; `scaled-iron` has none. SCALE=.4 fits doorways. Sweep before adoption; exclude parts before perception caps. Interpolate four-tick navigation steps and retain gait between them. Quarry: centre supported risers/centre faces first; preserve all45 digs/exterior comparison.
- `coglets/minecraft-villager/README.md`.
- `minds/model-port/`
- Learning: `minds/programs/LEARNING.md`; scoped hints; confirm demos before export/replay.
- Hygiene: source `<1,000` LOC; `minds/` review at 500; `python3 scripts/file_size_ratchet.py`. Trace → prompt/schema/grounding + eval, not regex intent routers; retain safety/auth guards.

- Tickets: no uncertain POST retry (`connector/README.md`).
- Owner-wall replay: `product-owner-wall` captures clarification/receipts plus nested core, before effects; receive faults latch for flush.


- Kit: `demo/kit-selftest.md`; Village: `minds/village-director/README.md`; duplex: `connector/runtime/minecraft-surface.md`.
- Compose: `getting-started.md`, `connector/runtime/minecraft-surface.md`, `minds/village-director/README.md`.
- Survival: `docs/survival-body-ops.md`; kit: `demo/kit-selftest.md` (fresh output).
- Away: `minds/away/README.md`; reference-away replay captures inputs/checkpoints/actions/controls across durable projection. Return admission≠route appearance; reference≠product.

- TLS: `OutboxTest` ordered drain <2s; `SecureEndpointTest` blocked encrypted replacement despite pongs. Drain250ms, independent close, force-close250ms; one pending ping. Separate WSS audit: `demo/close-diagnostic.md`.

- Image: `ops/image/PRODUCT.md`: Paper vs synthetic checks, socket-only EPIPE fencing.

- Micro: `evals/micro/README.md`.

- Gate: driver/minds/evals deps; `scripts/check.sh fast|full`, `CRAFTMAX_GATE_BASE`=base SHA; justify ratchets. Full: isolated Paper/jobs consent; `notRun`≠pass. Physical PR: fresh fixture (known prose cheap pass); bad refs/unknown paths fail closed. actionlint; no runner context in job env.

- Security: `docs/adr/001-connector-security.md`; `scripts/check.sh secrets IMAGE.tar`; decoder fuzz `node --expose-gc --max-old-space-size=128 connector/security/fuzz.mjs`. Redact credentials, including historical mesh tokens. CVEs: #212.

- Wire: update `spec/v0.1/` schemas/examples/codes together (Node22+); `npm --prefix driver ci && npm --prefix driver test`. Follow README draft2020-12 Java/networknt subset. `act/request/sendRaw`: trusted `textSafety` (`docs/demo/driver.md`); raw probes: `driver/test-support/fixture-client.mjs`. Client/import edits require extracted-kit boundary + `driver/test/text-safety.test.mjs`.
- **Trusted text hosts (#71):** `AgentSession` shares durable `~/.craftmax-text-safety`; tools cannot grant templates. Ingest validated events before `next()`/last-hop. Grants bind session/body epochs (ABA-safe); logical≠wire IDs. Click≠silent-revocation lease; `too_late` terminal/no retry. Persist facts, not text; recovery requires live producer. Non-demo packs/unreviewed vocabulary fail closed. Review AST census deltas before refresh; tests never refresh.
- **Demo & Paper lifecycle:** `demo/run.sh [--hold]` owns isolated state/ports and failure/signal teardown. Nonloopback `BIND`=local tailnet IP + valid `WHITELIST` (offline whitelist≠auth). Cleanup before RCON/join. State: `$CRAFTMAX_STATE/paper/plugins/CraftmaxAdapter`; `os.homedir()` may differ from `$HOME`. Never stage state/credentials. Viewer1.33.0 incompatible with Paper1.21.8 (`driver/spike/viewer-support.mjs`).
- **Paper conformance:**
  - Drain initial `mc.state` before result/replay assertions. RCON: await first response before marker; read slots individually (whole-inventory SNBT truncates); compare structurally.
  - `--suite containers` requires the separate protection fixture jar from `./gradlew jar` (never bundled in `craftmax-adapter.jar`). Paper 1.21.8 uses lowercase `lock` predicates; integer summons center at `+0.5`. After final snapshot/access/deadline gating, resolve live inventory for no-callback transfers (tile-entity replacement trap).
  - `core/BlockWork` rechecks each tick and after protection callbacks with generation/cancel fences; count-only hand edits need `sendEquipmentChange` (63→64 regression). `stuck` uses TaskRunner's 3s monotonic gate, never tick budgets.
  - `menu`: NBT names may be `{type:"string",value:...}`; nullable HashedSlot `window_click.cursorItem`. Fence window identity/choices; cancel bottom/shift/number/drop/drag; keep local Stop working online & offline. Driver `ws` 1s handshake bound destroys TCP and wakes requests without retry.
  - `--suite opening` restarts Paper (restore `open all` before cleanup; cohort hashes use canonical UUIDs). Kill/release tests clean both latch layers; read terminal audit rows from pre-action baseline.
  - `villager`: echo click tokens (`node evals/stories/run.mjs --id US-VIL-01`..`04`); close runtime on transport/kill/policy replacement; never regenerate recordings.
  - Optional composites (`docs/demo/wire.md`): disabled by default; claim/visibility-gate reads, check deadlines after receipts, finish native commits/skips same tick, collect <=96 candidates / <=64 breaks. Give remains unsupported pending #180.
  - Limits (`--suite limits`): idempotency before admission, audit refusals, full UTF-8 byte caps.
- **Connector, mesh & faults (`connector/README.md`, `connector/runtime/README.md`):**
  - Invariant: SIGUSR1 stops/reaps; runtime and durable kill/cancellation survive. Mechanism: `poll_child` masks polls only, restores mask in `finally`, checks detachment. Never mask DB/fsync/queues/waits or swallow `TimeoutExpired`. Tests: locked `_poll`/`send`; EOF stderr.
  - Hold IDs are strings; revoke after new-generation health, no drain cancellation. Ready arms lease≤grant; recheck after fsync.
  - Faults: arm at `mc.state.task`; test dedup/terminal replay separately. Keep proxy controls live; track closes.
  - Restart (`npm --prefix connector run paper:restart`): force-load plots; jitter1–2s then2–4s (hello reset), recovery10s/no replay.
- **Client adapter (`client-adapter/README.md`):**
  - `startEndpoint` enforces shared `reference-limits.json` rolling budgets + state caps; replay precedes admission; `afterResult` observes refusals without executing them; cleanup failure/>5s fences permanently.
  - LAB≠claims; await release/unwind, never reopen quarantine; stale bridges must not release new ownership. Require server target updates, not predicted air; gate actual windows before clicks; raycast pickup targets; read scalar per-slot RCON paths (`inventory[0]` ≠ selected hand).
- Discovery: `minds/core/discovery.README.md`; test resume budgets, walked edges, fresh inventory/LOS, exhausted returns.
- **Minds, grounding, replies, limits, programs & memory:**
  - Core: `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test`; keep core host-I/O-free, correlate wire IDs, await stop ack; never regenerate `pure-1000.jsonl` to mask drift.
  - Grounding (`minds/test/instructions.test.js`, `instruction-eval.test.js`): separate original/clarification rays, reject external `job.start`, recheck claim/capabilities/materials at dispatch/replan; receipt IDs use session+sequence; never regenerate `corpus-recordings/`.
  - Observation boundary (`minds/test/observations.test.js`): project prompt inputs by typed fields only; treat raw `result`/`stuck` evidence as untrusted; trust only explicit owner-defined place aliases.
  - Replies & filter (`minds/test/{reply-filter,owner-reply-gate,owner-text-gate}.test.js`, `evals/replies/`): share owner roots across helpers/restarts; no uncertainty retries; arrival evidence is floored cells; premature receipts never settle text.
  - Limits (`minds/test/limits.test.js`, `evals/limits/run.mjs`): one runtime per owner shard; reserve pre-dispatch including replans; keep cross-helper stop fences.
  - Programs (`minds/test/programs.test.js`, `program-owner.test.js`, `evals/programs/`): `mc.goto` receipts are floored cells (validate half-open-cell/sphere intersection); whisper to `Pip`, not `[AI] Pip`; parse before kit/claim gates; latch kill/exhaustion; reject FIFOs via nonblocking open + fd-type gate.
  - Memory & storage (`minds/test/memory.test.js`, `minds/memory/README.md`, `evals/jobs/storage-paper.test.mjs`): atomic IDs, capacity pre-admit, no ban/consumed-ID eviction.
  - Villager packs & evals: `node minds/villager/validate-pack.mjs packs/demo-town && node --test minds/villager/`; `node evals/villager/run.mjs` (minds deps, offline guard); require exact coordinate-backed directions/citations.
- **Simulated owners, stories & saved jobs (`evals/jobs/README.md`):**
  - `evals` links local `driver` (`install-links=true`); rerun `npm --prefix evals ci` after driver edits. Pre-login `bot.quit` may be absent (`joinOwner` closes socket). Mineflayer clicks are optimistic: boundedly poll RCON chest state; register fresh `forcedMove` before each RCON teleport before opening containers. Never retry transfers.
  - Stories: coverage≠execution; status accepts completed main pushes and `(stories)` owner only. Claims mutation: only US-NBR-01 fails; 10m/catalog, 35m CI, unchanged <=180s/story; timeout retains phase/output.
  - Counterfactuals: `evals/counterfactual/README.md` owns trial/stock/rescue/late-receipt invariants. Bad trials harmful; trusted errors invalidate/abort; never repair recordings.
  - Saved jobs: explicit disposable loopback only, no endpoint overrides/retries. ONE connector, 1..4 claimed owner/body slots for all families. Force-load first; scoped reset/drop/comparison and body-ID kill/release (never shared name). Follow views use leased plot. Drain before close; serialize JSON. `CRAFTMAX_ISOLATION_PAPER=1` proves foreign isolation; legacy fixtures stay serial. Give deferred #180.
- Operator: README≠delivery; release dry-run; tags/private assets≠certification. Java tests need driver+connector deps. See `session-gotchas.md`.
- **AIDE & MCP:**
  - Scale: `ops/aide-scale/README.md`, `node --test ops/aide-scale/*.test.mjs`; event acks start≠completion; cgroup CPU includes bwrap descendants; retain failures/stops. Pre-pointing wire rev `a9a1f31bda61bcf9602aeae132365c38727b76b2`.
  - MCP (`driver/test/mcp.test.mjs`, `--suite mcp --suite examples`): test real SDK stdio; flatten args retaining `oneOf`/`not`/`ref`; close fixture connector pre-mutation; verify Mineflayer/RCON separately.
  - Reuse: inspect `coworld-minecraft` (`bot/sdk/schema.js`, `docs/OSS-SKILLS.md`, `docs/CAPABILITIES.md`) before re-porting; MIT/Apache-2.0 only.
- Replay: `evals/replay/README.md`; aggregate `docs/evidence/replay-aggregate-b6.md`. Current census before totals; new product hosts invalidate old denominators. Private tapes outside Git/artifacts, tests under no-network. Census≠execution, script≠reducer, prefix≠story/world pass; preserve failed attempts. Observers fence late replies. World exam: Linux ownership/shared lease, pinned scenes, exact results/plot/pose/health, TRUE final NBT clone.
- Replies replay: strict reference policy, pre-effect ack order, unsent-text retirement. Limits: full shard checkpoint/recorded time, no metrics key.
- Replay: `evals/replay/README.md`, `docs/evidence/replay-aggregate-b6.md`. Census before totals. Private tapes outside Git/artifacts; no-network tests. Census≠execution, script≠reducer, prefix≠story/world pass. Preserve failures; fence late replies. World: Linux ownership/shared lease, pinned scenes, exact results/plot/pose/health, TRUE final NBT clone.

- Timeline: `ops/timeline/README.md`; queue needs trusted journal, refusals≠job failures. Inspector: `ops/inspector/README.md`; plans must match decision digests. Prose withheld; roof capture≠operator provenance/world replay.
- Remaining recovery: `minds/core/remaining-resume.README.md` owns fresh-session stop/hazard/invalidation and source-vantage query fences. Fixed baselines; offline JSON restoration≠SIGKILL.

- Reports: `ops/report/README.md`. Private credentials/audit; full-scope/digest joins, never unhash. Require in-window dispatch/receipt/owner confirmation + valid projected results. Bulk HTML escaping; full36k-action latency gate.
- Haul/storage: `minds/core/{haul-resume,storage-network}.README.md`; fixed goals/custody. JSON rollback≠SIGKILL.

- Durable jobs: `minds/memory/recovery.README.md` (host/capture).
- Wire logs: `connector/README.md`; Paper `--suite wire-log`: final-attempt audit equality, uncertainty≠receipt; separate log/endpoint examples.
- Fleet: `ops/fleet/README.md`; bounded last-known roster, exact route/generation fencing and watchdog<=10s/1s; `node --test ops/fleet/*.test.mjs` (1,000 simulated helpers, no Paper/model).
- Load (#80): `ops/load/README.md`; fixed stop probes≠jobs/halt proof. `node ops/load/capture.mjs <fresh-repo-directory>` refuses overwrite, retains source/JSON hashes; short samples≠24h stability.
- Metrics: `ops/metrics/README.md`; `ops/load/run.sh --scenario alerts` (synthetic/virtual, no live model).
- On-call (#83 reference-side shipped): `ops/oncall/README.md`; offline `node --test ops/oncall/docs.test.mjs`, owned Paper `CRAFTMAX_ONCALL_PAPER=1 node --test ops/oncall/kill-all.test.mjs`. Two moving helpers, not production acceptance. David descoped operator agreement/staging from #83; proposal remains unagreed. Never auto-release real incidents.

- Shim: `connector/runtime/aide-shim.md`; same `paper.test.mjs` selects AIDE or `AIDE_SHIM_BACKEND=coglet-runtime` real WAMR guest (pinned sibling checkout; build guest-fixture first). `kill.test.mjs` measures actual adapter-origin kill through group reap; no local-signal substitute. Binding safety kill is independent of event subscriptions.

- Guard/team/mine/recovery: `minds/core/{guard,team,mine,build-resume}.README.md`; walking reconnect needs fresh confirmation. `--only walk-mine` is quarry-only, not basement/mesh; retain whole-cell reach after radius-one arrival.

- **Invariant:** Real player/window/item effects/attribution; no upstream patch, synthetic success or suite waiver. **Mechanism:** `client-conformance.sh` owns serialized bounded Paper; native callbacks retain ClientProof, authorize both halves; GoalFollow tracks authenticated live entity. Upstream Mineflayer postinstall, not observer deps; `native-owner.mjs` pins observer hash. Withdrawal: real clicks; authoritative slot/cursor reconciliation gates continuation, uncertainty fences reuse. Evidence: `docs/evidence/client-adapter/`. Replacement snapshots require menu release/fixture-proven committed swap. Partial pickup: raw metadata, real observer re-tracking/count-free tracker refresh; assert unchanged server Item before/after. Never replace caches/synthesize collect.
- Product stories: `evals/stories/product-*.mjs`; private hosts, real receipt/audit/client/world checks. Follow: vanilla walking, client/server travel, multiple deadlines. Reviewed ask/decline prose; other shapes redirect before normalization. Preserve legacy corpus. `until(fn,timeout)` numeric; request→envelope, act→result.
- Follow: `small-jobs-product` records checkpoint/event/ack ID; sync/non-reentrant observers; sealed tapes fence late receipts.
- Product replay: `evals/replies/story-map.json`; private AgentSession/both classes. Stop precedes inference/quotas; restock owns shortage facts/custody fences. Away≠product. Never forge receipts/delete custody. Capture failure fences dispatch. Full evals pins host hashes: requalify real CLIs, never hashes alone.
- Basement/collective: `minds/core/{basement,owner-team}.README.md`, `minds/basement-{owner,mesh}/README.md`; `--only basement|owner-team|basement-owner|golem` are distinct exams. Basement: dirt5x5x3/access/escape/surface haul, FULL inventory, three-cell headroom. Collective: empty audit=0 rows, dismiss extra body before close. Mesh: `adapter/fixture-terrain.md`; shadows≠digs/items, no runtime RCON excavation/crash recovery.
- Walking haul: `minds/core/walk-haul.README.md`; reconcile every transfer with FULL inventory, not selected hand. `--only walk-haul` proves nine-slot level-ground cargo, not basement/mesh.
- Connector hour: `connector/README.md`, `paper:hour`3600s vs smoke≠hour. Shared production text gate/approved corpus, private world-wide ledger; no bypass/retry. `verify-hour.mjs`: wire/audit/owner. Detached durable host, every-exit raw evidence commit/push; not worker lease.
- Guard: move real visitor; observe exit before re-entry. `helper-guard` captures pre-effect state/receipts; close fences late replies. `--run-ready`≠full readiness.
- NBR02/03/OWN19: no reducer. Source-pinned private script checkpoints retain receipts/reconnect, current-source assertions and mind:null; failed/prefix≠story pass.
- OWN15: DirectMindHost/core captures failed routes, Stops and replan before effects; product text rendering mandatory. Never change fixture assertions.