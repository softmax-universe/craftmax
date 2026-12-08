---
status: shipped
priority: high
created: 2026-12-07
source: monofuel/wayfolk@0db23d9 (native/upkeep/, docs/model-routing-and-traces.md)
---

# Zero-LLM background homestead upkeep with modest stock ceilings

- **Subsystem:** minds
- **Depends on:** `away-mode.md` (#57, shipped), `wayfolk-storage-reservations-and-capacity.md` (shipped)

## Problem / Motivation

Running LLM calls for routine plot maintenance (harvesting mature crops, keeping modest wood/tool stocks topped up, repairing road gaps) wastes tokens, increases latency, and introduces unnecessary model drift. Wayfolk's `native/upkeep/` drives background homestead chores deterministically from world/container observations with **zero model calls**, stopping automatically once modest stock ceilings are met so helpers never stockpile endlessly.

## Proposed Design

1. **Deterministic upkeep scheduler (`minds/away/` & `minds/core/`):**
   - Opt-in standing-chore policy for idle helpers inside the owner's claim (`away-mode` or explicit owner toggle).
   - Evaluates observed plot state (`mc.state.near`/`scan`, observed chest stock index) and selects at most one bounded upkeep chore per cycle—zero LLM completions.
2. **Modest stock ceilings & non-destructive bounds:**
   - Configurable per-item ceilings (e.g., max 64 wheat, 64 logs, 2 backup tools) so chores automatically go idle once stock is sufficient instead of stripping the plot or filling every chest.
   - Supported initial chores: harvest ripe crops + replant, gather modest wood stock when below ceiling, and collect stray drops inside claim.
3. **Strict preemption:**
   - Any explicit owner instruction, pause, stop, or `owner_away=off` preempts upkeep immediately on the standard stop barrier.

## What Not to Take / Non-Goals

No autonomous expansion outside the claim, unbounded stockpiling, new item-transfer authority, or LLM fallback; existing claim, storage-custody, and away-mode gates remain mandatory.

## Acceptance Criteria

- [x] Pure-step unit tests in `minds/test/upkeep.test.js` prove ripe-crop / below-ceiling selection, zero model-port calls, stock-ceiling idling and claim bounds.
- [x] Preemption tests prove owner command, pause, stop and `owner_away=off` discard old work, wait for Stop and retain carried-item observations.
- [x] `npm --prefix minds test` and `bash scripts/check.sh fast` pass.

## Shipped scope

Opt-in reference scheduler in `minds/away/upkeep.js`, pure selector/executor in
`minds/core/upkeep.js`. See [host contract](../../minds/away/upkeep.README.md).
One stationary chore per fresh coherent observation: optional ripe-crop harvest
with replant, one nearby owner-designated loose log, or claim-only stray pickup.
Gross loot headroom, complete untargeted candidate sets, aggregate 64-log / 2-tool
caps and lower-only per-item ceilings prevent stockpiling. Unknown/modded loot
profiles fail closed. Fresh full-stock reconciliation follows correlated receipts.

This ships the deterministic reference seam, not a production scheduler, raw-wire
observation producer, durable restart host, whole-tree forestry or new storage
authority. Trusted host admission/serialization and existing adapter gates remain
mandatory. Offline tests are not Paper execution or production-custody proof.
