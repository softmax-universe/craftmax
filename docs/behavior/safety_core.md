# Safety, Budget, and CI Behavior Contracts

Kind: contract

- **feedback.token-file-diagnostics** Paper token-file startup rejection names the normalized absolute path and the specific file or token-ring validation failure, including `chmod 600` guidance for unsafe POSIX permissions, without echoing token contents. Existing file, size, permission and ring checks remain fail-closed. Witness: `adapter/src/test/java/com/softmax/craftmax/adapter/wire/TokenFileDiagnosticsTest.java`.

The explicit-Stop admission and late-receipt rules below reflect the narrow
[approval relayed from the owner-authorized assistant](https://github.com/softmax-universe/craftmax/pull/1364#issuecomment-8169021726):
"Approve confirmed explicit Stop releasing older mutation admission and excluding
that action's late receipt from stall_detected accounting". This changes the
previous receipt-based wait and accounting for that stopped action only.

The manual-only `macos-ptt.yml` rule below (`ci.specialist-qualification-opt-in`)
removes its automatic pull-request and main-push runs. ENGINEERING.md R1 decision,
[relayed from the owner-authorized assistant](https://github.com/softmax-universe/craftmax/pull/1377#issuecomment-8176642117)
on 2026-12-29 at 06:02:34 UTC: "Yes, make macos-ptt manual-only". It covers only
that scheduling change and is not merge approval.

- **safety.area-limit-2000** Area operations (`mc.clear_area`, `mc.fill_area`, `mc.blueprint`, `mc.collect`) accept receipts up to the configured 2000-block limit and reject 2001+ entries or completed counts. Witness: `driver/test/area-limit.test.mjs`.
- **budget.build-roof-pinned** The roof build engineering budget is frozen at 200 blocks / 90000 ms / >= 130 blocks per minute and rejects slower, missing, duplicated, or failed placements. Witness: `driver/test/build-budget.test.mjs`.
- **feedback.unchanged-placement-note** A `done` `mc.fill_area` or `mc.blueprint` result that changed no block and skipped at least one cell states that no blocks changed, with skip counts by code, in `note`. Witness: `adapter/src/test/java/com/softmax/craftmax/adapter/core/AreaWorkTest.java`.
- **ci.specialist-qualification-opt-in** Browser/UI qualification in `smoke-coglet.yml` runs only on manual dispatch; automatic PRs retain the same Linux boot contract in the required one-minute `villager-pack` job. The heavy native build/probe workflow `macos-ptt.yml` is manual-only, not triggered by PRs or main pushes. Dispatch either workflow with `--ref <branch>` and confirm its exact revision/results before claiming native coverage. Witness: `scripts/test_ci_workflow_contract.py`.
- **ci.companion-format-before-merge** Pull requests and merge groups run the pinned Rust 1.100.0 companion-only formatting check in the required two-minute hygiene job, with only the rustfmt component and no conditional skip or error suppression; the native main check remains in place. Witness: `scripts/test_ci_workflow_contract.py`.
- **ci.workflow-concurrency-isolation** PR CI workflows isolate concurrency by pull-request ref and never cancel push-to-main or merge-group runs. Witness: `scripts/test_ci_workflow_contract.py`.
- **safety.body-stop-confirmed** The Surface 0.2 body adapter drops the game link when a safety `mc.stop` is refused or not confirmed; a refusal because the body is killed, unknown or switched off confirms it. Witness: `connector/runtime/minecraft-body-surface/tests/conformance.rs`.
- **safety.body-explicit-stop-admission** In the Surface 0.2 body adapter, a `done` response to an explicit `mc.stop` releases only mutation admission older than that Stop, without waiting for the original action's receipt. Failed, refused (including `killed`), malformed and JSON-RPC error responses release nothing; an older Stop response and delayed old receipts never release newer pending mutations. Ordinary spacing, grants and kill fences remain in force. Witness: `connector/runtime/minecraft-body-surface/tests/stop_release.rs`.
- **safety.body-explicit-stop-late-receipt** After a confirmed explicit Stop releases a pending mutation, that mutation's later receipt is still reported with its real outcome but does not contribute to `stall_detected` accounting. Already accumulated surprises remain intact; subsequent mutations still contribute normally. No receipt is manufactured and no effects are replayed. Witness: `connector/runtime/minecraft-body-surface/tests/stop_release.rs`.
- **safety.body-kill-latch** A kill of the Surface 0.2 body adapter stops the body, cancels in-flight work and stays latched across restarts until an operator reset. Witness: `connector/runtime/minecraft-body-surface/tests/conformance.rs`.
- **safety.body-reply-lines** The Surface 0.2 body adapter sends only reviewed reply lines. Witness: `connector/runtime/minecraft-body-surface/tests/conformance.rs`.
- **feedback.rejected-turn-event** A `model.result` or `body.receipt` that the product guest keeps rejecting cancels the turn (replacing a wedged guest, as Stop does), stops the bound body and tells the owner; if that is not confirmed, the notice asks for Stop instead. Witness: `examples/coglet-companion/src/daemon/stalled_turn_tests.rs`.
- **feedback.refusal-reason-trace** A turn the product guest refuses adds one `refusal` row with the guest's reason to the resident `/api/trace`; a restart does not add it again. Witness: `examples/coglet-companion/src/telemetry.rs`.
- **feedback.creative-sealed-exit** A creative fast-travel helper whose flight to an `mc.goto` or block-work destination has no path moves there through the checked body move; `mc.follow` of a non-owner does not. Witness: `adapter/src/test/java/com/softmax/craftmax/adapter/core/TaskRunnerTest.java`.
- **companion.owner-game-chat** The resident companion admits `mc.heard` from the selected body's owner as typed chat (a new request, or steering of the active one) with the event's own owner snapshot, once per event; other bodies, other speakers and a paused companion admit nothing. When the companion is paused, or the owner addresses a helper other than the selected one, the addressed helper sends the owner one fixed `mc.reply` line naming the fix (Resume, or pick it in the Deck), once per event and at most one every 10 s, without changing Pause or selection; other speakers and delegates get none, nor does a message the selected helper also takes. Witness: `examples/coglet-companion/src/daemon/heard_tests.rs`.

- **ci.fabric-main-regressions** Changes to Fabric, its shared core/wire build inputs, schemas or JDK selection run the complete Fabric `check test jar` build on pushes to main; manual dispatch is also available. A cached Ubuntu job is bounded to 15 minutes and never runs on pull requests or merge groups. Witness: `scripts/test_fabric_ci_workflow.py`.

- **ci.sdk-pr-regressions** SDK, wire-spec and SDK type-generator changes run the standalone SDK regression tests and typecheck on pull requests and merge groups as bounded steps in the shared two-minute `connector-unit` job; failed or skipped selected checks fail the demo gate. Uncertain path comparisons select the SDK check too. Witness: `scripts/test_ci_workflow_contract.py`.

- **ci.executed-job-cap** Automatic PR and merge-group workflows together declare at most seven reachable repository jobs, reserving the eighth for the organization policy check, even when every path matches. Consolidation retains offline tests, selected SDK checks, and manual specialist qualification. Witness: `scripts/test-check-ci-budget.mjs`.

- **observation.voxel-horizontal-slice** `voxel_projection` optionally accepts integer `slice_y` within the requested inclusive Y bounds and returns exact horizontal `slice_view` rows using the shared legend without additional world reads. It includes clamped `bounds` (null for an empty intersection); rows increase Z and columns increase X from bounds.min, while side rows descend from bounds.max.y. A clamped-out slice is empty, unavailable cells are `?`, and omission preserves legacy views/legend/truncation. Witness: `adapter/src/test/java/com/softmax/craftmax/adapter/core/SpatialQueryTest.java`.
