# CraftMax workers

- Slow: native-planner-prompt.mjs caps messages+wire schema <48KB; static catalog/system, availability/user. Local-index recall avoids guest I/O; changed samples commit, newer unchanged refresh after 2s. native-planner-latency.test.mjs≠live 5x.
# CraftMax worker notes

- `native-build-order.mjs`: creative-only, pre-admission; retain barriers. `native-build-order*.test.mjs`; target-centre distance≠physical proof.

- Slow: native-planner-prompt.mjs <48KB; catalog/system, availability/user. Local recall; changed samples commit, unchanged refresh2s; tests≠live5x.

- Factory: smoke≠Paper; rejection≠failure; verifier facts≠summary (`receipt_completion.rs`).

- Pip: docs/skills/pip-curriculum/.
- Build: batches32; fill≤2 writes/tick.
- Coach: `docs/skills/pip-coach/SKILL.md`.
- Rack: pinned header+tabs; pref≠jobs (`ui-panels.test.mjs`). S8/observer select each parent tab before its fields/disclosures; completed-goal assertions use Prompts (header is active-only). Memory coglet inspection selects Memory, so browser loops must reselect Bus per click.
- Rack: localStorage, never jobs (`ui-panels.test.mjs`).
- Uncertain adapter receipt → Slow mc.query; discard batch, no replay. Face: one bubble; capped full text + exact shown_text, no full-reply badge.
- `paper-soak.yml`: non-blocking; own exact-SHA baseline.

- Coworld: durable inbox byte cursor, no cap raises/rewrites. Real Wasm/reopen: `coworld-native.test.mjs`; offline16≠native.

- Required: [relocated worker notes](../../docs/runbooks/pr86-relocated-worker-notes.md), all active.
- `demo/story-shards.mjs`: all IDs; reuse needs exact SHA.

- Coworld: durable inbox byte cursor, no cap raises/rewrites. Real Wasm/reopen: `coworld-native.test.mjs`; offline16≠native.

- Required: [relocated worker notes](../../docs/runbooks/pr86-relocated-worker-notes.md), all active.
- Required: [active notes](../../docs/runbooks/pr86-relocated-worker-notes.md).
# Worker notes


- Required: [active preamble](../../docs/runbooks/pr86-successor-worker-preamble.md).
## Required invariants

- Boundaries: `project.md`; acceptance: `judge.md`; setup/resume/unknown-write reconciliation: `session-gotchas.md`. Never reconstruct tapes, repair recordings or count `notRun` as passing.
- Protocol changes update schemas/examples/codes together in `spec/v0.1/`. Credentials stay out of argv/logs/Git (`docs/adr/001-connector-security.md`). Trusted textSafety and final owner/session/body/epoch admission remain mandatory, including after reentrant callbacks.
- Never retry uncertain POSTs, transfers or text. Stop/custody loss fences producers before replacement; retain uncertainty and durable IDs until fresh-state reconciliation. Owner-offline stops every family; explicit resume required.
- Model behavior fixes belong in traces/prompts/schemas/grounding/evals, not regex routers or weakened safety. Source ratchet: <=1000 physical lines, <=500 in minds; existing ceilings shrink only.
- Paper/native claims require actual owned physical execution. Node, mock, replay, smoke and admission ACKs are not world completion or acoustic evidence. Preserve failed prefixes, exact IDs and both replay classes.

## Task-local references

All detailed instructions remain active in the verbatim [worker reference](../../docs/runbooks/role-note-reference/worker.md); paths there are repository-root-relative unless a subsystem context is named. Read relevant sections before changes, plus required `docs/worker-fixture-notes.md`, `docs/runbooks/build-quality-recovery-notes.md` and `docs/runbooks/build-quality-note-continuity.md`.

- Paper/setup/transport: `AGENTS.md`, `demo/close-diagnostic.md`; native clients: `client-adapter/README.md`; text: `minds/replies/`, `minds/reply-filter/README.md`.
- Build/crafting/clear: `minds/core/build.README.md`, `minds/crafting/{README,furnace.README}.md`, `connector/area-clear.README.md`.
- Deck/native/voice: `examples/flightdeck/README.md`, `examples/macos-ptt/README.md`; replay/product: `evals/replay/README.md`, `evals/replies/story-map.json`.

Pip curriculum gaze pads accept a point, episode-ID/default map, or synchronous
function; use separate clear build pads for sequential objects. See
`docs/skills/pip-curriculum/SKILL.md`; regression: `node --test scripts/pip-curriculum/test/*.test.mjs`.
## Face/voice recovery

Required invariant: Face reply waits (including startup) are bounded and fail open to the original Concierge Slow handoff; never retry uncertain speech. Stop aborts pending Face/pacing waits before guest cancellation. PCM admission has a separate deadline so a hung admit cannot retain its busy lock. Offline HTTP regression: `node --test examples/flightdeck/test/post-stop-chat.test.mjs`; this is injected transport proof, not Paper/live-model proof.

## Suggested commands

Install driver normally (SDK prepare required), minds and evals per `.github/workflows/repopt.yml`; connector for connector tests. Node22+ (image/AIDE paths may require Node24). Set `CRAFTMAX_GATE_BASE` to exact base SHA.

`repopt doctor . --run-probes --quiz`; `bash scripts/check.sh fast`; `npm --prefix driver test`; `npm --prefix connector test`; `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test`. Physical scope: `evals/gate/README.md`; never weaken consent/claim/watchdog gates.

Merge-group physical gates retain full story scope and consume `complete-story-baseline`; `changes.full_suite` must therefore be true for every merge group, even when its file diff does not touch the shard scheduler. PR smoke selection remains unchanged. Guard: `node --test evals/test/merge-group-story-baseline.test.mjs`.