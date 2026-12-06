# Offline helper timeline and needs-help queue

This is a static forensic file generator built on the private version-1 wire log
landed in #219/#44. It is not a server, game controller, production runtime host,
world replay engine or report/retention service. No adapter code or rule changes,
model/provider selection, network calls, credentials or external assets are added.

## Generate a page (Node 22+)

From the repository root, after `npm --prefix driver ci`:

    node ops/timeline.mjs /private/wire.jsonl --body h_example
    node ops/timeline.mjs /private/wire.jsonl --body h_example --journal /private/mind.jsonl --out /private/view.html
    node ops/timeline.mjs /private/wire.jsonl --action action-EXACT_ID --journal /private/mind.jsonl --out /private/action.html

Open `timeline.html` (the default) or the chosen output directly in a browser.
Copying the HTML alone is sufficient; it works with networking disabled. Output
is exclusively created with mode0600; existing files and symlinks are never
overwritten. Input must be a regular nonsymlink NDJSON file, <=32MiB/100,000 rows,
<=1MiB per row, with a final newline. Close recording before snapshotting. Invalid
schema, sequence gaps, malformed tails, ambiguous action IDs, foreign/duplicate
journal anchors and ambiguous owner histories fail closed. CLI diagnostics do not
print raw rows, identifiers, paths or exception objects.

Every selected helper step is shown in recording/causal order, not sorted by a
possibly regressing wall clock. Expand a row for connection generation,
session/endpoint/action fingerprints, causal-parent link and the recorded content
fingerprint. Given an original action ID, the existing #44 causal lookup selects
its helper before rendering. The page does not put the original ID in its HTML.
A `mc.reply`/`villager.say` action and a `shown` receipt are distinct rows; missing
receipts remain unknown. Local decision and recorded-model data remain hashes:
there is intentionally no prompt/reply/text reconstruction from another journal.

## Trusted host journal

Wire errors or `mc.stuck` alone do not prove a job ended in owner help. Without a
host journal the page explicitly reports the queue unavailable. To supply one,
call `journalStep` after the real reducer has returned, with its authentic trace
anchor and authenticated owner, and append non-null returned records to a private
journal. Example host-side pseudocode (not a new runtime deployment):

    import {appendFileSync,fsyncSync} from 'node:fs';
    import {journalStep} from './ops/timeline/journal.mjs';

    const output = reducer(event, memory); // call exactly once
    const record = journalStep(triggerTrace, event, memory, output, {
      owner: authenticatedOwnerId // p_..., NEVER from wire/model prose
    });
    if (record) {
      appendFileSync(journalFd, JSON.stringify(record)+'\n');
      fsyncSync(journalFd);
    }
    memory = output.memory;

`triggerTrace` is the actual received #44 wire context for this helper, or the
recorded local context associated with the delivered recorded-model response.
It must exist in the supplied wire recording. It is not an outbound action.
Keep the host journal complete for the selected recording window; a partial
journal cannot prove later recovery. Call the projection on every reducer step,
not only on failures. It records changes of job ID or status; a new job/recovery
or terminal transition removes an old help entry. Same-helper repeats and new
sessions do not create duplicate queue rows. This is latest *recorded* job state,
not live fleet health, delivery confirmation or absence-of-later-events proof.

The version1 journal has exactly: `version`, `session`, `seq`, `body`, `owner`
(an owner fingerprint), `job` (job-ID fingerprint), `job_kind`, `state`, `cause`,
and `help_emitted`. Only fixed job/state/reason enums survive. `needs-help` plus
an emitted `mc.reply` creates a queue entry; emitted means reducer output, not a
claim that moderation/transport delivered the line. Causes come from typed
failure fields or a matching stuck event, never inferred from prose. Unknown
causes remain `unknown`. Other mind memory formats need their own checked host
projection, not a guessed mapping into this one.

The journal is a trusted local host artifact, not a signed attestation. Schema and
anchor checks cannot authenticate a journal forged by its file owner. It grants
no owner/action authorization. Keep journals/logs in the deployment's existing
private custody; no retention policy, upload, public sharing or production host
integration is implied.

## Queue, grouping and replay meaning

The queue includes only the selected helper's owner and one latest qualifying
entry per helper, grouped by reason code and job kind, oldest timestamp first
(file order breaks ties). All linked helper timelines are embedded in the same
HTML, so links still work offline. If an included helper's journal spans different
owners, generation fails rather than exposing ownership history.

Each entry includes a fingerprint-based command to regenerate the static view;
substitute private local log/journal paths. This is forensic replay/inspection,
not world/model replay or action resubmission. #44 deliberately does not retain
lossless text/world inputs; do not invent them. Automatic GitHub idea filing is
not implemented: this version has no network or write-to-tracker authority.

## Privacy boundary

HTML uses a closed projection even when an input log is schema-valid but has
unexpected raw values. No raw body/server/session/action/job IDs, names, player
observations, chat, coordinates, prompts, model replies, errors, evidence, map
keys or filesystem paths enter the page. Only the selected owner's hashed
pseudonymous ID is displayed; foreign-owner helper timelines/queue entries are
excluded. Fixed operation/status/cause enums, times and sequence/generation
numbers remain readable. Unknown values are `unknown`, never interpolated.
Fingerprints support joins, not a proof of anonymity; the HTML is still private.
CSP disallows network content, scripts, frames, base changes and forms. There are
no scripts, remote fonts, analytics, CDNs, active controls or live service.

## Verification

    node --test ops/timeline/*.test.mjs
    npm --prefix ops test

`story.mjs` executes the real small-job reducer: come -> in-flight goto -> matching
stuck -> needs-help + stop + private help output. WireLog records the event,
decision, recorded-model fingerprint, attempts and observed fixture receipts.
The test checks exactly one `stuck/come` queue entry, safe links, clearing and
cross-session deduplication, same-owner grouping, foreign-owner exclusion,
malformed inputs and hostile payload privacy. It is an offline reducer/log
fixture, NOT a Paper/gameplay, production host or live-model claim.

Optional actual-browser proof, with Playwright installed outside runtime deps:

    CRAFTMAX_PLAYWRIGHT=/absolute/path/to/playwright/index.mjs node ops/timeline/browser-check.mjs

Install the browser separately with that Playwright version's `playwright install
chromium`. The probe opens generated file:// HTML with browser networking disabled
and HTTP routes blocked, expands details, follows the queue anchor, checks all
recorded rows, scans raw player text, and tests390px mobile overflow. It prints
JSON counts; it does not silently skip if the browser is unavailable. No browser
or Playwright dependency is needed to generate or view a report.
