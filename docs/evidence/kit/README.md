# Standalone kit qualification

Executed on Linux using:

    sudo -n bash demo/kit.sh --selftest "$PWD/dist/qualification-final"

Exit 0. The archive was built from clean source revision
`370d8c3895e4904aecf5c70791b67b7d5947ec14`. At closeout047e970, all 353
payload hashes matched. Subsequent main integration changes five payload files:
`driver/conformance/client-skips.json` and `driver/conformance/suite-policy.mjs`
add repo-only build policy entries, and `driver/kit/suites.mjs` changes the opening
section label. `driver/kit/README.md` and its root `README.md` copy now explicitly
name the excluded build mind suite. The remaining348 payload files match; the archive still has354
files including its revision-specific manifest. The executable fixture, adapter,
spec, isolation harness and all18 included suites are unchanged. The build suite
remains excluded; this reviewed integration is not a newly executed offline run.
This is one historical qualification run,
not two: the success summary is printed inside the container and then independently
verified on the host from its copied reports.

- Reference: 18 suites, 139 passed, 0 failed/skipped; JUnit 139 testcases,
  zero failure/skipped elements; exit 0.
- Separately compiled version-check-disabled adapter: 18 suites, 138 passed,
  1 failed, 0 skipped; JUnit 139 testcases, exactly one failure; exit 1.
  Only connection fails, at `an unsupported version is refused and the adapter
  closes 4002`. Every other suite passes.
- Actual Docker inspection: network `none`, no host mounts, not privileged,
  all capabilities dropped, no-new-privileges, init enabled. Runtime reports
  `isolation PASS: interfaces=lo; external connection refused`.
- Operator assets/dependencies downloaded before isolation. Fresh worlds and
  local credentials for both adapters; no host service, account or model used.
  Reference-report credential scan found neither actual local credential in
  any of its three reports. Unit regressions separately cover redaction.

Machine-readable counts, immutable image identity and distinct adapter jar hashes
are in `qualification.json`; actual per-suite stdout is in `qualification.log`.
The full JUnit/HTML/JSON reports were verified in the qualification workspace;
that disposable workspace has since been cleaned. The committed counts, hashes
and per-suite log remain the durable evidence. Rerun the command above to regenerate
all three report formats. Paper logs are troubleshooting output, not a partner deliverable.

Other actual gates:

    npm --prefix driver test
    # tests 575; pass 575; fail 0; cancelled 0; skipped 0
    (cd adapter && ./gradlew --no-daemon test)
    # BUILD SUCCESSFUL; XML: 352 tests, 0 failures/errors/skips
    node --test driver/test/kit.test.mjs driver/test/kit-selftest.test.mjs
    # 27 passed, 0 failed/skipped
    PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes
    # PASS — 94 checks passed
    demo/kit.sh
    # partner-boundary PASS 354 files (including manifest)

Initial exploratory attempts were stopped, not counted as passing: the first
omitted the separate protection jar; a concurrent legacy Docker image cleanup
invalidated a cached layer; an incomplete hand-built operator config then omitted
protection hooks. The final run includes the fixture jar, retains the full packaged
sample's hooks, and preserves parent build-cache layers during transient cleanup.
No earlier partial or stopped run is relabeled as this successful qualification.

The reference adapter is an internal disposable test fixture, never included in
the spec/driver-only partner archive. No production delivery, the host server staging or general-adapter
certification is authorized by this result. Main/schedule/dispatch CI runs full
qualification; fast PR CI retains its real extracted connection smoke.
