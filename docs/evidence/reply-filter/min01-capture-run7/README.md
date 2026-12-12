# Historical MIN01 measurement captures

These are actual public-CLI `US-MIN-01` executions on an isolated disposable Paper
26.4-53 server, not full35/both-class acceptance. The reference adapter was built
from integrated main ddf9b059 plus capture tooling. No adapter/server source was
changed for this evidence.

Each class passed all three public CLI views (wire, owner, server). Each had 86
text actions, 104 fields, four menus/22 menu fields, zero actual moderation drops
and zero rewrites. `paper-text-audit.jsonl.gz` retains the 172 corresponding real
adapter records. The wire files contain actual redacted SDK records; gzip only
reduces storage, with no record filtering after capture. Injected failures are not
part of these two positive executions.

Source identities are historical and deliberately NOT refreshed:

- minor: 8da73cb7752ff585ac601931821f578eecd9930b at execution start. Measurement-only
  report validation edits were made during that execution; this is not a clean
  exact-head qualification and must not satisfy current-source acceptance.
- adult: e7e605a49445dd129f4fd7c9acd04d20bc208baf at execution start, the assembled
  source after exact-membership validation and fixture-census additions.

The aggregate report correctly remains `complete:false`, `accepted:false`:
68 story/class combinations were not run and the minor source differs from the
report source. Do not interpret its partial per-class counters as full story rates.
All `.stdout`, `.json`, `.wire.jsonl` and adapter-audit files are gzip-compressed.

Run 7 validation: capture report regressions 6/6, send-site census 50/50, authored
237-case red-team corpus 237/237 on each recorded/obedient port with zero unsafe
lines. Evals suite: 1304 passed, 2 skipped, zero failures. Gradle test successful.
Full driver suite before the census fix: 2058 passed, one failure (the two new
fixture modules absent from the reviewed census), one skip; the exact census
suite passed after adding only those two fixture-only entries, no sends or new
product routes. This is not a claim that all full-suite/hosted acceptance is done.

Required next work: freeze the implementation source before running all 35
selected stories under both classes using `evals/replies/stories-paper.mjs` with
an owned Paper fixture. Preserve resumable output durably across worker runs;
individual MIN01 compositions took about 15 minutes per class here. Never restart
all cases merely because a worker workspace was replaced. Resume accepts only
matching source records; do not rewrite historical source hashes. Run current
full driver tests, doctor, independent review, exact-head hosted CI and land the
focused PR only after full actual-Paper acceptance is satisfied. No PR was opened
or inline cold review run in this attempt.
