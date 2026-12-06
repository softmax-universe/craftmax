# File log and causal trace, version 1

`record.json` describes one NDJSON row. This is a log envelope, not an extension
to the endpoint messages or a change to adapter rules. An implementation on
either side can emit it. Examples under `../examples/log/{valid,invalid}` are
checked by both Node/Ajv and Java/networknt.

Fields:

- `version`: format version, currently 1 (independent of endpoint v0.1).
- `session`: fresh random file/process identifier; never infer identity from a
  connection generation alone. Start a new file after restart.
- `source`: connector, mind or model; `kind`: wire, decision or model_call.
- `seq`: contiguous file sequence starting at 1. `logical_time` equals `seq`
  (Lamport order in this writer), not the adapter's event sequence. The adapter
  sequence and timestamp remain inside the payload. `at` is observation time in
  Unix milliseconds, not an authoritative server clock or latency measurement.
- `server`, `body`, `generation`: endpoint identity, helper ID (null for hello),
  and local connection generation. They scope causal links, not authorization.
- `direction`: to_adapter, to_runtime, or local for decisions/model calls.
- `correlation_id`: generated for an incoming triggering event; its downstream
  decisions, model calls and actions retain it. An uncaused direct action uses
  its wire `id`. The externally useful trace ID is always the action's original
  JSON-RPC `id`, preserved verbatim in its request and response.
- `payload.cause_seq`: previous causal row in this session, or null at a root.
  Requests point to the decision, receipts point to the request, decisions to
  their triggering message, and model calls to their decision. A log reader
  must check sequence and causal integrity in addition to per-row JSON Schema.
- `payload.credential_redacted`: required boolean on wire rows, set when credential
  scrubbing changed the original message. A redacted receipt cannot establish
  exact audit equality, regardless of the audit text or supplied credential ring.
- `payload.message`: credential-scrubbed, privacy-projected JSON-RPC message.
  No extra trace field is sent to the server. Decision/model `payload.data` is
  a SHA-256 digest of JSON input supplied by the host, never model prompt text.

## Privacy and interpretation

The default writer stores no free-form text in clear: chat, names, menu labels,
notes, model input/output, unknown string fields and unknown map keys are SHA-256
hashes (UTF-8 JSON encoding, no normalization). Empty strings, typed framing,
action/helper IDs, status/code/query enums, the fixed diagnostic `block rule
refused`, and Minecraft item/block identifiers remain readable. Credentials are removed before this projection, including credentials
inside arbitrary keys or free-form string values. Credential-bearing endpoint
or helper identities fail closed before writing an envelope, including removed or
rotated credentials, rather than rewriting causal scope. Schema-defined keys, validated
public framing and generated action IDs are not rewritten by substring matching
against a tiny synthetic bearer. Arbitrary unmatched response IDs are replaced by
`unmatched-<sha256>` in both payload and root correlation; only IDs actually
recorded as outbound in this server/generation are trusted join keys (including
completed IDs for duplicate receipts). Decision/model input is credential-scrubbed
before hashing too. Hashes support equality, not recovery
or proof of anonymity; treat these files as private data.

There is deliberately no allow-cleartext switch. The report-access and retention
rules are not settled here. Do not reconstruct or publish text from another
journal to make a trace more readable. A later authorized report/replay tool can
join permitted content separately; this redacted file alone is not a lossless
world/model replay input. No retention period or log shipping stack is defined.

A to_adapter row records a final admitted send attempt. It is NOT proof that the
server received or applied it. A received adapter result is separate evidence;
a locally cancelled/disconnected disposition is never a fabricated wire result.
Unknown/missing receipts remain unknown. Duplicate observed receipts are retained,
not silently deduplicated. Lookup includes same-session matching-ID duplicate
receipts for the same server/generation even after in-flight context is released;
receipt causes must reference an outbound request with the same ID. The exact
oracle rejects duplicate scoped requests/receipts and ambiguous bare action IDs.
`compareActions(rows, audit, {credentials})` requires the recording window's
credential ring in memory; never save that ring with the log or supply it in
command-line arguments. If scrubbing changes an audit result, exact equality is
indeterminate and comparison fails closed (even for an apparently matching
redacted value). Missing credentials also fail comparison rather than weakening
projection. One writer binds exclusively to one Connector, which may manage many
endpoints; separate Connector instances require separate writers/files so equal
server IDs/generations cannot alias causal connections. Decision
parents must be received messages and model parents must be decisions. Only decision model calls
recorded before action dispatch are eligible causal context. Exact audit comparison is for an isolated, complete
recorded window, not a claim of delivery after arbitrary network faults. Inbound
rows are notifications without IDs or responses with result/error, never requests;
the completeness oracle joins request/receipt scope before comparing audit totals.

the host server report lookup can map its own report ID to helper/time or supply an action ID;
this format gives the latter an exact join key. Credentialed lookup endpoints,
report-ID mapping, retention and complete fleet coverage remain separate work.
