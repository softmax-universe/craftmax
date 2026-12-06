# Actual negotiated-limit wall hour (Part of #41-D)

Required invariant: sustained real Paper traffic for at least 3,600 unaccelerated
wall and monotonic seconds, under the authenticated hello budgets, with zero
`rate_limited`; raw wire outcomes reconcile with independent adapter audit and
owner-visible recorded replies. This is one helper, not fleet capacity or runtime
conformance. Issue #41 remains open; only its actual-hour box is satisfied here.

## Passing capture

[20261205-41d-durable-v2](20261205-41d-durable-v2/) pins capture source
`6fed2541e5ebe57844cbd86fb257896c97f97628`. The source tree was clean, Node
v22.21.1 had no `NODE_OPTIONS` clock override, and the fixture used
`performance.now()` with actual wall timestamps. No provider/model was called.
The real owner remained online; replies crossed the production owner-bound text
gate with a private world-wide ledger, not a template/filter bypass.

- Begin: 2026-12-05T11:06:00.550Z; end: 2026-12-05T12:06:00.807Z.
- Wall duration: 3,600,257 ms; monotonic duration: 3,600,256.744192 ms.
- Raw events: 125,108. Authoritative actions/receipts: 25,011 distinct IDs,
  comprising 24,969 inventory queries and 42 recorded owner-visible replies.
- Local paced refusals: 24,968; adapter `rate_limited`: 0. No reconnect or replay.
- State events: 25,010; maximum complete UTF-8 envelope: 1,448 / 65,536 bytes.
- Rolling-second peaks: connection 9 / 200, body 9 / 20, state 9 / 20.
- Maximum adjacent action gap: 251.266063 ms; first-to-last action spans the hour.
- Executed plugin SHA-256:
  `de257cf33f52fd76b8cdd357185198f268ecc0e7b96bf201f611292a312933a3`.

`counts-provenance.json` records the detached wrapper, six source hashes, raw
counts, exact begin/end records and capture exit 0. `verification.json` records
independent raw reconciliation. `deployment.json` pins the executed plugin;
`SHA256SUMS.json` covers nine raw/provenance/wrapper files. The isolated EC2 host
was disposable and subsequently terminated by the capture prerequisite. None of
that host's credentials or server state is required to verify the archives.

Suggested mechanism, from repository root:

    node connector/paper/verify-hour.mjs docs/evidence/connector-hour/20261205-41d-durable-v2 --gzip
    npm --prefix connector test

The current verifier checks the historical capture, without relabeling it as a
run of a later integrated HEAD. Latest-head unit/Java/doctor/CI gates are separate.
The ordinary connector regression includes this real archive and synthetic
negative controls. The hour itself stays outside PR smoke. To reproduce a fresh
capture, use the command and owned-server boundaries in `connector/README.md`;
a detached durable host with every-exit evidence preservation is a suggested
mechanism, not a requirement to use a particular scheduler.

## Retained failures and bounded compatibility proof

- `interrupted-90199e60/`: original pool run was cut off before the hour by a
  worker runtime limit. Its raw partial counts are not acceptance evidence.
- `20261205-41d-durable/`: first durable run failed before sustained traffic when
  the current production text gate suppressed a fixture missing trusted context.
  `verification-failure.txt` and capture provenance retain the failure.
- `20261205-41d-first-reply-smoke/`: bounded real Paper proof of the shared
  owner-bound configuration and unchanged reviewed corpus. It is not an hour;
  the initial stale synthetic fixture failure is retained alongside the fix.

The passing v2 capture followed the compatibility fix. Failed captures were not
rewritten, shortened, accelerated or counted as successful hours.
