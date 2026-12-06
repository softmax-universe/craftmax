---
status: shipped
priority: medium
issue: 30
source: docs/roadmap.md (M1); docs/launch.md
created: 2026-12-04
---

# Add the owner-away setting to the wire and enforce it in the reference adapter

- **Tracking issue:** [#30](https://github.com/softmax-universe/craftmax/issues/30)
- **Milestone:** M1, Complete contract and rig ([roadmap](../roadmap.md))
- **Subsystem:** spec, adapter, driver
- **Depends on:** [container-ops](container-ops.md)
- **Stories:** US-OWN-16, US-OWN-17 ([stories](../stories.md))
- **Tests it must make pass:** `T-CONF-away` ([tests](../tests.md))

## Problem / Motivation

Whether a helper keeps working after its owner logs off is the owner's option, enforced by the server operator. The wire has no field for it and the reference adapter stops nothing when the owner leaves.

## Proposed Design

- `body.appeared` and `mc.state.owner` carry `online` and `away_work: on|off`.
- Off: when the owner leaves, the adapter cancels the task (`cancelled` / `owner_away`) and rejects tasks with `owner_away` until they return.
- On: tasks continue inside the claim, up to a configurable cap of minutes and actions; `mc.reply` and `menu.open` are `rejected` / `no_owner_online`; when the cap is reached tasks are `rejected` / `away_cap`.
- Reference adapter keeps offline helper chunks loaded only while `away_work` is on and under the cap (including a final admitted task). `/helper away on|off` persists only the caller's setting; default off.
- Reference placeholders are 15 minutes / 100 admitted wire actions per helper episode. In-flight work counts at logout; queries and rule-refused attempts count conservatively; busy/unsupported/private-delivery refusals, Stop and ID replays do not. Owner return alone refills the budget. See [wire accounting and recovery](../demo/wire.md#owner-away-work).
- A retained real owner Player is only a protection-event actor, never presence/chat/UI authority. Restart or cross-server recovery without that actor fails closed until the owner joins. Unloaded helpers retain identity and remain addressable by safety commands. This is not server policy, job resumption (#56), or return-summary logic (#57).

## What Not to Take / Non-Goals

- Deciding the server operator's cap or cost; both are open points.

## Evidence & Outcome

`demo/server.sh up; eval "$(demo/server.sh env)"; npm --prefix driver run conformance -- --suite away` passes **11 tests / 11 pass / 0 failures/cancelled/skips** (112040.649848 ms on the owned loopback fixture). The suite temporarily applies 6-second / 3-action caps and restores caller configuration. This command proves every box below:

- Off: a genuinely running stone dig cancels once at observed logout; independent player packets and RCON show the stone/empty hand unchanged after a one-second offline hold and return. A fresh offline dig is refused. Cancelled work never restarts itself.
- On: three confirmed dirt breaks agree with observer equipment, blocks and wire receipts; replay does not spend budget; action four is `away_cap`. New audit rows show action three's single `done/broken` terminal before the cap refusal. Elapsed expiry cancels a running dig, and a real slow inventory callback cannot transfer past the cap.
- Returning during a live on-mode dig preserves that task and one successful receipt. Offline reply/menu, foreign target and roam-margin gates, reconnect without refill, real owner-attributed protection denial, shared-ticket retention, actual entity-chunk unload/reload with stable UUID, persisted kill/release by name/ID, and fail-closed server restart also pass.

`npm --prefix driver test`: **702/702 pass**. `export JAVA_HOME="$(demo/jdk.sh home)"; (cd adapter && ./gradlew --no-daemon jar test check)`: **BUILD SUCCESSFUL**, XML **430 tests / 0 failures/errors/skips**, including 12 away-policy regressions and the platform-import fence. `npm --prefix connector test`: **58/58 pass**. `PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes --quiz`: **PASS — 95 checks**.

Negative control: removing the TaskRunner callback-policy fence makes **3 of 12** away regressions fail; restoring it passes all 12. The final real-unload check waits for entity-section unload (not just vanilla's earlier loaded-status transition) and treats wire positions as block cells, including centered half-block coordinates. Full job resumption and return summaries remain #56/#57.

## Acceptance Criteria

- [x] `--suite away` passes for both settings, including the owner returning mid-task.
- [x] With the setting off, no block changes after the owner's disconnect is observed.
- [x] With the setting on, the cap stops work and the action log shows the last accepted action before it.
