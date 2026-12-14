# World tape codec (slice 1 of idea #145)

`world-tape.mjs` is an opt-in, local, offline library. It turns already-trusted
observation projections plus validated wire-log rows into one gzip NDJSON tape,
or refuses with a named `WorldTapeError.code`. Nothing calls it automatically.

    import { buildWorldTape, decodeWorldTape, writeWorldTapeFile } from './world-tape.mjs';
    const tape = buildWorldTape({ snapshot, poses, blocks, actions, wireRows }, { forbid: [...names, ...secrets] });
    writeWorldTapeFile('run.world-tape.jsonl.gz', tape);   // exclusive 0600 file; never overwrites
    decodeWorldTape(bytes);                                // bounded re-validation

Inputs (all plain objects, explicit allowlists, unknown fields refused):

- `snapshot`: `{at, min{x,y,z}, size{x,y,z}, palette[minecraft:ids], runs[[paletteIndex, count]]}`; runs must cover `size` exactly.
- `poses`: `[{at, actors:[{actor, x, y, z, yaw?, pitch?}]}]`; `actor` is a `p_`/`h_` pseudonymous ID only.
- `blocks`: `[{at, x, y, z, block, actor?}]`.
- `actions`: `[{trace, seq}]`, the caller's claim of wire action `id` and wire-log `seq`.
- `wireRows`: validated wire-log rows (`validateSession`); only `id`, `seq`, method, helper ID, status and result `seq` are copied.

Output rows: `snapshot | poses | block | action`, time-ordered (snapshot first). An
`action` row is `{trace, seq, receipt_seq, op, body, status}`.

## Invariants

- No player names, chat, prompts, model replies, credentials, hashes of text, mind tapes or free-form strings reach the tape. Strings are limited to trusted pseudonymous IDs, `minecraft:` block IDs, canonical action UUIDs, known schema operation names and fixed status enums. Callers must supply account-hash/helper IDs, not names prefixed with `p_`/`h_`; shape validation cannot establish provenance. `forbid` is a last-line scan that refuses the whole tape.
- Each `action` must match exactly one `to_adapter` wire action with the same `seq` and exactly one later same-session/server/generation/body receipt with `cause_seq === action.seq` (result or error) with non-redacted credentials. Missing, ambiguous, reused, mismatched or foreign joins refuse (`join_failed` / `invalid_wire_log`).
- Trusted JSON input is traversed with a 20M-node, 256MiB string/primitive/key-byte and depth32 budget before wire-log validation. No arbitrary object graphs/accessors are supported. Decoder row/type/entry counts are bounded as well; decoding validates format, not external wire provenance.
- Compressed cap 25 MiB (`MAX_COMPRESSED_BYTES`); limits on decompression output, snapshot cells/runs, palette, pose frames/entries, blocks, actions, wire rows and row size. Callers may lower but never raise them.
- Over the cap, only poses are decimated, deterministically (strides 2..64, first and last frame kept). If that cannot fit, the build refuses (`tape_over_cap` / `tape_over_limit`). Output is built whole in memory; a file write is exclusive and removed on failure, so there are no partial rows.
- No network, viewer, upload, recorder hook or adapter change; no schema file under `spec/` is added or changed.

## Explicitly deferred (idea stays open)

`connector/bin/trace.mjs export`, `--upload traces`, the recorder that builds tapes from live state pushes, `spec/v0.1/log/world-tape.json`, the Paper containers/RCON final-state acceptance, and `ops/replay-viewer`.

Test: `node --test connector/test/world-tape.test.mjs`.
