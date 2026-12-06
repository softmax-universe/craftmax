---
status: shipped
priority: medium
issue: 38
source: docs/roadmap.md (M1); docs/launch.md
created: 2026-12-04
---

# Package the conformance suite so the server operator can run it with no Softmax service and get a report

- **Tracking issue:** [#38](https://github.com/softmax-universe/craftmax/issues/38)
- **Milestone:** M1, Complete contract and rig ([roadmap](../roadmap.md))
- **Subsystem:** driver
- **Depends on:** [fault-injection](fault-injection.md)
- **Stories:** US-SRV-01, US-SRV-07 ([stories](../stories.md))
- **Tests it must make pass:** `T-KIT-selftest` ([tests](../tests.md))

## Problem / Motivation

The server operator is meant to run the suite against its own adapter. Today it would need this repo, our Paper setup and knowledge of our fixtures.

## Proposed Design

- A versioned tarball built from `spec/` and `driver/` only: schemas, examples, suites, the owner client, a sample config and a README written for the server operator (no internal names).
- Output: a JUnit file and one HTML page, with pass, fail or skipped per suite and the wire transcript for each failure.
- `--list` prints every check and the interface section it tests; `--suite` and `--transport` select.
- A self-test runs the kit from the tarball, in a clean container, against the reference adapter.

## What Not to Take / Non-Goals

- Sending it to the server operator; that is David's decision.
- Any check that needs Softmax's network.

## Acceptance Criteria

- [x] `demo/kit.sh` builds the tarball and its self-test passes with networking disabled except loopback.
- [x] The partner-boundary probe passes on every file in the tarball.
- [x] A deliberately broken adapter build (one rule disabled) fails exactly the suite for that rule.

## Evidence & Outcome (packaging preview; Part of #38)

`demo/kit.sh` builds `dist/craftmax-conformance-0.1.0.tar.gz` from an explicit
`spec/` + `driver/` allowlist, with no reference plugin or server launcher.
`node --test driver/test/kit.test.mjs` checks every extracted payload file plus
manifest against the partner-boundary terms, verifies hashes and reproducible
builds, and lists all 139 registered checks (including owner menus, villagers and limits)
from the extracted archive without
executing callbacks. `driver/kit/README.md` documents the preview's operator
and reference-fixture assumptions. JUnit, self-contained HTML and JSON reports
carry per-check results, explicit skipped suites and redacted failure wire windows.
The demo workflow runs a real extracted-kit connection smoke, not the isolation
acceptance. No operator delivery or general-adapter certification is claimed.

Qualification completed by `demo/kit.sh --selftest` (internal fixture only).
A clean Docker runtime has only loopback, no host mounts/services or forwarded
credentials. After dependency/asset acquisition, the extracted archive runs all
18 suites: reference 139 passed, zero failed/skipped; a separately compiled
adapter with only version rejection disabled has 138 passed, exactly one failed,
zero skipped. Only `connection` fails, at the unsupported-version check. The
fixture adapter is not packaged or delivered. The historical qualification is
pinned to370d8c3. Final integration retains348/353 payload hashes; the five
reviewed differences are build policy entries in two files, an opening-section
label and both README copies naming the excluded build suite, not fixture or included-suite
execution changes. The manifest records its
own revision; see the evidence for exact paths and limits.

Commands, per-suite output, isolation configuration, jar hashes and JUnit counts:
[qualification evidence](../evidence/kit/README.md). `demo/kit.sh` reports
`partner-boundary PASS 354 files (including manifest)`; focused kit/verifier
regressions pass 27/27. Final integration driver tests pass 578/578, Java 352/352,
and doctor passes 94 checks. Full qualification is a main/schedule/dispatch CI
job; fast PR CI retains its extracted connection smoke. No operator delivery,
server-staging pass or general-adapter certification is claimed.
