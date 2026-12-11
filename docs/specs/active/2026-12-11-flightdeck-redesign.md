---
status: in-progress
priority: high
created: 2026-12-11
source: David's approved CraftMax Flightdeck 2-column redesign specification
---

# CraftMax Flightdeck: 2-Column Multi-Helper Cockpit, Minimizable Rack & Glass-Box Introspection

This is an active multi-slice implementation contract for the CraftMax Flightdeck (`:25800`). Completion of this prose PR establishes the shared black-box contract for the five scheduled `FD-1`..`FD-5` slices; move this spec to `docs/specs/implemented/` only after all five slices have landed with their named acceptance evidence.

## 1. Problem & Measurable Target

The current Command Deck ([examples/aide-command-deck/](../../../examples/aide-command-deck/README.md)) was built as a single-helper protocol diagnostic page pinned to one `CRAFTMAX_BODY`. Under real multi-step builds, multiple helpers, and concurrent Factory workers, eight concrete gaps block operator situational awareness and control:

1. **Single-body host pin blocks multi-helper control & PTT switching:** `run.mjs` requires a single `CRAFTMAX_BODY` at startup (`demo/run-fabric-demo.sh` picks `helpers[0]`) and throws on `POST /api/helper`; `Aide2Bridge.#inOwnerScope` ([connector/aide2.mjs](../../../connector/aide2.mjs)) hides sibling helpers owned by the same `CRAFTMAX_OWNER`; and Fabric defaults to one helper per owner without a configurable `max-helpers-per-owner` setting matching Paper's `HelperBodies`.
2. **Opaque wrapper tool logs:** `activity.mjs` strips tool arguments/outcomes down to eight generic `aide_act` / `aide_pull` wrapper strings, hiding which `mc.*` operation ran, which coordinates/blocks were targeted, and why an action refused (`out_of_reach`, `not_in_claim`, `busy`).
3. **Background Factory builder traffic floods chat:** `sidecar.mjs` links every bus `act`/`pull` to the latest user chat message ID, dumping hundreds of background builder `mc.goto` and `mc.fill_area` receipts into the user's last chat turn.
4. **Mutually exclusive stream & inspector tabs hide conversation or telemetry:** Operators cannot keep Chat permanently visible alongside a live Build Plan, Worker What/Why/How status, Factory DAG, Slow Loop prompt state, and Coglet message bus, nor collapse inactive panels into single-line live summaries.
5. **Single-action progress flicker:** `createProgressTracker` tracks one wire `mc.*` operation (`<= 96` cells) and resets on the next `action.start`, jumping between `100%` and `0%` across multi-room builds instead of tracking cumulative structure/job progress.
6. **Hidden Factory `task_dependencies` DAG & housekeeping spam:** `factory.mjs` omits `task_dependencies` from `orchestrator.sqlite` and mixes `shared/.../apps/*.md` registration-housekeeping tasks into operator task lists while transient presence blips trigger repeated `mc_grounding` `hello` diffs.
7. **Invisible Slow Loop prompt state:** Standing prompt policy, active `hello` operational guides, command-time `owner_snapshot` gaze grounding, `WorldMemory` blackboard, and `speaker.sqlite` steer/inbox state are not observable from the deck.
8. **Flat Coglet status list without topology or correlated message waterfall:** Coglet telemetry lacks canonical class grouping (`Adapter`, `Interface`, `Router`, `Factory`, `Memory`), `Presence` / body-lease state, `/code` & `/data` revision inspection, and `correlation_id`-linked message-passing inspection across both AIDE v4 and native Coglet FSF (`fsf-{events,body,intent}.mjs`, `face-presence.mjs`).

**Measurable Target:**
- Control and monitor `1..N` live helpers owned by `CRAFTMAX_OWNER` in one Flightdeck session, switching active Push-to-Talk (`V` / `Right Option`), RCON HUD target, and direct reflexes in `< 50 ms` local admission via `POST /api/helper` (plus optional spoken helper-name prefix routing) with zero deck restart.
- Lock a **2-column cockpit layout** (`>= 600 px` viewport width, draggable column splitter):
  - **Left Column (Always-Visible Chat & PTT):** Minimizable 1-line Helper Vitals & Reflexes header (`▸` collapsed summary + inline `Stop`), **always-visible Chat timeline** with independent additive **`[Ops]`**, **`[Tools]`**, and **`[HUD]`** filter pills (never hiding chat), and a pinned bottom Chat Composer + Push-to-Talk dock.
  - **Right Column (Minimizable Instrument Rack):** Stack of five independently minimizable panels (**Build Plan**, **Workers**, **Factory**, **Slow Prompt**, **Coglets & Bus**), every panel rendering a live single-line summary when minimized (`▸`) and full interactive inspection when expanded (`▾`), with `Solo`, `Expand All`, and `Minimize All` controls.
- Maintain zero full-list DOM teardown thrashing (`0` uncoalesced 1 Hz `replaceChildren()` chat rebuilds when state is unchanged) and keep every hand-written source file `< 1,000` LOC (`ui-*.mjs` modules `< 500` LOC).

## 2. Black-Box Behavioral Contract & Edge Cases

### Required invariants

1. **Owner-scoped multi-helper custody & PTT Target Lock (`FD-1`):**
   - `CRAFTMAX_OWNER` (`p_...`) remains mandatory and host-pinned; `CRAFTMAX_BODY` becomes the initial `activeBody` (or auto-selects when `CRAFTMAX_OWNER` owns live bodies). Foreign owners' bodies, states, events, and chats are strictly rejected.
   - `Aide2Bridge` discovers and streams `mc_bodies` / `mc_state` for all live bodies verified to belong to `chatOwner` on authenticated routes, while `activeBody` governs default `chat.send` `context.body`, `/api/voice/prewarm`, `/api/action` direct reflexes, and `hud.mjs` RCON `helper hud` sync.
   - `POST /api/helper {"body": "h_..."}` switches `activeBody` live only to a currently routed body owned by `CRAFTMAX_OWNER`. On switch, `hud.mjs` sends best-effort `helper hud <previousBody> clear` before syncing `<newBody>`, `/api/voice/prewarm` targets `<newBody>`, and Duplex wake-word filtering matches live owner-roster helper names dynamically.
   - If a voice or typed turn explicitly prefixes another live owner-roster helper's name (e.g. `"Dot, come here"`), turn metadata binds `context.body` and fresh `owner_snapshot` to that addressed helper without dropping ongoing work on other bodies. Direct `Stop` halts only the targeted helper (`mc.stop`), never unaddressed sibling helpers unless explicit fleet stop is invoked.
   - Fabric `adapter.properties` exposes `max-helpers-per-owner` (default `1` preserved for backward compatibility; configurable `>= 2` in multi-helper demos/tests, matching Paper `HelperBodies`).
2. **2-Column Persistent Chat & Additive `[Ops]` `[Tools]` `[HUD]` Filters (`FD-2`, `FD-5`):**
   - Above `600 px` width, the Flightdeck renders two side-by-side columns inside a `100dvh` shell with a pointer/keyboard-accessible vertical column splitter: **Left = Helper Vitals header + Chat stream + Composer/PTT**, **Right = Minimizable Telemetry Panel Rack**. Below `600 px`, columns stack cleanly without clipping or horizontal overflow.
   - **Chat messages (`user`, `cogent`/`assistant`, `Minecraft shown receipt`, and inline task-delegation cards) are always visible** in the Left stream. Three independent `aria-pressed` filter pills toggle inline chronological layers without ever hiding Chat:
     - **`[Ops]`**: physical world/adapter action attempts & receipts (`mc.*` actuators, direct reflexes, local `mc_build`/`mc_clear` controller milestones) attributed to the selected helper (or all owner helpers when `All Fleet` scope is toggled).
     - **`[Tools]`**: unpacked cognitive/harness & read-only sensor calls (`goal_*`, `task_*`, `mc_query`, `mc_recipe`, `mc_build_status`, `mc_clear_status`, `memory.*`, `verdict`, `finish`).
     - **`[HUD]`**: deduplicated `hud.update` (`HUD · <label|clear>`) and `face-presence.mjs` milestone chips.
   - Background `factory/builder/<task_id>` actions are attributed by `publisher` to their owning worker/task rather than mutating unrelated user chat turns when `[Ops]`/`[Tools]` are toggled off.
   - Stream updates preserve user scroll position whenever scrolled up (`> 48 px` from bottom) and coalesce DOM patches via `requestAnimationFrame`.
3. **Minimizable Single-Line-Summary Panels (`FD-5`):**
   - The Left column's **Helper Vitals & Reflexes** card and all five Right-column panels (**Build Plan**, **Workers**, **Factory**, **Slow Prompt**, **Coglets & Bus**) are independently collapsible via click and keyboard (`Enter`/`Space`, `aria-expanded`, `aria-controls`), plus `Solo`, `Expand All`, and `Minimize All` rack actions.
   - Every panel displays a **single-line truncated live telemetry summary** in its header that updates continuously whether expanded or minimized:
     1. **Helper Vitals (Left):** helper name, PTT lock indicator, HP, XYZ/owner distance, current verb/mood (`face-presence.mjs`), and inline `Stop` button.
     2. **Build Plan:** active structure/landmark name, receipt-confirmed `done/total` blocks (`%`), active elevation/part, and refused cell count.
     3. **Workers (What / Why / How):** active worker count and per-worker `Name: Verb % (Phase/Run)` digest; expanded view renders every active worker's **WHAT** (unpacked physical/cognitive op), **WHY** (utterance → goal → task + delegation `reason`), and **HOW** (confirmed/skipped/refused progress, rate, lease, verifier rejections).
     4. **Factory:** active Goal title/ID, current running task IDs, `done/total` non-housekeeping task count, gated count, and verifier rejection count; expanded view renders the `task_dependencies` DAG, a default-on **Hide `craftmax.md` housekeeping** toggle (with hidden count badge), 5-phase builder pipeline (`condition → work → verify → deliver → ended`), `doneCondition`, `handoff`/`claim`, and `verdict` findings.
     5. **Slow Prompt:** model ID, estimated context byte/token total, latest command `looking_at` gaze target, derived `play_profile`, and queued/steer `inbox` count.
     6. **Coglets & Bus:** healthy/total coglet count, `Presence` (`present/limit` + held check-ins), p95 call latency, and latest bus operation.
4. **Honest Live Build Plans & Voxel Spatial Accumulator (`FD-3`):**
   - `build-plan.mjs` maintains a bounded per-owner/helper spatial projection (`<= 4,096` cells per active build job/structure) combining:
     - Optional upfront structured `parts[]` plans (`{id, name, block, min, max}` or `minds/design` v1 part boxes),
     - Active `mc_build` (`CreativeBuildJob.snapshot()`) cell states,
     - `planOptional()` expansions of in-flight `mc.fill_area`, `mc.blueprint`, `mc.clear_area`, `mc.place`, and `mc.dig` `action.start` events, and
     - Terminal `source: "adapter"` receipt `evidence.changed` and `evidence.skipped` coordinates.
   - Only `source: "adapter"` `done` / confirmed `evidence.changed` (or `mc_build` `placed` / `observed-already-correct` backed by adapter receipts) render as **confirmed** blocks. Pre-admission attempts, `planned` ghost parts, and `refused`/`skipped` cells are visually and structurally distinct; local/protocol errors never fabricate mutation counts.
   - **Panel 1 (`Build Plan`)** renders both a **3D Isometric `<canvas>`** (`0°/90°/180°/270°` azimuth orbit + `Y`-cutaway slider using canonical `minds/core/build-palette.json` RGB colors) and a **2D `Y`-Layer Floorplan** with live helper position, 4-block reach radius, owner gaze target, hover/click voxel coordinate + receipt inspection, clickable architectural parts list, and material bill.
5. **Sanitized Slow Loop Prompt X-Ray & Housekeeping Churn Guard (`FD-4`):**
   - `GET /api/introspect/slow-loop` (loopback `Host`/`Origin` guarded, `Cache-Control: no-store`, passed through `sanitize()`) projects read-only Slow Loop context in five layers: (L1) standing system prompt & `coglets.git` branch SHA (or native `/code` `TreeHash`), (L2) active `Aide2Bridge` `registration()` digest, per-body `play_profile`, capability names, and active guide blocks, (L3) latest command envelope & `owner_snapshot` v1 gaze grounding, (L4) `WorldMemory` `blackboard` landmarks/facts & mounted shared markdown metadata, and (L5) `speaker.sqlite` `inbox` (`queued`/`sending`/`active`/`done` counts & sanitized turn metadata, never raw provider keys or environment variables) and `direct_requests` summary.
   - Transient owner presence/gaze capability toggles (`mc_grounding` availability across short reconnect/snapshot intervals) coalesce/debounce registration notices so Speaker does not spawn duplicate `shared/.../apps/craftmax.md` housekeeping builder tasks that starve `builder_limit`.
6. **Coglet Topology & Correlated Message Bus (`FD-2`, `FD-5`):**
   - **Panel 5 (`Coglets & Bus`)** renders canonical node classifications (`Adapter`, `Interface`, `Router`, `Factory`, `Memory`), `Presence` / `bindFsfBody` lease badges, code revision (`coglets.git` SHA or `/code` `TreeHash`), `/data` & status summary drawer, and a filterable bus waterfall (`Intent`, `Adapter`, `Presence`, `Manage`) where selecting or hovering an event highlights all causal hops sharing its `correlation_id` / `request_id`.
   - All text rendering uses safe DOM nodes (`createElement` / `textContent`, never `innerHTML`). Existing security, `OwnerTextGate`, moderation, and partner-doc boundaries remain unchanged.

### Non-Goals
- No provider API keys, RCON passwords, or adapter tokens in browser responses, SSE payloads, or traces.
- No bypass of `Connector`, `OwnerTextGate`, claim/reach checks, or survival preview approval (`mc.preview`).
- No edits to partner-facing contracts (`docs/integration.md`, `docs/interface.md`, `docs/demo/wire.md`).

## 3. Executable Acceptance / Blind-Check Command

### Checks for this spec PR
```sh
repopt doctor . --run-probes --quiz
python3 scripts/file_size_ratchet.py
```

### Required slice acceptance commands (`FD-1`..`FD-5`)

| Slice | Executable verification command | Required black-box proof |
| --- | --- | --- |
| **FD-1** | `node --test examples/aide-command-deck/test/*.test.mjs connector/test/*.test.mjs && (export JAVA_HOME="$(demo/jdk.sh --major 25 home)" && cd adapter/fabric && ./gradlew --no-daemon test)` | Multi-body owner discovery (`h_a`, `h_b`), foreign-owner rejection, live `POST /api/helper` Target Lock switch retargeting PTT `prewarm`, `chat` `context.body`, direct reflexes, and RCON HUD (`clear` on old body), dynamic wake-word names, and Fabric `max-helpers-per-owner`. |
| **FD-2** | `node --test examples/aide-command-deck/test/activity.test.mjs examples/aide-command-deck/test/factory-dag.test.mjs examples/aide-command-deck/test/sidecar.test.mjs` | `task_dependencies` DAG edges projected, `craftmax.md` housekeeping tasks tagged, `aide_act`/`aide_pull` unpacked with inner `mc.*` args + adapter receipts (`changed`/`skipped`/`code`/`latency_ms`), publisher attribution (`speaker` vs `factory/builder/<id>`), and delta-deduped SSE frames. |
| **FD-3** | `node --test examples/aide-command-deck/test/build-plan.test.mjs` | Bounded `<= 4,096`-cell accumulator distinguishes `planned`, `inflight`, adapter-confirmed `placed`/`skipped`, and `refused` voxels across `mc.fill_area`, `mc.blueprint`, `mc.clear_area`, `mc_build`, and `parts[]`; local errors never count as confirmed blocks; 3D isometric + 2D Y-slice projector matches `build-palette.json`. |
| **FD-4** | `node --test examples/aide-command-deck/test/slow-prompt-xray.test.mjs connector/test/aide2*.test.mjs` | `GET /api/introspect/slow-loop` returns sanitized 5-layer prompt state (L1–L5), enforces exact loopback `Host`/`Origin` + `no-store`, redacts all injected test secrets, and coalesces transient `mc_grounding` registration churn. |
| **FD-5** | `node --test examples/aide-command-deck/test/*.test.mjs && npm --prefix connector test && npm --prefix driver test && repopt doctor . --run-probes --quiz` | 2-column locked shell (`>= 600 px`) + resizable splitter, always-visible Chat + additive `[Ops]` `[Tools]` `[HUD]` pills, scroll preservation, all 6 minimizable panels (Left Vitals + 5 Right panels) updating single-line summaries live, keyboard accessibility, and all files `< 1,000` LOC (`ui-*.mjs < 500` LOC). |

## 4. Subsystem Touch-Set

- **`ideas_and_specs` (this PR):** `docs/specs/active/2026-12-11-flightdeck-redesign.md` and `docs/ideas/README.md`.
- **`connector`, `adapter` (`FD-1`, `FD-4`):** `connector/aide2.mjs` (owner-scoped multi-body discovery & transient `mc_grounding` registration debounce), `adapter/fabric/` (`max-helpers-per-owner` property & multi-helper spawn tests).
- **`examples`, `driver` (`FD-1`..`FD-5`):** `examples/aide-command-deck/` (`run.mjs`, `sidecar.mjs`, `controls.mjs`, `hud.mjs`, `factory.mjs`, `activity.mjs`, `build-plan.mjs`, `slow-xray.mjs`, modular `ui-*.mjs` fragments, and `test/*.test.mjs`), `demo/run-fabric-demo.sh`, and `driver/test-support/send-site-census/` if connector/example send sites move.

## 5. Decomposition Slices

Each row is one focused single-PR builder card (`<= 1,500` changed LOC). `FD-1`, `FD-2`, `FD-3`, and `FD-4` own disjoint module paths so workers execute them in parallel before `FD-5` wires them into `sidecar.mjs` and the unified 2-column Flightdeck UI shell. These five cards are already scheduled on Aurora Kanban (`lane=craftmax`); do not run `repopt decompose --post-cards` to duplicate this scheduled lane.

| ID | Title | Subsystems | Paths | Depends on | Done when |
| --- | --- | --- | --- | --- | --- |
| FD-1 | FD-1 multi-helper owner roster, live PTT/HUD target lock (`POST /api/helper`), `mc_grounding` churn guard & Fabric `max-helpers-per-owner` | connector, adapter, examples, driver | `connector/aide2.mjs`, `adapter/fabric/`, `examples/aide-command-deck/run.mjs`, `examples/aide-command-deck/controls.mjs`, `examples/aide-command-deck/hud.mjs`, `examples/aide-command-deck/duplex-ui.mjs`, `demo/run-fabric-demo.sh` | none | Owner-scoped multi-helper discovery, transient `mc_grounding` registration debounce, live `activeBody` switching for chat/PTT/HUD/reflexes, spoken helper-name prefix routing, and Fabric `max-helpers-per-owner` pass FD-1 tests. |
| FD-2 | FD-2 unpacked `mc.*` tool/op receipts, publisher attribution, Factory `task_dependencies` DAG & housekeeping classification | examples | `examples/aide-command-deck/factory.mjs`, `examples/aide-command-deck/activity.mjs`, `examples/aide-command-deck/test/factory-dag.test.mjs`, `examples/aide-command-deck/test/activity.test.mjs` | none | `factory.mjs` exports `depends_on` edges + `housekeeping` flag; `activity.mjs` correlates unpacked `mc.*` args/receipts by publisher (`speaker` vs `builder/<id>` vs `deck`) without flooding chat turns. |
| FD-3 | FD-3 live `build-plan.mjs` voxel/part spatial accumulator (`voxel.delta` & spatial snapshot reducer) | examples, minds | `examples/aide-command-deck/build-plan.mjs`, `examples/aide-command-deck/test/build-plan.test.mjs` | none | Bounded 3D voxel & `parts[]` accumulator tracks planned, in-flight, adapter-confirmed, and refused cells + material bill with zero fabricated local counts. |
| FD-4 | FD-4 sanitized Slow Loop 5-layer prompt X-ray projector (`slow-xray.mjs`) | examples | `examples/aide-command-deck/slow-xray.mjs`, `examples/aide-command-deck/test/slow-prompt-xray.test.mjs` | none | Secret-redacted, read-only 5-layer Slow Loop prompt projector (L1–L5 + SQLite `inbox`/`direct_requests` reader) passes FD-4 tests including injected secret negative controls. |
| FD-5 | FD-5 2-column Flightdeck cockpit UI & sidecar wiring: persistent Chat + `[Ops][Tools][HUD]` pills & 5 minimizable single-line-summary panels | examples | `examples/aide-command-deck/sidecar.mjs`, `examples/aide-command-deck/ui.mjs`, `examples/aide-command-deck/ui-*.mjs`, `examples/aide-command-deck/test/ui.test.mjs`, `examples/aide-command-deck/test/sidecar.test.mjs` | FD-1, FD-2, FD-3, FD-4 | Self-contained 2-column UI (`ui-*.mjs < 500` LOC each) wires `/api/build-plan` and `/api/introspect/slow-loop` in `sidecar.mjs`, rendering always-visible Chat + additive pills on left and 5 minimizable live-summary panels on right with full DOM/SSE test suite green. |
