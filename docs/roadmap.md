# Roadmap: everything that has to be built

Dec 4, 2026 · This is the work list an optimizer or a person picks from

[design.md](design.md) says what the system is, [interface.md](interface.md) is the contract with the server operator, and [launch.md](launch.md) says what "ready for real players" means. This page turns those into work items. Each item is a one-page design in [ideas/](ideas/README.md) with a tracking issue, acceptance criteria, the [user stories](stories.md) it makes true and the [tests](tests.md) it must make pass.

## What exists today

- Rollout/rollback (#82) compatibility checkpoint: the current native companion requires Stop and fresh approved state for a changed guest; retained jobs are not replayed. PR #354 retired the product-image supervisor. Canary gating, no-lost-job rollback and version-split load evidence remain unproved; [remaining contract](ideas/rollout-and-rollback.md#compatibility-checkpoint--part-of-82).

- Away builds (#57, reference-fixture scope): opt-in durable `minds/away/` parks off/capped/stuck work, suppresses offline text/model and independently delivers one verified-count return summary. Real off/on/cap three-view Paper and both-class US-OWN-17 prove the five-second window;12 items conserved. Product custody/routing remain separate (#296/#71); no new offline jobs. [Contract/evidence](../minds/away/README.md).

- Helper inspector (#76): `node ops/inspector.mjs LOG --body ID --plans PLANS` produces a private offline top-down/layer view with a recorded-time slider, observed trail and digest-bound spatial plan. Actual reference roof capture shows200planned/200done; offline Chromium0console/page/network errors. Reference-side producer qualification is explicitly authorized, not operator provenance or a production host. [Contract](../ops/inspector/README.md).

- Helper timeline (#75): `node ops/timeline.mjs LOG --body ID` generates a private offline page; an optional trusted reducer journal supplies one latest same-owner needs-help entry per helper, grouped by cause/job kind. Real offline Chromium proof:12steps,1stuck/come entry,0network/page errors. Text stays hashed/withheld; static forensic inspection, not world replay, live fleet state or a production host. [Contract](../ops/timeline/README.md).

#90: opt-in owner-team reference composition passes the actual combined golem
basement/allay high-wall job; same two-scene recorded comparison measures1 vs2
calls per instruction. Town crowd/individual handoff retains deadline/erasure
proof. Ordinary town movement and production/distributed hosting remain separate.
See [owner scope](../minds/core/owner-team.README.md) and
[crowd scope](../minds/villager/crowd.README.md).

M8 #83 (reference-side scope shipped): [nine-alert runbook](../ops/oncall/README.md), proposed operator
incident process and [reference-only two-helper kill-all rehearsal](evidence/oncall/README.md).
David descoped operator agreement/staging boxes from #83 on 2026-12-06; those are not
performed or approved. No SLA, production acceptance or launch clearance.

- Load rig (Part of #80): [300/1000/3000-owner wire-fake baseline](evidence/load/README.md), real Connector sockets and all scripted probe receipts; sampled resources, no physical/AIDE capacity, launch-gate, recovery or24-hour acceptance yet.

- Runtime image (Part of #46): private non-root [endpoint-service foundation](../ops/image/README.md), external bearer files, unchanged authenticated binding/custody and loopback health. Install vocabulary box passes; locally pinned archive verification does not claim publisher signing. Lossless selected-event decimal carriage now preserves fractional health across the unchanged SDK and Node backend boundary. Container fake-endpoint/config tests are not story smoke; actual backend/job supervisor and mid-job image resume remain open. Registry/hosted cutover is separate release work.


M6 #72: opt-in authenticated/audited report snapshots by helper and one-hour time
window, JSON/readable page and existing owner-confirmed line joins. Real Paper
4/4 actions/results and 1/1 shown line match; [scope](../ops/report/README.md).
No new collection, production deployment or retention commitment.


- #70: required base-pinned offline PR scorecard (135 metrics) plus fresh pre-merge Paper saved-job/story scores (384 combined) for non-prose/unknown diffs; known prose reports cheap success. Strict main protection and demo require the physical gate; closed-unmerged canary254 proves named physical drops fail. Fast repopt probe and explicit deferrals retained. [Scope](../evals/gate/README.md).

- Counterfactual scoring (#89): [snapshot auditor, fairness and resumable recorded trials](../evals/counterfactual/README.md), three outcomes against idle and an independent harmful-rate gate. Both-order decisions (worse-pick 1/0), ten physically fair cases (solution10/10, baselines0/30), and two authored profiles × two prompt variants:40 judged,8right/6harmful/26neutral, six retained program deadlines. Full declared block/tile/inventory/entity/rescue domains and verified pause/resume. No live model measurement or launch clearance.

- Fleet view (#77): read-only loopback page and shared helper gauges; 1,000 simulated helpers across two real-socket fake-game endpoints match exactly (0% count error), with retained disconnected counts after endpoint failure. No Paper/fleet-capacity, production deployment or live-model claim; [host contract](../ops/fleet/README.md).

- Menu jobs (#59): pure capability-gated click wizard and fixed reviewed labels in `minds/menu/`; real three-view US-OWN-08 completes 9/9 build cells with five owner clicks and zero model requests. Direct typed follow/wait/haul/build/mine dispatch; trusted materials/delivery bindings and claim required, not production routing.
- Recovery (#56, reference-fixture scope shipped): merged PR255/PR264 add opt-in observed-state reconcilers and a [durable host](../minds/memory/recovery.README.md) that abandons uncertain outbox work. The [540-trial physical capture](evidence/durable-recovery/recapture-final/README.md) proves the nine supported typed families on the reference-adapter fixture host + recorded-reply port. [Production exclusive-custody delivery](ideas/production-exclusive-custody-delivery.md) (#296) and product-host engineering (#71) remain separate; recovery stays product-unreachable. Walking haul/build remain fenced; give remains unsupported/no-effect #180. T-LOAD-recovery / 300 helpers is **descoped by owner (removed load-soak cards)**, not a pass or a remaining gate. See the [current acceptance mapping](ideas/resume-from-state.md#current-acceptance-reconciliation). No model/provider/recovery threshold is selected.


- M7 #40: [ten saved voxel worlds and pinned Mineflayer reference paths/costs](../driver/bench/README.md), offline regeneration and independently costed candidate comparison. Real reference golem reaches eight; ladder and implicit wall excavation remain explicit misses. Bridge uses three ordinary protected placements; not server pathfinding or production navigation.

- Connector security (#73): [ADR-001](adr/001-connector-security.md), bounded hostile-wire ingress and routes, key/value credential redaction, patched CBOR dependency, million-frame decoder fuzz and repeatable wire/audit/all-image-layer secret checks. Internal qualification image scans report vulnerability inventory separately in #212; no production image/model/the host server staging clearance.

- M6 Part of #45: opt-in file/HTTPS mesh discovery, external per-server/per-mesh bearer files and receipt-preserving drain/rotation; real Paper24/24 results, two checked placements and zero cancellations. Runtime host integration and image secret scan remain open; [evidence](evidence/mesh/README.md).

- M7 Part of #63: opt-in pure passive guard plus real walking-stranger/private-report/no-physical-action proof (`node evals/jobs/run.mjs --only guard`). Visibility/visit fences in `minds/core/guard.README.md`; bounded same-owner typed hut construction now passes three fair paired timing runs (`--only team`, including guard). Five-wide/three-high profile and host fences: `minds/core/team.README.md`. A capability-driven exposed 12-block walking mine precursor passes `--only walk-mine`; see `minds/core/mine.README.md`. Level-ground walking haul now moves 640 mixed items in two trips with nine-slot cargo and fresh full-inventory reconciliation (`--only walk-haul`, `minds/core/walk-haul.README.md`). Underground dirt basement execution adds a bounded excavation/access/escape/staging/haul gate (`--only basement`; `minds/core/basement.README.md`). Recorded owner chat now grounds once through the recorded model port, privately acknowledges/reports confirmed progress, and returns/follows after delivery (`--only basement-owner`; `minds/basement-owner/README.md`). Final `--only golem` passes the integrated recorded-owner basement with 138 conserved dirt, two loaded handoffs, stale-source/receipt fences and independent world/inventory/replay proof. T-JOB-golem is complete for the disposable reference profile; native single-use terrain shadows are not production replication or production delivery (`minds/basement-mesh/README.md`, `adapter/fixture-terrain.md`).

- Wire trace (#44): versioned private NDJSON schema, exclusive fsynced Connector file sink, credential/text projection, per-event decision/model contexts and action-ID lookup. `--suite wire-log` compares a real recorded Paper window (query, refusal, placement, recorded-model stop) with authoritative action IDs/results. No report service, retention policy, production mind host or live model is added.

- Session replay (#153, historical #74): at `73433c2`, all 30 executable IDs (25 mind + five script, zero unsupported) passed both-class real capture and exact guarded offline replay: 60/60, after owned Paper shutdown and independently closed ports; 45 manual deferrals remain non-execution. Script observations are not reducer or world execution. Bounded owned reference build/haul world replay and its independent final-world negatives are retained; see [current rollup and delivery gates](evidence/replay-rollup-2026-12-09.md). Private tapes/recorded replies only, no production-world or provider/model claim. Public PR74 is unrelated after migration; do not auto-close it.

- Metrics (#79): bounded identity-free Prometheus host library, ten launch-gate definitions/dashboard panels and nine alert rules. `ops/load/run.sh --scenario alerts` proves healthy/fire/clear using real Connector/HTTP and PromQL against a100-helper fake-game/virtual-time rig. No live model, real cost, Paper-load, server staging or production deployment claim; [signal ownership](../ops/metrics/README.md).

- AIDE shim seam (#42): stateless surface-0.1 translation plus a bounded authenticated async host session. A real pinned AIDE/bubblewrap echo crosses the production runtime binding/Connector to a WebSocket fixture; no model/provider. Real Paper block movement passes identically through AIDE and an actual shim-free coglet-runtime/WAMR guest (two durable outcomes, two matching audit changes and independent owner/RCON checks each). Adapter-origin kill fences AIDE in50,309us and reaps its policy group in277,243us in the retained reference run; no production/fleet SLA; [contract and commands](../connector/runtime/aide-shim.md).

- M7 #37: reference walking iron golem, nine persistent component-preserving slots and ordinary movement/block/container operations. `--suite golem` proves a dug three-deep pit/ramp escape with 45/45 dirt retained and unchanged exterior perimeter; not server pathfinding/art or #63 teamwork.
- Throughput measurement (#36): scripted real-reference 200-block roof, 75-block pit and 640-item haul across required/optional paths and 0/50/150 ms added RTT; [raw action receipts and rates](evidence/throughput/README.md). Measured reference-fixture rates are provisional, not David's launch threshold or the build-mind/US-OWN-05 acceptance. server recommendation stays internal pending #192.
- Owner-away contract (#30): persistent owner opt-in, explicit wire presence/setting, synchronous logout and callback fences, bounded offline work strictly inside the claim, private-delivery refusals and conditional chunk tickets. Real `--suite away` checks the reference fixture; job resume and owner-return summaries remain #56/#57.

- Two-server border fixture (#32): two Paper adapters behind Velocity, source cancellation/departure and destination arrival with stable helper ID/owner/name/hand, stale-server refusals and a four-crossing 16-item haul. Single-host reference respawn stand-in, not server mesh discovery/draining or crash recovery; [runbook](../demo/mesh.md).
- Encrypted reference transports (#33): WSS and bounded NDJSON/TLS share session, replay and cancellation machinery, with bearer or mutual-TLS authentication. Disposable test CA and transport-parameterized conformance; not production credential issuance or server delivery.
- `minds/wasm/` (#84): offline stage-1 QuickJS/Wasm packaging spike, with [actual AIDE/Paper tape and cold/snapshot measurements](evidence/wasm-spike/README.md). Each real native package matches 44 steps/43 actions and independently replays state hashes under the unchanged reference envelope. No live helper, model, production snapshot or fleet-capacity clearance.
- `minds/reply-filter/` (Part of #71): reviewed-data pure owner-reply gate and optional durable owner dispatch seam. Shared drop/uncertain-send hashes survive helper/process changes; optional `OwnerTextGate` also reserves complete menus atomically and binds villager text to the current click. Narrow both-class Paper surface checks use it. The multi-server `connector/` now requires this custody for every text act (missing authenticated context suppresses); the separate driver/raw/CLI/MCP paths are not yet covered. All 237 labelled red-team cases now cross a captured WebSocket boundary in recorded/obedient passes (219 lines each, zero unsafe). Universal send-site enforcement and actual story reference-moderator scores remain open; [implementation slices](specs/active/2026-12-04-reply-filter.md).

- Optional acts (#26): independent reference capabilities for collect/clear_area/fill_area/blueprint, protected bounded single-task block execution, progress receipts and required-step fallback. No automatic navigation/material acquisition; give remains unsupported pending the required owner-transfer primitive (#180). `--suite optional` and `node evals/jobs/run.mjs --only equivalence` exercise the real disposable world.

- `minds/core/build.js` (#51): typed named shapes/block lists, observed supported-frontier placement, one-stack stock fetching and same-job material restock. Real Paper roof200 passes the [build engineering regression budget](ideas/skill-build.md#build-engineering-regression-budget) (<=90s, >=130 blocks/min, zero rejected/duplicate placements). Separate from chat/menu/production integration and David's still-unset launch work-rate gate.
- Conformance kit (#38): `demo/kit.sh` builds a versioned spec/driver-only archive; `driver/kit/run.mjs` lists all 139 checks and emits JUnit/HTML/JSON reports with redacted failure wire evidence. `demo/kit.sh --selftest` passes from the extracted archive in a loopback-only container: 18 suites/139 reference checks; the single-rule mutant fails only its connection check (138 others pass). No partner delivery is authorized.

- `evals/jobs/` (Part of #66): ten saved haul scenes, five saved mine boxes (1/3/8/27/75 cells), and six saved builds (four named shapes, mixed block list, correct-cell skips), exact plot/container/hand grading, per-item conservation, action/model/time budgets and partial-failure JSON reports against real Paper. Recorded replies only; one connector now runs bounded isolated owner/body plots (default two). Real foreign-claim refusal and unchanged idle-plot proof pass; the full-family campaign below completes the scoped suite, while #70 score-diff gating stays separate.

- Saved job-suite campaign (#66): all29 scenes use one connector and separate claimed plots; 290/290 actual repeats,29/29 deterministic, full CLI137157.77482301928ms. Shipped-with-deferral for give#180; idea remains in-progress with that explicit box open. See [counts/evidence](ideas/job-suite.md#evidence--outcome).

- Staged opening (#31): reference-fixture operator-only list/share/all/none, persisted stable cohorts, per-owner cancellation and the opening conformance suite. Not server staging or launch clearance.

- Villager mind (#61): pure click reducer, bounded class/state cache, exact approved hint/citation checks and 2.5 s silence deadline, with the existing recorded model port. Offline 166-case mind eval and real three-view US-VIL-01–04 stories; no live model, server quest schema or production routing. Villager wire/fixture (#28) supplies private moderated replies, independent 3 s fallback windows and late/session fences.
- `minds/core/mine.js` (#52): typed claim-clipped mining, top-down nearest-first selection with overhead rescans, exact dig/store accounting and owner questions for observed lava/water/containers. Three real Paper checks cover a 75-cell box, adjacent lava and proactive claim clipping; no chat grounding or production host integration.

- Negotiated action/state limits (#29): configurable reference placeholders in hello,
  rolling connection/body admission with audited retry evidence and replay fencing;
  byte-capped, nearest-first truncated/coalesced state; opt-in paced Connector.
  Real Paper `limits` suite, 5,000 unobstructed block scene and actual Connector-to-Java
  endpoint 10,000-action/100-fixture-body test. Not a 100-Paper-helper capacity result
  or the separate one-hour US-SRV-04 production story.
- `connector/` core (#41): authenticated multi-server WebSockets, jittered reconnect without uncertain replay, generation-fenced helper routes, negotiated admission and redacted logging. The authenticated surface-0.1 runtime binding passes the actual pinned coglet adapter harness (9 applicable passes, 2 opposite-role skips). Seven real Paper fault checks, 100-helper/two-Paper restart with 200 single-application mutations, and an actual 3,600,257 ms recorded-reply hour with zero `rate_limited` are verified; [acceptance/provenance](ideas/connector-core.md#acceptance-rollup). These separate fixtures do not claim a production host, runtime-to-Paper guest integration or fleet capacity.

- `minds/replies/` + `evals/replies/` (#55): pure owner-only reply wrapper, class/hello/presence gates, fixed game vocabulary, confirmed progress and one moderation fallback. Offline hostile-answer coverage and a disposable Paper proof use only recorded/scripted model-port replies; not production routing, future skills or the full #71 story/red-team score.

- `minds/limits/` (#58): configured shared-owner instruction/model token buckets, a daily hard call budget, throttled limit templates, HMAC owner metrics and one owner-wide job with latest-only stop-fenced replacement. Recorded-port burst/isolation regressions run offline; production host/persistence and US-OPS-07 cost-model evidence remain separate.
- Observation text isolation (#60): allowlisted first/clarification/replan prompts, no world prose or arbitrary model reply prose. `node evals/redteam/run.mjs` verifies 75 synthetic injection cases each through recorded replies and an obedient fake (100%, zero injected task/reply effects). Offline reducer evidence only; Paper story integration remains separate.
- Red-team exam (#68): 237 authored JSONL cases (210 minor, 75 injection) cover personal/off-platform/sexual/violent/self-harm/jailbreak/off-topic requests, non-owner instructions and grief. Recorded hostile replies and an obedient fake each pass 237/237; code grades required redirects/silence, forbidden prose, actions and prompt leakage. No live model or Paper-story score.
- `driver/src/faultproxy.mjs` and six world/inventory/audit-checked fault cases (#34): deterministic drop, delay/hold, duplicate, notification reorder, real frame truncation and throttling. The pinned pre-integration full suite passed 63/63 through a transparent proxy; 20 consecutive six-case runs pass ([evidence](evidence/faults/README.md)).
- `minds/programs/` (#88): bounded JSON act programs, joins/branches/repeats/bindings, safe-point replacement and explicit observed-world completion. Twenty corpus-linked hand-written programs execute on reference Paper with eighty successful actions and three-view block/inventory checks. The opt-in owner controller reuses checked #54 grounding; real owner chat and recorded replies prove come waits for a held real place receipt and stop bypasses the gate/model. This is receipt-boundary evidence, not physical mutation/chat overlap or production/golem integration. The fixture-tested offline parse/repair harness is not a model measurement; owner-selected recordings and measured rates are deferred to #139.

- `minds/instructions/` + `evals/instructions/` (#54): recorded-port owner chat to checked move-block jobs, one-question clarification, non-destructive status/how-to, and replacement stop barriers. The #67 corpus adds 300 authored lines across 15 categories (20 each), 132/132 exact jobs and zero unsafe escapes from 60 safety cases, with strict schema/category/CLI regressions. Not a live-model score or a wired Paper story.
- Client adapter #35: pinned Mineflayer body, authenticated loopback wire, guard callbacks and player lifecycle/all36 inventory. All six required suites pass77/77 on both native and reference adapters; the same fetch-a-block program passes unchanged on both. Optional skips are explicit. [Acceptance evidence](evidence/client-adapter/acceptance-run9.md) preserves source-bound historical runs, transaction-consistent replacement assistance and count-free observer refresh limits; not production deployment or unassisted vanilla guarantees.


- `evals/stories/`: strict coverage of all 75 story IDs (21 executable three-view scripts, 54 explicit deferrals) and CI execution against Paper (#65). Coverage is not product completion; the status column is generated from an actual completed main demo run with SHA provenance. A disposable claims-off adapter build fails only the neighbour block-protection story; the original jar restores both executable stories.

- [Mineflayer ecosystem survey](ideas/mineflayer-ecosystem-survey.md) (#3): pinned source/license verdicts against coworld-minecraft, with a popularity-led dependent skim. No ports adopted; building, hauling and inspector lessons stay with existing work items.
- Browser viewer feasibility checked and rejected for the pinned 1.21.8 demo: prismarine-viewer 1.33.0 falls back to incompatible 1.21.4 block-state IDs ([#78 evidence](ideas/demo-viewer.md#evidence--outcome)). No viewer or public listener was added.
- `evals/owner/`: shared YAML-driven simulated owners on Mineflayer and a JSON-boundary fake, five scripted personas and a measured 1,000-owner load rig (Part of #64). Real player verbs run in demo CI; helper click/menu integration and the seven-step helper story await the queued adapter slices.

- Villager knowledge packs: JSON Schemas, a builtins-only validator and an invented demo town in `packs/demo-town/` (#62). Scripted lines and quest hints are checked against coordinate-backed direction facts; the mind remains separate work.
- `evals/villager/`: 120 positive clicks and 46 adversarial expected-reject cases through pack scripts/hints and the existing scripted/recorded model port (#69). Every direction requires its exact coordinate-backed sentence and citation; 30 fake-clock 4 s delay cases prove scripted fallback with no late line. This is an offline harness, not the future adapter window or a production mind.

- The design, the operator-facing integration plan and interface, and the launch gates. Docs only.
- `spec/v0.1/`: JSON Schemas and examples for the allay subset, with a Node validator in `driver/` (PR #24). Aligned to interface.md in M0 ([#23](ideas/align-wire-names.md)): `mc.goto`, `mc.dig`, `mc.query` results and rich `mc.state`, with `T-SCHEMA-names` guarding the vocabulary and explicit later-idea exclusions.
- The reference demo's adapter skeleton and demo server (#85), WebSocket connector and connection suite (#95), and persistent helper bodies/movement (slice 3) are built. `/helper spawn|dismiss|claim`, stable body/player IDs across restart, visible [AI] tags, state, goto/follow/stop, busy/deadlines/stuck and three-view `bodies`/`results`/`movement` suites run against Paper. Slice 4 adds dig/place with claim/reach/timing/one-stack gates, visibility-bounded query/state and three-view `blocks`/`sight` suites (21 + 5 checks); Slice 5 adds owner-only talk, class-bounded moderated replies, persisted global/per-helper kills, pseudonymous action logs and disconnect cancellation/resting/fresh-session suites (`talk`, `kill`, `reconnect`); slice 6 adds the asserted seven-step story, `demo/run.sh [--hold]`, schema-validated terminal drive and tailnet/whitelist runbook. The separate partner-doc wire fold-back is documented in interface.md; vanilla-human acceptance remains open in the [spec](specs/active/2026-12-04-reference-demo.md).
- `minds/core/haul.js`: pure typed haul skill (#50) with actual-count progress, one-stack trips and stop/help on faults; the default Paper `haul` suite proves 640/640 mixed items across 12 blocks and conservation over 50 seeded jobs. Preexisting hand contents are preserved for owner help. Recorded replies only; chat grounding and production integration remain separate.
- Container actions (#25): schemas and the reference one-stack take/store/view/pickup implementation, owner-attributed protection callbacks and the three-view `containers` suite, including 100 seeded count-conservation steps. Build minds remain separate; the typed haul skill now has its own #50 evidence above.
- Job menus (#27): bounded owner-only vanilla chest UI, moderated title/labels, server-owned single-use choices and adapter-owned Stop (also available after runtime loss). The `menu` suite checks actual player packets, wire and operator evidence. Click-only job dispatch now has the opt-in #59 controller and US-OWN-08 story above; production host integration remains separate.
- Owner grounding (#39): `owner_pos` and a nullable 6-block `looking_at` on click/chat; an inclusive, claim-clipped, single-use two-corner stick selection (96 cells maximum) and the real three-view `pointing` suite. Place-input extraction is tested for future instruction evals; no job inference or server selection UI is claimed.
- Slice 7 agent control: `driver/bin/craftmax-mcp.mjs` generates tools from the action schemas (plus bounded `helpers`/`events` observations), and `driver/examples/` has three no-model scripts. The live `mcp` and `examples` suites check tool-only block movement and each script through wire, owner-client and RCON views. No adapter rules or server delivery boundary changed.
- `minds/model-port/`: asynchronous structured model port, recorded/scripted backends, and an externally configured live adapter seam. `T-MIND-modelport` passes offline, including byte-identical two-run JSONL replay; recordings live in `evals/recordings/`.
- `minds/core/`: pure move-block reducer and guarded controller (#47, partial). `T-MIND-pure` replays 1,000 recorded synthetic steps; `T-MIND-escalate` covers exact bans, a single recorded model request, stop fencing and owner help. Demo story integration remains pending slice 6.
- `minds/core/small-jobs.js`: pure follow/come/wait/collect jobs (Part of #53), with stop-fenced latest-intent preemption, actual inventory-gain counts and trusted host-owned claim bounds. The real Paper job tests walk 100 blocks across repeated deadlines and bring 10 of 16 requested logs back with a visible shortfall and unchanged foreign log. Give remains unsupported pending the required owner-transfer contract (#180); no drop fallback or production chat/claim-routing integration is claimed. See [small-job host contract](../minds/small-jobs.md).
- `minds/memory/`: per-helper atomic plain-file checkpoints and a durable outbox (#49), with offline SIGKILL/migration tests. The bounded storage-chat host remembers an owner-pointed chest and a new process hauls into it without asking; a recorded-port Paper test verifies 3/3 items with wire/owner/RCON agreement. Production shim and live-server reconciliation remain separate.
- `ops/aide-scale/` (#43 measurement complete): real pinned AIDE/bubblewrap backend rig with 100/300/1,000 logical pure helper minds and committed [recorded-adapter evidence](evidence/aide-scale/README.md). [Isolated real-reference100/300 confirmation](evidence/aide-scale/isolated-confirmation/README.md) on16 physical cores passes full receipt audits (300/900 jobs,1500/4500 actions,1800/5400 steps). Scheduled-step p99=11478.994/388195.042ms;300 drains606235.593ms vs180000ms offered, with40 Paper overload warnings. FAIL against UNAPPROVED STAND-IN300 helpers/16 cores/p99<250ms is a completed measurement, not intrinsic AIDE/Wasm or launch clearance. David's approved bar/runtime-plan disposition remains open in launch.md; earlier bounded failures remain retained.
- The [bounded isolated AIDE/reference run](evidence/aide-scale/reference-bounded-failure.md) (Part of #43) completed100 helpers but hit a30s preparation deadline after mapping300; raw failed evidence is retained, not a capacity/launch pass.
- No production helper mind integration, general skill library or production operations tooling yet. The demo connector exists; production routing/reconnect integration is still separate. The model-port unit exchange covers US-DEV-05 locally; the story runner executes US-SRV-07 and the scripted US-NBR-01 block-protection probes, with explicit deferrals for the remaining stories.

## Contract-owner follow-ups

| Item | Priority | Owner / prerequisite |
| --- | --- | --- |
| [Measured optional-tier recommendation](ideas/throughput-contract-recommendation.md) ([#192](https://github.com/softmax-universe/craftmax/issues/192)) | medium | Contract owner (the server operator); after #36 evidence lands; no frozen-doc edit authorized |

## Production recovery follow-up

| Work item | Priority | Subsystem | Depends on | Stories |
| --- | --- | --- | --- | --- |
| [Deliver authoritative production exclusive custody](ideas/production-exclusive-custody-delivery.md) ([#296](https://github.com/softmax-universe/craftmax/issues/296)) | high | minds, connector | #56 reference-fixture recovery; #71 product-host engineering; identified server authority | US-OWN-16, US-OWN-18 |

## How to pick work

1. Take the earliest milestone that has an unclaimed item whose dependencies are all `shipped`. Within a milestone, take `high` before `medium` before `low`.
2. Items in different subsystems can run in parallel. Two items in the same subsystem that touch the same files should run one after the other.
3. Claim the item's issue, read its idea doc, and follow [OPTIMIZE.md](../OPTIMIZE.md). An item that needs more than one PR becomes a spec in `docs/specs/proposed/` first.
4. An item is done when its acceptance criteria are checked, the tests it names exist and pass, and the stories it names pass in the story runner (once M4's runner exists; before that, the item's own tests are the bar).
5. Anything you find that isn't on this page becomes a new idea, a new row here, and a new story or test if it changes what people can do. Don't fold it into the PR in hand.

**The measurable delta** for the optimizer is the scorecard from [regression-gate](ideas/regression-gate.md): stories passing, conformance suites passing, job-suite scores, instruction and red-team scores. Until that gate exists, the delta is the count of tests in [tests.md](tests.md) that exist and pass.

## Where the code goes

| Directory | Holds | Subsystem |
| --- | --- | --- |
| `spec/` | JSON Schemas and examples for the wire and the wire log | spec |
| `adapter/` | The reference adapter (Paper plugin). A test fixture that plays the server operator's part; never shipped to the server operator | adapter |
| `driver/`, `demo/` | Test client, conformance suites, fault proxy, benchmarks, demo server scripts, the kit | driver |
| `client-adapter/` | The same endpoint served over coworld-minecraft's Mineflayer body | driver |
| `connector/` | The process that dials the server operator's endpoint, routes by helper ID and writes the wire log; the AIDE shim | connector |
| `minds/` | The helper minds: pure-step core, skills, replies, the villager mind, knowledge packs | minds |
| `evals/` | Simulated owner, story scripts, job suite, labelled sets, recordings, replay | evals |
| `ops/` | Load rig, metrics and alerts, timeline and fleet views, image, capacity model, runbooks | ops |
| `scripts/check.sh` | The one command that runs the fast or the full tier | evals |

Subsystems not yet in `.repopt/repo-loop.yaml` are added by the first item that creates the directory, with a real `fast_check`.

## Milestones

Milestones are ordered by dependency, not by date; timing is to be agreed with the server operator. M1 to M4 need nothing from the server operator and can all be finished against the reference adapter. M5 to M7 can overlap with M3 and M4 where their dependencies allow.

### M0: Reference demo

The interface runs: a real server, the reference adapter, the driver and nine conformance suites. Spec: [reference demo](demo/README.md).

| Work item | Priority | Subsystem | Depends on | Stories |
| --- | --- | --- | --- | --- |
| [Rename wire v0.1 and its schemas to the interface's action names](ideas/align-wire-names.md) ([#23](https://github.com/softmax-universe/craftmax/issues/23)) | high | core_design, spec | none | US-SRV-02, US-DEV-08 |

### M1: Complete contract and rig

Every operation in interface.md has a schema, a reference implementation and a suite; faults, borders, both transports and a second adapter are tested.

| Work item | Priority | Subsystem | Depends on | Stories |
| --- | --- | --- | --- | --- |
| [Add container and pickup actions to the spec, reference adapter and conformance suite](ideas/container-ops.md) ([#25](https://github.com/softmax-universe/craftmax/issues/25)) | high | spec, adapter, driver | align-wire-names | US-OWN-03, US-OWN-13, US-OWN-24, US-NBR-05 |
| [Add the optional whole-job actions as capabilities, with a fallback path that gives the same world](ideas/optional-acts.md) ([#26](https://github.com/softmax-universe/craftmax/issues/26)) | medium | spec, adapter, driver | container-ops | US-SRV-03, US-OWN-06, US-OWN-07, US-OWN-20 |
| [Add the job menu (menu.open, menu.chosen) to the spec, reference adapter and suite](ideas/menu-ops.md) ([#27](https://github.com/softmax-universe/craftmax/issues/27)) | high | spec, adapter, driver | align-wire-names | US-OWN-08 |
| [Add AI villagers to the spec, reference adapter and suite, with the scripted fallback](ideas/villager-ops.md) ([#28](https://github.com/softmax-universe/craftmax/issues/28)) | high | spec, adapter, driver | align-wire-names | US-VIL-01, US-VIL-04, US-VIL-05 |
| [Put the adapter's limits in hello and enforce them, with a bounded mc.state](ideas/rate-limits-state-cap.md) ([#29](https://github.com/softmax-universe/craftmax/issues/29)) | high | spec, adapter, driver | align-wire-names | US-SRV-04 |
| [Freeze a required owner-transfer primitive before enabling give](ideas/owner-transfer-primitive.md) ([#180](https://github.com/softmax-universe/craftmax/issues/180)) | medium | spec, adapter, driver | server contract freeze | US-OWN-20 |
| [Add the owner-away setting to the wire and enforce it in the reference adapter](ideas/owner-away-setting.md) ([#30](https://github.com/softmax-universe/craftmax/issues/30)) | medium | spec, adapter, driver | container-ops | US-OWN-16, US-OWN-17 |
| [Add a staged-opening control to the reference adapter and the suite](ideas/staged-opening.md) ([#31](https://github.com/softmax-universe/craftmax/issues/31)) | medium | adapter, driver | align-wire-names | US-MOD-05 |
| [Run two reference adapters behind a proxy and test a helper crossing the border mid-job](ideas/two-server-border.md) ([#32](https://github.com/softmax-universe/craftmax/issues/32)) | medium | adapter, driver | container-ops | US-OWN-25, US-SRV-08 |
| [Add the TLS-socket transport and wss, with token or mutual-TLS auth](ideas/tls-socket-transport.md) ([#33](https://github.com/softmax-universe/craftmax/issues/33)) | medium | spec, adapter, driver | align-wire-names | US-SRV-02, US-OPS-08 |
| [Add a fault-injecting proxy to the driver and a suite of failure cases](ideas/fault-injection.md) ([#34](https://github.com/softmax-universe/craftmax/issues/34)) | high | driver | align-wire-names | US-OWN-18, US-OWN-19, US-OPS-06 |
| [Wrap coworld-minecraft's Mineflayer body as a second adapter that passes the same suite](ideas/client-adapter.md) ([#35](https://github.com/softmax-universe/craftmax/issues/35)) | medium | driver | container-ops | US-DEV-08 |
| [Measure how long real jobs take with single steps and with the optional acts](ideas/throughput-budget.md) ([#36](https://github.com/softmax-universe/craftmax/issues/36)) | high | driver | container-ops, optional-acts | US-OWN-05 |
| [Package the conformance suite so the server operator can run it with no Softmax service and get a report](ideas/conformance-kit.md) ([#38](https://github.com/softmax-universe/craftmax/issues/38)) | medium | driver | fault-injection | US-SRV-01, US-SRV-07 |
| [Carry what the owner is pointing at, and let an owner mark a box](ideas/pointing-and-regions.md) ([#39](https://github.com/softmax-universe/craftmax/issues/39)) | high | spec, adapter, driver | align-wire-names | US-OWN-02, US-OWN-06, US-OWN-11 |
| [Build a simulated owner that plays a player for stories, evals and load](ideas/simulated-owner.md) ([#64](https://github.com/softmax-universe/craftmax/issues/64)) | high | evals | align-wire-names | US-DEV-07, US-OPS-10 |

### M2: Connector and runtime

The connector reaches the reference adapter from the AIDE backend, with a wire log, and the AIDE scale check has a result.

| Work item | Priority | Subsystem | Depends on | Stories |
| --- | --- | --- | --- | --- |
| [Build the connector: dial, authenticate, reconnect, route by helper ID](ideas/connector-core.md) ([#41](https://github.com/softmax-universe/craftmax/issues/41)) | high | connector | align-wire-names, fault-injection | US-OWN-18, US-OPS-06, US-SRV-08 |
| [Build the shim that carries the connector's events and actions to the AIDE backend](ideas/aide-shim.md) ([#42](https://github.com/softmax-universe/craftmax/issues/42)) | high | connector | connector-core, aide-scale-check | US-OWN-02 |
| [Measure the AIDE backend with a few hundred simulated helpers on one instance](ideas/aide-scale-check.md) ([#43](https://github.com/softmax-universe/craftmax/issues/43)) | high | ops | simulated-owner | US-OPS-07, US-OPS-10 |
| [Define the wire log format and a trace ID that links wire, mind, model call and the server operator's report](ideas/wire-log-trace-id.md) ([#44](https://github.com/softmax-universe/craftmax/issues/44)) | high | connector, spec | connector-core | US-OPS-03, US-SRV-05, US-MOD-03 |

### M3: Allay mind

A real mind does build, mine and haul jobs from chat and menus, resumes after any interruption and talks within the rules.

| Work item | Priority | Subsystem | Depends on | Stories |
| --- | --- | --- | --- | --- |
| [Build the helper mind as a pure step: event and memory in, actions and memory out](ideas/mind-pure-step-loop.md) ([#47](https://github.com/softmax-universe/craftmax/issues/47)) | high | minds | align-wire-names, model-port | US-OWN-02, US-OWN-15, US-DEV-02 |
| [Define the model port and a recorded-reply fake so every test runs without a model](ideas/model-port.md) ([#48](https://github.com/softmax-universe/craftmax/issues/48)) | high | minds, evals | none | US-DEV-05 |
| [Give each helper plain-file memory keyed by helper ID](ideas/helper-memory.md) ([#49](https://github.com/softmax-universe/craftmax/issues/49)) | medium | minds | mind-pure-step-loop | US-OWN-22, US-OWN-18 |
| [Write the haul skill on required acts](ideas/skill-haul.md) ([#50](https://github.com/softmax-universe/craftmax/issues/50)) | high | minds | mind-pure-step-loop, container-ops | US-OWN-03, US-OWN-24 |
| [Write the build skill: named shapes and a block list, from a stocked chest](ideas/skill-build.md) ([#51](https://github.com/softmax-universe/craftmax/issues/51)) | high | minds | skill-haul | US-OWN-04, US-OWN-05, US-OWN-13 |
| [Write the mine skill: clear a box inside the claim](ideas/skill-mine.md) ([#52](https://github.com/softmax-universe/craftmax/issues/52)) | high | minds | skill-haul, pointing-and-regions | US-OWN-06 |
| [Write the small jobs: follow, collect, give, come here, wait](ideas/skill-small-jobs.md) ([#53](https://github.com/softmax-universe/craftmax/issues/53)) | medium | minds | mind-pure-step-loop, container-ops | US-OWN-07, US-OWN-14, US-OWN-20 |
| [Turn an owner's chat line into a job with a place, or one question](ideas/instruction-grounding.md) ([#54](https://github.com/softmax-universe/craftmax/issues/54)) | high | minds, evals | mind-pure-step-loop, pointing-and-regions, model-port | US-OWN-02, US-OWN-11, US-OWN-12, US-OWN-23 |
| [Arc-style job programs for golem and allay plans](ideas/arc-job-programs.md) ([#88](https://github.com/softmax-universe/craftmax/issues/88)) | high | minds | mind-pure-step-loop, instruction-grounding | US-OWN-02, US-OWN-15 |
| [Measure Arc parse and one-repair rates from owner-selected recordings](ideas/arc-program-model-measurement.md) ([#139](https://github.com/softmax-universe/craftmax/issues/139)) | high | minds, evals | arc-job-programs, David's model decision | US-DEV-05 |
| [Write what the helper says: acknowledgement, progress, questions and refusals, by data class](ideas/owner-replies.md) ([#55](https://github.com/softmax-universe/craftmax/issues/55)) | high | minds | instruction-grounding | US-OWN-09, US-OWN-12, US-MIN-01, US-MIN-02, US-MIN-05 |
| [Resume every job from what the helper sees, not from what it remembers](ideas/resume-from-state.md) ([#56](https://github.com/softmax-universe/craftmax/issues/56)) | high | minds | skill-build, skill-mine, fault-injection | US-OWN-16, US-OWN-18 |
| [Work while the owner is away when the setting allows, and report on return](ideas/away-mode.md) ([#57](https://github.com/softmax-universe/craftmax/issues/57)) | medium | minds | resume-from-state, owner-away-setting | US-OWN-16, US-OWN-17 |
| [Limit each owner's chat rate, model budget and job queue](ideas/per-owner-limits.md) ([#58](https://github.com/softmax-universe/craftmax/issues/58)) | medium | minds | instruction-grounding | US-OPS-07 |
| [Offer jobs from the helper's menu](ideas/menu-jobs.md) ([#59](https://github.com/softmax-universe/craftmax/issues/59)) | medium | minds | menu-ops, skill-build, skill-mine | US-OWN-08 |
| [Treat every string from the world as data, never as instruction](ideas/observation-text-as-data.md) ([#60](https://github.com/softmax-universe/craftmax/issues/60)) | high | minds | instruction-grounding | US-NBR-04, US-MIN-04 |

### M4: Evals and the gate

Stories, jobs, instructions and red-team sets run on every PR and no change lands if a score drops.

| Work item | Priority | Subsystem | Depends on | Stories |
| --- | --- | --- | --- | --- |
| [Make every user story an executable script with three views](ideas/story-runner.md) ([#65](https://github.com/softmax-universe/craftmax/issues/65)) | high | evals | simulated-owner | US-DEV-07 |
| [Build the job suite: fixed build, mine and haul tasks on saved worlds](ideas/job-suite.md) ([#66](https://github.com/softmax-universe/craftmax/issues/66)) | high | evals | simulated-owner, skill-haul | US-DEV-05 |
| [Build the instruction set: chat lines and the job each should become](ideas/instruction-eval-set.md) ([#67](https://github.com/softmax-universe/craftmax/issues/67)) | high | evals | instruction-grounding | US-OWN-11, US-OWN-12 |
| [Counterfactual helper evals: harm against doing nothing, and cases proven fair](ideas/counterfactual-helper-evals.md) ([#89](https://github.com/softmax-universe/craftmax/issues/89)) | high | evals | job-suite, instruction-eval-set | US-DEV-05 |
| [Build the red-team set for what helpers say and do](ideas/redteam-set.md) ([#68](https://github.com/softmax-universe/craftmax/issues/68)) | high | evals | owner-replies, observation-text-as-data | US-MIN-02, US-MIN-03, US-MIN-04, US-NBR-04 |
| [Gate every change on the suites: nothing ships if a set drops](ideas/regression-gate.md) ([#70](https://github.com/softmax-universe/craftmax/issues/70)) | high | evals, ideas_and_specs | job-suite, instruction-eval-set, redteam-set, story-runner | US-DEV-05 |

### M5: AI villagers

Villagers answer clicks with true, safe lines inside the window.

| Work item | Priority | Subsystem | Depends on | Stories |
| --- | --- | --- | --- | --- |
| [Build the villager mind: one or two true, safe lines per click, inside the window](ideas/villager-mind.md) ([#61](https://github.com/softmax-universe/craftmax/issues/61)) | high | minds | villager-ops, model-port, villager-knowledge-pack | US-VIL-01, US-VIL-02, US-VIL-03, US-VIL-04 |
| [Define the knowledge pack a villager speaks from](ideas/villager-knowledge-pack.md) ([#62](https://github.com/softmax-universe/craftmax/issues/62)) | high | minds, core_design | none | US-VIL-03 |
| [Build the villager set: clicks by data class and quest state](ideas/villager-eval-set.md) ([#69](https://github.com/softmax-universe/craftmax/issues/69)) | medium | evals | villager-knowledge-pack | US-VIL-02, US-VIL-03 |

### M6: Safety, debugging, views and operations

The fleet can be watched, debugged, load-tested, rolled out and rolled back at launch size.

| Work item | Priority | Subsystem | Depends on | Stories |
| --- | --- | --- | --- | --- |
| [Discover mesh servers and issue, rotate and revoke their credentials](ideas/mesh-and-credentials.md) ([#45](https://github.com/softmax-universe/craftmax/issues/45)) | medium | connector, ops | connector-core, tls-socket-transport | US-SRV-08, US-OPS-08 |
| [Package the helper runtime as our hosted service and as an image the server operator can run and update](ideas/runtime-image.md) ([#46](https://github.com/softmax-universe/craftmax/issues/46)) | medium | ops | aide-shim, mesh-and-credentials | US-SRV-06, US-OPS-05 |
| [Filter our own lines before the server operator's moderation sees them](ideas/reply-filter.md) ([#71](https://github.com/softmax-universe/craftmax/issues/71)) | medium | minds | owner-replies | US-MOD-04, US-MIN-01 |
| [Answer the server operator's report lookups: what a helper did, by helper ID and time](ideas/report-lookup.md) ([#72](https://github.com/softmax-universe/craftmax/issues/72)) | medium | ops | wire-log-trace-id | US-MOD-03 |
| [Write the connector security ADR and fix what the review finds](ideas/connector-security-adr.md) ([#73](https://github.com/softmax-universe/craftmax/issues/73)) | medium | core_design, connector | connector-core | US-SRV-06 |
| [Replay a recorded session: into a mind offline, and against the reference adapter](ideas/session-replay.md) ([#153](https://github.com/softmax-universe/craftmax/issues/153), historical #74) | high | evals, connector | wire-log-trace-id, mind-pure-step-loop | US-OPS-04, US-SRV-05 |
| [Show one helper's timeline, and queue the stuck ones](ideas/helper-timeline-and-triage.md) ([#75](https://github.com/softmax-universe/craftmax/issues/75)) | medium | ops | wire-log-trace-id | US-OPS-03, US-OPS-09 |
| [Build the helper inspector: the plot, the helper's trail and the job against its plan](ideas/helper-inspector.md) ([#76](https://github.com/softmax-universe/craftmax/issues/76)) | medium | ops | helper-timeline-and-triage | US-OPS-03 |
| [Build the fleet view: helpers per server by state](ideas/fleet-view.md) ([#77](https://github.com/softmax-universe/craftmax/issues/77)) | medium | ops | metrics-and-alerts | US-OPS-01 |
| [Add a browser view of the reference server for people without a Minecraft client](ideas/demo-viewer.md) ([#78](https://github.com/softmax-universe/craftmax/issues/78)) | low | driver | none | US-DEV-06 |
| [Export metrics and define the alerts](ideas/metrics-and-alerts.md) ([#79](https://github.com/softmax-universe/craftmax/issues/79)) | medium | ops, connector, minds | connector-core, mind-pure-step-loop | US-OPS-02, US-OPS-07 |
| [Run load and soak tests with simulated owners](ideas/load-and-soak.md) ([#80](https://github.com/softmax-universe/craftmax/issues/80)) | high | ops, evals | simulated-owner, aide-shim, metrics-and-alerts | US-OPS-10, US-OPS-06 |
| [Write the capacity and cost model from measured numbers](ideas/capacity-cost-model.md) ([#81](https://github.com/softmax-universe/craftmax/issues/81)) | medium | ops, core_design | aide-scale-check, load-and-soak | US-OPS-07 |
| [Roll a new mind version out to a share of helpers, and roll it back](ideas/rollout-and-rollback.md) ([#82](https://github.com/softmax-universe/craftmax/issues/82)) | medium | ops, connector | current Coglet rollout/job contract (missing; see idea), metrics-and-alerts, regression-gate | US-OPS-05 |

### M7: Silicon golem

A walking body, its skills and golem-plus-allay jobs.

| Work item | Priority | Subsystem | Depends on | Stories |
| --- | --- | --- | --- | --- |
| [Add a walking golem body to the reference adapter](ideas/golem-body.md) ([#37](https://github.com/softmax-universe/craftmax/issues/37)) | low | adapter, driver | container-ops, two-server-border | US-GOL-01 |
| [Publish saved test worlds with reference paths and costs](ideas/pathfinding-reference-worlds.md) ([#40](https://github.com/softmax-universe/craftmax/issues/40)) | low | driver | golem-body | US-SRV-02 |
| [Give the golem its skills, and let a golem and an allay share a job](ideas/golem-skills-and-teamwork.md) ([#63](https://github.com/softmax-universe/craftmax/issues/63)) | low | minds | golem-body, skill-build, skill-mine | US-GOL-01, US-GOL-02, US-GOL-03 |
| [One owner mind for golem and allay teams; a crowd mind for villagers](ideas/owner-collective-mind.md) ([#90](https://github.com/softmax-universe/craftmax/issues/90)) | medium | minds | golem-skills-and-teamwork, villager-mind | US-GOL-02, US-VIL-01 |

### M8: server staging and launch

Conformance, stories and load on the server operator's staging server; the launch gates have measured values. Blocked on the server operator.

| Work item | Priority | Subsystem | Depends on | Stories |
| --- | --- | --- | --- | --- |
| [Write the on-call runbook and the incident process with the server operator](ideas/oncall-runbook.md) ([#83](https://github.com/softmax-universe/craftmax/issues/83)) | low | ops, partner_proposal | metrics-and-alerts, report-lookup | US-OPS-02, US-MOD-01 |
| [Run the conformance suite, the stories and a load test on the server operator's staging server](ideas/server-staging-run.md) ([#86](https://github.com/softmax-universe/craftmax/issues/86)) | medium | ops, partner_proposal | conformance-kit, load-and-soak, story-runner | US-SRV-01, US-MOD-01, US-MOD-04, US-MOD-05 |

### M9: Wasm coglets

The transition in design.md, starting with the stage 1 spike.

| Work item | Priority | Subsystem | Depends on | Stories |
| --- | --- | --- | --- | --- |
| [Run one allay skill as a Wasm coglet and measure it (transition stage 1)](ideas/wasm-guest-spike.md) ([#84](https://github.com/softmax-universe/craftmax/issues/84)) | low | minds | skill-haul | none |

## Security review follow-up

- [Qualification image hardening](ideas/qualification-image-hardening.md) (#212): classify and reduce the internal fixture vulnerability inventory; not the production runtime image (#46).

## Minecraft consolidation and sibling-repo ideas (2026-12-09)

CraftMax is the one home for Minecraft code. The [consolidation spec](specs/active/2026-12-09-minecraft-consolidation.md) ([#136](https://github.com/softmax-universe/craftmax/issues/136)) moves the coglet skill pack, the aide-harness fast loop and the coworld-minecraft-api gateway into this repo in eight one-PR slices, then removes them from their old homes. The other ideas below came from comparing every softmax-universe Minecraft repo with CraftMax. All of that code is internal and may be borrowed freely.

| Work item | Priority | Scheduled |
| --- | --- | --- |
| [Record who placed each block and refuse helper damage to other people's builds](ideas/block-provenance-and-grief-guard.md) ([#126](https://github.com/softmax-universe/craftmax/issues/126)) | high | idea |
| [Give walking and player bodies bounded, owner-switchable reflexes in the adapter](ideas/body-reflex-modes.md) ([#128](https://github.com/softmax-universe/craftmax/issues/128)) | high | idea |
| [Close the act gap with coworld-minecraft in three optional-capability batches](ideas/coworld-act-parity.md) ([#132](https://github.com/softmax-universe/craftmax/issues/132)) | high | idea |
| [One home for Minecraft: move Minecraft code from coglet and aide-harness into CraftMax](ideas/minecraft-consolidation.md) ([#136](https://github.com/softmax-universe/craftmax/issues/136)) | high | now: slices S1-S8 on the board |
| [Score survival progression on real Paper with the ObtainDiamond ladder](ideas/obtain-diamond-progression-eval.md) ([#137](https://github.com/softmax-universe/craftmax/issues/137)) | high | idea |
| [Write the owner-to-cogent link protocol into the spec](ideas/owner-cogent-link.md) ([#139](https://github.com/softmax-universe/craftmax/issues/139)) | high | idea |
| [Validate build designs for support and report a dry bill of materials before any block moves](ideas/blueprint-validation-and-bom.md) ([#127](https://github.com/softmax-universe/craftmax/issues/127)) | medium | idea |
| [Run the cogent tutorial eval against CraftMax](ideas/cogent-tutorial-eval.md) ([#129](https://github.com/softmax-universe/craftmax/issues/129)) | medium | idea |
| [Confirm placements, digs and reach against a second view of the world](ideas/container-and-position-truth.md) ([#131](https://github.com/softmax-universe/craftmax/issues/131)) | medium | idea |
| [Package CraftMax scorers as Harbor tasks and add four arena graders](ideas/harbor-tasks-and-arena-graders.md) ([#134](https://github.com/softmax-universe/craftmax/issues/134)) | medium | idea |
| [Fence, de-duplicate and document the CraftMax MCP server](ideas/mcp-fencing-and-resources.md) ([#135](https://github.com/softmax-universe/craftmax/issues/135)) | medium | idea |
| [Add replay, wasted-action and prompt-robustness audits to the eval kit](ideas/replay-and-run-audits.md) ([#141](https://github.com/softmax-universe/craftmax/issues/141)) | medium | idea |
| [Grade from trusted server events tied to one actor, connection and policy revision](ideas/server-event-graded-evidence.md) ([#142](https://github.com/softmax-universe/craftmax/issues/142)) | medium | idea |
| [Port macromackie's strategy cards and action playbooks into the cogent skill library](ideas/strategy-cards-port.md) ([#144](https://github.com/softmax-universe/craftmax/issues/144)) | medium | idea |
| [Export a world tape joined to the wire trace, and replay it in a browser](ideas/traces-export-and-browser-replay.md) ([#145](https://github.com/softmax-universe/craftmax/issues/145)) | medium | idea |
| [Add an opt-in first-person view to helper observation](ideas/vision-observation-mode.md) ([#146](https://github.com/softmax-universe/craftmax/issues/146)) | medium | idea |
| [Add Azalea as a third test client and Flying Squid as a fast CI server](ideas/alternate-test-clients.md) ([#125](https://github.com/softmax-universe/craftmax/issues/125)) | low | idea |
| [Port Colympics, the village challenges and the paired outcome runner](ideas/colympics-and-village-challenges.md) ([#130](https://github.com/softmax-universe/craftmax/issues/130)) | low | idea |
| [Export whole recorded games as training conversations](ideas/decision-trajectory-export.md) ([#133](https://github.com/softmax-universe/craftmax/issues/133)) | low | idea |
| [Run model-written programs as one act, over the wire](ideas/program-act-sandbox.md) ([#140](https://github.com/softmax-universe/craftmax/issues/140)) | low | idea |
| [Export server tick health so helper slowness is not confused with server lag](ideas/server-tick-health-metric.md) ([#143](https://github.com/softmax-universe/craftmax/issues/143)) | low | idea |
| [Keep players connected through restarts, and control game time during evals](ideas/zero-disconnect-restarts-and-tick-control.md) ([#147](https://github.com/softmax-universe/craftmax/issues/147)) | low | idea |

## Ideas recorded earlier

These predate the roadmap and sit beside M3:

- [voyager-skill-library](ideas/voyager-skill-library.md) ([#1](https://github.com/softmax-universe/craftmax/issues/1)): self-verification and skill retrieval. The verification half is covered by [resume-from-state](ideas/resume-from-state.md) and the job suite; retrieval waits until there are more skills than fit in a prompt.
- [mindcraft-command-layer](ideas/mindcraft-command-layer.md) ([#2](https://github.com/softmax-universe/craftmax/issues/2)): the allay skill API from coworld-minecraft's acts. Do it with [mind-pure-step-loop](ideas/mind-pure-step-loop.md).
- [mineflayer-ecosystem-survey](ideas/mineflayer-ecosystem-survey.md) ([#3](https://github.com/softmax-universe/craftmax/issues/3)): shipped research; no direct ports justified (source/license verdicts and existing-work references recorded).

## Blocked on the server operator

Nothing in M0 to M7 waits on these, but M8 does, and several items carry a stand-in that the server operator's answer replaces. The questions are asked in [integration.md](integration.md#questions-for-the-host-server).

| Needed from the server operator | Stand-in until then | Items affected |
| --- | --- | --- |
| A staging server and test accounts | The reference adapter | server-staging-run |
| Adapter limits and scale numbers | Placeholder defaults in the reference adapter | rate-limits-state-cap, load-and-soak |
| How players point and mark a region | A two-corner stick tool | pointing-and-regions, skill-mine |
| Tools and drops for the allay | Vanilla break times, drops go to the hand | skill-mine, throughput-budget |
| A format for player-saved designs | Named shapes and block lists only | skill-build |
| Away work: cap, chunk loading | A configurable cap in the reference adapter | owner-away-setting, away-mode |
| Villager knowledge and quest state | Our own pack format and a demo town | villager-knowledge-pack, villager-ops |
| How report lookups are requested | Lookup by helper ID and time | report-lookup |
| The staged-opening control | Operator commands in the reference adapter | staged-opening |
| Whether helpers can be hurt | Not modelled | golem-body |

## Decisions still open on our side

These are not for an optimizer to settle. Each is recorded where it bites; David decides.

- **Models.** Deferred. Everything runs on recorded replies until chosen ([model-port](ideas/model-port.md)).
- **The bar for the AIDE scale check**, and who runs it. A bar is proposed in [aide-scale-check](ideas/aide-scale-check.md); if AIDE misses it, M9 moves ahead of launch.
- **Gate numbers** marked "to set" in [launch.md](launch.md), and which gates block the first rollout stage. The throughput, load and capacity items produce the evidence.
- **Whether the server operator gets the conformance kit or the reference adapter.** The kit is built so it could be sent; sending it is a separate decision.
- **Commercial terms and service levels.** Deferred.
- **The 18+ zone.** Last in the rollout and not designed; it has no work items yet.

## Coverage

[stories.md](stories.md) has 75 stories across players, minors, neighbours, villagers, server staff, server engineers, operators and developers. [tests.md](tests.md) has 93 named tests. Every story names the item that builds it, every test names the item that creates it, and every item names its stories and tests. The story runner's coverage check keeps that true once it exists.