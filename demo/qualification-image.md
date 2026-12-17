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
Python for fixture/config/isolation checks, certificates, unzip (build stage
only) for Gradle, curl (build stage only) for pinned JDK/Paper/Velocity
acquisition, and iproute2 for runtime isolation checks. Runtime curl was
removed: `server.sh`/`jdk.sh`/`mesh.sh` skip download when the copied cache
exists, and the selftest container uses `--network none`. The existing JDK,
Paper, Velocity, archive, all suites, isolation controls and single-rule mutant
remain unchanged. Slim compatibility still requires the actual rebuild and
complete offline kit run. No production Dockerfile is changed.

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

The metadata artifact now also retains scanner `status` and `fixed_version`
(empty when the DB publishes none). Those fields are not exception-identity
keys and never auto-qualify a finding. A `fix-unavailable` exception is
rejected unless `fixed_version` is empty and `status` is one of
`affected`, `will_not_fix`, `fix_deferred`, or `end_of_life`. Descriptions
and secret match strings are still dropped.

## Suggested qualification procedure

Run from the exact candidate commit on a Docker-capable Linux worker with a
pinned Trivy executable and current vulnerability and Java databases:

    python3 -m unittest discover -s scripts -p test_qualification_budget.py
    demo/kit.sh --selftest
    scripts/check.sh secrets IMAGE.tar
    python3 scripts/qualification-budget.py --image IMAGE.tar \
      --policy reviewed-policy.json --cache-dir PRIVATE_CACHE --out evidence.json
    repopt doctor . --run-probes --quiz

The runner saves the exact built image to `OUT.private-security/image.tar`
(mode 0600, parent 0700), outside the Actions report-upload tree. It retains this
archive even on failure; remove it under the local private-evidence retention
policy when no longer needed. Never upload raw layers after a failed secret scan.
Sanitized `OUT/security/budget-evidence.json` retains scanner/image/DB metadata
without secret matches. The all-layer secret scanner runs before the budget gate.
The built image is still removed on exit; retain its build log with the archive. Retain image ID,
base index/platform digest, archive SHA-256, scanner/database provenance,
classified counts and all kit reports together. Require the current complete
reference inventory, no new skip/failure, and the existing mutant rejection.
Never infer the current inventory from the historical 139-check acceptance.

The runner uses the checker's built-in zero policy (Trivy 0.77.0, no exceptions,
all disposition/severity budgets zero). There is no environment budget override.
A standalone `--policy` file is supported for independently reviewed classification;
it is not implicitly adopted by the runner.

The policy JSON has `schema: 1`, `base_digest` equal to the index above,
`scanner_version` equal to the audited executable, `exceptions: [...]` and
`budgets: {...}`. Budgets must contain every cross-product key of
`not-reachable|fix-unavailable` and `UNKNOWN|LOW|MEDIUM|HIGH|CRITICAL`, with
nonnegative integer occurrence limits. Start at zero, then classify the real
scan and justify every nonzero budget in independent review. An exception has
`target`, `class`, `type`, `id`, `package`, `version`, `severity`, `disposition`,
`owner`, `reason`, and timezone-qualified ISO `expires`. No wildcard matching.

## Observed qualification evidence (not a classified baseline)

Existing `demo.yml` dispatch run
[49475094164](https://github.com/softmax-universe/craftmax/actions/runs/49475094164)
completed successfully on candidate commit
`70b06d2b86462a63484420905e91bc147a6feb5f` on 2026-12-15. No workflow was
changed. All twelve group/variant shards and the aggregate passed. The retained
`kit-qualification/qualification.json` reports 22 suites, 154 reference checks
passed, zero failures and zero skips; the mutant reports 153 passed, exactly
one failure (unsupported-version rejection in `connection`), and zero skips.
This is the current inventory, not an assertion that only 139 checks ran.

The core/reference job (152304701200) built image
`sha256:c28ba1e90ab788df97cb4dfdf5af9605cc304cc2d6b32e2450ac1b150c5b37cc`.
Its build log resolves the pinned index and linux/amd64 manifest recorded above.
The existing `CRAFTMAX_SCAN_IMAGE=1` path ran the all-layer secret check and
generic Trivy scan successfully. The generic scan reported zero secrets and
755 vulnerability occurrences. These are observed inventory counts, NOT
classified findings, approved exceptions, or evidence of exploitability.
The installer verified the pinned Trivy 0.77.0 download. The existing scan
output does not retain the archive hash, package-level classification or DB
metadata required by this budget checker; the transient archive/image were
removed by the selftest cleanup. Do not reconstruct those missing facts from
advisory IDs or aggregate counts. The job invoked `demo/kit-selftest.sh` directly,
not the separate `scripts/check.sh secrets IMAGE.tar` acceptance command.

A later provenance-aware run of `scripts/qualification-budget.py` on an
authorized Linux Docker host against a `docker save` of this candidate
(`314511ff2b80b249389322c148c0b1c51e1a8518`) produced private evidence, not a
baseline. Observed provenance: Trivy `0.77.0`; image config
`sha256:271fca62da0e789fab3ca3e2440489181bd34fa5a2c6072a9216b3ae9c13dbf1`;
archive `sha256:b5cae89cc6bf5099a2e345854269d44321137d21c25c8c840e4c65c0aa4a22f9`
(629208064 bytes); canonical report
`sha256:c5c91dc8f90c0f1f7c56a588aa6e37d414a5b1435ae92bb3de4fadc9a58f6c3d`;
VulnerabilityDB v2 updated `2026-12-15T07:15:34Z` downloaded
`2026-12-15T08:33:28Z`; JavaDB v1 updated `2026-12-15T01:02:55Z` downloaded
`2026-12-15T08:33:43Z`; scanned `2026-12-15T08:33:45Z`. The zero-budget policy
failed closed: `qualification budget: UNQUALIFIED` with 755 occurrences
(415 unique IDs; CRITICAL 4, HIGH 185, MEDIUM 319, LOW 221, UNKNOWN 26;
os-pkgs 593, lang-pkgs 162) and zero secrets. No exceptions were supplied.
That scan's evidence omitted `status`/`fixed_version`; it cannot justify
`fix-unavailable` rows. Do not treat these counts as a reviewed budget.

A subsequent scan using the status-aware checker at
`20749ae7dc86a4f4c7466406eac937d6027c533f` retained all 755 occurrences and
zero secrets. Its image config ID is unchanged; its saved archive hash is
`sha256:e06d7e7fd35420f4ce71f56fa41c314387d0f13a65b479dbb43191345f8b6aeb`
and canonical report hash is
`sha256:72c4239ef490ca95bb3dcd4663f6b6a20f2604c117a6747c02b31977617f12a1`.
The scan completed at `2026-12-15T08:55:41Z`, using the scanner and DB metadata
above. Scanner statuses were `affected` (382), `fixed` (211), `fix_deferred`
(132), and `will_not_fix` (30); all 211 `fixed` rows had a nonempty fixed
version. The zero-budget gate returned exit 1, UNQUALIFIED. This is retained
inventory, not approval to except those findings; in particular, the 211 rows
with reported fixes cannot receive a `fix-unavailable` disposition.

The earlier `scripts/check.sh secrets IMAGE.tar` attempt failed because local
npm dependencies were missing. After locked installs for connector, driver,
and sdk/js, that exact command was rerun on the status-aware archive with the
pinned Trivy executable on PATH: exit 0. All-layer scanning reported 15 layers,
21,262 files, one config, zero leaks; generic scanning reported zero secrets.
The generic scan is not a vulnerability-budget pass.

The local `demo/kit.sh --selftest` run exited 124 at its external timeout after
18 reference suites reported passes, with no local final qualification verdict
or mutant result. This is not a substitute for the completed dispatch above
and is not a local full-selftest pass. No checks were disabled or skipped to
turn the timeout into success.

Fresh seeded budget tests: 19 pass. `repopt doctor . --run-probes --quiz`
passes 164 checks after locked dependency installation. Pool workers still
lack Docker; the authorized host's Docker 29.1.3 ran the image scans above.
No classified baseline or approved exceptions are supplied.

## Unclassified inventory (status-aware scan; not a baseline)

The 755 zero-budget failures at `20749ae7` break down as 593 debian os-pkgs,
77 jar, 53 node-pkg, and 32 gobinary (`kit/driver/node_modules/@typescript/typescript-linux-x64/lib/tsc`).
Scanner statuses: affected 382, fixed 211, fix_deferred 132, will_not_fix 30.
The 211 rows with a nonempty `fixed_version` cannot receive `fix-unavailable`.
Highest explicit-package counts on that image: curl+libcurl4 84 (runtime,
now dropped pending rebuild proof), python3.11 family 80 (required by
`kit-isolation.py`/`validate-bind.py`/config write), jackson-databind 26 and
other Paper/Velocity/adapter jars, and Node `tar`/devkit packages from
`npm --prefix /kit/driver ci`. Distro libc/util-linux/zlib rows with fixes
still need remediation (a newer pin or verified package updates); on
2026-12-15 the same `node:22-bookworm-slim` index digest still served.
No exceptions, budgets, or reachability claims are recorded from this inventory.

## Runtime-curl removal: observed rebuild at `21360e3`

The exact commit was rebuilt on Docker 29.1.3 with the original sanitized
kit build context. Registry verification on 2026-12-15 again returned the
same pinned index and amd64 manifest. The final image has no curl executable,
curl package or libcurl4 package; Python and iproute2 remain. The unchanged
`kit-isolation.py` passed under `--network none --cap-drop ALL` with
`no-new-privileges`, and the JDK/Paper/Velocity caches are present.
This is preflight evidence, not the full reference/mutant verdict.

Trivy 0.77.0 completed a provenance-aware scan at
`2026-12-15T15:39:26.215633+00:00`. Image config:
`sha256:887534a1059269d045b0cdef1cd2cb19388cb559e1f45def87f580013b0770ce`;
archive (627733504 bytes):
`sha256:0a362efeb3f4b531bf9e6d41d954b1e0432985e8dff2f04bc3d2af5d6c1d8ae3`;
canonical report:
`sha256:127982775ee5a6d395794b91806818271b238244caae9b1f4b92bc727e29d250`.
The scanner retained VulnerabilityDB v2 updated
`2026-12-15T07:15:34.800201293Z`, downloaded
`2026-12-15T08:33:28.382378892Z`, NextUpdate
`2026-12-16T07:15:34.800201193Z`; JavaDB v1 updated
`2026-12-15T01:02:55.759074556Z`, downloaded
`2026-12-15T08:33:43.933162597Z`, NextUpdate
`2026-12-18T01:02:55.759074155Z`.

The zero-budget checker returned 1, UNQUALIFIED: 662 occurrences (500 debian,
77 jar, 53 node-pkg, 32 gobinary), zero secrets. Severity counts: CRITICAL 4,
HIGH 174, MEDIUM 296, LOW 162, UNKNOWN 26. Status counts: affected 332,
fixed 211, fix_deferred 89, will_not_fix 30. The total decreased by 93 from
the prior scan; curl/libcurl4 occurrences decreased from 84 to zero.
All 211 rows with fixed versions remain blocking. No policy exception or
reachability conclusion was inferred from package removal.

`bash scripts/check.sh secrets ../curl-drop-image.tar` returned 0 after
locked connector/driver/sdk installs. All-layer scan: 15 layers, 21195 files,
one config, zero leaks. Generic source/image scans both reported zero secrets;
the generic image scan reported 694 vulnerability occurrences, not the 662
from the retained classified scan (different scanner cache/invocation).
Neither count is an approved baseline; generic success is a secrets-only gate.
Private archive/evidence/build/secrets logs remain together under
`/home/ubuntu/.cache/qimg-t_72ed2255c53e4c84/curl-drop-*` and
`curl-check-secrets.log`. Full `demo/kit.sh --selftest` was started separately
against the same commit, with no checks disabled and an external 1800-second
bound. At the 2026-12-15 16:32 UTC readback the launcher and test container were
no longer active. No `curl-selftest.rc` or `qualification.json` was retained;
do not infer an exit code or a full qualification pass from their absence.

The host-backed `reference/report.json` reports `pass`: 22 suites, 154 passing
checks, no failures or skips (SHA-256
`6f2cda539d4e1b16bf542462065e6286d4891b1a36814b5f3e5beaef5141890b`).
The `version-check-disabled/report.json` reports `incomplete`: 13 suites,
123 passing checks and the expected single unsupported-version rejection
failure, with nine suites not completed (SHA-256
`cf0278e828fd413060cc85bcc286771c609e127f872a3a452eb1240390806aed`).
The partial mutant result is not acceptance: the remaining suites must finish,
with no other failure or skip, before the image can qualify. The earlier full
Actions result predates runtime-curl removal and cannot fill this gap.

## Authorized CI path (expanded runner/scanner scope; no workflow edit)

The user authorized `demo/kit-selftest.sh` and `connector/security/scan.py`
in addition to the original four paths. No workflow or production image changed.
The existing Actions qualification call now always saves the built image, runs
`scripts/test_qualification_budget.py`, runs the all-layer secret check, and
calls `scan.py --qualification-out ... --cache-dir ...` on that same archive.
This mode delegates to the provenance-aware checker and propagates its exit
status; it cannot fall back to the legacy counts-only scan. `CRAFTMAX_SCAN_IMAGE=0`
is no longer an opt-out. All existing reference/mutant verification is unchanged
and remains required after the security gate passes.

The legacy generic `scripts/check.sh secrets IMAGE.tar` path remains secrets-only,
not a classified-budget pass. The runner's built-in zero policy deliberately
blocks every unclassified occurrence. Historical 662-count inventory is not a
current scan or an approved budget; do not invent exceptions to make CI green.
A reviewed classified baseline and actual full qualification remain prerequisites
to landing, not prerequisites to wiring this fail-closed gate.
Do not close #212 or merge until the complete post-curl-removal selftest,
provenance-aware classified scan, reviewed baseline, exact required acceptance
commands and CI enforcement exist.

## Runner enforcement: observed exact-head run at `790421b5`

The authorized Docker host (Docker 29.1.3) built the rebased candidate and ran
`demo/kit.sh --selftest` through its new unconditional security gate on
2026-12-17. The all-layer scanner reported 15 layers, 21195 files, one config,
and zero leaks. The provenance-aware gate returned exit 1, UNQUALIFIED, with
699 vulnerability occurrences and zero secrets. Conformance did not start:
this is proof of enforced rejection, not reference/mutant qualification.

Retained provenance:

- image config: `sha256:383cc309a6f9b5e3039f952835fb47c8855054e1c83630d10630f14d96eafeec`
- archive: `sha256:f1c1ed499e5e5bcc4bd69f9ae5ea668dbd2bf8fb32a6d16d169127b0224c68eb`
- canonical report: `sha256:be7d42434f73bfb45f80ab8903c597c7baaf7fd32d9aed4354a521550d5da6d1`
- scan time: `2026-12-17T09:04:21.966448+00:00`; Trivy 0.77.0
- VulnerabilityDB v2: updated `2026-12-17T07:10:57.883525801Z`, downloaded
  `2026-12-17T09:04:03.839826817Z`, next update `2026-12-18T07:10:57.883525561Z`
- JavaDB v1: updated `2026-12-17T00:59:36.466956448Z`, downloaded
  `2026-12-17T09:04:20.354668595Z`, next update `2026-12-20T00:59:36.466955707Z`

Severity counts: CRITICAL 4, HIGH 187, MEDIUM 320, LOW 162, UNKNOWN 26.
Statuses: affected 366, fixed 214, fix_deferred 89, will_not_fix 30.
All 214 fixed rows have reported versions (53 debian, 75 jar, 54 node-pkg,
32 gobinary); none may receive a fix-unavailable exception. No exception or
nonzero budget was supplied. The exact saved archive also passed
`scripts/check.sh secrets IMAGE.tar` (exit 0), after locked dependency installs.
That command remains a secrets-only gate.

The build/selftest log, metadata evidence, private archive, and secrets log are
retained on the authorized host beneath
`/home/ubuntu/.cache/qimg-t_72ed2255c53e4c84/run58-*`.
Seeded tests: 21 pass, including real subprocess delegation through scan.py with
an explicitly seeded scanner, new-finding/secret/scanner-failure rejection, and
private non-overwriting evidence. These are not real-scan substitute evidence.
`repopt doctor . --run-probes --quiz` passes 166 checks after rebasing main;
one pre-existing source-hash-freeze warning remains. Independent exact-head
cold review at `790421b5` returned request_changes for the missing classified
baseline and incomplete full qualification; verdict telemetry was recorded.
No review approval or landing claim is made.

## Available-fix remediation: observed run at `189a6880`

On 2026-12-17 the Docker Registry API still returned the same pinned index and
amd64 manifest. The final stage now upgrades inherited Debian packages before
installing the required fixture packages. It installs the locked production
Node dependencies with `--omit=dev`, then removes the unused npm/npx installer.
The kit runs JavaScript directly; the compiler is not a conformance dependency.
No server, proxy, production dependency lock or qualification check was changed.

Two actual builds/scans on Docker 29.1.3 measured these changes:

- `c3a5be13` (distro upgrades): 646 occurrences, zero secrets. Debian findings
  with reported fixes decreased from 53 to zero; 483 Debian, 77 jar, 54 node-pkg
  and 32 gobinary occurrences remained.
- `189a6880` (also omit compiler/remove npm): 562 occurrences, zero secrets;
  483 Debian, 77 jar and two node-pkg. There are 77 occurrences with reported
  fixes (75 jar, two node-pkg). The zero-budget gate returned 1 before conformance.

The second scan's retained provenance is:

- image config: `sha256:8b4145b9fcefdac491e850bfdbe3fc400ae96d4dfa6f9d1ba4dae30c25fee72e`
- archive: `sha256:13e83c52d55757647ce587d33eed77609d7bd82a31102b270ffa784a4ca5d96c`
- canonical report: `sha256:346b8c3589dac09c455daaf7e6316f1acda7662075dd75f2e60cb02ed95a44f3`
- scanned `2026-12-17T09:28:16.829175+00:00`, Trivy 0.77.0
- VulnerabilityDB v2: updated `2026-12-17T07:10:57.883525801Z`, downloaded
  `2026-12-17T09:27:57.770137255Z`, next `2026-12-18T07:10:57.883525561Z`
- JavaDB v1: updated `2026-12-17T00:59:36.466956448Z`, downloaded
  `2026-12-17T09:28:15.363583828Z`, next `2026-12-20T00:59:36.466955707Z`

`bash scripts/check.sh secrets IMAGE.tar` on that exact archive returned 0;
all-layer scanning reported 15 layers, 21430 files, one config, zero leaks.
The rebuilt image passed the unchanged isolation preflight under `--network none
--cap-drop ALL --security-opt no-new-privileges`; npm, npx and TypeScript were
absent and `node driver/kit/run.mjs --list` succeeded. This is only preflight,
not execution of the reference/mutant suites. Seeded budget tests pass 21;
`repopt doctor . --run-probes --quiz` passes 166 after locked installs for
connector, driver, sdk/js, evals and minds (same inherited source-hash warning).

A separate metadata-only diagnostic of the actual archive located the fixed
critical `io.netty:netty-handler` 4.2.15.Final finding in
`root/.cache/craftmax/cache/velocity-3.5.1-615.jar`. The launcher pins and verifies
that archive in `demo/mesh.sh` (outside authorized paths); it cannot simply be
replaced by the Dockerfile without violating the launcher's checksum. The two
remaining Node findings are `uuid` 8.3.2 and 10.0.0 (CVE-2026-41907), in the
locked production dependency tree, also outside the authorized paths. Neither
is asserted unreachable or excepted. The remaining Debian findings have no
reported fix, which is necessary but not sufficient justification for exceptions.

Private build/scan/secrets evidence remains on the authorized host under
`/home/ubuntu/.cache/qimg-t_72ed2255c53e4c84/run59-*`. No raw layers were uploaded.
No approved classified baseline, full qualification or landing is claimed.

### Fresh scan after source-pin repair (2026-12-17, still UNQUALIFIED)

PR #883 landed as `b90898e0d4ffa1bb0fb0f9a411bdb6e2331c46ec`. Main was
merged into this branch, and the real image was rebuilt at source head
`ddd1985478d885920954374ce177e7dfa3922028`. The build used the same pinned
base and the repaired Velocity 4.4.1 build 1 / uuid 11.1.1 source pins. No
Dockerfile, scanner, budget, or exceptions were changed for this measurement.

`demo/kit.sh --selftest` built the image and passed 21 seeded budget tests and
all-layer secret scanning (15 layers, 21462 files, one config, zero leaks).
The classified gate then returned 1: 541 vulnerability occurrences, comprising
483 Debian and 58 jar occurrences; 56 have reported fixes. The fresh inventory
contains neither CVE-2026-75595 nor CVE-2026-41907. This verifies disappearance
of those findings in this built image, not overall qualification.

Retained gate provenance:

- image config: `sha256:7d2b591656a84e03a2ee0a727a38829bd0157abe393a290681d6cbfee6b1626c`
- archive: `sha256:00da37f47996e8df027d4c05398ebef0907486076c4027dd95823aa35429a7b0`
- canonical report: `sha256:4351e3ee17d8493d39ebc21afbbbe631268d623393623e693c6a88d613bd849b`
- scanned `2026-12-17T13:43:57.415546+00:00`, Trivy 0.77.0
- VulnerabilityDB v2: updated `2026-12-17T07:10:57.883525801Z`, downloaded
  `2026-12-17T13:43:40.82041299Z`, next `2026-12-18T07:10:57.883525561Z`
- JavaDB v1: updated `2026-12-17T00:59:36.466956448Z`, downloaded
  `2026-12-17T13:43:55.942468312Z`, next `2026-12-20T00:59:36.466955707Z`

A separate actual archive inventory located Jackson core/databind 2.18.3 in
`fixture/jars/craftmax-adapter.jar` and `fixture/jars/version-check-disabled.jar`
(e.g. CVE-2026-68494 / CVE-2026-91776, with reported patched releases).
These are transitive dependencies of the schema-validator declaration in
`adapter/build.gradle:19`, outside this card's authorized paths. Other fixed
findings remain in the checksum-pinned Paper/Velocity assets (including
SnakeYAML 1.26 in Velocity and commons-compress 1.5 in Paper). Substituting
libraries or hiding metadata in the qualification Dockerfile is not source
remediation. No reachability or fix-unavailable exception is asserted.

`repopt doctor . --run-probes --quiz` passed 166 checks after locked dependency
installs and fetching the current main reference on the build checkout. The
initial doctor attempt had three baseline-dependent probe failures because
that reference was missing; it is not reported as a pass. Private evidence is
retained under `/home/ubuntu/.cache/qimg-t_72ed2255c53e4c84/run61-*` on the
authorized host. The selftest stopped before reference/mutant execution at
the unchanged security gate. Full acceptance and landing remain outstanding.

### Clean rebuild after Jackson repair (2026-12-17, still UNQUALIFIED)

Merged main including PR #916 into this branch and built source head
`57861c53944b62a0e163119e33724e779ba29aef` on the authorized Docker host.
This is an actual clean source/image qualification attempt, not the earlier
measurement-only JAR overlay. Both reference and version-check-disabled JARs
built successfully. No scanner, exceptions, budget, production image, or
upstream archive bytes were changed.

`demo/kit.sh --selftest` passed 21 seeded budget tests and the all-layer secrets
scan (15 layers, 21489 files, one config, zero leaks), then exited 1 at the
classified vulnerability gate: 507 occurrences (483 Debian, 24 Java), including
22 with reported fixes. Reference/mutant execution therefore did not start.
The separate `scripts/check.sh secrets` invocation on this exact saved archive
exited 0. `repopt doctor . --run-probes --quiz` passed all 166 checks after
installing the locked JS dependencies, including minds/evals. Initial doctor
and fast-check attempts failed on missing fixture dependencies; neither is
counted as a pass, and no full fast-check pass is claimed.

Retained gate provenance:

- base: `sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070`
- image config: `sha256:83c8d4f6d4000308a49a37f7f901e8c78c543d71cfc4fbe91c5111d47a9f810b`
- archive: `sha256:2aa24d7a00d1f155b5f42c010b24b92c15e6f0153cd4ed51f05b63f2b6e5afa7`
- canonical report: `sha256:c2be87575a621f3c284f47f27935e367172c2ca9fcd3712c98b77f89c63b164e`
- scanned `2026-12-17T20:15:10.892987+00:00`, Trivy 0.77.0
- VulnerabilityDB v2: updated `2026-12-17T13:12:33.173774472Z`, downloaded
  `2026-12-17T20:14:51.209911031Z`, next `2026-12-18T13:12:33.173774061Z`
- JavaDB v1: updated `2026-12-17T00:59:36.466956448Z`, downloaded
  `2026-12-17T20:15:09.376205179Z`, next `2026-12-20T00:59:36.466955707Z`

A separate private inventory locates all remaining Java findings in upstream
assets, not adapter/mutant JARs. Velocity 4.4.1 build 1 contains gson 2.8.0,
guava 27.1-jre, and SnakeYAML 1.26; source pin/checksum ownership is
`demo/mesh.sh:22-23,113-118`. Paper 26.4 build 53 contains commons-compress 1.5
and nested commons-lang 2.6, plexus-utils 3.5.1, and jline-reader 3.20.0;
its extracted runtime assets also contain log4j-api 2.26.0 (including the
cached Mojang JAR). Paper pin/checksum ownership is `demo/server.sh:37-40,90`.
For example CVE-2022-1471 remains in cached Velocity and CVE-2021-35515 in
cached Paper. These archive owners are outside this card's six authorized
paths; arbitrary repacking or hiding metadata is not remediation. The 483
Debian rows have no reported fixed version (364 affected, 89 fix_deferred,
30 will_not_fix); that alone does not establish safe reachability exceptions.
No exception or approved classified baseline is asserted.

Private build, exact archive, raw inventory and scan/doctor logs remain under
`/home/ubuntu/.cache/qimg-t_72ed2255c53e4c84/run62-*` on the authorized host.
PR #560 remains OPEN/DRAFT with the prior request_changes unresolved.
At the source head above, merge-guard reports `allowed=false`,
`main_health_merge_hold`; pr-verdict is unknown with pending checks and an
incomplete baseline. No new cold review was run and no approval, full
qualification, or landing is claimed. Required invariant: retain the failing
classified gate and independent hold until defensible reviewed classifications
or upstream source repair permit full reference/mutant acceptance.
