# Connector security evidence (#73)

Scope: reference connector, no the host server staging credentials, no live model and no
production runtime/image approval. ADR: [ADR-001](../../adr/001-connector-security.md).

## Commands and observed results

Run from the repo root with Node 22+, Python and the pinned demo JDK:

| Command | Observed output |
| --- | --- |
| `npm --prefix connector test` | 108 tests, 108 pass, 0 fail/skip |
| `npm --prefix driver test` | 863 tests, 863 pass, 0 fail/skip |
| `export JAVA_HOME="$(demo/jdk.sh home)"; (cd adapter && ./gradlew --no-daemon test)` | BUILD SUCCESSFUL; JUnit XML: 443 tests, 0 failures/errors/skips |
| `python -m unittest discover -s connector/runtime -p 'test_*.py' -v` in the hash-locked runtime environment | 26 tests, OK (includes real child audit canary and authority/kill tests) |
| `python connector/runtime/run_conformance.py` in that environment | actual pinned upstream: total 11, passed 9, failed 0, skipped 2 runtime-role-only cases (not claimed as surface passes) |
| `node --expose-gc --max-old-space-size=128 connector/security/fuzz.mjs` | 1,000,000 malformed frames rejected, 0 crashes; post-warmup heap spread 8,760 bytes, RSS spread 262,144 bytes |
| `scripts/check.sh secrets` (final integration, no image argument) | 16 socket/parser/redaction tests + 5 layer-scanner tests pass |
| `TRIVY=... scripts/check.sh secrets ../qualification-image-rebased.tar` (retained snapshot) | 14 socket/parser/redaction tests + 5 layer-scanner tests pass; image: 17 layers, 39,245 regular files, 1 config, 0 credential findings |
| `npm --prefix connector audit --omit=dev` | found 0 vulnerabilities |
| `python -m pip_audit -r connector/runtime/requirements.txt --no-deps --disable-pip` | No known vulnerabilities found (after cbor2 5.9.0 override) |
| `TRIVY=... python connector/security/scan.py` | connector: 0 secrets, 0 vulnerabilities |
| `TRIVY=... python connector/security/scan.py --image ../qualification-image-rebased.tar` | image: 0 secret findings; 5,372 package/advisory occurrences, 2,979 unique IDs; inventory is NOT a zero-vulnerability claim |
| `PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes --quiz` | PASS, 97 checks |

`fuzz.json` contains the seed, ten equal category counts, duration and every
100k-frame post-GC heap/RSS checkpoint. It calls the exact production
`decodeFrame` (including the production schema validator), not a second parser.
The fixed 128MiB heap and asserted 16MiB heap / 64MiB RSS spread guard against
retention. This is a finite deterministic decoder fuzz run; the separate eight
real socket attacks prove disconnect, pending cancellation and route cleanup.
It is not a million network reconnects, arbitrary-input formal proof or a soak.

Compressed raw test output is retained beside the JSON captures.
`post-mesh-*.log.gz` captures the final main integration; the first complete
Java run failed an inherited mesh rotation timing assertion (442/443), followed
by an unchanged full rerun passing443/443. Both outputs are retained; no
infrastructure cause is asserted. An earlier180s shell timeout interrupted Java
after the Node/runtime suites had passed, and is not counted as a Java pass. Runtime tests
used a venv created with `uv venv ../security-venv` and
`uv pip install --python ../security-venv/bin/python --require-hashes -r connector/runtime/requirements.txt`.
The Python requirements are a host security override, not edits to byte-pinned
upstream SDK files. The old cbor2 audit identified PYSEC-2025-90,
PYSEC-2025-238 and PYSEC-2026-2123 (six marker-expanded occurrences of three IDs).

## Image and scanner provenance

The actual existing `demo/kit-selftest.Dockerfile` image was built locally with
Docker (not a synthetic image substituted for the fixture):

    demo/kit.sh
    docker build -f demo/kit-selftest.Dockerfile -t craftmax-security-73 .
    docker save craftmax-security-73 -o ../qualification-image-rebased.tar
    TRIVY=... scripts/check.sh secrets ../qualification-image-rebased.tar
    TRIVY=... python3 connector/security/scan.py --image ../qualification-image-rebased.tar

Image identity and archive hash are retained in `provenance.json`. The large
archive itself is not committed and contains no the host server credentials. It is a current
internal qualification fixture snapshot, not the future #46 production runtime image.
Final subsystem tests were rerun after merging main `dbb8059`; later integration
of `9c78518` adds docs/eval scenes and the main-owned compact worker note without
changing driver/connector/adapter inputs. The retained image
scan remains explicitly the `87c59d4` snapshot identified below, not a rebuilt
image of the later integration head. The new inherited close diagnostics and
security redaction fixes do not relabel or invalidate the captured image's identity.
Source adapter/spec/driver inputs are based on main `87c59d4`; the connector and
scan code are the PR delta. The final root build uses the restrictive
`.dockerignore`; heavy CI uses the existing explicit git-archive context.

Trivy 0.77.0 download archive SHA256:
`c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6`
(for the downloaded Linux-64bit archive, verified by `install-trivy.sh`).
Vulnerability DB v2 updated `2026-12-05T07:03:35.145195347Z`;
Java DB v1 updated `2026-12-05T00:59:54.688808025Z`.
`image-scan.json` retains all unique advisory IDs; raw matched source/secret
snippets are deliberately never printed or committed. The all-layer scanner
inspects lower layers even when later whiteouts delete their contents; negative
controls include a canary crossing a 64KiB chunk and a config/history leak.
Its narrow token/file detection complements Trivy, not a universal classifier
of opaque or encoded secrets. PEM-looking binary strings alone are not used as
a credential classifier. Real serving credentials are excluded, not baked into
a layer and then deleted. The encrypted hello necessarily carries the bearer;
only diagnostic wire logs are redacted.

The qualification vulnerability inventory is filed separately as [idea #212](../../ideas/qualification-image-hardening.md),
with its own small design PR #213. This PR adds repeatable reporting and blocks
all secret findings; it does not silently impose or claim an unmeasured zero-CVE
base-image budget. #212 owns classification, remediation and a justified CI
vulnerability budget. Production packaging/credential lifecycle remain #46/#45.

CI: fast PR driver job runs dependency audits, secret regressions, the million
frames and source scan. Existing heavy main/scheduled/manual kit qualification
scans the built image's every layer/config plus generic secret/vulnerability
inventory before the offline reference/mutant run. No heavy Paper suite was
added to PR triggers. Exact-head demo status and PR merge are recorded in the
PR/card handoff; local test counts are not substituted for hosted CI.
