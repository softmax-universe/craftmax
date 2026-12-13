# CraftMax project notes

- Mandatory active instructions: [relocated project notes](../../docs/runbooks/pr86-relocated-project-notes.md). Relocated verbatim; all remain in force.
- Deck Factory pins Origin/custody. Fast applies guidance/native journal adds; tickets/promotion retain native contracts.
- Stop fences dispatch; working intent/presence stay pending or refused. Custody loss clears. Confirm mc.stop before guest cancel/HUD clear or new work. Deadline/pending-event: replace WAL atomically, no replay. Other errors discard Stop. Await retired host close.
- Deck restart preserves custody, rotates credentials, rejects ambiguity. Chat pins owner/body/adapter. Retained helpers require Paper Stop+guest cancel first. HUD/STT/Duplex pin selection/route. In-game Stop retires work/leases until the authenticated owner epoch matches.
- Fabric 26.4: API 0.169.3+26.4, ViaProxy 3.5.0, Loader 0.20.1. Label historical FB3 evidence 26.3.
- CB-7 fixed recorded cow/castle/tree acceptance: `evals/creative-build/README.md`; authored image-bound judgments are not live-model recognition or launch proof.
- Structure extent: shared `core/StructureQuery`, args-aware `BlockWork.Port.query`; TaskRunner resolves fresh owner pointing only without delegation. Require loaded+claimed before reads, fixed floor exclusion, six-face summary (64 offset/8192 candidates), no mutations or authority grant. Use gaze seed + confirmed floor; omitted floor is heuristic, `roof_y` max solid Y.
- Face: `examples/flightdeck/face-presence.md`; pure reducer, authenticated FSF+Loop/Connector, bounded milestones. Moods need supported-adapter opt-in; plain HUD compatible.
- AIDE2 typed jobs bind terminal outbox records to the app ID and hello thread at job start. Reconnect can deliver settled observations after the matching actuator registers again. Router admission carries only job ID/status/kind/code and grants no physical replay.
- World-Memory: opt-in `CRAFTMAX_WORLD` pins per-world/owner advisory Blackboard (10 builds,32 facts/places). Confirmed partial/cancelled/timed-out area effects count; clear prunes confirmed cells only. `connector/test/world-memory.test.mjs` guards pure Node; integration adds WebSocket/AIDE. Native Deck `build-registry.mjs` persists owner/world structures, injects Slow `world_memory`, emits `memory.world`. Memory grants no visibility/modification authority.
- Required invariant: helper head bubbles are owner-private before spawn, <=28 code points/two lines, absent while idle, non-persistent and UUID-PDC swept on enable/load/unload/disable. `HelperBubbles` owns lifecycle; ActionBar is PTT-only. Listening faces nearby same-world owner eyes.
- Deck selection preserves sibling jobs; chat/steering admission is target-local. PTT double Right Option (<250ms taps, gap≤400ms) cycles live roster with name HUD; native `--check-gestures` + `helper-switch.test.mjs`.
- Deck trace: README.
- FSF: `examples/flightdeck/fsf-{events,body,intent}.md`; opt-in ingress/lease/read-only native mission/IntentReport projection; Factory returns tested patches only. Runtime/Face wiring and Factory remain open; no v4 task shim.
- Deck ActionBar: staff RCON, pinned body/owner; PTT subtitles only, cursor/partials/final 2s/blank. No helper status fallback. Live TTL 3s; admission preserves final; cancelled turns never revive.
- CB-4: `minds/design/critique.README.md` owns host-only rendered critique. Every result remains a draft without stock, claim or build authority; recorded-only default, no live-model selection.
- Owner pose event fields require `owner_snapshot_v1` on the first successful hello. Session projection precedes the state byte cap and preserves legacy interaction fields.
- Clearing: `mc.query ground` reports local visible support, not natural terrain; structure clears fix `floor_y` at the confirmed surface and begin at surface+1. Minecraft guidance stays in CraftMax hello, never the generic harness.

- Mandatory active instructions: [successor integration preamble](../../docs/runbooks/pr86-successor-project-preamble.md). Relocated verbatim; all remain in force.
## Required invariants

- CraftMax owns the Paper/Fabric adapter, wire contract, connector and Minecraft minds; generic runtime belongs in coglet. Architecture: `docs/design.md`; acceptance: `docs/{stories,tests,launch}.md`. David decides models, launch gates and host deliverables.
- Host owns Java/pathfinding, economy, moderation, kill and minor-contact policy. Runtime placement uses the same WebSocket/TLS interface on either machine, never an in-server runtime/Java SDK. Partner docs (`docs/integration.md`, `docs/interface.md`, `docs/demo/wire.md`) exclude internal runtime names.
- Reference/fixture/offline/replay proof never implies production, physical delivery, live inference, acoustics or scale. Preserve failed evidence and unknowns; never refresh recordings to conceal drift.
- Enforce owner/claim/material/text-safety authority at final admission and after callbacks. Memory, drafts, scans, previews and receipts alone grant no world authority. Stop/custody/presence loss fences pending work; uncertain effects are never replayed.
- Public repo identity, visibility and holds remain binding. Exact-head review/CI and landing policy: `OPTIMIZE.md`; setup/reconciliation: `session-gotchas.md`.

## Task-local reference index

Read applicable sections before changing a subsystem. All detailed invariants remain active, relocated without edits to [project reference](../../docs/runbooks/role-note-reference/project.md). Its links are repository-root-relative. Existing required continuity: `docs/runbooks/build-quality-note-continuity.md#project-relocated-2026-12-11`.

- Connector/tickets/runtime: `connector/README.md`, `connector/runtime/README.md`; Deck/voice/FSF: `examples/flightdeck/README.md`.
- Build/preflight/recovery/remaining: `minds/core/build.README.md`, `minds/core/{build-resume,remaining-resume}.README.md`; creative drafts: `minds/design/README.md`.
- Text/product readiness: `minds/reply-filter/README.md`, `evals/replies/STORY-MAP.md`; memory/custody: `minds/memory/README.md`, `minds/memory/custody.README.md`.
- Native clients: `client-adapter/README.md`, `docs/evidence/client-adapter/`; Fabric: `demo/fabric-server.md`; evidence/replay: `evals/replay/README.md`.

## Suggested commands

`repopt doctor . --run-probes --quiz`; `bash scripts/check.sh fast` (always offline); full/physical scope: `evals/gate/README.md`. Install dependencies as in `.github/workflows/repopt.yml`. Do not add session history here; keep summaries small and put subsystem details in linked references.