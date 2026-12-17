# Offline build-quality report

This is the BQ-4 reporting subset, not a scheduler, provider, live runner or
nightly/physical qualification. It reads persisted evidence without changing
scores or promotion policy. The existing evals test wildcard runs its tests in
CI; no live models are called.

## CLI

From the repository root (Node 22+):

    node evals/build-quality/report.mjs --input candidate.json \
      --baseline previous.json --assets assets.json --out quality.html

`--baseline` and `--assets` are optional. Output is one self-contained HTML file
with embedded PNG contact sheets, static CSS, no scripts or external requests.
An existing output (including a symlink) is refused, never overwritten. Errors
return nonzero; an observed regression is displayed, not an operational error.
There is no threshold override: comparisons use `scoring.mjs::compareRuns` and
the frozen scoring policy (currently a strict Elo drop >30).

Input is the persisted `{report, results?}` object. `report` is the JSON form of
`scoring.mjs::summarize` or `runPaperRun`'s report, including `contentDigest`,
`inventoryDigest`, `samples`, counts, cohort and diagnostic fields. The original
content digest is checked before rendering. It is a consistency check, not
proof of authenticity or physical execution. Scores are not regenerated.

`results` may be omitted or sparse. Full persisted results can provide hard
checks/honesty failures and judge rubric reasons; the existing `run.mjs` compact
projection supplies only sample status/reason/checks. Missing details and Elo
are explicitly unknown. Details are diagnostic attachments, not part of the
summary content digest, and never replace its scores. Supplied candidate/capture
image identities, case/cohort identities and graded recognition/rubric image
bindings must agree with the summary. Omitted identities in compact results do
not invent a judge binding or rubric reason. No raw `capture.png` JSON buffer is
used: provide PNGs explicitly instead.

The asset manifest is a JSON array, with paths relative to the current working
directory (not the manifest):

    [{"runId":"candidate-run-id","sampleId":"cow-0","path":"./cow-sheet.png"}]

Each entry must address one scheduled sample of the candidate or baseline. PNG
bytes must hash to that sample's `imageDigest`; duplicate or unknown bindings,
broken paths and mismatches fail the command. Omitted assets render a visible
unavailable placeholder, not a successful capture. Contact sheets are the
persisted eight-view PNGs; the renderer does not fabricate or re-render scans.
Only explicit local regular files are read. URLs (including `file:`), network
paths, final-component symlinks and special files are refused. PNG dimensions,
chunk bounds and CRCs are checked; the browser decodes the embedded PNG.

All dynamic text is HTML-escaped. A restrictive content security policy blocks
scripts/network resources. This is offline presentation of trusted-owner local
artifacts, not a hostile multi-tenant execution sandbox.

## API and bounds

    import {renderReport, readReportJSON} from './report.mjs';
    const html = renderReport({candidate, baseline: null, assets: []});

The synchronous API returns HTML and does not write. `readReportJSON(path)`
performs bounded local JSON reads. Neither API mutates caller objects. Limits
are fixed, exported as `LIMITS`, and not caller-overridable: 8 MiB combined JSON,
256 scheduled samples per run, 512 assets, 4 MiB per PNG, 24 MiB total PNG bytes,
4096 pixels per dimension, 40 MiB HTML, 100,000 JSON nodes, depth 48 and 16,384
characters per string. CLI JSON files individually also have an 8 MiB read cap.

Partial/stopped, ungraded, errored and calibration-invalid results preserve all
scheduled/graded/failed/error/ungraded/missing counts and the scheduled coverage
denominator. Diagnostic and baseline eligibility remain visibly persisted
status, never new approval. Complete quality-only runs without pairwise custody
keep unknown Elo. Incompatible cohorts/inventories/opponent/image bindings are
not comparable even when numeric scores match. Unknown regression is not false.

Verification (offline, subprocess CLI coverage):

    node --test evals/build-quality/test/report.test.mjs
    node --test evals/build-quality/test/scoring-custody.test.mjs
