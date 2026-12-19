# CraftMax project notes
- Single-block approaches allow four flight starts and ten seconds from the first start, including reflex interruptions.
- Clear recovery keeps bounded receipt-backed cell progress separate from the final wire status; transport loss never licenses replay or a successful synthetic receipt.
- PR #1028 correction: Minecraft planner declares append-only `completion_requirements` from `active_request`; unknown blocks construction done. Only verified complete changed-cell `to` registry IDs satisfy them; compacted `confirmed_blocks` and continuation retain evidence. Material presence is not geometry/live verifier acceptance; no intent keyword gate or scripted fallback.
- Fountain #1009: compact `build_plan.fountain` geometry in `src/fountain.rs` (product crate) uses explicit raised rim strips, not a second solid platform; offline cell regression ≠ live flow/model proof.
- Bench #917: build_plan bench compiles full seat/back layers; receipts alone do not prove geometry.
- CraftMax.app native build/GUI acceptance uses authorized `daveey-mini-1` (Mini One), not another host-choice ask; `daveey-mini-0` remains excluded. Existing PR #509 owner is preserved. Current identity/health checks and TCC/login/world safeguards remain required: `docs/runbooks/craftmax-app-mini-one.md`.

Softmax paired voice/text: `scripts/softmax-pip.mjs`, Flightdeck README; upstream native presentation bridge only. `softmax*.test.mjs` separates HTTP fixture from real QUIC/helper proof (neither is acoustic/Paper acceptance).

Flightdeck JS orchestration is deleted; historical Deck notes below are not active
commands. Required current commands and capability limits: `examples/flightdeck/README.md`.
Transport smoke is NOT autonomous-model, world, acoustic or train-readiness proof.

Flightdeck active `run.mjs` is daemon-only (`COGLET_DAEMON_URL` required); SSE panels restore bounded process-local snapshots, not durable history; costs remain unknown when unreported. Legacy launcher/router fixtures and their model tests are deleted. Run `node --test examples/flightdeck/test/daemon-flightdeck.test.mjs` for transport/UI coverage.

- Companion daemon is opt-in (`--daemon STATE_ROOT 127.0.0.1:PORT`); Flightdeck JSONL remains compatible. HTTP/SSE/Fabric transport is target embedding, not a new policy or automatic LLM scheduler. See companion README.
- Azalea is an explicit scripted-owner subset via `driver/test-support/scripted-owner.mjs`, not a helper engine or full conformance replacement. Direct wire supports pinned 1.21.8 only, not current 26.4; #125 remains partial. Setup/evidence: `driver/test-clients/azalea-owner/README.md`.
- Product Fast predictions/rollback: `coglets/minecraft-product/FAST_POLICY.md`; USER-only idle policy controls, persistent surprised-action bans. Receipt predicates are not physical proof.

- Model routing/spend: `examples/flightdeck/session-spend.md`; OpenRouter Slow/Factory default to Sol. Priority routing is request-scoped to Fast/Face even on shared ports; token/cost unknowns remain explicit, cached input is part of prompt totals.

## Project context

- Required: [active project notes](../../docs/runbooks/pr86-relocated-project-notes.md).
- Deck steering commits pending adjustments before a settling flight receipt. Stop releases the Fast hold at the dispatch fence. Late Face evidence is advisory for subsequent planner requests.
## Target and UI context

- Deck selection preserves sibling jobs; chat/steering admission is target-local. PTT double Right Option (<300ms taps, gap≤450ms) uses HID event time (zero-only uptime fallback), never CoreAudio-delayed callback time; cycles live roster with name HUD. Native `--check-gestures`/`--check-gesture-events` + `helper-switch.test.mjs`.
- Deck README: Inspector scope. KB/Build Plan panels. Collaborators share owner/turn; body-scoped steering.
- Fabric HUD owner subtitles require a current body and online owner, independent of `visible()` (health/kill/opening policy, not terrain LOS). In-world bubbles retain that gate. Rejections report exact reasons; Deck retries failed projections under custody fencing.
- Deck ActionBar: staff RCON, pinned body/owner; PTT subtitles only, cursor/partials/final 3.5s/blank. No helper status fallback. Live TTL 3s; admission preserves final; cancelled turns never revive.
- CB-4: `minds/design/critique.README.md` owns host-only rendered critique. Every result remains a draft without stock, claim or build authority; recorded-only default, no live-model selection.
- Owner pose event fields require `owner_snapshot_v1` on the first successful hello. Session projection precedes the state byte cap and preserves legacy interaction fields.
- Clearing: `mc.query ground` reports local visible support, not natural terrain; structure clears fix `floor_y` at the confirmed surface and begin at surface+1. Minecraft guidance stays in CraftMax hello, never the generic harness.
- Fabric water: solid gaze≠fluid/surface. Ground adds observed `water_surface_y`, `sea_level`, available `seabed_y`; hover Y−1 is not ground. Loaded/claimed/visible bounds/tests: worker/judge notes.

- Required: [active preamble](../../docs/runbooks/pr86-successor-project-preamble.md).
- Required engine/target boundary, Delete-Before-Patch and shrink-only Flightdeck growth ratchet: [OPTIMIZE.md](../../OPTIMIZE.md#required-invariant-coglet-engine-vs-craftmax-thin-target-boundary). All requirements remain binding.

- New-module census scope: [AGENTS.md](../../AGENTS.md#send-site-census-scope). Builders may add minimal exact entries for their own new `.mjs` files without shared-wall escalation; all enforcement remains intact.

## Required invariants

- CraftMax owns the Paper/Fabric adapter, wire contract, connector and Minecraft minds; generic runtime belongs in coglet. Architecture: `docs/design.md`; acceptance: `docs/{stories,tests,launch}.md`. David decides models, launch gates and host deliverables.
- Host owns Java/pathfinding, economy, moderation, kill and minor-contact policy. Runtime placement uses the same WebSocket/TLS interface on either machine, never an in-server runtime/Java SDK. Partner docs (`docs/integration.md`, `docs/interface.md`, `docs/demo/wire.md`) exclude internal runtime names.
- Reference/fixture/offline/replay proof never implies production, physical delivery, live inference, acoustics or scale. Preserve failed evidence and unknowns; never refresh recordings to conceal drift.
- Enforce owner/claim/material/text-safety authority at final admission and after callbacks. Memory, drafts, scans, previews and receipts alone grant no world authority. Stop/custody/presence loss fences pending work; uncertain effects are never replayed.
- Public repo identity, visibility and holds remain binding. Exact-head review/CI and landing policy: `OPTIMIZE.md`; setup/reconciliation: `session-gotchas.md`.

Prompt-contract tests are not live build acceptance. Curriculum overfitting is banned: no episode-specific Rust validators, bespoke `tree`/`fountain`/`bench` compilers or per-episode prompt recipes in `coglets/minecraft-product/`; improve building through generic spatial primitives, self-inspection (`query(voxel_projection|can_reach|heightmap)`) or execution reliability, keeping safety/authorization/protocol validation in code (see AGENTS.md). `scripts/check_bench_acquisition.py` audits archived dense scans/events against the compact Rust fixture; `--train-repo` reruns the pinned independent verifier, not fresh inference.

## Task-local reference index

Read applicable sections before changing a subsystem. All detailed invariants remain active, relocated without edits to [project reference](../../docs/runbooks/role-note-reference/project.md). Its links are repository-root-relative. Existing required continuity: `docs/runbooks/build-quality-note-continuity.md#project-relocated-2026-12-11`.

- Connector/tickets/runtime: `connector/README.md`, `connector/runtime/README.md`; Deck/voice/FSF: `examples/flightdeck/README.md`.
- Build/preflight/recovery/remaining: `minds/core/build.README.md`, `minds/core/{build-resume,remaining-resume}.README.md`; creative drafts: `minds/design/README.md`.
- Text/product readiness: `minds/reply-filter/README.md`, `evals/replies/STORY-MAP.md`; memory/custody: `minds/memory/README.md`, `minds/memory/custody.README.md`.
- Native clients: `client-adapter/README.md`, `docs/evidence/client-adapter/`; Fabric: `demo/fabric-server.md`; evidence/replay: `evals/replay/README.md`.

## Suggested commands

`repopt doctor . --run-probes --quiz`; `bash scripts/check.sh fast` (always offline); full/physical scope: `evals/gate/README.md`. Core and manual CI scope is in AGENTS.md. Install dependencies as in `.github/workflows/repopt.yml`. Flying Squid path smoke (`driver/flying-squid`, advisory CI in `.github/workflows/flying-squid.yml`) is never a gate/fidelity score: `npm --prefix driver/flying-squid ci --ignore-scripts --no-audit --no-fund && npm --prefix driver/flying-squid test`. Do not add session history here; keep summaries small and put subsystem details in linked references.
## Runtime, recovery and product contracts

- Slow confirmations keep the original goal; new goal/Stop retires it.

## Creative draft conversion

## Suggested mechanisms

- Loop/idea/spec edits: `repopt doctor . --run-probes --quiz`. Landing, DAG and holds: `OPTIMIZE.md` §§1,3–4, loop manifest, `session-gotchas.md`. Repo-manager never `raise_caps`.

## D2 product readiness

- Flightdeck owner/world shares Concierge, profile/requests, timeline, world registry and native Coworld/Factory/Face. Per-body WALs/FSF leases isolate work. A verified retained body can provision missing owner services and merge legacy advisory history once. Fresh Decks require `CRAFTMAX_INIT=1`; bundled product revisions retain the fresh-root rule.
- NUCR part 2: 506 frozen negatives include 75 shipped instruction/replan projection and 12 offline Java DemoModerator probes. Local javac/java (or JAVA_HOME/bin) required; no Gradle/download/server. Target: `node --test evals/test/nucr-lock.test.mjs`. Authoring appends only and validates the current pin first; retain the original 419-row byte hash.
- Host `TaskAuthority` revisions fence `TaskRunner` effects. Claim writes, sessions and reload invalidate identical values; live PDC-owner/config/claim fingerprints detect edits. Changed PDC cannot authorize final Body owners; adoption creates a fresh revision.
- Factory is target-configured upstream; CraftMax owns only Minecraft profile/state, metadata registration and adapter binding. Code stays host-side; guest metadata carries digest/schema. Keep native TryPrediction installation promotion and legacy static recipes.
- Resident inspection endpoints project native product commits and current Fabric observations; model/action pumping is Minecraft transport wiring over the pinned guest and coglet-llm gateway. Unknown memory stays null; inspection never resumes retained effects.
- Tree completion: effective construction classification is sticky true; full connected centered foliage tiers must narrow upward. Actor compaction retains bounded primitive geometry; unknown summaries grant no completion evidence.
- Fountain audit window (#983): `validation::fountain_window` rejects fountain-job placements outside the train verifier's window (gaze x/z -3..+10, y +1..+11) before dispatch; the verifier refuses any solid cell on the window's outer face. Offline contract test in `fountain_clearance.rs`, not live acceptance.
- Fountain pedestal (#1217): elevated water (y >= gaze y + 4) needs receipt-confirmed stone at y-2 and y-1 under every water cell, checked at plan validation (`fountain::validate_spouts`) and again before each queued dispatch, including every parcel in a group (`fountain::recheck_queued`) because a skipped stone fill still advances a direct batch. Only a removal that actually removed cells clears pedestal proof (`validation::removed_nothing`). Offline contract tests in `fountain_pedestal.rs`, not live.
- Fill replay (#1237): transient-skip `done` fill gets one retry; a second identical unconfirmed run trips `fill_no_progress` (validation) so the planner re-plans.
