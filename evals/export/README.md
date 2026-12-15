# Offline decision trajectory export

`node evals/export/trajectories.mjs INPUT.json OUTPUT.json [validationFraction]`

This is an offline eval/fixture conversion, not a training or inference runner.
It imports only Node built-ins. OUTPUT must not exist. All input is validated
before any output is written. The default validation fraction is 0.2.

Input is a JSON array of complete session envelopes, version 1:

```json
[{
  "version": 1,
  "seed": "42",
  "runId": "eval-2026-12-14-001",
  "sourceRevision": "0123456789abcdef0123456789abcdef01234567",
  "model": {"provider": "fixture", "name": "recorded-planner", "revision": "v1"},
  "provenance": {"source": "fixture", "visibility": "public", "realPlayers": false},
  "decisions": [{
    "bodyObservation": "Only the observation shown to the body at this decision",
    "mindSent": "Exact recorded mind output, not the executed/repaired replacement",
    "disposition": "accepted"
  }]
}]
```

Required invariant: the input producer supplies one complete ordered game per
exact `(seed, runId)` tuple. Duplicate game envelopes are refused, not silently
split or concatenated. Seed and run ID are nonempty strings; use the same exact
strings for repeated exports. There is no implicit provenance from paths, no
model call, no tape repair, and no conversion of arbitrary wire/private tapes.
Existing recordings lacking these fields require explicit producer evidence;
do not manufacture metadata merely to pass export validation.

Only `eval` or `fixture` source with explicit `public` visibility and literal
`realPlayers: false` is admitted. Missing/unknown run ID, source revision, or
model provider/name/revision is an error. Only the documented fields are
accepted, so owner chat/hidden world snapshots cannot sneak in as extra fields.
The caller remains responsible for accurately classifying input and for making
`bodyObservation` contain only information actually visible at that time. This
is a metadata guard, not a detector for misclassified private text.

Output is one JSON document containing `train`, `val`, and a versioned split
policy. Each partition contains whole-game conversations plus original
provenance, seed, run ID, source revision and model record. Game IDs are JSON
encoded tuples (not delimiter joins). A game's SHA-256 first unsigned 32-bit
big-endian word divided by 2^32 is compared with the validation fraction. Input
order, turn count and model/source revision do not affect membership. Games are
sorted by game ID with locale-independent string comparison. Keep the fraction
fixed across dataset versions; changing it intentionally changes membership.
Small corpora may have an empty partition; no forced per-turn balancing occurs.

Each observation becomes a user message. Only `accepted` mind output becomes an
assistant label. `rejected`, `capped` and `repaired` outputs are preserved as
JSON-encoded user context marked `contextOnly: true`, never assistant messages
or masked assistant labels. Unknown dispositions fail closed. Disposition must
describe the whole original candidate: a capped/repaired candidate is never
`accepted`, even if its replacement executed successfully. A later independently
accepted candidate can be a label. No privileged memory, final world state or
owner chat is inserted. This format is intended for inspection/eval tooling;
no training adapter is included. The separate opt-in [typed numeric bridge](numeric-bridge.README.md)
accepts explicit Minecraft feature/operation records, never inferred prose.

Tests: `node --test evals/export/trajectories.test.mjs`.
