# CraftMax worker notes
<<<<<<< 1703ff607d314084423f345822935c7e42e826cc
- Minecraft Decision JSON syntax corrections have a separate two-retry guest budget (`tests/json_retries.rs`); semantic rejections retain their own cap. Companion normalizes valid fences and retries only a received malformed planner/concierge response once, with cancellation checks and a separate gateway ledger; uncertain sends are never replayed.
=======
- Mixed-plan compute: `coglets/minecraft-product/README.md` documents the opt-in real-WAMR `multistory_budget` test (release Wasm required); the default suite runs its checkpoint twin. Receipt parsing/projection stays outside per-fill/per-clear loops; preserve backwards mutation ordering and zero-removal semantics. Offline compute is not live-world proof.
>>>>>>> d10c74bf4222b0801fcff5d28f9d2b55931d2c7b
- Optional SDK/standalone trace sinks latch disabled after any recording failure and emit one fixed `trace_unavailable`/`incomplete` diagnostic, never a filesystem error or payload. Do not reuse that process for evidence qualification: a missing/partial trace remains incomplete. Offline fault matrix: `node --test --test-name-pattern='^optional trace' sdk/js/test/client.test.mjs`; trace copies must remain identical. The one-shot diagnostic retains a stderr error listener before write: stream EPIPE can arrive asynchronously and escape try/catch. Subprocess tests cover deferred Writable errors and a real closed stderr pipe. Pacer test clocks must advance from `pacer.now()`, not an absolute 10,000ms: subprocess probes can take performance uptime past that value.
- Helper belongings: `HelperBelongings` drains hand/PDC slots on death or dismiss, never on mesh crossing. Golem hand-drop chance is zero so Paper retains the hand for the death handler; Allays put theirs in event drops first. Regression: `HelperBelongingsTest` (mock Paper, not live loot physics).
- SDK overlapping IDs: first outstanding request pins the response operation as well as the ID. Raw/failed writes cannot replace it; a different-op request with that pending ID fails before send. Cross-operation regressions exercise raw writes and both failure routes.
- SDK retention contract: `docs/behavior/sdk.md`; `sdk/js/test/client.test.mjs` covers the 1024-settled-ID validation window, pending-instance pinning and lifetime used-text-ID fence. `check_behavior_contracts.py` includes SDK witnesses; checker regression: `python3 -m unittest discover -s scripts -p test_behavior_contracts.py`.
- Specialist qualification: `gh workflow run macos-ptt.yml --ref <branch>` is manual-only; `smoke-coglet.yml` keeps only its one-minute Linux boot contract automatic and dispatches browser/UI qualification manually. Guard: `python3 -m unittest discover -s scripts -p test_ci_workflow_contract.py`. Neither specialist job is a required main check; preserve core checks and separate native readiness requirements.
- CI: `demo.yml:sdk-unit` runs standalone SDK tests/types for SDK, spec and type-generator PR/queue changes (one-minute job, 45s test step), and manual driver dispatches. Workflow selection and aggregate gating are guarded by `test_ci_workflow_contract.py`. Organization policy counts manual matrix rows too: SDK and driver use literal `ubuntu-24.04`, and offline ops share driver shard 6 to keep the expanded job count flat.
- Hygiene checkout is shallow; fetch only `CRAFTMAX_GATE_BASE` (exact PR/queue base SHA, `origin/main` for dispatch). Ratchets need baseline objects, not all branches/tags or full history. Workflow contract tests exercise both modes against a shallow local remote.
- D1b security provenance runs without historical Git objects: `node --test evals/test/d1b-security-provenance.test.mjs`. Pinned original evidence and 621 archived Git blobs (export provenance: `evals/test/fixtures/README.md`) preserve exact inventory/hash checks; never regenerate fixtures during tests.
- CI: `adapter-cache.yml` saves `demo.yml:adapter-unit`'s cache on main; keep their cache inputs and commands identical (contract test). Keep `test --rerun`: a restored Gradle build cache otherwise skips the tests.
- CI: `repopt-hygiene` runs `test_ci_workflow_contract.py` and `test_qualification_vulnerability_budget.py` offline (45s each); not live scan/qualification proof. `scripts/test-palette-packaging.py` needs a JDK matching `adapter/build.gradle` plus a warm Gradle cache; it is not a stdlib-only hygiene test.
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

- Local census preflight: `node driver/test-support/review-send-site-census.mjs --check` is read-only; existing inventoried executable edits need source/identity review too. It does not authorize existing-entry refreshes; retain exact-head independent review/approval.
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

## Subsystem reference (required reading)

Before product/spatial planning, actors, pins, completion, approach, team parcels, Fast/follow or companion work, read [Product](../../docs/runbooks/role-note-reference/worker.md#product-relocated-2026-12-28). Before world/placement, custody, crafting, grounding, palette, Pip or ops recovery work, read [World, custody and learning](../../docs/runbooks/role-note-reference/worker.md#world-custody-and-learning-relocated-2026-12-28). Every relocated instruction remains mandatory.

## Deck and voice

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
