# Private report snapshots (#72)

`ops/report` is a read-only, opt-in sidecar. It answers helper-ID/time lookups
against an explicitly selected, closed version-1 wire-log snapshot plus an export
of existing owner-confirmed journal lines. It never calls an adapter, reconstructs
hashed text, sends actions, chooses a model, or adds collection to a running host.
The reference Paper test is a disposable fixture, not an operator deliverable or
a deployed reporting system. Operator report IDs can be mapped to helper/time by
the operator's existing tools; this API accepts helper IDs directly.

## Start and query

Install the driver and Connector dependencies (`npm --prefix driver ci` and
`npm --prefix connector ci`). Supply a separate report bearer, at least 32 bytes,
in a private regular file (0600); never reuse an adapter/runtime credential or put
it in argv, a URL, a checked-in config, or a shell history. The operator holds this
credential; its issuance, delivery and TLS/proxy deployment are external to this
opt-in service. It binds only to loopback; use a trusted authenticated TLS front
end or SSH forwarding for remote use. Do not expose plaintext HTTP externally.

```sh
CRAFTMAX_REPORT_TOKEN_FILE=/private/report.token CRAFTMAX_REPORT_PORT=8080 \
  node ops/report/serve.mjs /private/wire.ndjson /private/owner-lines.ndjson /private/lookups.ndjson
```

The service prints only its loopback URL. `POST /lookup` requires
`Authorization: Bearer ...` and a JSON body:

```json
{"body":"00000000-0000-0000-0000-000000000001","from":1700000000000,"to":1700003600000}
```

Times are integer UTC Unix milliseconds, `[from,to)`, at most one hour. The
request is capped at 4096 bytes. Default response is JSON; `Accept: text/html`
returns one readable, escaped, script-free page. No query-string credentials,
cookies or browser local-storage credential handling is provided. For example,
this client reads a token file without putting its value in arguments:

```python
import json, pathlib, urllib.request
query = {"body": "00000000-0000-0000-0000-000000000001",
         "from": 1700000000000, "to": 1700003600000}
request = urllib.request.Request("http://127.0.0.1:8080/lookup",
    data=json.dumps(query).encode(), headers={
        "Authorization": "Bearer " + pathlib.Path("/private/report.token").read_text().strip(),
        "Content-Type": "application/json", "Accept": "text/html"})
with urllib.request.urlopen(request, timeout=10) as response:
    pathlib.Path("/private/report.html").write_bytes(response.read())
```

Both the response and any saved page contain private evidence. Use private
parent directories, filesystem access controls and `umask 077`; do not commit
real snapshots or pages. Responses have `no-store`, `nosniff`, and a deny-all CSP.

## Evidence and completeness contract

- Wire envelopes come unchanged from `connector/WireLog` (#44). Closed NDJSON
  must end with a newline; sequence gaps, malformed/contradictory causal scope,
  duplicate scoped actions and backwards per-session timestamps refuse startup.
  Files are regular, non-symlink snapshots, at most 256 MiB / one million rows.
  Startup validates, copies, freezes and indexes by helper; restart explicitly to
  use a new snapshot. No implicit tailing or retention policy is introduced.
- `records` contains in-window events, decisions, model-call digests, requests and
  receipts in timestamp order, retaining source sequence order on equal times.
  `actions` selects requests with a dispatch, receipt or owner-confirmation in
  the window, ordered by dispatch time. `dispatched_in_window` distinguishes
  earlier requests; `shown_at` retains the journal observation time. Root
  receipts with null helper are indexed through the scoped request, leaving
  their original envelopes unchanged. Actual observed
  receipts are joined even outside the window. No synthetic result is
  substituted for a missing receipt. Actual JSON-RPC error responses are retained
  in `error`/`receipts` (including outside-window responses), count toward
  ambiguity, and make `complete: false`; a pre-dispatch matching response refuses
  startup. Source session/server/generation/sequence
  and original action IDs remain in the response.
- A journal export contains only already collected owner-confirmed lines:

  ```json
  {"kind":"owner-confirmed","session":"wire-session-uuid","server":"reference","generation":1,"body":"helper-id","id":"action-uuid","at":1700000000123,"text":"The actual moderated line."}
  ```

  The exporter supplies the existing wire-session/endpoint/helper/action join;
  it must not infer delivery from a requested reply. The lookup requires a unique
  received `done/shown` result whose privacy-projected `evidence.shown` digest
  equals the line, plus exact helper/session/server/generation/action identity.
  Duplicate, foreign, changed, or receipt-less confirmations refuse startup.
  Our Paper fixture uses its independent player-client observation as this
  journal source. No new owner transcript collector or production host is added.
- The readable line is the confirmed moderated result, not the requested text.
  Unavailable confirmed text is explicitly `line_state: unavailable`, never
  unhashed, guessed or taken from a rejected/dropped request. Non-shown results
  have no shown line. Result framing, status/code, operation-specific done
  evidence and projected structure/enums are validated against the current
  schemas through the v1 privacy projection. Hashed free-text length/patterns
  cannot be recovered or revalidated; this is observable-projection validation,
  not certification of the original hidden strings. Contradictory/malformed
  results are retained as `receipt_state: invalid`, never complete, and cannot
  bind a journal line. Missing, duplicate or credential-redacted receipts and
  unavailable shown lines make `complete: false`. Decision/model content stays
  hashed exactly as #44 recorded it.
- `complete` is relative to the configured evidence snapshot. An empty result is
  not proof of no helper activity, nor a claim about unconfigured sessions or
  missing whole files. There is no production collection/coverage promise.

## Access evidence and failure behavior

Every handled lookup writes a fsynced 0600 NDJSON audit entry before releasing
any evidence, including unauthenticated (401) and invalid (400) requests. Entries
contain only version, time, generated request ID, outcome, and (on success) query
hash/action count. They never retain credentials, raw queries, IPs or lines.
Audit unavailable means 503 and no report; errors reveal no file paths or data.
Audit files must be private single-link regular files, not symlinks, with a
complete newline-terminated tail. The CLI rejects audit/input inode aliases
(wire, journal and credential); API embedders supply the same protected paths to
`LookupAudit`. Write/fsync failures latch unavailable until restart. Keep all
paths in trusted private directories; the service does not defend against a
process with the same OS identity maliciously replacing its files. Invalid/too-large request
bodies are refused. SIGTERM/SIGINT closes the listener and audit descriptor.

## Verification

- `node --test ops/report/report.test.mjs`: negative scoping, privacy, auth,
  fsynced audits, failure fencing, escaped HTML, real CLI startup/shutdown and
  one-hour/36,000-action lookup + full HTML rendering (five samples, median <2s).
  The scale corpus is explicitly simulated, not an actual wall-hour capture.
  Snapshot loading is startup cost and is not counted as lookup latency.
- `npm --prefix ops test`: includes the offline report tests; Paper is explicitly
  skipped unless enabled. Existing unrelated fixture skips remain visible.
- With an owned disposable Paper server and `eval "$(demo/server.sh env)"`:
  `CRAFTMAX_REPORT_PAPER=1 node --test ops/report/paper.test.mjs` compares all four
  actual adapter actions/results in order (including a refusal), one confirmed
  owner line, and recorded-port decision/model evidence, through real HTTP.
  An unauthenticated lookup is refused and its durable audit is checked too.
- CI runs offline report tests in `driver-unit`; the actual Paper test belongs
  to `paper-stories-and-soak`, not the fast PR smoke lane.
