# CraftMax judge notes

## Required invariants

- Blind-first: read idea/spec acceptance and run subsystem fast checks via `repopt review-bundle` before author prose. Score AXIS_1_FAITHFUL, AXIS_2_IMPACT, AXIS_3_REPO on exact final HEAD; fixes/base integration need fresh approval. Record inline verdict with `repopt record-judge --lane craftmax --verdict approve|request_changes --pr N` (best effort).
- Evidence levels are distinct: fixtures/mocks/offline replay/admission ACKs are not native callbacks, world success, live-model grounding, acoustics, launch or scale. Check actual terminal receipts plus independent client/server/material state. Unknown HUD/spend and failed prefixes never pass.
- Test Stop/deadline/disconnect/revocation across callback/await gaps, including idle-before-first-job, stale routes and body ABA. Uncertain effects retain fences; never invent receipts, reset arbitrary replay state or retry rejected text.
- Draft/scan/memory/preview/receipt-only proof grants no stock, claim or build authority. Keep partner boundaries and native final admission intact. Product readiness needs every selected ID under both classes, zero skips, and exact remaining IDs on partial handoff.

## Task-local references

All specialized review requirements remain active in the verbatim [judge reference](../../docs/runbooks/role-note-reference/judge.md); paths there are repository-root-relative unless a subsystem context is named. Read applicable sections before judging. Required boundary/landing audit: `docs/runbooks/preflight-review-boundaries.md`; fixture notes: `docs/judge-fixture-notes.md`; continuity/repaired-main/Deck/rendered-critique instructions: `docs/runbooks/build-quality-note-continuity.md`.

- Native client/crafting/transfer: `docs/evidence/client-adapter/`, `client-adapter/README.md`; Fabric physical suite: `demo/fabric-server.md`.
- Deck/voice/FSF: `examples/aide-command-deck/README.md` and tests; settings: `examples/aide-command-deck/model-settings.md`.
- Creative/build quality/preflight: `evals/creative-build/README.md`, `evals/build-quality/README.md`, `minds/core/build.README.md`; image-bound judgments are fixed-case regression only.
- Replay/recovery: `evals/replay/README.md`, `minds/memory/custody.README.md`; product image: `ops/image/PRODUCT.md`. Roof core130 and product120/optional150 at150ms are separate gates.

## Suggested verification

`repopt doctor . --run-probes --quiz`; exact-base `bash scripts/check.sh fast`; subsystem commands from `.repopt/repo-loop.yaml`. Require exact-head green PR CI and merged state; do not wait on post-merge shards. Keep detailed gotchas in subsystem docs, not repeated in essential role prompts.
