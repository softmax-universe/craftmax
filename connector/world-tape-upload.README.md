# Explicit world-tape upload transport (Part of #145)

`world-tape-upload.mjs` is an unconnected, opt-in transport leaf. It does not
record, validate, gzip, downsample, read files, discover configuration, exchange
credentials or run automatically. Recorder/schema/codec/viewer/CLI integration
remain separate work. This is CraftMax's world-tape export profile, not a coglet
runtime capability or a general artifact uploader.

Required invariant: the caller supplies already validated, privacy-projected
world-tape gzip bytes only. Never pass mind tapes, prompts, model replies, chat,
player names or an arbitrary file. The leaf cannot prove the provenance of opaque
bytes; its type/size checks are not privacy validation. Keep private mind-tape
rules in `evals/replay/README.md` intact.

Suggested invocation from a trusted host after validation and operator consent:

    import { uploadWorldTape } from './world-tape-upload.mjs';
    const result = await uploadWorldTape({
      worldTapeBytes: validatedGzipBytes, // Buffer or Uint8Array; no path accepted
      traceId: runTraceId,
      config: { enabled: true, baseUrl: tracesOrigin, credential: accessToken },
    });

No config, anything other than `enabled: true`, or a missing/blank credential
returns `{status: 'disabled'}` with zero network calls. No ambient environment
is read. The caller obtains an appropriate scoped access token separately; this
leaf does not accept a token provider, refresh it, or fall back to legacy auth.

An enabled call copies the exact nonempty byte view (at most 25 MiB inclusive),
then makes one raw-binary `PUT /v1/artifacts` with canonical query metadata:
`traceId`, `appId=craftmax`, `name=world-replay.jsonl.gz`. Content-Type is
`application/gzip`; there is no JSON/base64/multipart wrapper or Content-Encoding
transformation. The endpoint must be an HTTPS origin without userinfo, path,
query or fragment. Only `allowLoopbackHttp: true` permits an HTTP stand-in at
literal `127.0.0.1` or `[::1]` (not a DNS name). Redirects are never followed.

The wall deadline defaults to 10 seconds and `config.timeoutMs` must be an
integer from 1 through 60000. A request is aborted on completion or timeout.
The injected `fetchImpl` test seam receives the same abort signal and must obey
it to stop underlying work; even an uncooperative implementation cannot keep
the returned promise pending past the wall deadline. There is no retry, queue,
checkpoint or uncertain-outcome replay.

`{status: 'accepted', httpStatus}` means only an HTTP 2xx was received, not that
remote storage or replay validity was verified. All network/HTTP/redirect/timeouts
throw fixed code `world_tape_upload_uncertain`; a server may have stored the
bytes before failure. Reconcile separately; never automatically retry. Response
bodies and headers are not parsed or returned. No logger is called and no
request, response, URL, credential, body or underlying error cause is attached
to diagnostics. Pre-network refusals have fixed named codes.

Offline proof only (synthetic credentials/data and actual loopback HTTP):

    node --test connector/test/world-tape-upload.test.mjs
    npm --prefix connector test

These tests prove byte equality, one request, zero-network defaults, exact size
boundary, deadline, redirect and uncertain failures. They are not remote-service,
Paper, privacy-validator, live-model or viewer acceptance. No actual remote
upload is performed.
