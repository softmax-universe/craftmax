# Runtime and adapter worker details

## JSON retries and optional trace sinks

- Minecraft Decision JSON syntax corrections have a separate two-retry guest budget (`tests/json_retries.rs`); semantic rejections retain their own cap. Companion normalizes valid fences and retries only a received malformed planner/concierge response once, with cancellation checks and a separate gateway ledger; uncertain sends are never replayed.
- Optional SDK/standalone trace sinks latch disabled after any recording failure and emit one fixed `trace_unavailable`/`incomplete` diagnostic, never a filesystem error or payload. Do not reuse that process for evidence qualification: a missing/partial trace remains incomplete. Offline fault matrix: `node --test --test-name-pattern='^optional trace' sdk/js/test/client.test.mjs`; trace copies must remain identical. The one-shot diagnostic retains a stderr error listener before write: stream EPIPE can arrive asynchronously and escape try/catch. Subprocess tests cover deferred Writable errors and a real closed stderr pipe. Pacer test clocks must advance from `pacer.now()`, not an absolute 10,000ms: subprocess probes can take performance uptime past that value.

## Other runtime details

- Native owner chat/steer enters Fast concierge before Slow admission. Keep prompt <=10KB, <=2 model calls and <=1 targeted read-only lookup; status replies must not touch active mission custody. Face acknowledgement precedes deferred Slow routing. FAST_LLM_MODEL selects Fast independently; measure live latency rather than claiming the deterministic fixture proves a provider SLO. Bootstrap driver, connector and minds npm dependencies before deck tests.

- BlockWork: recheck ticks/post-protection generation/cancel fences; count-only hand changes need sendEquipmentChange. TaskRunner stuck uses monotonic3s, not ticks. Give uses StackSlots.transfer and rechecks both inventories post-callback; TransferInteraction skips helper-click UI only, not protection. Full storage never writes/drops. Collection needs delivery capabilities; close controller before grading Stop.

- Craft/furnace: minds/crafting/{README,furnace.README}.md; conserve slots/intents/fence writers; empty fuel may burn. mc_recipe: connector/data/README.md, pinned offline hypothetical stock/stations≠authority. Refresh changed AST census modules only. Low-eye visibility≠LOS: nearest-first basement cuts/bounded ground inspection, no blind digs. adapter/recipes.md: opt-in2x2/table/stonecutter/detached cooking/coal+charcoal capacity; atomic output≠native furnace. recipes-paper.test on/off; no_workstation schema+declarations.

- Runtime adapter: connector/runtime/minecraft-body-surface (Surface 0.2) dials the runtime SurfaceListener; SDK owns grants, ledger.log, kill.latch. Never alter pinned SDK/watchdogs. Image service forwards SIGTERM/SIGUSR1 after the first status line; runtime_pid is the runtime, not the supervisor.
