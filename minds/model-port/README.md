# Model-port reasoning hints

`createModelPort().dispatch()` accepts the existing `llm.complete` action plus an
optional `payload.reasoningEffort`: `none`, `medium` or `high`. Invalid values
(including null) are caller errors before backend use. The host snapshots the
hint together with purpose/prompt/schema; it does not select a provider/model or
change the reducer's synchronous contract. Adapters may ignore this advisory
hint if their provider has no corresponding control.

## Required invariants

- Explicit hints are forwarded in every backend mode and override purpose defaults.
- Hints participate in recording keys and request equality. Different budgets
  never share a recording. Omission preserves all legacy recording keys.
- Pure reducers and their historical recordings are unchanged. No prompt prose
  is used to select a budget, and no routing happens inside `core/`.
- Recorded/scripted mode is still offline by default; missing recordings stay fatal.

## Suggested host policy

`routeReasoning` is a boolean host option (also `config.routeReasoning` in
`modelPortFromConfig`). It defaults to true in live mode, false otherwise.
`reasoningEffortForPurpose` defines the closed purpose policy:

| Purpose | Default hint |
| --- | --- |
| `owner-how-to`, `owner-status`, `owner-reply`, `villager-line`, `village-conversation` | `none` |
| `instruction-grounding`, `move-block-replan`, `program-owner-grounding`, `basement-owner-grounding`, `owner-team`, `storage-instruction` | `medium` |
| `arc-program`, `program-synthesis`, `program-repair`, `skill-synthesis` | `high` |
| Unknown purpose | omitted (provider default) |

For an ordinary external adapter, use `modelPortFromConfig` with live mode; its
request contains the inferred hint. No reducer edits are required. For replay
of a newly recorded purpose-routed live run, set `routeReasoning: true` on the
recorded port too (or supply the exact recorded hint explicitly). Do not enable
that policy when replaying older unhinted recordings. The fully routed request
is persisted, not an ambiguous unhinted pre-routing request. Set
`routeReasoning: false` to opt out of purpose inference in live mode.

Verification: `node --test minds/test/model-port.test.js minds/test/reasoning-effort.test.js`.
The tests use local adapters, not provider performance/cost measurements.
