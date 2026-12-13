# Model-port reasoning hints

`createModelPort().dispatch()` accepts the existing `llm.complete` action plus an
optional `payload.reasoningEffort`: `none`, `low`, `medium` or `high`. Invalid values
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

## Streaming deadlines (host I/O only)

Live adapters may implement `stream(request, {signal})`, returning an async
iterable of `{type, text}` chunks. Supported token types are `output_text`,
`reasoning`, and `tool_call_arguments`. Other metadata and empty strings do not
count as progress. A stream ends normally only when its iterator is done; the
port parses the complete accumulated output (or a single tool's JSON arguments)
and applies the existing schema validator before returning or recording a reply.
Reasoning is never returned or recorded. Mixed text/tool output is rejected.

Required invariants:

- `inactivityTimeoutMs` defaults to 30,000 and accepts integer values 1..120,000.
  Only nonempty output/reasoning/tool-argument chunks refresh it. It covers
  connection/stream acquisition and the wait before the first token too.
- `maxWallMs` defaults to 600,000 and accepts integer values 1..3,600,000. It is
  absolute and never refreshed. A smaller wall limit wins over inactivity.
- Failures return only a structured `llm.reply` error (`model_inactivity_timeout`
  or `model_max_wall_timeout`). No partial JSON is delivered or written, even if
  the accumulated prefix happens to be valid JSON before the stall.
- Every invocation owns its controller and timers. On failure, cancellation, or
  completion, timers/listeners are removed, the signal aborts, and iterator
  cleanup is requested without waiting indefinitely for a broken adapter.
- Legacy live `complete(request, {signal})` adapters have the wall cap only;
  token activity is unobservable without a stream. Recorded/scripted complete
  calls keep their clock-free behavior and legacy recording identity.

Suggested mechanism: configure limits on `createModelPort` or the host-only
`modelPortFromConfig({config: {inactivityTimeoutMs, maxWallMs}})`. Cancel a live
call with `dispatch(action, {signal})`. Tests inject `clock` with monotonic
`now()`, `setTimeout(fn, ms)`, and `clearTimeout(handle)`; production uses
`performance.now()` and host timers. Limits/clocks are not action fields, model
request fields, or recording keys. Adapters must honor abort and release their
own resources; an adapter ignoring abort cannot delay delivery of the error.

`connector/model-stream.mjs` offers an opt-in OpenAI-compatible chat SSE adapter
with the same bounds. It does not enable a model in the default recorded host.
Verification: `node --test minds/test/model-stream.test.js connector/test/model-stream.test.mjs`.

## Optional inline vision inputs

`payload.images` may contain 1..4 `{mediaType:'image/png', data:base64}` objects,
each at most 1 MiB decoded. No URL, local path or extra field is accepted.
Image bytes are snapshotted before backend I/O and included in recording keys
and exact request equality; omitting images preserves text-only recording keys.
An explicit host adapter must consume these images as vision inputs; no provider
or live model is selected here. The bounded recorded design-critique host is
documented in [`../design/critique.README.md`](../design/critique.README.md).
Native Minecraft planning defaults to `low`. Its host accepts `CRAFTMAX_NATIVE_REASONING_EFFORT` as an explicit provider override. Optional `systemPrompt` and `userPrompt` fields are snapshotted and keyed alongside legacy `prompt`; omission preserves historical recording keys. The connector sends the split fields as system/user messages when provided.
