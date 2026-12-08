---
status: proposed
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

- [ ] Pure-step unit tests in `minds/test/` prove upkeep selects ripe-crop / below-ceiling chores with zero model-port calls, stops cleanly when stock reaches ceiling, and never runs outside claim bounds.
- [ ] Preemption tests prove an incoming owner command or `owner_away=off` cancels upkeep cleanly without losing carried items.
- [ ] `npm --prefix minds test` and `bash scripts/check.sh fast` pass.
