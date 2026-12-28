# CraftMax worker notes
- Before push or manual companion dispatch, run [the pinned formatter](../../CONTRIBUTING.md#rust-and-coglet-dependencies).
- Headless push/clone: HTTPS helper picks interactive-only `user/github` (403). Use `git@github.com:softmax-universe/craftmax.git` (SSH) or org/github scope; `gh api` works. `evals/` doctor checks need `npm ci --prefix evals` first (else ERR_MODULE_NOT_FOUND `yaml`).
- Follow steering: valid Fast refine retires/replans active follow (including parameter updates); question/confirm/malformed output keep it. New build/clear/level tasks classify as replace. No text keyword router.
- Steering: `cargo test --locked -p craftmax-minecraft-product --test goal_superseding`; receipt races must retain pending concierge request IDs. Resident cancellation observes the committed Fast `model.result` transition, not only ingress. Offline authored decisions are not live inference.
- #1167: completed fills fenced (staged dispatch rechecked); only removed cells reopen them. `fill_replay`≠live L2.
- Spatial queries (#1179): query-only collision footprints/sweeps use claimed + getChunkNow per cell, never live-level collision callbacks. Lava is unknown, not water; reach validates start and counts it toward budget. Voxel legends reserve special glyphs and stay <=64. Unit/Fabric fixtures are not live-world proof.
- #1028: Cargo `cottage_features`/`completion_requirements`. Unknown blocks done; offline≠live.
- App: `docs/runbooks/craftmax-app-mini-one.md`.

Grading: `evals/graders/README.md`; UI: `evals/owner/helper-ui.README.md`.
Leftover demo servers: `demo/demo_runs.py` (tests: `python3 demo/test_demo_runs.py`); reclaim needs a dead recorded launcher and zero players, SIGTERM only. Boot: `node --test scripts/{demo-coglet,smoke-coglet-boot}.test.mjs`. Launcher fixtures must set `SOFTMAX_HUB_ROOT` to a private test root; a Hub `config.json` opts interactive launches into socket retries even before `domains.sock` exists. Azalea: `driver/test-clients/azalea-owner/README.md`.

- Own new `.mjs` census entries are pre-authorized: [scope](../../AGENTS.md#send-site-census-scope); cold review + census tests required.

- Fabric subzones: `FabricSubzonesTest` covers two bodies against mocked native ports; `mc.claim_subzone` fences sibling mutations and releases on terminal area jobs/Stop/body loss. Never treat these tests as live L6 proof.
- Flying lava escape: `FabricReflexesTest` drives real TaskRunner/reflex/movement ports on a mocked lava column; upward hops may traverse lava but retain collision, claim, water, loaded-cell and cancellation guards. This is not native fluid-physics/live-world proof.

## Required invariants

- Boundaries: `project.md`; acceptance: `judge.md`; setup/resume/unknown-write reconciliation: `session-gotchas.md`. Never reconstruct tapes, repair recordings or count `notRun` as passing.
- Protocol changes update schemas/examples/codes together in `spec/v0.1/`. Credentials stay out of argv/logs/Git (`docs/adr/001-connector-security.md`). Trusted textSafety and final owner/session/body/epoch admission remain mandatory, including after reentrant callbacks.
- Never retry uncertain POSTs, transfers, text or speech. Stop/custody loss fences producers before replacement; retain uncertainty and durable IDs until fresh-state reconciliation. Owner-offline stops every family; explicit resume required. Only owner Stop rotates stop_epoch.
- Fix models via traces/prompts/schemas/grounding/evals, not regex/safety weakening. Source: <=1000 lines, minds <=500; ceilings shrink. Generic Fast belongs in Coglet.
- Offline/mock/replay/smoke/admission ACKs never prove physical world completion, live-model grounding or acoustics. Preserve failed prefixes, exact IDs and both replay classes.

## Continuity

Linked requirements remain active; paths are repo-root-relative unless scoped.

- [Worker reference](../../docs/runbooks/role-note-reference/worker.md), `docs/worker-fixture-notes.md`, `docs/runbooks/build-quality-recovery-notes.md`, `docs/runbooks/build-quality-note-continuity.md`.
- [Worker continuity](../../docs/runbooks/realtime-stt-merge-worker-continuity.md), [main integration continuity](../../docs/runbooks/realtime-stt-main-voice-continuity.md), [active preamble](../../docs/runbooks/pr86-successor-worker-preamble.md), [Dec12 continuity](../../docs/runbooks/pr86-dec12-worker-continuity.md).
- Before physical/replay, exams, ops, Deck/PTT/voice, CB-3/CB-5, BQ or World-Memory: [physical continuity](../../docs/runbooks/merge-note-physical-continuity.md#worker-instructions).
- `docs/runbooks/session-projections.md`; PTT PCM/STT/fallback/fencing/native acceptance: `examples/macos-ptt/README.md`.

## Product

- build_plan spatial macros compile in product `spatial.rs` into ordinary adapter ops; input remains 1..256, expansion <=512, part_id fans out to each child. `cargo test --locked -p craftmax-minecraft-product --test spatial_plan` checks offline geometry only. hollow_box uses y as floor and total exterior height; skip_floor/no floor preserves y during clearance. stairs clears all entry/tread headroom before any atomic place.

- Actors: partial escalates; superseded is history. Virtual-time upper-story != live L2; Fabric `driver/conformance/{bench,tree,fountain}-approach.test.mjs` proves geometry, not curriculum. Fabric: `adapter/fabric/README.md`, `adapter/body-reflexes.md`; geometry: `geometry.rs`. Held-provider timing != Fabric.
- Pins: Cargo.toml/lock, `scripts/coglet_pin.py`; CONTRIBUTING.md builds R3 Wasm before host. Journal sharing preserves 50ms gate. Fast: `coglets/minecraft-product/FAST_POLICY.md` (32 MiB; rehearsal fail-closed).
- Planner <=32 actions; brief/blueprints/knowledge advisory; unknown != air/support/permission. Valid plan resets invalid retries; stalls retain primitives/learned retirement. Regen: connector ci + `scripts/generate-product-knowledge.mjs`.
- Completion: `construction_required` independent of brief; unknown blocks done, true sticks, build dispatch sets true. Require verified nonsuperseded typed changes; Actor completion replans; compact `construction_changed`. No Done before pending receipts. Completion/cottage/fountain tests != live geometry.
- `product_loop/approach.rs`: unique clamped targets, bounded retries; six 1s interior probes (last below-cell), then overhead/cardinal/lower sides; west at ceiling. Rate-limit waits 1s under shared budget/authority; area probe<=1s.
- Team parcels: idle advertised bodies take X/Z-disjoint solid fill/protected clear; hollow/dependent steps sequential. Confirm scoped Stop before replacement/release. Uncertain regions fence overlapping builds across bodies/turns until assigned Stop confirms. Wire receipts feed registry; parcel outcome feeds Slow.
- Fast `start` supersedes goals/queues/drafts/follow; `steer` adjusts. Retain late mutations, not authority. Latest input wins; reject repeated queries. Follow renews only adapter-confirmed <=5s legs under original flight/intent; Stop/steering/custody loss/uncertainty ends renewal.
- Companion wiring: `examples/coglet-companion/BOT_AUDIT_WIRING.md`. Capture fences concierge only, not product/Fabric. Compact acknowledged interrupts only; retain suffix/monotonic seq. Factory renewal atomic; preserve revocations, commit before live pins. WAL rebuilds product/chat, not authority/outbox; roster/online-owner writer fences and vanished bindings clear.

## World, custody and learning

- Placement: `adapter/placement-rails.md`; Fabric resolves neighbor shapes before UPDATE_ALL, connects new/existing neighbors, clears block entities without bypassing hardness/protection. Registry state follows neighbor defaults. HUD auto-work alone gets 20-tick idle grace; Face/Stop/privacy clear immediately; mood outranks HUD clear.
- Interactive populated worlds vs CI flat: `demo/fabric-server.md#populated-worlds-and-snapshot-copies`; never overwrite worlds on import. Fabric/Paper epoch parity; observation-local snapshot fallback.
- Craft/furnace conservation/writer fencing: `minds/crafting/{README,furnace.README}.md`; empty fuel may burn. Recipe graph: `connector/data/README.md`; hypothetical stock/stations never grant authority. Low-eye visibility is not action LOS; bounded ground inspection, never blind digs. Adapter opt-in recipes: `adapter/recipes.md`; atomic output is not native furnace parity.
- Grounding: `minds/README.md`; session+sequence receipts, trusted typed hints/owner aliases only. Owner-wide text reservations/Stop, pre-effect ACK/unsent retirement. Programs parse before kit/claim gates, use floor-cell goto receipts, kill/exhaustion latch, reject FIFOs; learning/privacy/expiry: `minds/programs/LEARNING.md`.
- Palette: `minds/core/build.README.md`; frozen RGB/membership, survival intact; dry means zero mc.* or scans, stale stock unknown. Hypotheses/surveys advisory: `minds/memory/hypotheses.README.md`, `skills/cogent/README.md`.
- Pip: `docs/skills/pip-curriculum/SKILL.md` owns suites/counts. Independent verifySteer/verifyPivot, adapter-confirmed blocks, role-tagged repairs, timed idle/terminal Stop/follow cancellation; L6 run/episode-bound verifyCoordination. Reply-only recall exempts action latency; cancelled-ID reuse preserves dispatch order. Gaze uses point/episode-ID map/sync function and separate clear pads per object.

- Ops recovery: `ops/load/recovery.README.md` requires fresh receipts and no uncertain replay; socket-fixture-only, not physical/launch qualification.

## Deck and voice

- Cockpit: `telemetry-ui.test.mjs` covers pinned refusals/Ops-off, adapter-only placement totals, reconnect invalidation and single-map controls. Material chips are projected, not confirmed. Browser layout at 720/1280 still needs Chromium verification; DOM fixtures do not certify it.

- Deck commands/pins/UI: Flightdeck README (daemon:25801), pairing: scripts/softmax-pip.mjs. Readiness: OPTIMIZE.md#flightdeck-readiness-and-terminal-diagnostics; health is not admission. Overlay/owner/app: docs/runbooks/provenance-overlay.md, evals/owner/helper-ui.README.md, docs/runbooks/craftmax-app-mini-one.md.
- Chat/Voice tries Fast (`CRAFTMAX_FAST_MODEL`, not Slow overrides); admission_reply commits before Slow, concierge_reply already spoken. Model resilience: `docs/runbooks/native-model-resilience.md`; strict Decision has object action and encoded args_json.
- Face waits bounded; timeout keeps Slow handoff. Stop aborts Face/pacing before guest cancel; PCM deadline releases busy lock. ASR names <=64 chars, rich scene post-STT; reject echoes (`connector/voice/README.md`).
- Deck counts != ACKs; Errors visible. Transfer retires native context; publish after scoped selection. Disconnect clears session/roster/selection; retain drafts across SSE/saves, sanitize IDs; rejoin never resumes.
- Setup: local units first; [Local setup](../../CONTRIBUTING.md#running-tests-locally). Node22+. CRAFTMAX_GATE_BASE=exact base; resident tests need COGLET_BIN.
- PRs and queue entries record offline scores. Run [checker tests](../../evals/gate/README.md#commands) locally or via manual `demo.yml` evals. Paper stories use `paper-soak.yml`.
- Census includes offline non-test modules. NUCR: 506 negatives, local JDK, append-only pin/original419 hash (`evals/test/nucr-lock.test.mjs`).
- Walls/fences collide 1.5 high: a helper inside that overhang fails every swept reflex step. Water there gave `reflex_suspension:drowning` on every later act (Fabric L1 fountain -> tree).
- Observation timeout "action not retried" is a runner deadline, never license to replay a world-changing action; fix the product loop (validation::completed_fill), not the runner.
- Live-gate/observatory cards: a recheck whose completed run ID and SHA are unchanged adds no evidence; do not poll again. Record one evidence comment, then typed-wait on a new completed run/SHA or hand off to the owner. L1 verifier errors (e.g. `RCON block observation unavailable`) originate in the external train harness, not this repo (grep finds none): never answer with episode-specific validators/prompts/compilers (AGENTS.md); unreachable runner (tailnet unknown, SSH publickey denied) is a capability prerequisite, not a retry.
