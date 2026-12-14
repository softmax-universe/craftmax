# Local world-tape viewer (idea #145, M6 ops leaf)

A bounded offline observation viewer. `tape.mjs` is a pure browser/Node module;
`viewer.html` uses that same validation and playback module, with a flat-colour
X/Z canvas and integer Y slice. No uploads, remote assets, textures, embedding,
network client, live spectator, model/mind/chat tape support or video export.
Offline fixtures and CLI/UI smoke are not Paper, physical or product qualification.

## Run locally

    node --test ops/replay-viewer/tape.test.mjs
    node ops/replay-viewer/play.mjs /private/path/run.jsonl
    python3 -m http.server 8766 --bind 127.0.0.1 --directory ops/replay-viewer

Open `localhost:8766/viewer.html`, then select a private local file. The server
serves only viewer source; the selected tape is read in browser memory, not sent
to the server. Modules require HTTP rather than `file:` in many browsers. Bind
loopback only and stop the server when done. The CLI reads a regular file, checks
initial/final/reset/forward equality, and prints state to stdout (keep it private).
Tests exercise this CLI against a temporary file and malformed/invalid-UTF-8 files.
No installation, credentials or network access is needed for playback/tests.

## Explicit viewer input subset

Complete UTF-8 NDJSON with a final newline, one JSON object per row. No gzip in
this leaf: explicitly decompress locally first, with a bounded tool, if needed.
There is no format guessing, automatic coordinate rounding or lossy adaptation.
Unknown fields/types/ops and missing required fields refuse the entire load.

- First and only `snapshot`: `{type:"snapshot", at, min:{x,y,z}, size:{x,y,z},
  palette:["minecraft:stone",...], runs:[[paletteIndex,count],...]}`. Runs cover the
  positive size exactly, x-fast then z then y. All cells in that box are observed;
  air must be explicit `minecraft:air`. No inferred cells outside it.
- `block`: `{type:"block", at, x,y,z, block:"minecraft:dirt", actor?}`. The cell
  becomes observed even outside the snapshot. Other unseen cells stay unknown.
- `poses`: `{type:"poses", at, actors:[{actor,x,y,z,yaw?,pitch?},...]}`. A row
  replaces the current visible actor set; missing actors are not extrapolated.
- `action`: `{type:"action", at, trace, seq, receipt_seq, op, body, status}`.
  `trace` is `action-` plus a lowercase UUID; positive safe-integer sequences
  require `receipt_seq > seq`. Neither sequence nor trace may be reused.
  `body` is an actor ID or null. The operation subset is `mc.goto`, `mc.look`,
  `mc.dig`, `mc.place`, `mc.stop`, `mc.query`; statuses are `done`, `rejected`,
  `failed`, `cancelled`, `timed_out`, `error`. Actions are displayed annotations,
  never executed or used to infer blocks. The viewer does not establish wire joins.

Coordinates (including poses) are integers in ±30,000,000, and the snapshot's far
corner must fit. Optional angles are finite within ±10,000. `at` is a nonnegative
safe-integer millisecond timestamp, nondecreasing. Equal-time order is snapshot,
block, poses, action. Multiple different block cells at one timestamp are valid;
duplicate cells, pose frames, actors in a frame, actions or snapshots refuse.
Actor IDs match `[ph]_[0-9A-Za-z_-]{1,70}`, not display names. Block IDs match
`minecraft:[a-z0-9_/.]{1,120}`. No free-form labels/text are accepted. Shape cannot
prove that an ID is really pseudonymous: only use privacy-reviewed projections.

PR #520 was inspected read-only at `50119f4b5f2ffe9266f9aaa9607eb85d9b03b0e0`.
Its snapshot/poses/block/action field shapes and tie ordering are compatible;
this viewer intentionally accepts a smaller bounded subset (notably integer
poses, operation subset, duplicate refusal and lower limits). Fractional poses,
unsupported actions, large codec output and gzip must be refused, not silently
changed. There is no import from connector, schema or codec and no dependency on
that PR landing. The RLE scan order above is the viewer contract; external
producers must explicitly agree on it rather than assuming unspecified ordering.

## Playback and bounds

`parseTape(text, lowerLimits?)` validates privately and returns a frozen handle
with `frames`, `actors`, `start`, `end`. `createPlayback(handle)` exposes
`seek(frame)`, `reset()`, `select(actorOrNull)`, `state()` and `cellAt(x,y,z)`.
Frame zero is the initial snapshot; each subsequent row is a frame, even at the
same timestamp. Seeking rebuilds from the snapshot in bounded linear work, so
backward/reset/forward results match fresh playback. Selection survives reset
and never changes world state. `cellAt` returns null for unknown, distinct from
observed air. Returned state is detached from internal data. No growing cache.
The HTML Play button advances one row per 200ms (not timestamp interpolation).

Hard ceilings, optionally lowered but never raised:

| Budget | Limit |
| --- | ---: |
| UTF-8 input bytes | 4 MiB |
| Individual row bytes (including snapshot) | 1 MiB |
| Rows | 10,000 |
| Total unique observed cells | 65,536 |
| Palette entries | 256 |
| Total distinct actors / per pose frame | 128 |
| Total pose entries | 32,768 |
| Validation work (rows + expanded snapshot cells + pose entries) | 500,000 |

Input/row byte limits apply before JSON parsing; cell counts apply before RLE
expansion. Per-seek work is at most the admitted rows, cells and pose entries,
plus bounded state copying/sorting for display. Browser drawing visits at most
the admitted cells and actors. No evaluation of tape strings, HTML insertion or
network API; text uses textContent/Option/canvas text, with a deny-network CSP.

Malformed JSON, partial final rows, invalid UTF-8 file input, incomplete RLE,
unsupported data and bound violations refuse; browser replacement clears old
playback even on refusal. Like PR #520's NDJSON format, there is no end marker or
signed manifest: a syntactically complete prefix ending at a row boundary cannot
prove capture completeness. This viewer never claims that such a prefix is a
complete physical run or an authoritative final world state.
