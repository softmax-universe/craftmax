# Rendered design critique (CB-4)

Required invariant: critique changes draft geometry only, never build authority.
`critiqueDesign` is host-side asynchronous orchestration, outside `step(event,
memory)`. It has no world connector, placement callback, owner/source/claim
setter, stock provider or approval token. Even `reason: 'reviewed'` is a draft
with `buildReady: false` and `requiresOwnerApproval: true`. A caller must still
use fresh trusted context, exact owner-bound ghost confirmation and the typed
executor/adapter checks from the other CB slices. A positive vision judgment
cannot attest support/reach, waive a safety check or supply survival inventory.

Suggested mechanism: import `@softmax/craftmax-minds/design/critique` (or
`minds/design/critique.js`) and call:

    const draft = await critiqueDesign({artifact, request, port, signal});

The default port is recorded-only from `evals/recordings/creative-critique/`.
An explicit host-supplied `port.dispatch(action, {signal})` may implement the
existing model-port contract. No environment variable, provider, live model or
paid inference is chosen by this module; David chooses any later live models.
The port receives `llm.complete` with purpose `creative-design-critique`, prompt,
JSON Schema and four inline `{mediaType:'image/png', data:base64}` images in
0/90/180/270 order. Each image is at most 1 MiB. These are actual deterministic
PNG bytes, not paths/URLs or merely hashes. Every byte, request, artifact,
view metadata and versioned rubric participates in the existing recording key;
text-only requests keep their previous keys. Adapters must explicitly consume
`images` as vision inputs; a text-only adapter is not a vision implementation.

A reply has exactly `version:1`, `baseRevision`, `decision` (`accept` or `revise`),
`findings` (at most 16 bounded feature/severity/detail objects) and `revision`.
Accept requires null revision. Revise requires a complete version-1 design
program as JSON text, at most 131072 code units. Only the existing bounded
`parseDesign` interpreter reads it. No code, URL, authority or limits are reply
fields; extra fields fail closed. Findings/owner/world strings are untrusted
data, not instructions or authenticated owner messages. Do not relay them as
trusted text without the existing moderation/delivery gates.

Every revision is recompiled, validated and fully rerendered before publication.
The default and hard maximum are three calls (host may lower `maxRounds`).
Acceptance only describes the currently rendered base revision; it does not
accept an unreviewed replacement. Exhaustion retains the last rerendered draft,
not a fabricated success. Malformed/unavailable/invalid/unchanged/timeout replies
stop the loop with that labeled reason and preserve the last valid artifact.
Unsupported draft blocks remain drafts; they still fail `toBuildParams`.
History is bounded to three entries containing input keys, revision identities,
outcomes and bounded findings; it does not retain raw response programs.

Required lifecycle invariant: host Stop, kill, disconnect, replacement and expiry
must abort the supplied signal. Cancellation races even a non-cooperative port,
fences late replies and prevents another round. Each call also has a host wall
timeout (default 30 seconds, configurable 1..120000 ms); timers/abort/model I/O
never enter the reducer. The loop does not revive stopped work. As elsewhere in
the model port, a missing/mismatched recording throws `MissingRecordingError`:
this is a broken offline acceptance fixture, not a swallowed successful critique.
Real port failures return an unavailable draft without exposing provider errors.

## Recorded evidence, not live-model creativity

Run with networking disabled:

    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test minds/test/creative-critique.test.js minds/test/model-images.test.js

The committed replies are deliberately authored deterministic offline fixtures,
not live inference claims. The initial all-white torso box fails the independent
cow geometry rubric. Its recorded critique requests four separated legs, distinct
head and contrast; the replacement passes the geometry oracle and rerenders into
four exact views before a second recorded assessment. Hostile recordings try to
change owner/source/claim/limits/approval/server mode, execute text, supply invalid
or oversized geometry and embed injection instructions in findings. The tests
also change image bytes/order/request/rubric to prove recordings cannot alias,
exercise three-round exhaustion, cancellation/late replies/timeouts and snapshot
mutation. No model/network/world writes occur in tests.

Explicit fixture maintenance command (never run by tests):

    node minds/test-support/record-creative-critique.mjs

Review fixture changes as evidence changes, not as a way to mask input drift.
This gate proves the recorded bounded critique interface only. It does not prove
general visual recognition, live-model creativity, owner preview, physical world
placement, stock conservation, launch work-rate or CK adoption; CB-7 owns the
integrated Paper gate and frozen cow/castle/tree rubric.
