---
status: in-progress
priority: high
created: 2026-12-06
source: docs/specs/active/2026-12-06-cogent-skill-synthesis-loop.md
---

# Cogent skill synthesis, capability-gap ticketing & end-to-end demo

- **Subsystem:** skills (`skills/cogent/`), connector, examples
- **Active spec:** [2026-12-06-cogent-skill-synthesis-loop.md](../specs/active/2026-12-06-cogent-skill-synthesis-loop.md)
- **Depends on:** AIDE 2 connector, Wave 2 optional body ops and the Wave 1/2 skill pack; [consolidation S1](../specs/active/2026-12-09-minecraft-consolidation.md#5-decomposition-slices) moves the pack into this repository.

## Problem / Motivation

Close the loop from a player request to existing skill execution, verified synthesis or a deduplicated capability-gap ticket. CraftMax owns the full Minecraft workflow; `examples/cogent-e2e/` must run from this checkout alone. This idea and its active spec absorb the former Minecraft skill-synthesis factory-loop records from `softmax-universe/coglet` (source commit and retirement tracked in the spec), rather than maintaining a parallel design.

## Proposed Design

- **CG-1 — Classify and synthesize:** `skills/cogent/gap-classifier.mjs` distinguishes `matched`, `missing_skill` and `missing_capability`. `synthesizer.mjs` + `skill-sandbox.mjs` validate pure `(obs, mem) => act` skills before bounded offline simulation (200 ticks, two attempts); `library.mjs` hot-loads only verified candidates. Default storage is `~/.local/share/craftmax/skills/cogent/`.
- **CM-1 / CG-2 — Refresh and ticket:** `connector/aide2.mjs` refreshes changed capability catalogs without churn. `skills/cogent/policy.mjs` uses the single `connector/ticket-sink.mjs` (file/webhook/GitHub), preserves `craftmax:gap:<normalized_op_or_slug>` dedupe, replies with the ticket ID/URL and resolves pending tickets with an in-world notification when missing operations arrive. Failed synthesis also files through that sink.
- **CM-2 — Demonstrate:** `examples/cogent-e2e/` imports `skills/cogent/` by repository-relative paths and demonstrates all three paths in offline CI and separately on live Paper 1.21.8.

## What Not to Take / Non-Goals

No unverified JS execution, embedded inference, model/provider selection, duplicate ticket filer, copied wire schemas, Minecraft workflow in the generic harness, or partner-interface changes. Skills retain live capability checks, pre-dispatch checkpoints and no uncertain-act replay. Tests use recorded/fixture replies; offline proof is not physical or live-model proof.

## Acceptance Criteria

- [ ] `node --test skills/cogent/tests/*.test.mjs` proves classifier paths, sandbox rejection before simulation, bounded synthesis, verified hot-load/run, deduplicated ticket replies and capability-refresh notification.
- [ ] `npm --prefix connector test` proves capability refresh/dedupe and all three shared ticket sink modes.
- [ ] `node --test examples/cogent-e2e/demo.test.mjs` and `node examples/cogent-e2e/run.mjs --offline --out "$(mktemp -d)/run"` prove all three paths without another checkout or API keys.
- [ ] The separately configured live Paper demo proves actual execution, hot-loaded skill effects and ticket/refresh behavior; retain real receipts, not an offline substitute.

The active spec is the single source for interfaces, exact setup commands and decomposition. This documentation consolidation does not mark implementation acceptance complete.

## Evidence & Outcome

Reconciled 2026-12-16 against main `c3289483c`; `node --test skills/cogent/tests/synthesis.test.mjs` passes (43 tests). Offline proof only; no live-Paper or live-model claim, cost unknown.

- **CG-1** shipped: `skills/cogent/{gap-classifier,synthesizer,skill-sandbox,library,simulation}.mjs` and `skills/cogent/tests/synthesis.test.mjs` (pack import PR #159; classifier fix PR #214).
- **CM-1** partly shipped: shared file/webhook/GitHub sink `connector/ticket-sink.mjs` with `connector/test/ticket-sink.test.mjs` and `gap-ticket.test.mjs` (PR #37, dedupe hardening in `6b7a741a9`). The AIDE 2 hello-catalog refresh in `connector/aide2.mjs` was removed by PR #354; only ticket refresh (`refreshFactoryTickets`) survives.
- **CG-2** shipped: `skills/cogent/policy.mjs` uses the shared sink with `craftmax:gap:` dedupe, pending-ticket resolution and durable Factory tickets (PR #268; `skills/cogent/tests/factory-policy.test.mjs`).
- **CM-2** rejected as obsolete: `examples/cogent-e2e/` was removed by PR #354, so the three-path demo and live Paper proof no longer exist; `.github/workflows/cogent-e2e.yml` now runs only `skills/cogent/tests` and `npm --prefix connector test`.
- **Residual:** rewrite the active spec's acceptance (sections 2.4, 2.5, 3) for the surviving pack/sink contract, then close it out.
