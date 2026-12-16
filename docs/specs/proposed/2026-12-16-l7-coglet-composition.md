---
status: proposed
priority: high
created: 2026-12-16
source: https://github.com/softmax-universe/craftmax/issues/745
---

# Restore L7 through the existing Coglet execution path

## 1. Problem

Flightdeck's retired JS API returned overview/trace/chat. Its replacement proxies
only daemon health/stream/command. The daemon admits `user.request` into the native
product guest but does not consume the committed model/effect journals. Returning
an overview object cannot restore autonomous execution. This plan preserves the
L7 populated-clear-level acceptance; transport refusal is not a fix.

Evidence at CraftMax c21a9d023827807d00d74881e1fe73b051a288e2:
`examples/coglet-companion/src/daemon.rs:259-296,378-381` admits explicit commands;
`src/guests.rs:213-227` returns a committed journal; `src/fabric.rs:61-65,102-105`
discards hello state and broadcasts notifications without product ingestion.
Coglet main 88e0f67e53aac9be1052a8646f0fe3a5ed2b0222 already provides a committed
outbox driver (`coglet-llm/src/driver.rs`, `Gateway::bind_step`/`pump`) and managed
surface dispatch. Reuse these, not a new JS scheduler or a homegrown send ledger.

## 2. Black-Box

Required invariant: a command admitted for one authenticated selected helper and
server session produces native committed model requests, adapter actions and
terminal receipts, then a committed product reply and idle state. Independent
world observation must prove the clearing task. Disconnect/Stop/session change
must prevent later dispatch; an uncertain call is never resent.

Suggested mechanism:

- Keep Flightdeck a transport/UI client. Expose native read projections and admit
  commands only through the daemon's typed command boundary.
- Adapt the curriculum transport to health/stream/command plus a native snapshot
  and trace projection. Do not reintroduce legacy JS endpoint implementations.
- Snapshot reports actual connection/session/helper/current body observation,
  committed turn status and replies. Unknown or missing fields remain unknown;
  missing helper/session is not idle readiness. Trace has monotonic sequence IDs,
  explicit retention gaps, request identity and adapter-origin receipts.
- Chat admission ACK is not a reply or world success. Trace projection is not
  dispatch authority. Neither a fake overview nor an error rename qualifies L7.

## 3. Executable

Before coding, independently review the composition mapping in section 4. In
particular, prove that the selected Coglet API accepts this product's journal and
routes its reply into the guest's actual `model.result` subscription. A public
`Gateway::pump` primitive alone does not establish this compatibility.

Permanent regression tests must include:

1. A real native guest commit followed by the existing Coglet gateway's durable
   request binding, one provider call, committed model result, one surface action,
   adapter terminal receipt, committed product completion, and snapshot/trace.
   A deterministic test provider/loopback Fabric isolates orchestration; label
   this as native integration, never live-model/world acceptance.
2. Stop during a blocked provider/action; no subsequent dispatch after Stop.
   Receipt/uncertainty history remains visible. No automatic reconnect replay.
3. Disconnect and helper/session replacement between commit and dispatch; stale
   work is fenced. An ambiguous provider or adapter send is not retried on reopen.
4. Trace gap/rollback is rejected by the curriculum observer; committed reply and
   idle cannot substitute for missing action/receipt or binding evidence.
5. Existing daemon UI/CLI tests stay green; growth ratchet stays shrink-only.

Required live acceptance: launch owned headless Fabric 26.4 populated world and
Flightdeck, run the affected L7 episode with a real supported inference route,
retain the failed prefix and final observer scorecard/Flightdeck trace, and obtain
independent world/block verification. Report model/world evidence separately from
loopback tests. Run `node bin/run-curriculum.mjs --suite populated-terrain` using
the train repository's supported transport (the product-local historical runner
still names removed endpoints). Do not modify success gates to accommodate a
missing runtime.

Exact-head local subsystem tests, repository policy/doctor, required PR and
merge-group CI, independent cold code review, then merge are required before
closing #745 or completing the owner card.

## 4. Subsystem

Required ownership boundaries:

- Coglet owns generic committed journal consumption, provider authorization and
  at-most-once dispatch/reply delivery, managed surface lifecycle and recovery.
  Reuse its existing gateway, receiver and surface contracts. If their composition
  is missing, add the minimum generic composition upstream with real tests; do
  not implement equivalent scheduling in CraftMax.
- CraftMax owns Fabric hello/state/helper selection, translating the authenticated
  adapter binding into the existing surface contract, Minecraft product event
  mapping, and read-only UI/curriculum projections. Adapter final admission retains
  owner/claim/material/text safety and Stop authority.
- The owner thread remains the sole native-engine writer. Blocking provider and
  adapter I/O must not prevent Stop from fencing new work. Reuse existing Coglet
  cancellation/dispatch controls and the daemon's priority Fabric stop channel;
  do not add a new lifecycle/security subsystem.
- A gateway reply is not automatically a `model.result`. Specify and test the
  actual committed-request/guest-reply conversion, exact IDs, provenance and
  current authorization through the supported receiver path before dispatch.
- Managed receiver actions are not guest ABI emissions. Select the existing
  guest-emission surface dispatch path for guest actions; do not call private
  `next_receiver_action` or fabricate receiver messages to bypass its contract.
- Keep the existing route/model policy. No newly paid route or credential delivery
  to Actions/third parties. Reuse approved local inference configuration.

Implementation mapping to validate in review:

1. Inspect the product request/action schemas and upstream runtime driver APIs;
   select their supported composition without changing frozen wire/ABI contracts.
2. Bind the full committed journal (not the daemon's truncated JSON wrapper) with
   `Gateway::bind_step(StepTarget, record, receiver)`. The gateway already retains
   immutable `driver_bindings` with request `id`, router, target, trace and step
   (`coglet-llm/src/driver.rs:134-145,174-179`). Preserve the request's distinct
   `id` and turn `correlation_id`; `Gateway::reconcile` requires reply `request_id`
   equal the request `id` (`lib.rs:431-434`), while the enclosing `llm.reply` event
   retains the turn correlation (`delivery.rs:73-77`). Do not substitute the turn
   ID for the model request ID. Use its ordinary durable receiver to retain the
   exact inbox line before confirmation, not a fabricated index or extra ledger.
   Pump through the existing gateway receiver/provider interface. The product
   bridge must map the retained `llm.reply` to `model.result`: same correlation,
   payload `request_id` unchanged; successful provider output text becomes
   `decision_json`; failure preserves error and retryable fields. Resolve success
   text from the selected provider's actual structured output, never serialize
   arbitrary telemetry as a planning decision. Before implementing this bridge,
   identify whether the current product RuntimeService can durably receive the
   original `llm.reply` and execute the mapped event without a second inbox. If
   not, add only the generic receiver composition in Coglet, with a real replay
   regression. No current public API compatibility is claimed by this proposal.
3. Dispatch committed `minecraft.act` via existing runtime surface machinery and
   the thin Fabric mapping, preserving the actual action and receipt IDs. Feed
   terminal receipts back to the product; emit replies only from committed output.
4. Project the above native state and evidence. The curriculum observer consumes
   these facts and submits commands, never schedules runtime work itself.

If any step needs a frozen protocol change, a parallel scheduler, or more than
one chained prerequisite, stop with the exact API/schema conflict for an explicit
architectural ruling. This proposal does not authorize those expansions.

## 5. Decomposition

One owner card (`t_03ed20539f3c4200`) owns implementation, tests, live acceptance,
independent reviews, CI and landing. No review/qualification/prerequisite cards.

Suggested implementation sequence, not separate approval chains:

| Slice | Repository | Deliverable | Required evidence |
| --- | --- | --- | --- |
| Existing-runtime composition, only if needed | Coglet | Small generic composition using current driver/receiver/surface APIs | Native integration and Stop/uncertainty regressions; reviewed green merged upstream SHA |
| Thin Minecraft binding and observation | CraftMax | Pin green upstream revision only if changed; authenticated Fabric binding, product event mapping, native projection; curriculum transport compatibility | Regression red before fix / green after; live L7; independent review; exact-head CI and merge |

Two repositories are justified only by the existing engine/target ownership
boundary, not ceremony. Prefer no upstream change if current public APIs already
compose correctly. The plan is not a completion artifact for the bug: keep the
card unresolved until actual execution and landing are verified.
