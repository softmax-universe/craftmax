# Offline parse measurement (deferred #139)

Run from the repository root, with no network or model access:

    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node minds/programs/measure.js path/to/corpus.json

Exit 0 means valid corpus and completed scoring, NOT a model-quality or launch
gate pass. Exit 1 means malformed/missing/oversized corpus; stdout is empty and
stderr is fixed text that cannot echo replies. Input is a JSON object, at most
16 MiB, with exactly `version: 1`, `kind` (`fixture` or `recorded-model`) and
`records` (1–10,000 entries). Empty corpora are errors, not vacuous success.

Each entry has exactly:

- `id`: unique nonempty string.
- `provenance`: exactly `provider`, `model`, `size` (`small` or `mid`), `source`,
  `captured_at` (real UTC ISO timestamp, seconds or three fractional digits), and
  `request_id`. All other metadata strings are nonempty, <=512 characters, no
  ASCII controls. Source should reference the reviewable original artifact,
  containing instruction/request, original reply and any repair prompt/reply.
- `original`: the original reply as a string, not an already-parsed object.
- Optional `repair`: one repair reply string, allowed only if original fails
  parsing. No arrays/multiple turns. A missing repair counts as no recovery.

Duplicate IDs or `(provider, model, request_id)` tuples are errors. The same
source request cannot be counted in multiple strata. No model/provider identifiers
are selected here; authored tests use `fixture` / `authored` placeholders. Do not
commit private model transcripts without owner authorization.

The report groups by declared provider/model/size, sorted deterministically. It
includes total originals, first-pass successes, repair attempts, repair successes,
and cumulative `within_one_repair` successes. Percentages use total originals,
not repair attempts. Invalid reply syntax/schema counts as failure; invalid
corpus metadata aborts the whole report, never excludes a row. The parser's 32,768
character/tree/depth/repeat bounds apply. Kit/claim, intent, safety and world
execution are NOT graded. No replies or source transcript content are emitted.

Fixture reports always say `is_model_measurement: false` and
`coverage_complete: false`, even with both strata. Recorded reports say
`provenance_verification: declared-only; source authenticity requires owner review`.
`coverage_complete` requires recorded mode and both small/mid strata; it does not
certify sampling design, model size, source authenticity or owner approval. A caller
can lie in metadata: review source artifacts before publishing any model rate.
Nothing in this harness selects a model or authorizes collection/live inference.

    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test minds/test/program-measurement.test.js

All examples in that test are synthetic fixtures, including the metadata-only
recorded-mode branch test. Their percentages are never model measurements.
