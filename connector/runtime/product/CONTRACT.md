# Product configuration and journal contract

This directory is a separate product boundary. Existing v1 foundation behavior
is unchanged. Validation imports no recovery runtime and performs no dispatch,
census, network access, or credential reads. The pinned backend is
`a95c88151e4b7ad1cbe33f611f37be59cb43a2a1`.

## API

- `load_json(path)` reads at most 1 MiB of strict UTF-8 JSON. Duplicate object
  keys (including escaped aliases), NaN/Infinity, overflowing non-finite numbers,
  invalid UTF-8, BOMs, trailing input and excessive nesting fail closed.
- `validate_config(value)` and `validate_job(value)` return the **same input**
  without mutation, coercion or default insertion. They reject non-JSON Python
  objects, non-finite floats, cycles and documents over 1 MiB when canonically
  encoded. Integer fields require actual integers, never booleans or floats.
- `ContractError.code` is the machine-readable reason. Its displayed message is
  always `Contract validation failed.`; supplied paths, URLs, secrets, schema
  diagnostics and document contents are not interpolated into that message.
- `require_resume(job, now_us, authenticated_authority=None)` **always** raises
  `ContractError` with code `RESUME_AUTHORITY_UNAVAILABLE`, even for malformed
  inputs, plausible claims, a self-asserted `authenticated: true`, or a supplied
  authority object. No clock value or claim bypasses this gate.

The `config-v2.schema.json` and `job-v1.schema.json` retain their field shapes;
this migration updates only their exact backend pin to the AIDE 2 v4 revision.
They define fields,
required properties, closed objects, cardinalities, identity formats and bounds.
Pattern end anchors additionally require actual end-of-string: a trailing
newline is not a valid identifier. `memory`, action `args` and `outcome` remain
open JSON objects where the schemas intentionally permit them; closed envelope
objects reject unknown nested fields. Schema validity is not authenticity.

## Configuration semantics

Server URLs use `ws`/`wss`; recorded-model URLs use `http`/`https`. All URLs require
a host and reject userinfo, query/fragment delimiters (even empty), whitespace,
control characters, backslashes, malformed ports and percent-encoded hosts.
Only literal loopback IPs or `localhost` permit plaintext. No DNS lookup grants
an exception; private LAN, wildcard and ambiguous numeric hosts require TLS.
Outside loopback the supervisor must use verified TLS (certificate and hostname
verification enabled); accepting a secure scheme here is not a handshake proof.
The schema exposes no disable-verification escape hatch.

Server IDs are unique. Binding operations include `mc.stop`, `mc.goto`, `mc.dig`,
`mc.place`, `mc.reply`; events include `body.appeared`, `body.gone`, `mc.state`.
Health port 8080 is reserved and yields `RESERVED_HEALTH_PORT`.
Move-block source and target differ. Helper/player identifiers follow the actual
`spec/v0.1/defs.json` formats (`h_`/`p_`, at most 72 characters), not a UUID-owner
assumption. SDK action IDs AND wire correlation IDs are exactly 32 lowercase hex;
logical reducer IDs are distinct and retained in `logicalId`.
State and token paths are canonical absolute POSIX strings: no relative paths,
`//` prefix, dot/parent components, repeated separators, trailing separator
(except `/`), backslashes or control characters. This is lexical validation only.
The supervisor separately checks private ownership/permissions and rejects
symlinks, unsafe parents and filesystem races before use. Validation neither
opens token paths nor establishes their filesystem safety.

## Exact field ownership and compatibility

All top-level fields below are REQUIRED; there are no defaults or extension bags.
The JSON schemas are authoritative for nested required keys and numeric bounds.

| configVersion2 field | Meaning |
| --- | --- |
| `configVersion`, `interfaceVersion` | Exact integer 2 and exact string `0.1`; other versions fail before launch. |
| `state`, `surface` | Private durable root and immutable SDK surface identity. |
| `binding` | One `coglet`, actual wire `body`, keyed wire `owner`, explicit `operations`/`events`. |
| `servers` | 1..128 unique `id`, validated `url`, separate private `tokenFile`. |
| `backend.revision` | Exact immutable pinned source commit; not a supplied executable. |
| `recordedModel` | Validated `url` and separate private `tokenFile`; no provider/model or code loading. |
| `limits` | `grantUs`, `minIntervalMs`, `actionDeadlineUs` (2..60 seconds), `shutdownMs`; no renewal. Deadlines advance from dispatch time, capped by the original grant window; expiration refuses rather than extending authority. |
| `health.port` | Local product readiness/liveness port; 8080 reserved. |
| `job` | Stable `id`, exact kind `move-block`, fixed `params.from`, `params.to`, `params.block`. |

| job schemaVersion1 field | Meaning |
| --- | --- |
| `schemaVersion`, `job`, `goalHash` | Exact integer 1 and immutable original typed goal plus canonical digest. |
| `memory` | Bounded JSON state from the landed pure reducer; not config, credentials or authority. |
| `actions` | At most 256 unique logical IDs, complete immutable SDK `wire`, checkpoint `status`, actual `outcome` or null. |
| `status` | `admitted`, `running`, `done`, `failed`, `uncertain`, `resume_refused`; no implicit success. |
| `authorization` | Keyed owner/body/coglet/surface, one host session, original SDK grant epoch, backend pin, host-local single-use `routeEpoch`. |
| `audit` | `sourceHash` identifies the actual policy bytes; `configHash` binds the validated secret-free config snapshot. |
| `resumeAuthority` | Null or complete reserved producer/claimRevision/custodyRevision/resource identities+aliases/authenticated/observedAtUs/expiresAtUs record. Always inert today. |

`routeEpoch` is a host-local enrollment/launch identity, NOT a server claim lease
or a replacement for the actual Connector route token/generation. The latter are
recorded by the authenticated endpoint audit and enforced at its final send.
`sourceHash` plus the backend pin and qualified immutable image ID are audit
provenance, not publisher identity or a signed authority assertion.

Unknown/missing fields and structural errors yield `INVALID_SCHEMA`; the wrong
configuration/job version or bool/float version yields `INVALID_VERSION`. Semantic
codes include `INVALID_JSON`, `JSON_TOO_LARGE`, `INVALID_PATH`, `INVALID_URL`,
`TLS_REQUIRED`, `DUPLICATE_SERVER`, `MISSING_OPERATIONS`, `MISSING_EVENTS`,
`INVALID_GOAL`, `GOAL_HASH_MISMATCH`, `DUPLICATE_ACTION`,
`ACTION_AUTHORIZATION_MISMATCH`, `INVALID_OUTCOME`, `RESERVED_HEALTH_PORT`.
The supervisor adds typed private-state/authority/backend errors; stderr includes
only codes and static source basenames/line numbers, never supplied values.

There is NO automatic migration from foundation configVersion1, legacy memory,
receipt-only state, or another product schema version. v1 still uses its original
explicit peer enrollment and receipt-only drain behavior. A new v2 state root is
required; existing product job state refuses restart rather than replaying or
silently rebinding it. No arbitrary downgrade or mid-job image replacement is
qualified. B must consume these exact landed schemas; any later contract change
requires a separately authorized version/migration design.

## Journal semantics and immutable identity

`goalHash` is lowercase SHA-256 of the UTF-8 encoding of
`json.dumps(record['job'], sort_keys=True, separators=(',', ':'), allow_nan=False)`
(default `ensure_ascii=True`). The hash covers the complete job identity and goal,
not memory, status or outcomes. Key insertion order does not affect the hash.
Source and target must differ in journals too.

Every logical action ID and every wire action ID is unique across the journal.
Each wire coglet and grant epoch matches journal authorization. The journal
retains exact wire ID, correlation, deadline, capability and arguments; validation
never regenerates or normalizes them. Before dispatch the supervisor must persist
the immutable goal/hash and logical-to-wire mapping. On subsequent writes it must
compare against those persisted originals: a stateless validator cannot detect
an attacker who rewrites both a goal and its hash, or rewrites both an action and
its matching outcome. A hash is an integrity check, not a signature or approval.

Prepared actions have null outcomes. Any non-null outcome matches the wire ID
and correlation. A successful entry requires both entry status `succeeded` and
outcome status `succeeded`; neither admission, acceptance nor an unmatched event
is success. Success also requires existing adapter evidence shape:

```json
{
  "id": "<wire action id>",
  "correlation_id": "<wire correlation>",
  "status": "succeeded",
  "result": {"source": "adapter", "result": {"status": "done"}}
}
```

The inner adapter result is a nonempty object with `status: done`; additional
adapter evidence is retained. Structural evidence validation does not prove
server origin: the supervisor must obtain terminal outcomes from its authenticated
live adapter path, not a model or caller-provided completion claim.

## Resume remains unavailable

`resumeAuthority` fields are reserved for a future qualified server-owned
producer. Structurally valid claims are inert; custody issue #296 gates **all**
resume. Only a new live, non-resume supervisor may run. `ObservedJobRuntime`
remains product-unreachable. No recovery import, self-authenticated boolean,
resource alias, freshness interval, persisted successful status or journal hash
provides resume permission. This API intentionally offers no alternative gate.

## Verification

From the repository root:

```sh
.runtime-venv/bin/python -m unittest discover -s connector/runtime/product -p test_contract.py -v
```

Tests are offline and exercise strict parsing, bounds, unknown nested fields,
versions and boolean confusion, unsafe URLs/paths, required bindings, backend
pinning, immutable-goal hash coverage, action identity, adapter success evidence,
and unconditional rejection of forged resume authority. `jsonschema` is required
and is already installed in the runtime test environment.
