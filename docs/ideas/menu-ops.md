---
status: shipped
priority: high
issue: 27
source: docs/roadmap.md (M1); docs/launch.md
created: 2026-12-04
---

# Add the job menu (menu.open, menu.chosen) to the spec, reference adapter and suite

- **Tracking issue:** [#27](https://github.com/softmax-universe/craftmax/issues/27)
- **Milestone:** M1, Complete contract and rig ([roadmap](../roadmap.md))
- **Subsystem:** spec, adapter, driver
- **Depends on:** [align-wire-names](align-wire-names.md)
- **Stories:** US-OWN-08 ([stories](../stories.md))
- **Tests it must make pass:** `T-CONF-menu` ([tests](../tests.md))

## Problem / Motivation

Clicking a helper should open a vanilla chest menu of jobs. `menu.open` and `menu.chosen` are in interface.md's table with no arguments, limits or behaviour defined.

## Proposed Design

- `menu.open {body, title, items:[{slot, icon, label, job, params}]}` shows a chest menu to the owner only; at most 27 slots; labels from Softmax go through moderation like any other line.
- `menu.chosen {player, data_class, body, job, params}` when the owner clicks an item; closing the menu sends nothing.
- The adapter owns a fixed **Stop** item in every menu and handles it itself.
- Reference adapter implementation with a Bukkit inventory view; the owner client clicks slots in tests.

## What Not to Take / Non-Goals

- Custom GUIs, resource packs, anvils or sign input.
- Menus for anyone but the owner.

## Acceptance Criteria

- [x] `--suite menu` passes: open, choose, close, a second open replaces the first, a stranger can't open it.
- [x] A label that fails moderation is replaced or the menu is refused with `moderation_dropped`.
- [x] Stop in the menu cancels the running task with the runtime disconnected.

## Evidence & Outcome

- `npm --prefix driver test`: 273 tests, 273 pass, 0 fail; schemas and valid/invalid examples also run under Java.
- `export JAVA_HOME="$(demo/jdk.sh home)"; (cd adapter && ./gradlew --no-daemon test jar)`: BUILD SUCCESSFUL; 290 tests, 0 failures/errors/skips, including `coreHasNoBukkit`.
- `demo/server.sh up`; `eval "$(demo/server.sh env)"; npm --prefix driver run conformance -- --suite menu`: 11 tests, 11 pass, 0 fail/skipped. Open/choose/close/replacement, owner isolation and window spoofing, atomic moderation, bounds, Stop and lifecycle/region fences use actual player packets with wire/client/operator checks.
- `npm --prefix driver run conformance -- --config conformance/config.demo.json` on a clean disposable world: 111 tests, 111 pass, 0 fail/cancelled/skipped across twelve suites. A previous reused-world run timed out in inherited container tests because this menu test had left the selection stick in hand; the menu region test now removes its stick, and the clean full run passes. No inherited fixture assertion was weakened.
- `PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes`: PASS — 93 checks passed.
- Stop cancels an active task locally within 1 s and emits no chosen event. The disconnected variant verifies its local acknowledgement, inert job clicks, no replay and stationary body. Existing socket-loss safety already cancels running tasks as `disconnected`; it is deliberately not weakened to leave a task running for offline Stop.
- Review repair: the cold reviewer reproduced raw numeric `1e309` becoming the string `"Infinity"`. Numeric params now have an explicit ±9007199254740991 bound, and the wire rejects non-finite parsed numbers before Jackson can serialize them as strings. The Java example loader preserves decimal tokens instead of changing example types. Updated driver tests pass 294/294, Java 294/294 (including a direct codec numeric-type roundtrip), and the expanded real menu suite passes 12/12 (raw overflow/negative overflow/above-bound refusals and finite boundary/fractional roundtrip). Pre-repair full suite111/111 remains historical; hosted CI must rerun the expanded set.
- The 27-slot chest reserves slot 26 for Stop, leaving at most 26 unique job slots. Params are explicitly bounded flat scalar objects; job execution remains #59, not claimed here.
