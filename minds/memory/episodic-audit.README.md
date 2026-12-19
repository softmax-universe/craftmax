# Episodic fact size regression audit

Required invariant: measured episodic memory consists only of the canonical
persisted places/preferences/reflections projections and their reader-facing
projections. Raw transcripts, procedural boilerplate and arbitrary extra fields
must not become facts. Recovery plans, controller state, bans, deduplication IDs,
checkpoints and pending outboxes are not episodic facts and must not be deleted
to manufacture flat memory growth. This audit never writes memory or grants
execution, visibility or modification authority.

Suggested mechanism:

    node --test minds/test/episodic-audit.test.js
    node minds/memory/episodic-audit.js snapshot.json --reader reader.json
    node minds/memory/episodic-audit.js after.json --baseline before.json --reader reader.json --max-growth-bytes 256

The CLI accepts one JSON snapshot (such as `HelperRuntime.snapshot()`), an
optional baseline snapshot, an optional trusted-host reader context JSON file,
and an explicit nonnegative growth allowance in bytes. It does not follow
checkpoint pointers or mutate helper directories. Default reader is anonymous,
so private/authorless facts remain invisible. Reader contexts must come from
the host, not model claims or delegation. `privacy.js` owns places/preferences
and visibility; `reflections.js` owns typed lessons. The audit reuses both.

Reports contain only counts, bytes, limits and violation identifiers, never
fact text, aliases, coordinates, authors or source paths. Each category's bytes
are UTF-8 compact JSON plus one newline, including empty `{}`/`[]`. Persisted
places/notes caps reuse `CAPS` (16384/4096); reflections reuse their 4096-byte,
16-row projection bound. Reader facts and repeated-failure lessons use the same
category byte ceilings. Total bytes sum the three separately serialized
categories, not the entire checkpoint or a prompt wrapper. `inputBytes` counts
the full supplied snapshot solely for input accounting, not episodic growth.
Tokens, live inference quality and physical competence are not measured.

With a baseline, each surface's signed total byte delta is reported separately;
positive growth beyond the allowance fails. Default allowance is zero. Legitimate
new facts need an explicitly measured allowance; growth on one surface cannot
be offset by shrinkage on the other. Without a baseline, only absolute category
caps are checked and `growth` is null. Reflections measure the bounded canonical
projection, not discarded rows in an oversized legacy collection. Unknown fields
are ignored as facts, not diagnosed as semantic content: this is a structural
regression audit, not a prose classifier or a scan proving all checkpoint fields
free of private text. A new reader-projection field requires revisiting this
contract/test; do not add a parallel privacy allowlist here.

CLI exit codes: 0 passed, 1 measured limit violation, 2 invalid input/arguments.
Errors are generic so JSON parser excerpts cannot disclose private content.
Reads are bounded to 1 MiB per regular file; pure inputs are bounded to 1 MiB,
20000 visited nodes and 32 nested levels. Cycles, accessors and non-JSON values
are rejected. Pure API accepts ordinary JSON data, not adversarial JS proxies.

The regression exercises real `HelperRuntime` save/reopen/readMemory for 20
synthetic episodes: positive places/preferences/repeated-failure lessons survive;
raw text/unknown procedure fields do not inflate projected facts. Recovery and
outbox content survives independently. Separate tests cover actual positive
fact growth, absolute cap breaches, privacy scope, malformed/oversized input,
and CLI integration. These offline fixtures do not qualify Paper no-reset
execution, model learning, distilled motor competence or physical delivery.
