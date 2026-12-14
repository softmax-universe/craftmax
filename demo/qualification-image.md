# Internal qualification image budget

Required invariant: this fixture is not a production image. A successful seeded
unit test is not qualification. Until a real build, current scan and full kit
reference/mutant run succeed, this change is UNQUALIFIED and must not land.

## Base and package audit

Both stages pin the official `node:22-bookworm-slim` multi-platform index
`sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070`.
On 2026-12-14 the Docker Registry v2 manifest endpoint returned that digest for
this tag. Its linux/amd64 manifest is
`sha256:7d44e1134e45410e9d513b5b0ca605e0d5b2140eee40fcf77e85f3dded87e4ce`;
the official annotation records docker-node revision
`b2c4882ec26580c99b471818debd76e04aac40d7`, created 2026-12-09.
This is registry identity verification, not a claim of zero vulnerabilities.

Slim removes the full buildpack dependency inventory. Explicit packages remain:
Python for fixture/config/isolation checks, certificates and curl for pinned
asset acquisition/launcher compatibility, unzip for Gradle, and iproute2 for
runtime network isolation checks. The existing JDK, Paper, Velocity, archive,
all suites, isolation controls and single-rule mutant remain unchanged. Slim
compatibility still requires the actual build and complete offline kit run.
No production Dockerfile is changed.

## Scan path audit

`scripts/check.sh secrets IMAGE.tar` runs boundary tests, scans every docker-save
layer (including deleted files), then generic source/image Trivy scans. The
existing `connector/security/scan.py` intentionally publishes only counts/IDs
and blocks secrets; it does NOT enforce a vulnerability budget or preserve DB
provenance. Do not mistake that command alone for this gate.

`scripts/qualification-budget.py` runs Trivy itself with both secret and
vulnerability scanners, without ignore/severity/unfixed suppression. Raw JSON
and scanner stderr never go to logs or the metadata artifact. It preserves
image ID, archive hash, canonical raw-report hash, scanner version and both
vulnerability/Java database metadata plus exact package/advisory occurrences.
Keep the archive private and immutable during scanning. The base label is an
operator cross-check, not cryptographic proof of base ancestry; retain the
exact Dockerfile and build output with the evidence.

Every unclassified vulnerability blocks, regardless of severity or package
class. Each exception matches all seven identity fields exactly, names an
owner and reachability/fix rationale, has a disposition (`not-reachable` or
`fix-unavailable`), and expires within 30 days. A matching exception still
consumes its disposition/severity occurrence budget. Duplicate/stale exceptions
fail. All secret findings fail independently. A changed scanner, stale scan/DB,
missing provenance, or missing executable is unqualified, never a synthetic pass.

## Suggested qualification procedure

Run from the exact candidate commit on a Docker-capable Linux worker with a
pinned Trivy executable and current vulnerability and Java databases:

    python3 -m unittest discover -s scripts -p test_qualification_budget.py
    demo/kit.sh --selftest
    scripts/check.sh secrets IMAGE.tar
    python3 scripts/qualification-budget.py --image IMAGE.tar \
      --policy reviewed-policy.json --cache-dir PRIVATE_CACHE --out evidence.json
    repopt doctor . --run-probes --quiz

Build/save the same Dockerfile/context/image used for the full kit test;
`demo/kit-selftest.sh` currently removes its transient image on exit, so retain a
separately tagged exact build and its build log before cleanup. Retain image ID,
base index/platform digest, archive SHA-256, scanner/database provenance,
classified counts and all kit reports together. Require the current complete
reference inventory, no new skip/failure, and the existing mutant rejection.
Never infer the current inventory from the historical 139-check acceptance.

The policy JSON has `schema: 1`, `base_digest` equal to the index above,
`scanner_version` equal to the audited executable, `exceptions: [...]` and
`budgets: {...}`. Budgets must contain every cross-product key of
`not-reachable|fix-unavailable` and `UNKNOWN|LOW|MEDIUM|HIGH|CRITICAL`, with
nonnegative integer occurrence limits. Start at zero, then classify the real
scan and justify every nonzero budget in independent review. An exception has
`target`, `class`, `type`, `id`, `package`, `version`, `severity`, `disposition`,
`owner`, `reason`, and timezone-qualified ISO `expires`. No wildcard matching.

No real baseline counts or approved exceptions are supplied here: this worker
cannot access the Docker socket and has no Trivy executable. Inventing a
baseline would weaken acceptance. The checker and tests are therefore a
candidate, not an enforced CI gate yet. Wiring a required CI invocation needs
protected-path authority; this card changes no workflow. Do not close #212 or
merge until actual qualification, reviewed baseline and CI enforcement exist.
