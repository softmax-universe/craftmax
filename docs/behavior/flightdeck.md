# Flightdeck Cockpit

Kind: normative

The Cockpit is a thin presentation of existing daemon telemetry. Command admission,
planned voxels and product progress do not prove world completion.

- **flightdeck.cockpit-safety** Refused plans and unsuccessful adapter receipts remain visible with Ops off; the last safety/operation outcome stays pinned above chat across same-process snapshot replacement, is replaced only by a newer outcome, and resets on daemon-process change. Diagnostics display state cannot establish Stop-target verification after invalidation. Stop target verification uses an explicit body ID observed in current helper telemetry, matched exactly as Pause/Stop send it; disconnect/gap invalidates that observation and placement counts. Confirmed placement totals come only from adapter state evidence, never planned geometry or action admission. Witness: examples/flightdeck/test/telemetry-ui.test.mjs
- **flightdeck.cockpit-selection** A helper chip click shows as pending until the daemon acknowledges it; a refusal or a lost response stays visibly unconfirmed (refused or unknown). While unconfirmed, the Cockpit sends no Chat or Steer, keeps the typed text, and retries or replays nothing. One selection request is in flight at a time and only the newest click's result counts. Pause/Stop keep sending the explicit body ID shown as Stop target. Witness: examples/flightdeck/test/telemetry-ui.test.mjs
- **flightdeck.cockpit-map** Conversation and steering stay beside progress and one switchable 3D/top projection. The switch replaces the earlier simultaneous display of the 3D preview and top floorplan (owner-approved removal: only one is visible at a time). Switching views preserves floor controls and sends no commands. Resume is described as permission for new commands, not restoration of cancelled work. Witness: examples/flightdeck/test/telemetry-ui.test.mjs
