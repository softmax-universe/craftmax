# CraftMax project notes

## Required invariants

- CraftMax owns the Paper/Fabric adapter, wire contract, connector and Minecraft minds; generic runtime belongs in coglet. Architecture: `docs/design.md`; acceptance: `docs/{stories,tests,launch}.md`. David decides models, launch gates and host deliverables.
- Host owns Java/pathfinding, economy, moderation, kill and minor-contact policy. Runtime placement uses the same WebSocket/TLS interface on either machine, never an in-server runtime/Java SDK. Partner docs (`docs/integration.md`, `docs/interface.md`, `docs/demo/wire.md`) exclude internal runtime names.
- Reference/fixture/offline/replay proof never implies production, physical delivery, live inference, acoustics or scale. Preserve failed evidence and unknowns; never refresh recordings to conceal drift.
- Enforce owner/claim/material/text-safety authority at final admission and after callbacks. Memory, drafts, scans, previews and receipts alone grant no world authority. Stop/custody/presence loss fences pending work; uncertain effects are never replayed.
- Public repo identity, visibility and holds remain binding. Exact-head review/CI and landing policy: `OPTIMIZE.md`; setup/reconciliation: `session-gotchas.md`.

## Task-local reference index
- Mission: Paper helpers (allays/villagers/golems,18+). `docs/design.md`, `docs/{roadmap,stories,tests}.md`. David decides models/launch gates/host deliverables; launch=thousands of real players (`docs/launch.md`).
- Publication: public `softmax-universe/craftmax`; verify identity/PR target. Never publish private predecessor material/change visibility/bypass holds. Exact-head/setup: `session-gotchas.md`.
- Partner: host owns server adapter/Java pathfinding/economy/moderation/kill/minor-contact rules; Softmax owns helper runtime/connector/schemas/conformance worlds. Same WebSocket/TLS interface on Softmax or host machines; never co-located Unix socket, server-process runtime or Java SDK. Keep `docs/{integration,interface}.md` and `docs/demo/wire.md` free of internal runtime names.
- Required: `docs/runbooks/build-quality-note-continuity.md#project-relocated-2026-12-11`; relocated verbatim, all remain active.
- Evidence: reference≠production, fixture≠physical/scale, census/coverage≠execution, replay/prefix≠world. Never regenerate recordings to mask drift. Operations `worker.md`; client proof `judge.md`, `docs/evidence/client-adapter/`.
- Movement: omitted target follows owner; entity/player IDs resolve live same-world targets. State/query include bounded custom names + e_UUID. Creative goto ignores claims, not protection/roam/world limits. `driver/smoke/entity-movement.test.mjs` verifies Dot +256-block travel.
- Hello/tickets: `connector/README.md`; advertised pulls only. Command Deck: `examples/aide-command-deck/README.md`, single craftmax frontend/thread; local admission is not completion. Duplex VAD cancels speech only, never jobs; Realtime has no action tools.

Read applicable sections before changing a subsystem. All detailed invariants remain active, relocated without edits to [project reference](../../docs/runbooks/role-note-reference/project.md). Its links are repository-root-relative. Existing required continuity: `docs/runbooks/build-quality-note-continuity.md#project-relocated-2026-12-11`.

- Connector/tickets/runtime: `connector/README.md`, `connector/runtime/README.md`; Deck/voice/FSF: `examples/aide-command-deck/README.md`.
- Build/preflight/recovery/remaining: `minds/core/build.README.md`, `minds/core/{build-resume,remaining-resume}.README.md`; creative drafts: `minds/design/README.md`.
- Text/product readiness: `minds/reply-filter/README.md`, `evals/replies/STORY-MAP.md`; memory/custody: `minds/memory/README.md`, `minds/memory/custody.README.md`.
- Native clients: `client-adapter/README.md`, `docs/evidence/client-adapter/`; Fabric: `demo/fabric-server.md`; evidence/replay: `evals/replay/README.md`.

## Suggested commands

`repopt doctor . --run-probes --quiz`; `bash scripts/check.sh fast` (always offline); full/physical scope: `evals/gate/README.md`. Install dependencies as in `.github/workflows/repopt.yml`. Do not add session history here; keep summaries small and put subsystem details in linked references.
