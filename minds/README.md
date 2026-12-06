# Minds (Softmax-internal)

Node 22 ESM. The model port is host-side code; a pure mind never imports it.

## Tests

From the repo root:

```sh
npm --prefix minds ci --ignore-scripts --no-audit --no-fund
# Cache populated above; install and tests below cannot use networking.
export NODE_OPTIONS="--require=$PWD/minds/test-support/no-network.cjs"
npm --prefix minds ci --offline --ignore-scripts --no-audit --no-fund
npm --prefix minds test
```

`npm --prefix minds test` is `node --test`. Model-port tests also load the
network guard themselves, including in the missing-recording subprocess.
The guard is a regression tripwire for Node network APIs, not a security
sandbox for hostile native code or subprocesses. No provider is contacted.
`T-MIND-modelport` compares buffers of two full exchanges (events, actions,
sequence and logical time), not wall-clock TAP output.

## Owner replies

Use the pure [owner reply wrapper](replies/README.md) when composing grounding
with owner-visible talk. It applies trusted hello/class/presence/setting gates to
every reply, including core completion/help, and isolates moderation receipts
from physical work. It is not a production runtime or a model/provider selection.

## Host integration

```js
import { modelPortFromConfig } from './model-port/index.js';
const port = await modelPortFromConfig(); // recorded, no live fallback
// A mind's synchronous step returns this action, plus updated memory:
const action = {
  kind: 'llm.complete', correlation_id: 'helper-1:plan-1',
  payload: {
    purpose: 'plan', prompt: 'Choose a plan from the supplied observation.',
    schema: { type: 'object', required: ['kind'], additionalProperties: false,
      properties: { kind: { const: 'stop' } } },
  },
};
const laterEvent = await port.dispatch(action);
// Enqueue laterEvent, then call the pure step again in a later turn.
```

Success is `{kind:'llm.reply', correlation_id, payload:{reply: <JSON>}}`.
Failure is the same envelope with `payload.error` (code `MODEL_FAILURE` or
`SCHEMA_VIOLATION`), never both reply and error. Missing recordings throw
`MissingRecordingError` with the prompt: let that fail the run, do not catch
and silently substitute. Caller/schema mistakes throw too. Backend exceptions
are intentionally redacted in events to avoid leaking provider credentials.
The host assigns wire-log `source`, `seq` and `logical_time` and controls event
ordering; the port generates no timestamps, random IDs or mind-side effects.
Concurrent live completions must be sequenced by the host if replay is required.

Schemas use Ajv's strict draft 2020-12 support (including local `$ref`s).
Unsupported keywords/formats and remote references fail closed. No coercion,
reply-field removal or schema defaults. Adapters return JSON values, not raw
provider strings or SDK envelopes; parsing the provider response is their job.

## Configuration-only backend selection

`modelPortFromConfig({env, config, scripted, adapter})` accepts host-owned inputs.
Config overrides the corresponding environment variables:

| config | environment | default |
| --- | --- | --- |
| `backend` | `CRAFTMAX_MODEL_BACKEND` | `recorded` |
| `recordings` | `CRAFTMAX_MODEL_RECORDINGS` | repo `evals/recordings/` |
| `adapter` | `CRAFTMAX_MODEL_ADAPTER` | none |
| `record` | `CRAFTMAX_MODEL_RECORD` | false |

`scripted` mode uses the supplied function. `live` requires either the supplied
adapter object or a local ESM file outside the repo exporting
`default { async complete({purpose, prompt, schema}) { ... } }`.
Switch using only host configuration:

```sh
CRAFTMAX_MODEL_BACKEND=live CRAFTMAX_MODEL_ADAPTER=/absolute/private/adapter.mjs <host-command>
# Opt-in recording flag (only valid with live):
CRAFTMAX_MODEL_RECORD=1 CRAFTMAX_MODEL_BACKEND=live CRAFTMAX_MODEL_ADAPTER=/absolute/private/adapter.mjs <host-command>
```

No host CLI is introduced in this slice; `config.record: true` is the equivalent
host API flag. No provider/model/credentials belong in this repository.
Tests load a temporary local live-contract adapter; it makes no real model call.

Recordings contain `{version:1, request:{purpose,prompt,schema}, reply}` and a
trailing newline, canonicalized by sorted object keys, preserving array order.
Filename is SHA-256 of that canonical request, excluding IDs and timing.
Only validated live replies are written, and read recordings are validated
again. Checked-in examples are hand-authored test fixtures, not claimed live
model outputs. Review prompts/replies for sensitive data before committing.
