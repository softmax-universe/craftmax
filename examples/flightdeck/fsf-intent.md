# FSF IntentReport projection (serial integration slice)

`createFsfIntentProjection` in `fsf-intent.mjs` is an opt-in, read-only native
mission-to-Deck boundary. It consumes host-authenticated `face.focus` and FSF-3
`intent.report` events and returns the native `face.deck` inspector shape from
`snapshot()`. It does not install/execute Fast, Slow or Face, publish native
capabilities, serve the Deck, or change `run.mjs`..

## Required invariants

- Pin distinct `routerSource` and `missionSource` for one runtime lifetime. The
  trusted embedding authenticates event sources and current grants; strings in
  untrusted JSON are not authentication. Call `close()` on runtime, owner/body,
  transport or grant custody loss, before disclosing another snapshot. Close
  clears the view and permanently refuses late events. A new binding needs a
  new authenticated source/runtime epoch and explicit fresh mission reconciliation;
  it must not replay old reports to reconstruct execution authority.
- Only an explicit router `face.focus {mission,intent,audience:'user'}` selects
  the displayed mission. No regex chooses a mission from owner text, report
  prose or background Factory updates. The pinned focus label, not raw report
  intent, reaches the surface. Display-only prose validation rejects internal
  operation/path labels; unsafe progress labels receive natural fallbacks.
- A matching Slow report carries `{mission,intent,status,progress,question?}`;
  progress is `{done,total,unit,phase}`. Accepted statuses are native `working`,
  `needs_help`, `done`, `failed`. Safe nonnegative integer counters only, with
  `done <= total`; unknown/zero total is not a percentage. This is the FSF-3
  application-local report, NOT the ADR-0051 Work result `intent.report` schema.
- Sequences are independent and increasing per pinned source; duplicates/stale
  events never update the view. Invalid payloads on those streams consume their
  sequence too. A focus switch clears prior counters; retired mission IDs never
  return. The lifetime ledger retains 128 mission IDs. An otherwise valid fresh
  focus at capacity clears the display and leaves all retired IDs fenced.
- `done`/`failed` mission reports are terminal: further updates/refocus refuse.
  Create a genuinely new mission to do new work. `needs_help` may reconcile to
  `working`; that status alone is not proof of a live physical task/run.
- This module never calls `task_update`, writes a task store, creates tasks/runs,
  dispatches body actions or emits chat/voice. Snapshots have no v4 `tasks` or
  `builder` projection. Fast `ready` is only a routing summary; Slow `working`
  describes the authenticated mission report, not a builder-running assertion.
  Factory remains `idle` here because this slice accepts no Factory task/run
  evidence. Future integration must reject terminal task updates (or create new
  tasks), and must require an active non-terminal task/run before claiming a
  running builder. Factory still gets no body API or live-world mutation path.
- `snapshot()` returns detached data. The embedding must render it as text/data,
  never HTML, commands or a new effects API. Do not feed it into the legacy
  task-oriented renderer or treat it as native Face execution proof.

## Suggested embedding

    const projection = createFsfIntentProjection({routerSource, missionSource});
    // After the native host has authenticated and authorized an event:
    projection.accept(event);
    nativeDeckView = projection.focused ? projection.snapshot() : null;
    // On custody loss / teardown, fence disclosure first:
    projection.close();
    nativeDeckView = projection.snapshot();

`nativeDeckView` is illustrative host-owned state, not an installed runtime or
Deck endpoint. Authentication, scheduling, durable delivery/reconciliation and
native Face output wiring remain with the parent integration.

Current companion pin: `85a5cd40da47b56f834bdf6723f4f402579db7b2`.
Schema reference inspected: `softmax-universe/coglet` commit
`85a5cd40da47b56f834bdf6723f4f402579db7b2`,
`coglets/fast-loop-work/src/mission.rs` (`IntentReport`) and
`coglets/face/src/projection.rs` (`Focus`, `IntentReport`, native Deck shape).
The implementation is a conservative subset: JS-unsafe u64 counters refuse,
terminal missions cannot reopen, no unsolicited chat/voice or Factory activity.

## Verification and remaining gaps

    node --test examples/flightdeck/test/fsf-intent.test.mjs
    node --test examples/flightdeck/test/fsf-*.test.mjs

The focused pure-Node suite runs under two seconds, with no model/network/Paper.
It verifies shape, identity/sequence/mission fences, terminal rejection/new
missions, bounded retention, detached snapshots, custody close and no invented
builder/Factory execution. Existing Command Deck CI's test glob includes it.
This does not prove native guest execution, sub-50ms reflexes or physical progress.

Parent still owns native runtime/Face embedding and launcher cutover, planning
and scheduling, body/owner/Stop reconciliation, Factory tested-patch-only
integration (never live-world mutations), and full native/Paper E2E acceptance.
The landed ingress and receipt-gated body bridge remain unchanged.